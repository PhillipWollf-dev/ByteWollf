/**
 * Take-home income from transactions (pure, no database).
 */
import { addDays, addMonths, daysBetween } from "@/lib/dates";
import { sumMoney } from "@/lib/finance/calculations";
import { merchantKey } from "@/lib/finance/recurring-detection";
import type { Transaction } from "@/lib/finance/types";

/** With less history than this, one paycheck more or less would swing the result too much. */
export const MIN_HISTORY_DAYS = 30;
const DAYS_PER_MONTH = 365 / 12;

export type IncomeSummary = {
  /** Average take-home income per month. */
  monthly: number;
  total: number;
  /** First and last day counted. */
  start: string;
  end: string;
  /** False when the transaction history is shorter than 12 months. */
  isFullYear: boolean;
  /** Where the money came from, largest first. The tail is one "Other" line. */
  sources: { name: string; amount: number }[];
};

export type IncomeResult =
  | { status: "ok"; income: IncomeSummary }
  | { status: "no-history" | "short-history" | "no-income" };

/**
 * Average monthly take-home income over the 12 months ending today, counting the same INCOME
 * transactions as the dashboard and reports (transfers and refunds aren't income).
 *
 * When the history (`historyStart` = oldest transaction) is shorter, the average covers only
 * that time, so missing months aren't mistaken for months without pay.
 */
export function summarizeIncome(transactions: Transaction[], today: string, historyStart: string | null): IncomeResult {
  if (historyStart === null) return { status: "no-history" };
  const yearStart = addDays(addMonths(today, -12), 1);
  const isFullYear = historyStart <= yearStart;
  const start = isFullYear ? yearStart : historyStart;
  const days = daysBetween(start, today) + 1;
  if (days < MIN_HISTORY_DAYS) return { status: "short-history" };

  const deposits = transactions.filter((t) => t.flow === "INCOME" && t.date >= start && t.date <= today);
  const total = sumMoney(deposits.map((t) => t.amount));
  if (total <= 0) return { status: "no-income" };

  // Banks put dates and codes in descriptions, so group them like recurring detection does.
  const bySource = new Map<string, Transaction[]>();
  for (const t of deposits) {
    const key = merchantKey(t);
    bySource.set(key, [...(bySource.get(key) ?? []), t]);
  }
  const ranked = [...bySource.values()]
    .map((group) => ({ name: group[0]!.merchantName ?? group[0]!.name, amount: sumMoney(group.map((t) => t.amount)) }))
    .sort((a, b) => b.amount - a.amount);
  const sources = ranked.length <= 4 ? ranked : [...ranked.slice(0, 3), { name: "Other", amount: sumMoney(ranked.slice(3).map((s) => s.amount)) }];

  return {
    status: "ok",
    income: { monthly: total / (isFullYear ? 12 : days / DAYS_PER_MONTH), total, start, end: today, isFullYear, sources },
  };
}
