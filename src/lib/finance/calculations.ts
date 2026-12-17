/**
 * Pure financial calculations. No database, no React — just data in,
 * numbers out. That makes them easy to unit-test and lets the same code
 * run on sample data now and on real Plaid data later.
 *
 * Money is summed in integer cents to avoid floating-point drift
 * (0.1 + 0.2 !== 0.3 in JavaScript).
 */
import {
  addMonths,
  addDays,
  daysBetween,
  endOfMonth,
  startOfMonth,
  startOfQuarter,
  startOfYear,
} from "@/lib/dates";
import { categoryLabel } from "@/lib/finance/categories";
import type {
  Account,
  DateRange,
  Period,
  RecurringFrequency,
  RecurringItem,
  Transaction,
} from "@/lib/finance/types";

const toCents = (n: number) => Math.round(n * 100);
const fromCents = (c: number) => c / 100;

export function sumMoney(values: number[]): number {
  return fromCents(values.reduce((acc, v) => acc + toCents(v), 0));
}

const inRange = (date: string, range: DateRange) => date >= range.start && date <= range.end;

// ── Periods ────────────────────────────────────────────────────────────

export const PERIOD_LABELS: Record<Period, string> = {
  month: "This month",
  quarter: "This quarter",
  year: "This year",
};

/** Calendar period-to-date, e.g. Dec 1 → today for "month". */
export function periodRange(period: Period, today: string): DateRange {
  const start =
    period === "month" ? startOfMonth(today) : period === "quarter" ? startOfQuarter(today) : startOfYear(today);
  return { start, end: today };
}

// ── Accounts ───────────────────────────────────────────────────────────

export interface BalanceSummary {
  cash: number; // checking + savings
  investments: number;
  creditCardDebt: number;
  loanDebt: number;
  assets: number;
  liabilities: number;
  netWorth: number;
}

export function summarizeBalances(accounts: Account[]): BalanceSummary {
  const total = (type: Account["type"]) =>
    sumMoney(accounts.filter((a) => a.type === type).map((a) => a.currentBalance));

  const cash = total("DEPOSITORY");
  const investments = total("INVESTMENT");
  const creditCardDebt = total("CREDIT");
  const loanDebt = total("LOAN");
  const assets = sumMoney([cash, investments]);
  const liabilities = sumMoney([creditCardDebt, loanDebt]);

  return { cash, investments, creditCardDebt, loanDebt, assets, liabilities, netWorth: sumMoney([assets, -liabilities]) };
}

/**
 * Debts the user added by hand have no bank account, so the account-based
 * totals don't include them. Adds them to debt and takes them off net worth.
 * Use it wherever net worth is shown, so every page agrees.
 */
