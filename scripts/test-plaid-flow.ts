/**
 * End-to-end check of the Plaid server code against Plaid Sandbox,
 * without the browser: creates a test user, connects First Platypus Bank,
 * checks the encrypted token and saved accounts, verifies duplicate
 * protection, exercises account sync (Phase 4) and transaction sync
 * (Phase 5) and recurring detection (Phase 6), then disconnects and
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

    // 8. Phase 6: recurring detection
    const rec = await import("@/lib/finance/recurring");
    const scan = await rec.refreshRecurringStreams(user.id);
    const streams = await rec.getRecurringItems(user.id);
    for (const s of streams) console.log(`      ${s.isIncome ? "in " : "out"} ${s.frequency.padEnd(8)} ${String(s.averageAmount).padStart(8)}  ${s.name}`);
    check(scan.detected > 0 && streams.length === scan.detected, `recurring items detected (${scan.detected})`);
    const findStream = (name: string) => streams.find((s) => s.name.toLowerCase().includes(name));
    check(findStream("spotify")?.frequency === "MONTHLY" && findStream("netflix")?.frequency === "MONTHLY", "monthly subscriptions detected (Spotify, Netflix)");
    const payroll = findStream("sweetgreen");
    check(payroll?.isIncome === true && payroll.frequency === "WEEKLY", "weekly paycheck detected as income");
    check(streams.every((s) => s.nextDate === null || s.nextDate > s.lastDate!), "next dates are after the last payment");
    const loanAccountIds = new Set(
      (await prisma.financialAccount.findMany({ where: { userId: user.id, type: "LOAN" }, select: { id: true } })).map((a) => a.id),
    );
    check(streams.every((s) => !loanAccountIds.has(s.accountId ?? "")), "loan-account activity is never a recurring bill");

    await rec.refreshRecurringStreams(user.id);
    check((await prisma.recurringStream.count({ where: { userId: user.id } })) === streams.length, "scanning again creates no duplicates");

    // The user's edits survive re-scans
    const netflix = findStream("netflix")!;
    const edit = { name: "My Netflix", amount: 22, isIncome: false, frequency: "MONTHLY" as const, category: "ENTERTAINMENT" as const };
    check((await rec.updateRecurring("someone-else", netflix.id, edit)) === false, "other users cannot edit a recurring item");
    check(await rec.updateRecurring(user.id, netflix.id, edit), "recurring item edited");
    await rec.refreshRecurringStreams(user.id);
    const edited = await prisma.recurringStream.findUniqueOrThrow({ where: { id: netflix.id } });
    check(edited.name === "My Netflix" && Number(edited.averageAmount) === 22 && edited.userModified, "edits are kept after a re-scan");
    check(await rec.revertRecurring(user.id, netflix.id), "undo my changes");
    check((await prisma.recurringStream.findUniqueOrThrow({ where: { id: netflix.id } })).name === netflix.name, "undo restores the detected values");

    // Dismissed items stay dismissed
    const spotify = findStream("spotify")!;
    check((await rec.setRecurringDismissed("someone-else", spotify.id, true)) === false, "other users cannot dismiss it");
    check(await rec.setRecurringDismissed(user.id, spotify.id, true), "marked as not recurring");
    await rec.refreshRecurringStreams(user.id);
    check((await prisma.recurringStream.findUniqueOrThrow({ where: { id: spotify.id } })).isDismissed, "dismissed item stays dismissed after a re-scan");

    // Manual items
    const bank = await prisma.financialAccount.findFirstOrThrow({ where: { userId: user.id, type: "DEPOSITORY", isHidden: false } });
    const rentId = await rec.createManualRecurring(user.id, {
      name: "Rent", amount: 1500, isIncome: false, frequency: "MONTHLY", category: "RENT_AND_UTILITIES",
      nextDate: "2026-01-01", accountId: bank.id,
    });
    const rent = (await rec.getRecurringItems(user.id)).find((s) => s.id === rentId);
    const { todayISO } = await import("@/lib/dates");
    check(rent?.source === "MANUAL" && rent.nextDate! >= todayISO() && rent.nextDate!.endsWith("-01"), "manual item added; its date rolls forward to the next 1st");
    let foreignAccountRejected = false;
    try {
      await rec.createManualRecurring("someone-else", { ...edit, nextDate: "2027-01-01", accountId: bank.id });
    } catch (error) {
      foreignAccountRejected = error instanceof rec.RecurringInputError;
    }
    check(foreignAccountRejected, "manual items can't use another user's account");
    check((await rec.deleteManualRecurring("someone-else", rentId)) === false, "other users cannot delete it");
    await rec.refreshRecurringStreams(user.id);
    check((await prisma.recurringStream.count({ where: { id: rentId } })) === 1, "re-scans never touch manual items");
    check(await rec.deleteManualRecurring(user.id, rentId), "manual item deleted");
    check((await rec.deleteManualRecurring(user.id, netflix.id)) === false, "detected items can't be deleted, only dismissed");

    // Hiding an account removes its bills from Recurring (until it's shown again)
    const onChecking = (await rec.getRecurringItems(user.id)).filter((s) => s.accountId === bank.id && !s.isDismissed);
    await setAccountHidden(user.id, bank.id, true);
    await rec.refreshRecurringStreams(user.id);
    const afterHide = await prisma.recurringStream.count({ where: { userId: user.id, accountId: bank.id, isDismissed: false } });
    await setAccountHidden(user.id, bank.id, false);
    await rec.refreshRecurringStreams(user.id);
    const afterShow = await prisma.recurringStream.count({ where: { userId: user.id, accountId: bank.id, isDismissed: false } });
    check(onChecking.length > 0 && afterHide === 0 && afterShow === onChecking.length, "hidden account's items drop out and come back");

    // 9. Phase 7: debts (Plaid Liabilities)
    const { syncLiabilities } = await import("@/lib/plaid/liabilities");
    const debtsLib = await import("@/lib/finance/debts");
    const liab = await syncLiabilities(user.id, stored.id);
    console.log(`      liabilities: ${liab?.debts} debts, ${liab?.detailed} with bank details`);
    const debtAccounts = await prisma.financialAccount.count({ where: { itemId: stored.id, type: { in: ["CREDIT", "LOAN"] } } });
    check(liab !== null && (await prisma.loan.count({ where: { userId: user.id } })) === debtAccounts, "one debt per credit card and loan account");
    check((await syncLiabilities("someone-else", stored.id)) === null, "other users cannot sync its debts");
    await syncLiabilities(user.id, stored.id);
    check((await prisma.loan.count({ where: { userId: user.id } })) === debtAccounts, "syncing again creates no duplicate debts");

    const debts = await debtsLib.getDebts(user.id);
    for (const d of debts) console.log(`      ${d.loanType.padEnd(14)} ${String(d.balance).padStart(9)}  rate ${d.interestRate ?? "—"}  pay ${d.monthlyPayment ?? "—"}${d.paymentIsEstimated ? " (est)" : ""}  ${d.name}`);
    const card = debts.find((d) => d.loanType === "CREDIT_CARD");
    const studentLoan = debts.find((d) => d.loanType === "STUDENT");
    const autoLoan = debts.find((d) => d.loanType === "AUTO")!;
    check(card?.interestRate === 12.5 && card.hasBankDetails, "credit card APR from Plaid (purchase APR)");
    check(card?.monthlyPayment !== null && card?.paymentIsEstimated === true, "missing card minimum payment is estimated");
    check(studentLoan?.interestRate === 5.25 && studentLoan.originalPrincipal === 25000, "student loan details from Plaid");
    check(studentLoan?.payoff?.months === null, "student loan whose payment doesn't cover interest is flagged");
    check(!autoLoan.hasBankDetails && autoLoan.missing.includes("interest rate"), "auto loan without bank details asks for them");
    check((await debtsLib.getDebts("someone-else")).length === 0, "other users see none of these debts");

    // The user fills in the auto loan; syncs keep it.
    const autoInput = {
      name: "Car", loanType: "AUTO" as const, lender: "Toyota Financial", interestRate: 6.9, monthlyPayment: 412.38,
      nextPaymentDate: "2026-12-20", originalPrincipal: 28000,
    };
    check((await debtsLib.updateDebt("someone-else", autoLoan.id, autoInput)) === false, "other users cannot edit a debt");
    check(await debtsLib.updateDebt(user.id, autoLoan.id, autoInput), "debt details filled in");
    await syncLiabilities(user.id, stored.id);
    const filled = (await debtsLib.getDebts(user.id)).find((d) => d.id === autoLoan.id)!;
    check(filled.interestRate === 6.9 && filled.monthlyPayment === 412.38 && filled.name === "Car" && filled.userModified, "filled-in details are kept after a sync");
    check(filled.balance === autoLoan.balance, "the balance still comes from the bank");
    check(filled.payoff?.months !== null && filled.payoff!.months! > 0, "payoff estimate appears once rate and payment are known");
    check((await debtsLib.clearDebtEdits("someone-else", autoLoan.id)) === null, "other users cannot undo edits");
    check((await debtsLib.clearDebtEdits(user.id, autoLoan.id)) === stored.id, "undo my changes");
    await syncLiabilities(user.id, stored.id);
    const undone = (await debtsLib.getDebts(user.id)).find((d) => d.id === autoLoan.id)!;
    check(undone.interestRate === null && undone.name === autoLoan.name && !undone.userModified, "undo brings back the bank's (missing) details");

    // Manual debts
    const familyLoanId = await debtsLib.createManualDebt(user.id, {
      name: "Loan from Mom", loanType: "PERSONAL", lender: null, interestRate: 0, monthlyPayment: 200,
      nextPaymentDate: null, originalPrincipal: 3000, balance: 2400,
    });
    const family = (await debtsLib.getDebts(user.id)).find((d) => d.id === familyLoanId);
    check(family?.source === "MANUAL" && family.balance === 2400 && family.payoff?.months === 12, "manual debt added with a payoff estimate");
    check((await debtsLib.deleteManualDebt("someone-else", familyLoanId)) === false, "other users cannot delete it");
    check((await debtsLib.deleteManualDebt(user.id, autoLoan.id)) === false, "bank debts can't be deleted (hide the account instead)");

    // 9b. Phase 8: reports
    const { getReportData } = await import("@/lib/finance/report-data");
    const { getDashboardData } = await import("@/lib/finance/dashboard");
    const report = await getReportData(user.id, { range: "24m" });
    const dashboard = await getDashboardData(user.id, "month");
    check(report.isLive && report.hasHistory, "report uses the user's real data");
    check(
      Math.abs(report.history.at(-1)!.netWorth - dashboard.balances.netWorth) < 0.005,
      "today's net worth matches the dashboard (manual debt included)",
    );
    const counted = { userId: user.id, account: { isHidden: false } };
    const between = { gte: new Date(`${report.range.start}T00:00:00Z`), lte: new Date(`${report.range.end}T00:00:00Z`) };
    const incomeSum = await prisma.transaction.aggregate({ _sum: { amount: true }, where: { ...counted, flow: "INCOME", date: between } });
    check(Math.abs(report.summary.income - Number(incomeSum._sum.amount ?? 0)) < 0.005, "report income equals the database total");
    const categorySum = report.categories.reduce((s, c) => s + c.amount, 0);
    check(categorySum >= report.summary.spending - 0.005, "categories cover all spending");
    const accountsNow = await getUserAccounts(user.id);
    check(
      report.accountChanges.every((a) => a.end === accountsNow.find((x) => x.id === a.id)?.currentBalance),
      "every account's history ends at today's balance",
    );
    console.log(`      24 months: income ${report.summary.income}, spending ${report.summary.spending}, ${report.categories.length} categories`);
    check(!(await getReportData("someone-else", {})).isLive, "other users get sample data, not this user's");
    check((await getReportData(user.id, { range: "'; DROP TABLE" })).range.key === "12m", "bad range input falls back safely");

    // 9c. Phase 9: webhooks & background sync
    const hooks = await import("@/lib/plaid/webhooks");
    const bg = await import("@/lib/plaid/background");
    const queued: string[] = [];
    const recordEnqueue = async (id: string) => void queued.push(id);
    const hook = (code: string, extra: object = {}, type = "ITEM") =>
      hooks.handlePlaidWebhook({ webhook_type: type, webhook_code: code, item_id: stored.plaidItemId, ...extra }, recordEnqueue);

    await hook("SYNC_UPDATES_AVAILABLE", {}, "TRANSACTIONS");
    check(queued.length === 1 && queued[0] === stored.id, "new-transactions webhook queues a sync of the right connection");
    await hook("ERROR", { error: { error_code: "ITEM_LOGIN_REQUIRED" } });
    const statusOf = async () => (await prisma.plaidItem.findUniqueOrThrow({ where: { id: stored.id } })).status;
    check((await statusOf()) === "LOGIN_REQUIRED" && queued.length === 1, "expired-login webhook marks the connection, no sync");
    check((await bg.itemsDueForSync()).includes(stored.id) === false, "the schedule skips connections waiting for the user");
    await hook("LOGIN_REPAIRED");
    check((await statusOf()) === "ACTIVE" && queued.length === 2, "login-repaired webhook restores it and syncs");
    const unknown = await hooks.handlePlaidWebhook(
      { webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "someone-elses-item" },
      recordEnqueue,
    );
    check(unknown.handled.includes("unknown item") && queued.length === 2, "webhook for an unknown item does nothing");
    check((await bg.itemsDueForSync()).includes(stored.id), "the schedule picks up healthy connections");

    const bgResult = await bg.syncItemInBackground(stored.id, { force: true });
    check(bgResult.outcome === "synced", `background sync runs without a signed-in user (${bgResult.outcome})`);
    check((await bg.syncItemInBackground("missing-item", { force: true })).outcome === "not_found", "background sync of a deleted connection is a no-op");
    check((await hooks.fetchPlaidVerificationKey("not-a-real-key-id")) === null, "unknown webhook key ids are refused by Plaid");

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

    // 10. Disconnect
    check(await items.disconnectItem(user.id, stored.id), "disconnect succeeded");
    check((await prisma.financialAccount.count({ where: { userId: user.id } })) === 0, "accounts removed by cascade");
    check((await prisma.transaction.count({ where: { userId: user.id } })) === 0, "transactions removed by cascade");
    await rec.refreshRecurringStreams(user.id); // the disconnect action does this
    const leftover = await prisma.recurringStream.findMany({ where: { userId: user.id } });
    check(leftover.every((s) => s.isDismissed && !s.isActive), "detected items removed after disconnect (dismissed ones remembered)");
    let revoked = false;
    try {
      await plaid.accounts.get({ access_token: decryptSecret(stored.encryptedAccessToken) });
    } catch {
      revoked = true;
    }
    check(revoked, "access token no longer works at Plaid");
    check(
      (await prisma.loan.count({ where: { userId: user.id, source: "PLAID" } })) === 0 &&
        (await prisma.loan.count({ where: { id: familyLoanId } })) === 1,
      "bank debts removed on disconnect; manual debts stay",
    );

    // 11. Full Liabilities details (Plaid's user_good has a mortgage, auto loan, HELOC…)
    const good = await items.connectItem(
      user.id,
      (
        await plaid.sandbox.createPublicToken({
          institution_id: "ins_109508",
          initial_products: ["transactions"],
          options: { override_username: "user_good", override_password: "pass_good" },
        })
      ).public_token,
    );
    await syncLiabilities(user.id, good.itemId);
    const rich = await debtsLib.getDebts(user.id);
    for (const d of rich) console.log(`      ${d.loanType.padEnd(14)} ${String(d.balance).padStart(9)}  rate ${d.interestRate ?? "—"}  pay ${d.monthlyPayment ?? "—"}  next ${d.nextPaymentDate}${d.nextPaymentIsEstimated ? " (est)" : ""}  ${d.name}`);
    const mortgage = rich.find((d) => d.loanType === "MORTGAGE");
    check(mortgage?.interestRate === 3.99 && mortgage.termMonths === 360 && mortgage.monthlyPayment === 3141.54, "mortgage details (rate, 30-year term, payment)");
    const goodAuto = rich.find((d) => d.loanType === "AUTO");
    check(goodAuto?.interestRate === 6.24 && goodAuto.monthlyPayment === 411.37 && goodAuto.hasBankDetails, "auto loan details where the bank provides them");
    check(rich.some((d) => d.loanType === "LINE_OF_CREDIT" && d.interestRate === 8.5), "home equity line of credit recognized");
    check(
      rich.filter((d) => d.nextPaymentDate).every((d) => d.nextPaymentDate! >= todayISO()) && rich.some((d) => d.nextPaymentIsEstimated),
      "old due dates from the bank roll forward (marked as estimates)",
    );
    check(await items.disconnectItem(user.id, good.itemId), "second connection disconnected");

    // 12. Phase 10: deleting an account revokes its banks at Plaid first.
    //     Goes through Better Auth's real /delete-user endpoint (password
    //     re-check + our beforeDelete hook), like Settings → Delete account.
    const { auth } = await import("@/lib/auth");
    const password = "phase-10-delete-check-pw";
    // Public sign-up is off (D25): the API refuses it, and accounts are made
    // server-side with createCredentialUser (as `npm run create-owner` does).
    let signUpRefused = false;
    try {
      await auth.api.signUpEmail({ body: { name: "Intruder", email: `intruder-${Date.now()}@example.com`, password } });
    } catch {
      signUpRefused = true;
    }
    check(signUpRefused, "public sign-up is refused");
    const { createCredentialUser } = await import("@/lib/user-accounts");
    const doomedEmail = `plaid-delete-${Date.now()}@example.com`;
    const doomed = await createCredentialUser({ name: "  Delete Me  ", email: doomedEmail, password });
    const doomedId = doomed.id;
    check(doomed.name === "Delete Me", "names are trimmed on the server");
    const signIn = await auth.api.signInEmail({ body: { email: doomedEmail, password }, returnHeaders: true });
    const cookie = signIn.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const doomedItem = await items.connectItem(doomedId, await newPublicToken());
    const doomedToken = decryptSecret(
      (await prisma.plaidItem.findUniqueOrThrow({ where: { id: doomedItem.itemId } })).encryptedAccessToken,
    );

    let wrongPasswordRejected = false;
    try {
      await auth.api.deleteUser({ body: { password: "not-the-password" }, headers: new Headers({ cookie }) });
    } catch {
      wrongPasswordRejected = true;
    }
    check(
      wrongPasswordRejected && (await prisma.user.count({ where: { id: doomedId } })) === 1,
      "account deletion needs the correct password",
    );

    await auth.api.deleteUser({ body: { password }, headers: new Headers({ cookie }) });
    check((await prisma.user.count({ where: { id: doomedId } })) === 0, "account deleted");
    check(
      (await prisma.plaidItem.count({ where: { userId: doomedId } })) +
        (await prisma.financialAccount.count({ where: { userId: doomedId } })) +
        (await prisma.transaction.count({ where: { userId: doomedId } })) +
        (await prisma.session.count({ where: { userId: doomedId } })) ===
        0,
      "all of the user's data and sessions are gone",
    );
    let revokedAtPlaid = false;
    try {
      await plaid.accounts.get({ access_token: doomedToken });
    } catch (error) {
      const { plaidErrorCode } = await import("@/lib/plaid/errors");
      revokedAtPlaid = ["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"].includes(plaidErrorCode(error) ?? "");
    }
    check(revokedAtPlaid, "the bank's access token was revoked at Plaid");
  } finally {
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("FAILED:", error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});
