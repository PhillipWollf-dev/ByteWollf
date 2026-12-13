/**
 * Report calculations (Phase 8). Pure functions: data in, numbers out.
 * No database and no React, so they can be unit-tested (scripts/test-reports.ts)
 * and run on sample data and real data alike.
 *
 * Everything is grouped by calendar month. Money is summed in integer cents.
 */
import { addDays, addMonths, endOfMonth, startOfMonth, startOfYear } from "@/lib/dates";
import { monthlyEquivalent, summarizeCashFlow, summarizeRecurring, sumMoney } from "@/lib/finance/calculations";
import { categoryLabel } from "@/lib/finance/categories";
import type { Account, DateRange, RecurringItem, Transaction } from "@/lib/finance/types";

const toCents = (n: number) => Math.round(n * 100);
const fromCents = (c: number) => c / 100;
const minDate = (a: string, b: string) => (a < b ? a : b);

// ── Reporting periods ──────────────────────────────────────────────────

export const REPORT_PRESETS = {
  "3m": "Last 3 months",
  "6m": "Last 6 months",
  "12m": "Last 12 months",
  ytd: "Year to date",
  "last-year": "Last year",
  "24m": "Last 24 months",
} as const;
export type ReportPreset = keyof typeof REPORT_PRESETS;
export const DEFAULT_PRESET: ReportPreset = "12m";

/** The longest custom range we accept. Plaid keeps up to 24 months of history. */
export const MAX_REPORT_MONTHS = 36;