export function addManualDebts(
  balances: BalanceSummary,
  debts: { source: "PLAID" | "MANUAL"; balance: number; isRevolving: boolean }[],
): BalanceSummary {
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

// ── Cash flow ──────────────────────────────────────────────────────────

export interface CashFlowSummary {
  income: number;
  spending: number; // positive number
  net: number; // income - spending ("left over")
  savingsRate: number | null; // net / income
}

/**
 * Income and spending for a date range. TRANSFER transactions (moving
 * money between your own accounts, paying a credit card) are excluded —
 * otherwise a $1,000 card payment would count as $1,000 of spending on
 * top of the purchases already made with the card.
 */
export function summarizeCashFlow(transactions: Transaction[], range: DateRange): CashFlowSummary {
  const relevant = transactions.filter((t) => inRange(t.date, range));
  const income = sumMoney(relevant.filter((t) => t.flow === "INCOME").map((t) => t.amount));
  // Expenses are negative; refunds on expense categories are positive and reduce spending.
  const spending = -sumMoney(relevant.filter((t) => t.flow === "EXPENSE").map((t) => t.amount));
  const net = sumMoney([income, -spending]);
  return { income, spending, net, savingsRate: income > 0 ? net / income : null };
}

export interface CashFlowBucket {
  key: string;
  label: string;
  income: number;
  spending: number;
  isPartial: boolean; // the current, unfinished month/quarter
}

/**
 * Buckets for the income-vs-spending chart:
 *  - month   → last 6 months
 *  - quarter → last 4 quarters
 *  - year    → last 12 months
 */
export function cashFlowSeries(transactions: Transaction[], period: Period, today: string): CashFlowBucket[] {
  const fmtMonth = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
  const buckets: { key: string; label: string; range: DateRange }[] = [];

  if (period === "quarter") {
    const thisQuarter = startOfQuarter(today);
    for (let i = 3; i >= 0; i--) {
      const start = addMonths(thisQuarter, -3 * i);
      const end = addDays(addMonths(start, 3), -1);
      const q = Math.floor(Number(start.slice(5, 7)) / 3) + 1;
      buckets.push({ key: start, label: `Q${q} ’${start.slice(2, 4)}`, range: { start, end } });
    }
  } else {
    const count = period === "month" ? 6 : 12;
    const thisMonth = startOfMonth(today);
    for (let i = count - 1; i >= 0; i--) {
      const start = addMonths(thisMonth, -i);
      buckets.push({
        key: start,
        label: fmtMonth.format(new Date(`${start}T00:00:00Z`)),
        range: { start, end: endOfMonth(start) },
      });
    }
  }

  return buckets.map(({ key, label, range }) => {
    const { income, spending } = summarizeCashFlow(transactions, range);
    return { key, label, income, spending, isPartial: range.end > today };
  });
}

export interface CategoryTotal {
  category: string;
  label: string;
  amount: number;
  share: number; // 0–1 of total spending
}

/** Spending per category, largest first; the tail is folded into "Other". */
export function spendingByCategory(transactions: Transaction[], range: DateRange, maxCategories = 6): CategoryTotal[] {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    if (t.flow !== "EXPENSE" || !inRange(t.date, range)) continue;
    totals.set(t.category, (totals.get(t.category) ?? 0) - toCents(t.amount));
  }

  const sorted = [...totals.entries()].filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
  const grand = sorted.reduce((acc, [, c]) => acc + c, 0);
  if (grand === 0) return [];

  const top = sorted.slice(0, maxCategories);
  const rest = sorted.slice(maxCategories).reduce((acc, [, c]) => acc + c, 0);
  if (rest > 0) top.push(["OTHER", rest]);

  return top.map(([category, cents]) => ({
    category,
    label: categoryLabel(category),
    amount: fromCents(cents),
    share: cents / grand,
  }));
}

export function largestExpenses(transactions: Transaction[], range: DateRange, limit = 5): Transaction[] {
  return transactions
    .filter((t) => t.flow === "EXPENSE" && inRange(t.date, range))
    .sort((a, b) => a.amount - b.amount)
    .slice(0, limit);
}

// ── Recurring ──────────────────────────────────────────────────────────

/** How many times per month a frequency occurs, on average. */
const MONTHLY_MULTIPLIER: Record<RecurringFrequency, number> = {
  WEEKLY: 52 / 12,
  BIWEEKLY: 26 / 12,
  SEMI_MONTHLY: 2,
  MONTHLY: 1,
  QUARTERLY: 1 / 3,
  ANNUALLY: 1 / 12,
  UNKNOWN: 0,
};

export function monthlyEquivalent(item: Pick<RecurringItem, "averageAmount" | "frequency">) {
  return fromCents(Math.round(toCents(item.averageAmount) * MONTHLY_MULTIPLIER[item.frequency]));
}

export interface RecurringTotals {
  monthlyExpenses: number;
  annualExpenses: number;
  monthlyIncome: number;
  monthlyCashFlow: number;
}

export function summarizeRecurring(items: RecurringItem[]): RecurringTotals {
  const active = items.filter((i) => i.isActive);
  const monthlyExpenses = sumMoney(active.filter((i) => !i.isIncome).map(monthlyEquivalent));
  const monthlyIncome = sumMoney(active.filter((i) => i.isIncome).map(monthlyEquivalent));
  return {
    monthlyExpenses,
    annualExpenses: fromCents(toCents(monthlyExpenses) * 12),
    monthlyIncome,
    monthlyCashFlow: sumMoney([monthlyIncome, -monthlyExpenses]),
  };
}

export interface UpcomingPayment extends RecurringItem {
  nextDate: string;
  daysUntil: number;
}

/**
 * Bills due from today up to the same day next month. A fixed "30 days"
 * would miss a monthly bill due on the 31st day, so every monthly bill
 * shows up exactly once.
 */
export function upcomingPayments(items: RecurringItem[], today: string, until = addMonths(today, 1)): UpcomingPayment[] {
  return items
    .filter((i): i is RecurringItem & { nextDate: string } => i.isActive && !i.isIncome && i.nextDate !== null)
    .filter((i) => i.nextDate >= today && i.nextDate <= until)
    .map((i) => ({ ...i, daysUntil: daysBetween(today, i.nextDate) }))
    .sort((a, b) => a.daysUntil - b.daysUntil || b.averageAmount - a.averageAmount);
}
