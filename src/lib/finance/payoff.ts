/**
 * Debt payoff math. Pure functions (no database), tested in
 * scripts/test-payoff.ts.
 *
 * Everything works month by month, the way lenders do:
 *   1. interest is added:  balance × (APR / 12)
 *   2. the payment is subtracted
 * This is an estimate: real lenders count days and minimum payments on
 * cards shrink as the balance does. It's close enough to plan with.
 */

export interface PayoffDebt {
  id: string;
  name: string;
  /** Amount owed, positive. */
  balance: number;
  /** APR in percent, e.g. 6.49. */
  rate: number;
  /** Regular (minimum) monthly payment. */
  payment: number;
}

export type Strategy = "avalanche" | "snowball";

export interface PayoffPlan {
  /** Months until everything is paid off; null if it never is (within 50 years). */
  months: number | null;
  totalInterest: number;
  /** Month each debt is paid off (1 = next month), in payoff order. */
  payoffOrder: { id: string; name: string; month: number }[];
  /** Debts whose payment doesn't even cover the interest (with no help from others). */
  notCoveringInterest: string[];
}

const MAX_MONTHS = 600; // 50 years
const round2 = (n: number) => Math.round(n * 100) / 100;
const monthlyInterest = (balance: number, rate: number) => (balance * rate) / 1200;

/**
 * Payoff for several debts paid together.
 *
 * Each month every debt gets its minimum payment. Whatever is left of the
 * budget (the extra amount, plus the payments of debts already paid off,
 * the "rollover") goes to one target debt:
 *   - avalanche: highest interest rate first (saves the most money)
 *   - snowball:  smallest balance first (quick wins, more motivating)
 *
 * With `rollover: false` and no extra this is the "minimum payments only"
 * baseline: each debt is paid on its own schedule.
 */
export function planPayoff(
  debts: PayoffDebt[],
  options: { extra?: number; strategy?: Strategy; rollover?: boolean } = {},
): PayoffPlan {
  const { extra = 0, strategy = "avalanche", rollover = true } = options;
  const state = debts
    .filter((d) => d.balance > 0.005)
    .map((d) => ({ ...d, remaining: d.balance, paidMonth: null as number | null }));

  const notCoveringInterest = state
    .filter((d) => d.payment <= monthlyInterest(d.balance, d.rate) + 0.005)
    .map((d) => d.id);

  const totalMinimums = state.reduce((s, d) => s + d.payment, 0);
  let totalInterest = 0;
  let month = 0;

  while (state.some((d) => d.paidMonth === null) && month < MAX_MONTHS) {
    month++;
    const active = state.filter((d) => d.paidMonth === null);

    for (const d of active) {
      const interest = monthlyInterest(d.remaining, d.rate);
      d.remaining += interest;
      totalInterest += interest;
    }

    // Budget for this month.
    let budget = (rollover ? totalMinimums : active.reduce((s, d) => s + d.payment, 0)) + extra;

    // 1. Minimum payment on every debt.
    for (const d of active) {
      const pay = Math.min(d.payment, d.remaining, budget);
      d.remaining -= pay;
      budget -= pay;
    }

    // 2. Everything left goes to the target, then the next one…
    const targets = [...active].sort((a, b) =>
      strategy === "avalanche" ? b.rate - a.rate || a.remaining - b.remaining : a.remaining - b.remaining || b.rate - a.rate,
    );
    for (const d of targets) {
      if (budget <= 0) break;
      const pay = Math.min(budget, d.remaining);
      d.remaining -= pay;
      budget -= pay;
    }

    for (const d of active) if (d.remaining <= 0.005) d.paidMonth = month;
  }

  const done = state.every((d) => d.paidMonth !== null);
  return {
    months: done ? month : null,
    totalInterest: round2(totalInterest),
    payoffOrder: state
      .filter((d) => d.paidMonth !== null)
      .sort((a, b) => a.paidMonth! - b.paidMonth!)
      .map((d) => ({ id: d.id, name: d.name, month: d.paidMonth! })),
    notCoveringInterest,
  };
}

/** One debt on its own: months to pay off and interest paid (null months = never). */
export function payoffEstimate(debt: Omit<PayoffDebt, "id" | "name">, extra = 0) {
  const plan = planPayoff([{ ...debt, id: "x", name: "x" }], { extra, rollover: false });
  return { months: plan.months, totalInterest: plan.totalInterest };
}

/**
 * A typical credit card minimum payment when the bank doesn't report one:
 * interest + 1% of the balance, at least $25 (or the whole balance if smaller).
 */
export function estimateCardMinimum(balance: number, rate: number): number {
  if (balance <= 0) return 0;
  return round2(Math.min(balance, Math.max(25, monthlyInterest(balance, rate) + balance * 0.01)));
}
