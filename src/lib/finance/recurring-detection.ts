/**
 * Finds recurring bills, subscriptions and paychecks in a list of
 * transactions. Pure functions only (no database), so they're easy to test:
 * see scripts/test-recurring.ts.
 *
 * The idea, in four steps:
 *   1. Group transactions by account + direction (in/out) + merchant.
 *   2. Look at the gaps between payments. If most gaps are ~7, ~14, ~15,
 *      ~30, ~91 or ~365 days, the group has a rhythm (a "cadence").
 *   3. Check the amounts are similar (a $15 subscription, not random
 *      purchases at the same store).
 *   4. Predict the next date, and call it inactive if it's overdue for too long.
 *
 * Plaid sells a similar feature (/transactions/recurring/get) as a paid
 * add-on; doing it ourselves keeps it free and works for any data source.
 */

import { addDays, addMonths, daysBetween, startOfMonth } from "@/lib/dates";
import type { RecurringFrequency, TransactionFlow } from "@/lib/finance/types";

export interface DetectionTransaction {
  accountId: string;
  name: string;
  merchantName: string | null;
  /** Positive = money in, negative = money out. */
  amount: number;
  date: string; // YYYY-MM-DD
  category: string;
  flow: TransactionFlow;
  isPending: boolean;
  logoUrl?: string | null;
}

export interface DetectedStream {
  /** Stable id: the same group gets the same key on every scan. */
  key: string;
  accountId: string;
  name: string;
  merchantName: string | null;
  category: string;
  logoUrl: string | null;
  isIncome: boolean;
  averageAmount: number; // positive magnitude
  lastAmount: number; // positive magnitude
  frequency: DetectedFrequency;
  firstDate: string;
  lastDate: string;
  /** Predicted from the last payment; can be in the past if it's late. */
  nextDate: string;
  transactionCount: number;
  isActive: boolean;
}

export type DetectedFrequency = Exclude<RecurringFrequency, "UNKNOWN">;

// ── Cadences ───────────────────────────────────────────────────────────

interface Cadence {
  frequency: DetectedFrequency;
  /** Allowed gap between payments, in days (banks shift dates for weekends). */
  minGap: number;
  maxGap: number;
  /** Payments needed before we trust the pattern. */
  minCount: number;
}

/** Checked in order; the first that fits wins (bi-weekly before semi-monthly). */
const CADENCES: Cadence[] = [
  { frequency: "WEEKLY", minGap: 6, maxGap: 8, minCount: 4 },
  { frequency: "BIWEEKLY", minGap: 13, maxGap: 15, minCount: 3 },
  { frequency: "SEMI_MONTHLY", minGap: 12, maxGap: 19, minCount: 4 },
  { frequency: "MONTHLY", minGap: 26, maxGap: 35, minCount: 3 },
  { frequency: "QUARTERLY", minGap: 84, maxGap: 98, minCount: 3 },
  { frequency: "ANNUALLY", minGap: 350, maxGap: 380, minCount: 2 },
];

/** Share of gaps (and amounts) that must fit. One odd payment is fine. */
const REQUIRED_SHARE = 0.75;
/** Amounts within ±35% of the typical amount count as "the same bill". */
const AMOUNT_TOLERANCE = 0.35;

export const PERIOD_DAYS: Record<RecurringFrequency, number> = {
  WEEKLY: 7,
  BIWEEKLY: 14,
  SEMI_MONTHLY: 15,
  MONTHLY: 30,
  QUARTERLY: 91,
  ANNUALLY: 365,
  UNKNOWN: 30,
};

// ── Dates ──────────────────────────────────────────────────────────────

/**
 * The n-th occurrence after `base`. Month-based frequencies count from the
 * base date each time, so Jan 31 → Feb 28 → Mar 31 (no drifting to the 28th).
 */
export function occurrence(base: string, frequency: RecurringFrequency, n: number): string {
  switch (frequency) {
    case "WEEKLY":
      return addDays(base, 7 * n);
    case "BIWEEKLY":
      return addDays(base, 14 * n);
    case "MONTHLY":
    case "UNKNOWN":
      return addMonths(base, n);
    case "QUARTERLY":
      return addMonths(base, 3 * n);
    case "ANNUALLY":
      return addMonths(base, 12 * n);
    case "SEMI_MONTHLY": {
      // Twice a month, ~15 days apart (e.g. the 1st and 16th, or 15th and 30th).
      let date = base;
      for (let i = 0; i < n; i++) {
        const day = Number(date.slice(8, 10));
        date =
          day <= 15
            ? addDays(date, 15)
            : addMonths(startOfMonth(date), 1).slice(0, 8) + String(day - 15).padStart(2, "0");
      }
      return date;
    }
  }
}