export interface ReportRange {
  /** A preset key, or "custom". */
  key: ReportPreset | "custom";
  label: string;
  /** First day of the first month. */
  start: string;
  /** Last day of the last month, or today if the last month isn't over. */
  end: string;
  /** First day of every month in the range, oldest first. */
  months: string[];
  /** The same number of months right before the range, for "vs previous". */
  previous: DateRange;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Turns URL input into a range. Anything invalid falls back to the default
 * preset, so a hand-edited URL can never break the page.
 *
 *   { range: "6m" }                        → the current month and the 5 before it
 *   { from: "2026-01", to: "2026-06" }     → a custom range of whole months
 */
export function resolveReportRange(
  input: { range?: string; from?: string; to?: string },
  today: string,
): ReportRange {
  const thisMonth = startOfMonth(today);

  if (input.from && input.to && MONTH_RE.test(input.from) && MONTH_RE.test(input.to)) {
    let first = `${input.from}-01`;
    let last = `${input.to}-01`;
    if (first > last) [first, last] = [last, first];
    if (last > thisMonth) last = thisMonth;
    if (first > last) first = last;
    const earliest = addMonths(last, -(MAX_REPORT_MONTHS - 1));
    if (first < earliest) first = earliest;
    return build("custom", "", first, last, today);
  }

  const preset: ReportPreset = input.range && input.range in REPORT_PRESETS ? (input.range as ReportPreset) : DEFAULT_PRESET;
  switch (preset) {
    case "3m":
      return build(preset, REPORT_PRESETS[preset], addMonths(thisMonth, -2), thisMonth, today);
    case "6m":
      return build(preset, REPORT_PRESETS[preset], addMonths(thisMonth, -5), thisMonth, today);
    case "24m":
      return build(preset, REPORT_PRESETS[preset], addMonths(thisMonth, -23), thisMonth, today);
    case "ytd":
      return build(preset, REPORT_PRESETS[preset], startOfYear(today), thisMonth, today);
    case "last-year": {
      const lastYear = addMonths(startOfYear(today), -12);
      return build(preset, REPORT_PRESETS[preset], lastYear, addMonths(lastYear, 11), today);
    }
    default:
      return build(preset, REPORT_PRESETS[preset], addMonths(thisMonth, -11), thisMonth, today);
  }
}

function build(key: ReportRange["key"], label: string, first: string, last: string, today: string): ReportRange {
  const months: string[] = [];
  for (let m = first; m <= last; m = addMonths(m, 1)) months.push(m);
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const name = (iso: string) => fmt.format(new Date(`${iso}T00:00:00Z`));
  const end = minDate(endOfMonth(last), today);
  return {
    key,
    label: label || (first === last ? name(first) : `${name(first)} – ${name(last)}`),
    start: first,
    end,
    months,
    previous: {
      start: addMonths(first, -months.length),
      // When the range ends today (mid-month), compare with the same days
      // back then: Oct 1–Dec 13 vs Jul 1–Sep 13, not vs three full months.
      end: end < endOfMonth(last) ? addMonths(end, -months.length) : addDays(first, -1),
    },
  };
}

// ── Monthly cash flow ──────────────────────────────────────────────────

/**
 *  - full:    a finished month inside your transaction history
 *  - partial: the current month, or the month your history starts in
 *  - none:    before your transaction history begins
 */
export type MonthCoverage = "full" | "partial" | "none";

export interface MonthRow {
  month: string; // YYYY-MM-01
  income: number;
  spending: number; // positive
  net: number; // income - spending: what you saved (or overspent)
  savingsRate: number | null;
  coverage: MonthCoverage;
}

/**
 * Income, spending and savings for every month in the range. Transfers
 * between your own accounts don't count (see summarizeCashFlow).
 *
 * `historyStart` is the date of your oldest transaction. Months before it
 * show as "none" so an empty month isn't mistaken for a month with no spending.
 */
export function monthlyCashFlow(
  transactions: Transaction[],
  range: Pick<ReportRange, "months" | "end">,
  historyStart: string | null,
): MonthRow[] {
  return range.months.map((month) => {
    const end = endOfMonth(month);
    const { income, spending, net, savingsRate } = summarizeCashFlow(transactions, { start: month, end: minDate(end, range.end) });
    const coverage: MonthCoverage =
      historyStart === null || historyStart > end
        ? "none"
        : end > range.end || historyStart > month
          ? "partial"
          : "full";
    return { month, income, spending, net, savingsRate, coverage };
  });
}

export interface PeriodSummary {
  income: number;
  spending: number;
  net: number;
  savingsRate: number | null;
  /** Monthly averages over finished months (or all months with data if none are finished). */
  averageIncome: number;
  averageSpending: number;
  averageNet: number;
  /** How many months the averages are based on. */
  averageMonths: number;
}

export function summarizePeriod(rows: MonthRow[]): PeriodSummary {
  const withData = rows.filter((r) => r.coverage !== "none");
  const full = withData.filter((r) => r.coverage === "full");
  const basis = full.length > 0 ? full : withData;

  const income = sumMoney(withData.map((r) => r.income));
  const spending = sumMoney(withData.map((r) => r.spending));
  const net = sumMoney([income, -spending]);
  const avg = (values: number[]) => (basis.length === 0 ? 0 : fromCents(Math.round(toCents(sumMoney(values)) / basis.length)));

  return {
    income,
    spending,
    net,
    savingsRate: income > 0 ? net / income : null,
    averageIncome: avg(basis.map((r) => r.income)),
    averageSpending: avg(basis.map((r) => r.spending)),
    averageNet: avg(basis.map((r) => r.net)),
    averageMonths: basis.length,
  };
}

/** Relative change from `before` to `now`; null when there's nothing to compare against. */
export function percentChange(now: number, before: number): number | null {
  if (before === 0) return null;
  return (now - before) / Math.abs(before);
}

// ── Spending by category ───────────────────────────────────────────────

export interface CategoryRow {
  category: string;
  label: string;
  amount: number;
  share: number; // 0–1 of all spending in the range
  averagePerMonth: number;
  previous: number; // the same category in the previous period
  change: number | null;
}

const inRange = (date: string, range: DateRange) => date >= range.start && date <= range.end;

function spendingTotals(transactions: Transaction[], range: DateRange): Map<string, number> {
  const totals = new Map<string, number>(); // cents
  for (const t of transactions) {
    if (t.flow !== "EXPENSE" || !inRange(t.date, range)) continue;
    totals.set(t.category, (totals.get(t.category) ?? 0) - toCents(t.amount));
  }
  return totals;
}

/** Every category with spending in the range, largest first. */
export function categoryReport(transactions: Transaction[], range: ReportRange, averageMonths: number): CategoryRow[] {
  const now = spendingTotals(transactions, range);
  const before = spendingTotals(transactions, range.previous);
  const grand = [...now.values()].filter((c) => c > 0).reduce((a, c) => a + c, 0);
  if (grand === 0) return [];

  return [...now.entries()]
    .filter(([, cents]) => cents > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([category, cents]) => {
      const previous = Math.max(0, fromCents(before.get(category) ?? 0));
      const amount = fromCents(cents);
      return {
        category,
        label: categoryLabel(category),
        amount,
        share: cents / grand,
        averagePerMonth: averageMonths > 0 ? fromCents(Math.round(cents / averageMonths)) : amount,
        previous,
        change: percentChange(amount, previous),
      };
    });
}

/** The key used for "every other category" in the trend chart. */
export const REST_KEY = "__rest";

export interface CategoryTrend {
  /** The biggest categories, each drawn as its own series. */
  series: { key: string; label: string }[];
  /** One row per month: { month, [categoryKey]: amount, __rest: amount, total }. */
  rows: ({ month: string; total: number; coverage: MonthCoverage } & Record<string, number | string>)[];
  /** Per-month spending for every category, for the single-category view. */
  all: { key: string; label: string }[];
}

/**
 * Monthly spending split into the `top` biggest categories plus "everything
 * else" — more than about six colors stop being readable in a stacked chart.
 */
export function categoryTrend(
  transactions: Transaction[],
  cashFlow: MonthRow[],
  categories: CategoryRow[],
  top = 5,
): CategoryTrend {
  const topKeys = categories.slice(0, top).map((c) => c.category);
  const hasRest = categories.length > top;

  const rows = cashFlow.map((m) => {
    const totals = spendingTotals(transactions, { start: m.month, end: endOfMonth(m.month) });
    const row: Record<string, number | string> = { month: m.month, coverage: m.coverage };
    let restCents = 0;
    let totalCents = 0;
    for (const c of categories) {
      const cents = Math.max(0, totals.get(c.category) ?? 0);
      row[c.category] = fromCents(cents);
      totalCents += cents;
      if (!topKeys.includes(c.category)) restCents += cents;
    }
    if (hasRest) row[REST_KEY] = fromCents(restCents);
    row.total = fromCents(totalCents);
    return row as CategoryTrend["rows"][number];
  });

  return {
    series: [
      ...topKeys.map((key) => ({ key, label: categoryLabel(key) })),
      ...(hasRest ? [{ key: REST_KEY, label: "Everything else" }] : []),
    ],
    rows,
    all: categories.map((c) => ({ key: c.category, label: c.label })),
  };
}

// ── Balances & net worth over time ─────────────────────────────────────

export interface Snapshot {
  accountId: string;
  date: string;
  balance: number;
}

export interface BalancePoint {
  date: string;
  assets: number;
  liabilities: number;
  netWorth: number;
  /** Each account's balance on this date, keyed by account id. */
  accounts: Record<string, number>;
}

export type Granularity = "week" | "month";

/**
 * The dates to plot: the day before the range starts (the opening
 * balance), then every week (short ranges) or month end (long ranges),
 * then the last day of the range.
 */
export function balanceDates(range: ReportRange): { granularity: Granularity; dates: string[] } {
  const opening = addDays(range.start, -1);
  const granularity: Granularity = range.months.length <= 6 ? "week" : "month";
  const dates = new Set<string>([opening, range.end]);
  if (granularity === "week") {
    for (let d = addDays(range.end, -7); d > opening; d = addDays(d, -7)) dates.add(d);
  } else {
    for (const m of range.months) {
      const end = endOfMonth(m);
      if (end < range.end) dates.add(end);
    }
  }
  return { granularity, dates: [...dates].sort() };
}

const isLiability = (type: Account["type"]) => type === "CREDIT" || type === "LOAN";
const countsAsAsset = (type: Account["type"]) => type === "DEPOSITORY" || type === "INVESTMENT";

/**
 * Rebuilds each account's balance on past dates.
 *
 * Banks only tell us today's balance. ByteWollf saves a snapshot each
 * time it syncs, and fills in the time before that from transactions:
 * the balance a month ago is today's balance minus everything that
 * happened since. For each date we start from the closest known balance
 * (a snapshot or today's) and add or subtract the transactions between.
 *
 * Sign rules (see types.ts): transaction amounts are + for money in.
 * For cards and loans the balance is what you owe, so a −$50 purchase
 * raises it by $50.
 *
 * `extraLiabilities` is debt with no history (debts added by hand); it's
 * counted at today's amount on every date, as the dashboard does.
 */
export function balanceHistory(input: {
  accounts: Account[];
  transactions: Transaction[];
  snapshots: Snapshot[];
  dates: string[];
  today: string;
  extraLiabilities?: number;
}): BalancePoint[] {
  const { accounts, transactions, snapshots, dates, today, extraLiabilities = 0 } = input;

  const perAccount = accounts.map((account) => {
    const sign = isLiability(account.type) ? -1 : 1;
    // Effect of each posted transaction on the balance, oldest first.
    const moves = transactions
      .filter((t) => t.accountId === account.id && !t.isPending && t.date <= today)
      .map((t) => ({ date: t.date, cents: sign * toCents(t.amount) }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Known balances: saved snapshots plus today's balance (which wins over a snapshot from today).
    const anchors = new Map<string, number>();
    for (const s of snapshots) if (s.accountId === account.id && s.date < today) anchors.set(s.date, toCents(s.balance));
    anchors.set(today, toCents(account.currentBalance));
    const known = [...anchors.entries()].sort((a, b) => a[0].localeCompare(b[0]));

    const movedBetween = (after: string, upTo: string) =>
      moves.reduce((acc, m) => (m.date > after && m.date <= upTo ? acc + m.cents : acc), 0);

    const balanceOn = (date: string): number => {
      if (date >= today) return toCents(account.currentBalance);
      const before = known.filter(([d]) => d <= date).at(-1);
      if (before) return before[1] + movedBetween(before[0], date);
      const [firstDate, firstCents] = known[0]!;
      return firstCents - movedBetween(date, firstDate);
    };

    return { account, balances: dates.map(balanceOn) };
  });

  return dates.map((date, i) => {
    let assets = 0;
    let liabilities = toCents(extraLiabilities);
    const byAccount: Record<string, number> = {};
    for (const { account, balances } of perAccount) {
      const cents = balances[i]!;
      byAccount[account.id] = fromCents(cents);
      if (countsAsAsset(account.type)) assets += cents;
      else if (isLiability(account.type)) liabilities += cents;
    }
    return {
      date,
      assets: fromCents(assets),
      liabilities: fromCents(liabilities),
      netWorth: fromCents(assets - liabilities),
      accounts: byAccount,
    };
  });
}

export interface AccountChange {
  id: string;
  name: string;
  institutionName: string;
  mask: string | null;
  type: Account["type"];
  start: number;
  end: number;
  change: number;
  /** True when the change is good news: cash went up, or debt went down. */
  isImprovement: boolean;
}

export function accountChanges(accounts: Account[], history: BalancePoint[]): AccountChange[] {
  const first = history[0];
  const last = history.at(-1);
  if (!first || !last) return [];
  return accounts.map((a) => {
    const start = first.accounts[a.id] ?? 0;
    const end = last.accounts[a.id] ?? 0;
    const change = sumMoney([end, -start]);
    return {
      id: a.id,
      name: a.name,
      institutionName: a.institutionName,
      mask: a.mask,
      type: a.type,
      start,
      end,
      change,
      isImprovement: isLiability(a.type) ? change < 0 : change > 0,
    };
  });
}

// ── Recurring expenses ─────────────────────────────────────────────────

export interface RecurringReport {
  monthlyExpenses: number;
  annualExpenses: number;
  monthlyIncome: number;
  /** Recurring bills as a share of average monthly income / spending. */
  shareOfIncome: number | null;
  shareOfSpending: number | null;
  byCategory: { category: string; label: string; monthly: number; share: number }[];
  biggest: { id: string; name: string; frequency: RecurringItem["frequency"]; monthly: number }[];
  count: number;
}

export function recurringReport(items: RecurringItem[], summary: PeriodSummary): RecurringReport {
  const active = items.filter((i) => i.isActive);
  const expenses = active.filter((i) => !i.isIncome);
  const totals = summarizeRecurring(active);

  const byCategory = new Map<string, number>();
  for (const item of expenses) {
    byCategory.set(item.category, (byCategory.get(item.category) ?? 0) + toCents(monthlyEquivalent(item)));
  }
  const totalCents = toCents(totals.monthlyExpenses);

  return {
    monthlyExpenses: totals.monthlyExpenses,
    annualExpenses: totals.annualExpenses,
    monthlyIncome: totals.monthlyIncome,
    shareOfIncome: summary.averageIncome > 0 ? totals.monthlyExpenses / summary.averageIncome : null,
    shareOfSpending: summary.averageSpending > 0 ? totals.monthlyExpenses / summary.averageSpending : null,
    byCategory: [...byCategory.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([category, cents]) => ({
        category,
        label: categoryLabel(category),
        monthly: fromCents(cents),
        share: totalCents > 0 ? cents / totalCents : 0,
      })),
    biggest: expenses
      .map((i) => ({ id: i.id, name: i.name, frequency: i.frequency, monthly: monthlyEquivalent(i) }))
      .sort((a, b) => b.monthly - a.monthly)
      .slice(0, 5),
    count: expenses.length,
  };
}
