/**
 * End-to-end check of the Plaid server code against Plaid Sandbox,
 * without the browser: creates a test user, connects First Platypus Bank,
 * checks the encrypted token and saved accounts, verifies duplicate
 * protection, exercises account sync (Phase 4) and transaction sync
 * (Phase 5), then disconnects and cleans up.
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
  const txSync = await import("@/lib/plaid/transactions");
  const txRead = await import("@/lib/finance/transactions");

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
      (
        await plaid.sandbox.createPublicToken({
          institution_id: "ins_109508",
          initial_products: ["transactions"],
          // Plaid's test user with realistic, changing transaction history.
          options: { override_username: "user_transactions_dynamic", override_password: "pass_good" },
        })
      ).public_token;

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

    // 7. Phase 5: transactions
    // The refreshes above already synced transactions; this tops up anything
    // Plaid was still preparing (the same call the app makes after connecting).
    const imported = await txSync.importInitialTransactions(user.id, stored.id, 3);
    const txCount = () => prisma.transaction.count({ where: { userId: user.id } });
    const countAfterImport = await txCount();
    console.log(`      ${countAfterImport} transactions in the database (Plaid status ${imported?.updateStatus})`);
    check(countAfterImport > 0, "transaction history imported");
    const again = await txSync.syncItemTransactions(user.id, stored.id);
    check(again?.added === 0 && (await txCount()) === countAfterImport, "syncing again adds no duplicates");
    check((await prisma.plaidItem.findUniqueOrThrow({ where: { id: stored.id } })).transactionsCursor !== null, "sync cursor saved");

    const flows = await prisma.transaction.groupBy({ by: ["flow"], where: { userId: user.id }, _count: true });
    console.log(`      flows: ${flows.map((f) => `${f.flow}=${f._count}`).join(" ")}`);
    const ccPayments = await prisma.transaction.findMany({
      where: { userId: user.id, categoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" },
      select: { flow: true },
    });
    check(ccPayments.every((t) => t.flow === "TRANSFER"), `credit card payments are transfers (${ccPayments.length})`);
    const onLoans = await prisma.transaction.findMany({ where: { userId: user.id, account: { type: "LOAN" } }, select: { flow: true } });
    check(onLoans.every((t) => t.flow === "TRANSFER"), `loan-account activity is transfers (${onLoans.length})`);
    const incomeRows = await prisma.transaction.findMany({ where: { userId: user.id, flow: "INCOME" }, select: { amount: true } });
    check(incomeRows.length > 0 && incomeRows.every((t) => Number(t.amount) > 0), "income is positive (Plaid's sign flipped)");
    const paychecks = await prisma.transaction.findMany({
      where: { userId: user.id, name: { contains: "payroll", mode: "insensitive" }, amount: { gt: 0 } },
      select: { flow: true },
    });
    check(paychecks.every((t) => t.flow === "INCOME"), `mislabelled paychecks counted as income (${paychecks.length})`);
    const spendingSum = await prisma.transaction.aggregate({ where: { userId: user.id, flow: "EXPENSE" }, _sum: { amount: true } });
    check(Number(spendingSum._sum.amount) < 0, "total spending is money out, not negative");

    // Re-categorize
    const someExpense = await prisma.transaction.findFirstOrThrow({ where: { userId: user.id, flow: "EXPENSE" } });
    check((await txRead.setTransactionCategory("someone-else", someExpense.id, "INCOME")) === false, "other users cannot re-categorize");
    await txRead.setTransactionCategory(user.id, someExpense.id, "INCOME");
    const recat = await prisma.transaction.findUniqueOrThrow({ where: { id: someExpense.id } });
    check(recat.userCategory === "INCOME" && recat.flow === "INCOME", "re-categorizing updates the category and flow");
    await txRead.setTransactionCategory(user.id, someExpense.id, null);
    check((await prisma.transaction.findUniqueOrThrow({ where: { id: someExpense.id } })).flow === "EXPENSE", "resetting restores the bank's category");

    // Pending → posted keeps the user's category; updates never overwrite it.
    const checking = await prisma.financialAccount.findFirstOrThrow({ where: { userId: user.id, itemId: stored.id, type: "DEPOSITORY" } });
    const cursor = (await prisma.plaidItem.findUniqueOrThrow({ where: { id: stored.id } })).transactionsCursor ?? undefined;
    const fake = (id: string, amount: number, pending: boolean, pendingId: string | null = null) =>
      ({
        transaction_id: id, account_id: checking.plaidAccountId!, amount, iso_currency_code: "USD", unofficial_currency_code: null,
        date: "2026-12-01", authorized_date: null, name: "TEST COFFEE", merchant_name: "Test Coffee", pending,
        pending_transaction_id: pendingId, payment_channel: "in store", logo_url: null,
        personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_COFFEE" },
      }) as unknown as import("plaid").Plaid.Transaction;
    const pendingId = `test-pending-${randomUUID()}`;
    const postedId = `test-posted-${randomUUID()}`;
    const apply = (changes: Parameters<typeof txSync.applyTransactionChanges>[3]) =>
      prisma.$transaction((tx) => txSync.applyTransactionChanges(tx, user.id, stored.id, changes, cursor));
    await apply({ added: [fake(pendingId, 4.5, true)], modified: [], removed: [] });
    const pendingRow = await prisma.transaction.findUniqueOrThrow({ where: { plaidTransactionId: pendingId } });
    check(pendingRow.isPending && Number(pendingRow.amount) === -4.5, "pending transaction saved (money out is negative)");
    await txRead.setTransactionCategory(user.id, pendingRow.id, "ENTERTAINMENT");
    await apply({ added: [fake(postedId, 5.25, false, pendingId)], modified: [], removed: [{ transaction_id: pendingId, account_id: checking.plaidAccountId! }] });
    const postedRow = await prisma.transaction.findUnique({ where: { plaidTransactionId: postedId } });
    check((await prisma.transaction.findUnique({ where: { plaidTransactionId: pendingId } })) === null, "pending version removed when it posts");
    check(postedRow?.userCategory === "ENTERTAINMENT" && !postedRow.isPending, "posted transaction keeps the user's category");
    await apply({ added: [], modified: [fake(postedId, 6, false, pendingId)], removed: [] });
    const modifiedRow = await prisma.transaction.findUniqueOrThrow({ where: { plaidTransactionId: postedId } });
    check(Number(modifiedRow.amount) === -6 && modifiedRow.userCategory === "ENTERTAINMENT", "bank updates change the amount, not the user's category");

    // Search is per-user
    const mine = await txRead.searchTransactions(user.id, { q: "Test Coffee", page: 1 });
    const theirs = await txRead.searchTransactions("someone-else", { q: "Test Coffee", page: 1 });
    check(mine.total === 1 && theirs.total === 0, "search only sees your own transactions");

    // Plaid's dynamic test user: ask Plaid for fresh activity, then sync it.
    await plaid.transactions.refresh({ access_token: decryptSecret(stored.encryptedAccessToken) });
    await new Promise((r) => setTimeout(r, 4000));
    const refreshedTx = await txSync.syncItemTransactions(user.id, stored.id);
    console.log(`      after /transactions/refresh: +${refreshedTx?.added} ~${refreshedTx?.modified} -${refreshedTx?.removed}`);
    const dupes = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM (SELECT "plaidTransactionId" FROM "transaction" WHERE "userId" = ${user.id}
      GROUP BY "plaidTransactionId" HAVING COUNT(*) > 1) d`;
    check(Number(dupes[0]!.n) === 0, "still no duplicate transactions after more syncs");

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

    // 8. Disconnect
    check(await items.disconnectItem(user.id, stored.id), "disconnect succeeded");
    check((await prisma.financialAccount.count({ where: { userId: user.id } })) === 0, "accounts removed by cascade");
    check((await prisma.transaction.count({ where: { userId: user.id } })) === 0, "transactions removed by cascade");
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