/** First occurrence after `base` that is on or after `onOrAfter`. */
export function nextOccurrence(base: string, frequency: RecurringFrequency, onOrAfter: string): string {
  if (base >= onOrAfter) return base;
  for (let n = 1; n < 2000; n++) {
    const date = occurrence(base, frequency, n);
    if (date >= onOrAfter) return date;
  }
  return onOrAfter; // unreachable for sane input
}

/**
 * Still going? Allows one missed cycle plus some slack: a monthly bill is
 * "stopped" once ~45 days pass without a payment, a weekly one after 14.
 */
export function isStillActive(lastDate: string, frequency: RecurringFrequency, today: string): boolean {
  const period = PERIOD_DAYS[frequency];
  return daysBetween(lastDate, today) <= period + Math.max(7, Math.ceil(period / 2));
}

// ── Grouping ───────────────────────────────────────────────────────────

const NOISE_WORDS = /\b(ppd|ach|pos|debit|credit|purchase|payment|web|online|id|inc|llc|ltd|co|corp|the)\b/g;

/**
 * A name that's the same for every payment to one merchant:
 * "NETFLIX.COM 866-579" and "Netflix" both become "netflix".
 */
export function merchantKey(t: Pick<DetectionTransaction, "name" | "merchantName">): string {
  const raw = (t.merchantName ?? t.name).toLowerCase();
  const cleaned = raw
    .replace(/[^a-z\s]/g, " ") // drop digits, dates, store numbers, punctuation
    .replace(NOISE_WORDS, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .join(" ");
  return cleaned || raw.trim();
}

/** Bank descriptions are often ALL CAPS; make them readable. */
function tidyName(name: string): string {
  const collapsed = name.replace(/\s+/g, " ").trim();
  if (collapsed !== collapsed.toUpperCase()) return collapsed;
  return collapsed.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

// ── Detection ──────────────────────────────────────────────────────────

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const share = <T>(items: T[], test: (item: T) => boolean) => items.filter(test).length / items.length;

function findCadence(dates: string[]): Cadence | null {
  const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i]!, d));
  if (gaps.length === 0) return null;
  for (const cadence of CADENCES) {
    if (dates.length < cadence.minCount) continue;
    if (share(gaps, (g) => g >= cadence.minGap && g <= cadence.maxGap) >= REQUIRED_SHARE) return cadence;
  }
  return null;
}

function amountsAreConsistent(amounts: number[], frequency: DetectedFrequency): boolean {
  const typical = median(amounts);
  // With only two yearly payments, be stricter: they must be close.
  const tolerance = frequency === "ANNUALLY" ? 0.2 : AMOUNT_TOLERANCE;
  return share(amounts, (a) => Math.abs(a - typical) <= typical * tolerance + 0.01) >= REQUIRED_SHARE;
}

/** Tries one group (sorted by date, one payment per day). */
function evaluate(key: string, txs: DetectionTransaction[], today: string): DetectedStream | null {
  const cadence = findCadence(txs.map((t) => t.date));
  if (!cadence) return null;
  const amounts = txs.map((t) => Math.abs(t.amount));
  if (!amountsAreConsistent(amounts, cadence.frequency)) return null;

  const first = txs[0]!;
  const last = txs.at(-1)!;
  const recent = amounts.slice(-6); // the latest price matters more than last year's

  // Most common category; ties go to the most recent.
  const counts = new Map<string, number>();
  for (const t of txs) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
  let category = last.category;
  for (const [c, n] of counts) if (n > (counts.get(category) ?? 0)) category = c;

  const merchantName = [...txs].reverse().find((t) => t.merchantName)?.merchantName ?? null;

  return {
    key,
    accountId: last.accountId,
    name: merchantName ?? tidyName(last.name),
    merchantName,
    category,
    logoUrl: [...txs].reverse().find((t) => t.logoUrl)?.logoUrl ?? null,
    isIncome: last.amount > 0,
    averageAmount: round2(recent.reduce((s, a) => s + a, 0) / recent.length),
    lastAmount: round2(Math.abs(last.amount)),
    frequency: cadence.frequency,
    firstDate: first.date,
    lastDate: last.date,
    nextDate: occurrence(last.date, cadence.frequency, 1),
    transactionCount: txs.length,
    isActive: isStillActive(last.date, cadence.frequency, today),
  };
}

