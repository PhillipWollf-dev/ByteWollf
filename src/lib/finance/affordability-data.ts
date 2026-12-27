import "server-only";
import { prisma } from "@/lib/db";
import { addMonths, todayISO, toISODate } from "@/lib/dates";
import { getUserAccounts } from "@/lib/finance/accounts";
import { getDebts, summarizeDebts } from "@/lib/finance/debts";
import { summarizeIncome } from "@/lib/finance/income";
import { getSampleDataset } from "@/lib/finance/sample-data";
import { getTransactionsSince } from "@/lib/finance/transactions";

/**
 * What the Affordability page needs from the user's data: take-home income over the last
 * 12 months, and the payments on debts the app already knows about.
 *
 * Like the dashboard and reports, a user without a connected bank sees sample income. Only
 * totals are returned; no transactions are sent to the browser.
 */
export async function getAffordabilityData(userId: string) {
  const today = todayISO();
  const [accounts, debts] = await Promise.all([getUserAccounts(userId), getDebts(userId, today)]);
  const isLive = accounts.length > 0;
  const knownDebtPayments = summarizeDebts(debts).monthlyPayments;

  if (!isLive) {
    const { transactions } = getSampleDataset(today);
    const historyStart = transactions.at(-1)?.date ?? null; // sorted newest first
    return { isLive, income: summarizeIncome(transactions, today, historyStart), knownDebtPayments };
  }

  const [transactions, oldest] = await Promise.all([
    getTransactionsSince(userId, addMonths(today, -12)),
    prisma.transaction.findFirst({
      where: { userId, account: { isHidden: false } },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
  ]);
  return {
    isLive,
    income: summarizeIncome(transactions, today, oldest ? toISODate(oldest.date) : null),
    knownDebtPayments,
  };
}

export type AffordabilityData = Awaited<ReturnType<typeof getAffordabilityData>>;
