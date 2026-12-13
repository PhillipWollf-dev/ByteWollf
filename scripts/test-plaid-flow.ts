/**
 * End-to-end check of the Plaid server code against Plaid Sandbox,
 * without the browser: creates a test user, connects First Platypus Bank,
 * checks the encrypted token and saved accounts, verifies duplicate
 * protection, exercises account sync (Phase 4), then disconnects and
 * cleans up.
 *
 * Run:  npm run test:plaid
 * (needs PLAID_* and TOKEN_ENCRYPTION_KEY in .env, PLAID_ENV="sandbox")
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";

async function main() {
  const { env } = await import("@/lib/env");
  if (env.PLAID_ENV !== "sandbox") throw new Error("Refusing to run: PLAID_ENV must be 'sandbox'.");

  const { prisma } = await import("@/lib/db");
  const { decryptSecret, encryptSecret } = await import("@/lib/crypto");
  const { getPlaidClient } = await import("@/lib/plaid/client");
  const items = await import("@/lib/plaid/items");
  const sync = await import("@/lib/plaid/sync");
  const { getUserAccounts, setAccountHidden } = await import("@/lib/finance/accounts");

  const check = (ok: boolean, label: string) => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
    if (!ok) process.exitCode = 1;
  };

  // 1. Encryption round trip + tamper detection
  const sealed = encryptSecret("access-sandbox-secret-value");
  check(decryptSecret(sealed) === "access-sandbox-secret-value", "encrypt/decrypt round trip");
  check(!sealed.includes("access-sandbox"), "ciphertext does not contain the plaintext");
  const parts = sealed.split(".");
  const tampered = [...parts.slice(0, 3), Buffer.from("tampered!").toString("base64url")].join(".");
  let tamperRejected = false;
  try {
    decryptSecret(tampered);
  } catch {
    tamperRejected = true;
  }
  check(tamperRejected, "tampered ciphertext is rejected");

  const user = await prisma.user.create({
    data: { id: randomUUID(), name: "Plaid Test", email: `plaid-test-${Date.now()}@example.com` },
  });

  try {
    // 2. Link token
    const linkToken = await items.createLinkToken(user.id);
    check(linkToken.startsWith("link-sandbox-"), "link token created");

    // 3. Simulate Plaid Link (Sandbox shortcut) and exchange
    const plaid = getPlaidClient();
    const newPublicToken = async () =>
      (await plaid.sandbox.createPublicToken({ institution_id: "ins_109508", initial_products: ["transactions"] }))
        .public_token;

    const result = await items.connectItem(user.id, await newPublicToken());
    console.log(`      connected ${result.institutionName} with ${result.accountCount} accounts`);
    check(result.accountCount > 0, "accounts saved");

    const stored = await prisma.plaidItem.findFirstOrThrow({ where: { userId: user.id } });
    check(stored.encryptedAccessToken.startsWith("v1."), "access token stored encrypted");
    check(decryptSecret(stored.encryptedAccessToken).startsWith("access-sandbox-"), "stored token decrypts");

    const connections = await items.getConnections(user.id);
    for (const a of connections[0]!.accounts) {
      console.log(`      ${a.type.padEnd(10)} ${(a.subtype ?? "").padEnd(12)} ${a.name} ···${a.mask} ${a.currentBalance}`);
    }
    check(typeof connections[0]!.accounts[0]!.currentBalance === "number", "balances converted to numbers");

    // 4. Duplicate protection
    let duplicateRejected = false;
    try {
      await items.connectItem(user.id, await newPublicToken());
    } catch (error) {
      duplicateRejected = error instanceof items.DuplicateConnectionError;
    }
    check(duplicateRejected, "connecting the same bank twice is rejected");
    check((await prisma.plaidItem.count({ where: { userId: user.id } })) === 1, "no duplicate item saved");

    // 5. Isolation: another user cannot disconnect this item
    check((await items.disconnectItem("someone-else", stored.id)) === false, "other users cannot disconnect it");

    // 6. Phase 4: account sync
    const accountCount = result.accountCount;
    const snapshotCount = () => prisma.balanceSnapshot.count({ where: { userId: user.id } });
    check((await snapshotCount()) > 0, "first balance snapshot saved on connect");
    const snapshotsAfterConnect = await snapshotCount();

    check((await sync.refreshItem(user.id, stored.id)).outcome === "skipped", "refresh right after connecting is skipped (cooldown)");
    const refreshed = await sync.refreshItem(user.id, stored.id, { force: true });
    check(refreshed.outcome === "refreshed" && refreshed.status === "ACTIVE", "forced refresh succeeds, status ACTIVE");
    check((await snapshotCount()) === snapshotsAfterConnect, "same-day refresh updates snapshots instead of duplicating");
    check((await sync.refreshItem("someone-else", stored.id)).outcome === "not_found", "other users cannot refresh it");

    // An account Plaid no longer returns (closed at the bank) gets marked closed, not deleted.
    const ghost = await prisma.financialAccount.create({
      data: { userId: user.id, itemId: stored.id, plaidAccountId: `closed-${randomUUID()}`, name: "Old Card", type: "CREDIT", currentBalance: "99" },
    });
    const afterClose = await sync.refreshItem(user.id, stored.id, { force: true });
    check(afterClose.outcome === "refreshed" && afterClose.closed === 1, "account missing from Plaid is detected");
    const ghostAfter = await prisma.financialAccount.findUniqueOrThrow({ where: { id: ghost.id } });
    check(ghostAfter.closedAt !== null, "missing account marked closed (kept for history)");
    check((await getUserAccounts(user.id)).length === accountCount, "closed account excluded from totals");

    // Hiding
    const firstAccount = (await getUserAccounts(user.id))[0]!;
    check((await setAccountHidden("someone-else", firstAccount.id, true)) === false, "other users cannot hide it");
    check(await setAccountHidden(user.id, firstAccount.id, true), "account hidden");
    await sync.refreshItem(user.id, stored.id, { force: true });
    check((await getUserAccounts(user.id)).length === accountCount - 1, "hidden account excluded, and stays hidden after refresh");
    await setAccountHidden(user.id, firstAccount.id, false);

    // Expired login → LOGIN_REQUIRED → update-mode link token
    await plaid.sandbox.resetItemLogin({ access_token: decryptSecret(stored.encryptedAccessToken) });
    let loginError: string | undefined;
    try {
      const r = await sync.refreshItem(user.id, stored.id, { force: true });
      loginError = r.outcome === "refreshed" ? r.status : r.outcome;
    } catch (error) {
      const { plaidErrorCode } = await import("@/lib/plaid/errors");
      loginError = plaidErrorCode(error);
    }
    console.log(`      after reset_login: ${loginError}`);
    const afterReset = await prisma.plaidItem.findUniqueOrThrow({ where: { id: stored.id } });
    check(afterReset.status === "LOGIN_REQUIRED", "expired login detected (status LOGIN_REQUIRED)");
    const all = await sync.refreshAllItems(user.id);
    check(all.failed.length === 1 && all.failed[0]!.message.includes("sign in again"), "refresh all reports the expired login");
    check((await items.createUpdateLinkToken(user.id, stored.id))?.startsWith("link-sandbox-") === true, "reconnect (update mode) link token created");
    check((await items.createUpdateLinkToken("someone-else", stored.id)) === null, "other users cannot get a reconnect token");

    // 7. Disconnect
    check(await items.disconnectItem(user.id, stored.id), "disconnect succeeded");
    check((await prisma.financialAccount.count({ where: { userId: user.id } })) === 0, "accounts removed by cascade");
    let revoked = false;
    try {
      await plaid.accounts.get({ access_token: decryptSecret(stored.encryptedAccessToken) });
    } catch {
      revoked = true;
    }
    check(revoked, "access token no longer works at Plaid");
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("FAILED:", error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
