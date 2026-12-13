import "server-only";
import { addMonths, startOfMonth, todayISO } from "@/lib/dates";
import { getUserAccounts } from "@/lib/finance/accounts";
import { getRecurringItems } from "@/lib/finance/recurring";
import { getTransactionsSince } from "@/lib/finance/transactions";
import {
  cashFlowSeries,
  largestExpenses,
  periodRange,
  spendingByCategory,
  summarizeBalances,
  summarizeCashFlow,
  summarizeRecurring,
  upcomingPayments,
} from "@/lib/finance/calculations";
import { getSampleDataset } from "@/lib/finance/sample-data";
import type { Period } from "@/lib/finance/types";

/**
 * Everything the dashboard needs, computed on the server.
 *
 * Once a bank is connected, balances and transactions are the user's real
 * data. A new user without banks sees sample data so the dashboard isn't
 * empty. Recurring bills come from detection (Phase 6) plus anything the
 * user added by hand.
 */
export async function getDashboardData(userId: string, period: Period) {
  const today = todayISO();
  const sample = getSampleDataset(today);
  const range = periodRange(period, today);

  const [realAccounts, recurringRows] = await Promise.all([getUserAccounts(userId), getRecurringItems(userId, today)]);
  const isLive = realAccounts.length > 0;

  // Items the user added by hand count even before a bank is connected.
  const realRecurring = recurringRows.filter((r) => r.isActive && !r.isDismissed);
  const useRealRecurring = isLive || realRecurring.length > 0;
  const recurring = useRealRecurring ? realRecurring : sample.recurring;

  // 12 full months back covers the longest chart (the "year" view).
  const transactions = isLive
    ? await getTransactionsSince(userId, addMonths(startOfMonth(today), -12))
    : sample.transactions;
  const accounts = isLive ? realAccounts : sample.accounts;
  // Real loan details (payments, rates) arrive with Liabilities in Phase 7;
  // don't mix sample loans with real balances.
  const loans = isLive ? [] : sample.loans;

  // "Account ··1234" labels for the recent-transactions list.
  const accountLabels: Record<string, string> = {};
  if (isLive) {
    for (const t of transactions as Awaited<ReturnType<typeof getTransactionsSince>>) {
      accountLabels[t.accountId] ??= `${t.accountName}${t.accountMask ? ` ···· ${t.accountMask}` : ""}`;
    }
  } else {
    for (const a of sample.accounts) accountLabels[a.id] = `${a.name}${a.mask ? ` ···· ${a.mask}` : ""}`;
  }

  return {
    isLive,
    hasTransactions: transactions.length > 0,
    today,
    period,
    range,
    accounts,
    accountLabels,
    balances: summarizeBalances(accounts),
    cashFlow: summarizeCashFlow(transactions, range),
    cashFlowSeries: cashFlowSeries(transactions, period, today),
    categories: spendingByCategory(transactions, range),
    largestExpenses: largestExpenses(transactions, range, 5),
    recentTransactions: transactions.slice(0, 8),
    upcoming: upcomingPayments(recurring, today),
    recurringTotals: summarizeRecurring(recurring),
    loans,
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
