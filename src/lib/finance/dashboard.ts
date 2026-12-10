import "server-only";
import { todayISO } from "@/lib/dates";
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
 * TODAY: reads generated sample data.
 * PHASE 4/5: this function will query Prisma, always filtered by
 * `userId`, convert Decimals/Dates to the plain types in `types.ts`, and
 * return exactly the same shape — so no dashboard component has to change.
 */
export async function getDashboardData(userId: string, period: Period) {
  void userId; // will scope every query once real data exists
  const today = todayISO();
  const { accounts, transactions, recurring, loans } = getSampleDataset(today);
  const range = periodRange(period, today);

  return {
    isSampleData: true,
    today,
    period,
    range,
    accounts,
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
