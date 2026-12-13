import "server-only";
import { todayISO } from "@/lib/dates";
import { getUserAccounts } from "@/lib/finance/accounts";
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
 * Balances: the user's real accounts (Phase 4) once a bank is connected,
 * otherwise sample accounts so a new user sees a working dashboard.
 * Activity (transactions, cash flow, recurring): still sample data until
 * Phase 5 imports real transactions.
 */
export async function getDashboardData(userId: string, period: Period) {
  const today = todayISO();
  const sample = getSampleDataset(today);
  const { transactions, recurring } = sample;
  const range = periodRange(period, today);

  const realAccounts = await getUserAccounts(userId);
  const balancesLive = realAccounts.length > 0;
  const accounts = balancesLive ? realAccounts : sample.accounts;
  // Real loan details (payments, rates) arrive with Liabilities in Phase 7;
  // don't mix sample loans with real balances.
  const loans = balancesLive ? [] : sample.loans;

  return {
    balancesLive,
    isSampleActivity: true,
    today,
    period,
    range,
    accounts,
    /** The accounts the (sample) transactions belong to, for name lookups. */
    activityAccounts: sample.accounts,
    balances: summarizeBalances(accounts),
    cashFlow: summarizeCashFlow(transactions, range),
    cashFlowSeries: cashFlowSeries(transactions, period, today),
    categories: spendingByCategory(transactions, range),
    largestExpenses: largestExpenses(transactions, range, 5),
    recentTransactions: transactions.slice(0, 8),
    upcoming: upcomingPayments(recurring, today, 30),
    recurringTotals: summarizeRecurring(recurring),
    loans,
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
