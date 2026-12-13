import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { parseISODate, toISODate } from "@/lib/dates";
import { sumMoney } from "@/lib/finance/calculations";
import { classifyFlow, type CategoryKey } from "@/lib/finance/categories";
import type { Transaction, TransactionFlow } from "@/lib/finance/types";

/**
 * Reading transactions from the database, always scoped to one user.
 *
 * "Counted" transactions are those on accounts the user hasn't hidden, the
 * same rule the balance totals use. Transactions on closed accounts still
 * count: they really happened.
 */

const counted = (userId: string): Prisma.TransactionWhereInput => ({ userId, account: { isHidden: false } });

const rowSelect = {
  id: true,
  accountId: true,
  name: true,
  merchantName: true,
  amount: true,
  date: true,
  categoryPrimary: true,
  userCategory: true,
  flow: true,
  isPending: true,
  logoUrl: true,
  account: { select: { name: true, mask: true, item: { select: { institutionName: true } } } },
} satisfies Prisma.TransactionSelect;

type Row = Prisma.TransactionGetPayload<{ select: typeof rowSelect }>;

/**
 * Newest first. A first import inserts everything in one statement, so many
 * rows share a `createdAt`; `id` as the last tie-breaker makes the order
 * stable, so pages never skip or repeat a row and the list doesn't shuffle.
 */
const TRANSACTION_ORDER: Prisma.TransactionOrderByWithRelationInput[] = [
  { date: "desc" },
  { createdAt: "desc" },
  { id: "asc" },
];

export interface TransactionRow extends Transaction {
  accountName: string;
  accountMask: string | null;
  institutionName: string | null;
  logoUrl: string | null;
  /** True when the user picked the category themselves. */
  isCategoryEdited: boolean;
}

function toRow(r: Row): TransactionRow {
  return {
    id: r.id,
    accountId: r.accountId,
    name: r.name,
    merchantName: r.merchantName,
    amount: Number(r.amount),
    date: toISODate(r.date),
    category: r.userCategory ?? r.categoryPrimary ?? "OTHER",
    flow: r.flow,
    isPending: r.isPending,
    accountName: r.account.name,
    accountMask: r.account.mask,
    institutionName: r.account.item?.institutionName ?? null,
    logoUrl: r.logoUrl,
    isCategoryEdited: r.userCategory !== null,
  };
}

/** Counted transactions since a date, for the dashboard's calculations. */
export async function getTransactionsSince(userId: string, sinceISO: string): Promise<TransactionRow[]> {
  const rows = await prisma.transaction.findMany({
    where: { ...counted(userId), date: { gte: parseISODate(sinceISO) } },
    orderBy: TRANSACTION_ORDER,
    select: rowSelect,
  });
  return rows.map(toRow);
}

export async function countTransactions(userId: string) {
  return prisma.transaction.count({ where: { userId } });
}

// ── Transactions page ──────────────────────────────────────────────────

export interface TransactionFilters {
  q?: string;
  from?: string; // YYYY-MM-DD
  to?: string;
  accountId?: string;
  category?: CategoryKey;
  type?: TransactionFlow;
  page: number;
}

export const PAGE_SIZE = 50;

function buildWhere(userId: string, f: TransactionFilters): Prisma.TransactionWhereInput {
  const and: Prisma.TransactionWhereInput[] = [];

  // "All accounts" means the counted ones; picking a hidden account shows it.
  and.push(f.accountId ? { userId, accountId: f.accountId } : counted(userId));

  if (f.q) {
    and.push({
      OR: [
        { name: { contains: f.q, mode: "insensitive" } },
        { merchantName: { contains: f.q, mode: "insensitive" } },
      ],
    });
  }
  if (f.from || f.to) {
    and.push({
      date: { ...(f.from && { gte: parseISODate(f.from) }), ...(f.to && { lte: parseISODate(f.to) }) },
    });
  }
  if (f.category) {
    // The effective category: the user's choice if any, otherwise Plaid's.
    and.push({ OR: [{ userCategory: f.category }, { userCategory: null, categoryPrimary: f.category }] });
  }
  if (f.type) and.push({ flow: f.type });

  return { AND: and };
}

export interface MonthTotal {
  month: string; // YYYY-MM
  income: number;
  spending: number;
}

export async function searchTransactions(userId: string, filters: TransactionFilters) {
  const where = buildWhere(userId, filters);

  const [rows, total, light, largest] = await Promise.all([
    prisma.transaction.findMany({
      where,
      orderBy: TRANSACTION_ORDER,
      skip: (filters.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: rowSelect,
    }),
    prisma.transaction.count({ where }),
    // Just three small columns for every match, for totals and monthly sums.
    prisma.transaction.findMany({ where, select: { date: true, amount: true, flow: true } }),
    prisma.transaction.findMany({
      where: { AND: [where, { flow: "EXPENSE" }, { amount: { lt: 0 } }] },
      orderBy: { amount: "asc" },
      take: 5,
      select: rowSelect,
    }),
  ]);

  const income: number[] = [];
  const spending: number[] = [];
  const byMonth = new Map<string, { income: number[]; spending: number[] }>();
  for (const t of light) {
    const amount = Number(t.amount);
    const month = toISODate(t.date).slice(0, 7);
    const bucket = byMonth.get(month) ?? { income: [], spending: [] };
    byMonth.set(month, bucket);
    if (t.flow === "INCOME") {
      income.push(amount);
      bucket.income.push(amount);
    } else if (t.flow === "EXPENSE") {
      spending.push(-amount); // refunds (positive) reduce spending
      bucket.spending.push(-amount);
    }
  }

  const totalIncome = sumMoney(income);
  const totalSpending = sumMoney(spending);
  const monthly: MonthTotal[] = [...byMonth.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 6)
    .map(([month, b]) => ({ month, income: sumMoney(b.income), spending: sumMoney(b.spending) }));

  return {
    rows: rows.map(toRow),
    total,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    summary: { income: totalIncome, spending: totalSpending, net: sumMoney([totalIncome, -totalSpending]) },
    monthly,
    largest: largest.map(toRow),
  };
}

/** Accounts for the filter menu, hidden ones included (marked). */
export async function getAccountFilterOptions(userId: string) {
  return prisma.financialAccount.findMany({
    where: { userId },
    orderBy: [{ type: "asc" }, { name: "asc" }],
    select: { id: true, name: true, mask: true, isHidden: true },
  });
}

/**
 * The user's own category for a transaction (null = go back to Plaid's).
 * Recomputes income/expense/transfer to match. Scoped by userId, so
 * another user's transaction id simply isn't found.
 */
export async function setTransactionCategory(
  userId: string,
  transactionId: string,
  category: CategoryKey | null,
): Promise<boolean> {
  const t = await prisma.transaction.findFirst({
    where: { id: transactionId, userId },
    select: { id: true, categoryPrimary: true, categoryDetailed: true, account: { select: { type: true } } },
  });
  if (!t) return false;

  await prisma.transaction.update({
    where: { id: t.id },
    data: {
      userCategory: category,
      flow: classifyFlow({
        category: category ?? t.categoryPrimary,
        detailed: category ? null : t.categoryDetailed,
        accountType: t.account.type,
        userOverride: category !== null,
      }),
    },
  });
  return true;
}