/** Splits a merchant's payments into groups of similar amounts (±15%). */
function amountClusters(txs: DetectionTransaction[]): DetectionTransaction[][] {
  const byAmount = [...txs].sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount));
  const clusters: DetectionTransaction[][] = [];
  for (const t of byAmount) {
    const current = clusters.at(-1);
    const prev = current?.at(-1);
    if (current && prev && Math.abs(t.amount) <= Math.abs(prev.amount) * 1.15 + 0.01) current.push(t);
    else clusters.push([t]);
  }
  return clusters;
}

/**
 * Is a group of similar amounts its own bill, or just a few alike purchases at
 * a store you visit often? With enough visits, some will cost about the same
 * AND fall a month or a year apart by chance. So either:
 *  - the merchant always charges on a schedule, like an electric bill that
 *    rises in winter or a paycheck that varies: those aren't chance visits; or
 *  - prices repeat to the cent, as subscriptions do. A price rise still
 *    passes, because the old and new prices each repeat.
 */
function isSeparateBill(cluster: DetectionTransaction[], all: DetectionTransaction[]): boolean {
  if (findCadence(onePerDay(all).map((t) => t.date))) return true;
  const cents = (t: DetectionTransaction) => Math.round(t.amount * 100);
  const times = new Map<number, number>();
  for (const t of cluster) times.set(cents(t), (times.get(cents(t)) ?? 0) + 1);
  return share(cluster, (t) => times.get(cents(t))! > 1) >= REQUIRED_SHARE;
}

const byDate = (a: DetectionTransaction, b: DetectionTransaction) => a.date.localeCompare(b.date);

/** Keeps the first payment of each day. */
function onePerDay(txs: DetectionTransaction[]) {
  const seen = new Set<string>();
  return txs.filter((t) => !seen.has(t.date) && seen.add(t.date));
}

export function detectRecurring(transactions: DetectionTransaction[], today: string): DetectedStream[] {
  // Transfers (card payments, moving money between your accounts) aren't
  // bills or income, and pending amounts can still change.
  const eligible = transactions.filter((t) => !t.isPending && t.flow !== "TRANSFER" && t.amount !== 0);

  // Plaid doesn't always fill in the merchant: the same "OPENAI *CHATGPT
  // SUBSCR" charge can arrive as merchant "OpenAI" one month and with no
  // merchant the next. Learn which bank descriptions belong to which
  // merchant, so both end up in the same group.
  const scope = (t: DetectionTransaction) => `${t.accountId}:${t.amount > 0 ? "in" : "out"}`;
  const descriptionKey = (t: DetectionTransaction) => `${scope(t)}:${merchantKey({ name: t.name, merchantName: null })}`;
  const merchantForDescription = new Map<string, string>();
  for (const t of eligible) if (t.merchantName) merchantForDescription.set(descriptionKey(t), merchantKey(t));

  const groups = new Map<string, DetectionTransaction[]>();
  for (const t of eligible) {
    const merchant = t.merchantName
      ? merchantKey(t)
      : (merchantForDescription.get(descriptionKey(t)) ?? merchantKey(t));
    const key = `${scope(t)}:${merchant}`;
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }

  const streams: DetectedStream[] = [];
  for (const [key, group] of groups) {
    const sorted = [...group].sort(byDate);
    const hasSameDayPayments = new Set(sorted.map((t) => t.date)).size !== sorted.length;

    // Usually one merchant = one bill.
    const whole = hasSameDayPayments ? null : evaluate(key, sorted, today);
    if (whole) {
      streams.push(whole);
      continue;
    }
    // Some merchants bill several things (e.g. two Apple subscriptions on
    // the same day): try each group of similar amounts on its own.
    for (const cluster of amountClusters(sorted)) {
      if (cluster.length < 2 || (cluster.length === sorted.length && !hasSameDayPayments)) continue;
      if (!isSeparateBill(cluster, sorted)) continue;
      const typical = Math.round(median(cluster.map((t) => Math.abs(t.amount))));
      const stream = evaluate(`${key}:~${typical}`, onePerDay(cluster.sort(byDate)), today);
      if (stream) streams.push(stream);
    }
  }

  return streams.sort((a, b) => b.averageAmount - a.averageAmount);
}
