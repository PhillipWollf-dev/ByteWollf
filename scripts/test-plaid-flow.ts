/**
 * End-to-end check of the Plaid server code against Plaid Sandbox,
 * without the browser: creates a test user, connects First Platypus Bank,
 * checks the encrypted token and saved accounts, verifies duplicate
 * protection, then disconnects and cleans up.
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

    // 6. Disconnect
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
