import "server-only";
import { addMonths, startOfMonth, todayISO } from "@/lib/dates";
import { getUserAccounts } from "@/lib/finance/accounts";
import { getDebts } from "@/lib/finance/debts";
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
  sumMoney,
  type BalanceSummary,
  upcomingPayments,
} from "@/lib/finance/calculations";
import { getSampleDataset } from "@/lib/finance/sample-data";
import type { Loan, Period } from "@/lib/finance/types";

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

  const [realAccounts, recurringRows, debts] = await Promise.all([
    getUserAccounts(userId),
    getRecurringItems(userId, today),
    getDebts(userId, today),
  ]);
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
  // Loans with their payments and rates (Phase 7). Credit cards are shown
  // as balances; their minimum payments live on the Loans & Debt page.
  const loans: Loan[] = isLive
    ? debts
        .filter((d) => !d.isRevolving)
        .map((d) => ({
          id: d.id,
          accountId: d.accountId,
          name: d.name,
          lender: d.lender,
          loanType: d.loanType,
          outstandingBalance: d.balance,
          monthlyPayment: d.monthlyPayment,
          interestRate: d.interestRate,
          nextPaymentDate: d.nextPaymentDate,
        }))
    : sample.loans;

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
    balances: withManualDebts(summarizeBalances(accounts), isLive ? debts : []),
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

/**
 * Debts the user added by hand have no bank account, so the account-based
 * totals don't include them. Add them to debt and take them off net worth.
 */
function withManualDebts(balances: BalanceSummary, debts: Awaited<ReturnType<typeof getDebts>>): BalanceSummary {
  const manual = debts.filter((d) => d.source === "MANUAL" && d.balance > 0);
  if (manual.length === 0) return balances;
  const cards = sumMoney(manual.filter((d) => d.isRevolving).map((d) => d.balance));
  const loans = sumMoney(manual.filter((d) => !d.isRevolving).map((d) => d.balance));
  const liabilities = sumMoney([balances.liabilities, cards, loans]);
  return {
    ...balances,
    creditCardDebt: sumMoney([balances.creditCardDebt, cards]),
    loanDebt: sumMoney([balances.loanDebt, loans]),
    liabilities,
    netWorth: sumMoney([balances.assets, -liabilities]),
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
