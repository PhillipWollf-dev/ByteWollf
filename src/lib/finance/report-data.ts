import "server-only";
import { prisma } from "@/lib/db";
import { addMonths, parseISODate, todayISO, toISODate } from "@/lib/dates";
import { getUserAccounts } from "@/lib/finance/accounts";
import { sumMoney } from "@/lib/finance/calculations";
import { getDebts } from "@/lib/finance/debts";
import { getRecurringItems } from "@/lib/finance/recurring";
import {
  accountChanges,
  balanceDates,
  balanceHistory,
  categoryReport,
  categoryTrend,
  monthlyCashFlow,
  recurringReport,
  resolveReportRange,
  summarizePeriod,
  type ReportRange,
  type Snapshot,
} from "@/lib/finance/reports";
import { getSampleDataset } from "@/lib/finance/sample-data";
import { getTransactionsSince } from "@/lib/finance/transactions";
import type { Account, RecurringItem, Transaction } from "@/lib/finance/types";

/**
 * Everything the Reports page shows, computed on the server for one user.
 *
 * Like the dashboard, a user without a connected bank sees sample data.
 * All queries are scoped by userId, and only accounts the user hasn't
 * hidden or closed are included (the same rule as the dashboard totals).
 */
export async function getReportData(userId: string, input: { range?: string; from?: string; to?: string }) {
  const today = todayISO();
  const range = resolveReportRange(input, today);
  // The previous period is the earliest date we need: it feeds the
  // "vs previous" comparisons, and balance history walks back from today.
  const since = range.previous.start;

  const accountsReal = await getUserAccounts(userId);
  const isLive = accountsReal.length > 0;

  let accounts: Account[];
  let transactions: Transaction[];
  let recurring: RecurringItem[];
  let snapshots: Snapshot[] = [];
  let historyStart: string | null;
  let manualDebt = 0;

  if (isLive) {
    const [txns, recurringRows, debts, snapshotRows, oldest] = await Promise.all([
      getTransactionsSince(userId, since),
      getRecurringItems(userId, today),
      getDebts(userId, today),
      prisma.balanceSnapshot.findMany({
        where: { userId, accountId: { in: accountsReal.map((a) => a.id) }, date: { gte: parseISODate(since) } },
        select: { accountId: true, date: true, currentBalance: true },
      }),
      prisma.transaction.findFirst({
        where: { userId, account: { isHidden: false } },
        orderBy: { date: "asc" },
        select: { date: true },
      }),
    ]);
    accounts = accountsReal;
    transactions = txns;
    recurring = recurringRows.filter((r) => r.isActive && !r.isDismissed);
    snapshots = snapshotRows.map((s) => ({ accountId: s.accountId, date: toISODate(s.date), balance: Number(s.currentBalance) }));
    historyStart = oldest ? toISODate(oldest.date) : null;
    manualDebt = sumMoney(debts.filter((d) => d.source === "MANUAL" && d.balance > 0).map((d) => d.balance));
  } else {
    const sample = getSampleDataset(today);
    accounts = sample.accounts;
    transactions = sample.transactions;
    recurring = sample.recurring;
    historyStart = sample.transactions.at(-1)?.date ?? null; // sorted newest first
  }

  const cashFlow = monthlyCashFlow(transactions, range, historyStart);
  const summary = summarizePeriod(cashFlow);
  const previousSummary = summarizePeriod(
    monthlyCashFlow(transactions, previousMonths(range), historyStart),
  );
  const categories = categoryReport(transactions, range, summary.averageMonths);

  const { granularity, dates } = balanceDates(range);
  const history = balanceHistory({ accounts, transactions, snapshots, dates, today, extraLiabilities: manualDebt });

  return {
    isLive,
    today,
    range,
    historyStart,
    hasHistory: historyStart !== null,
    cashFlow,
    summary,
    // Only compare when the previous period is inside your history.
    previousSummary: historyStart !== null && historyStart <= range.previous.start ? previousSummary : null,
    categories,
    trend: categoryTrend(transactions, cashFlow, categories),
    granularity,
    history,
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, mask: a.mask, type: a.type, institutionName: a.institutionName })),
    accountChanges: accountChanges(accounts, history),
    manualDebt,
    recurring: recurringReport(recurring, summary),
  };
}

/** The previous period as months, so it can reuse monthlyCashFlow. */
function previousMonths(range: ReportRange) {
  return { months: range.months.map((_, i) => addMonths(range.previous.start, i)), end: range.previous.end };
}

export type ReportData = Awaited<ReturnType<typeof getReportData>>;
