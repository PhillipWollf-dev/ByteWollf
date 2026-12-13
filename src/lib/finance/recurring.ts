import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { addMonths, parseISODate, todayISO, toISODate } from "@/lib/dates";
import type { CategoryKey } from "@/lib/finance/categories";
import {
  detectRecurring,
  isStillActive,
  nextOccurrence,
  occurrence,
  type DetectedFrequency,
} from "@/lib/finance/recurring-detection";
import type { RecurringItem } from "@/lib/finance/types";

/**
 * Recurring items in the database: saving what the detector finds, the
 * user's own edits, and reading them back for the pages. Every function
 * takes a userId and only touches that user's rows.
 */

/** Two years of history: enough to see yearly bills twice. */
const HISTORY_MONTHS = 25;

const date = (iso: string) => parseISODate(iso);
const iso = (d: Date | null) => (d ? toISODate(d) : null);

// ── Detection → database ───────────────────────────────────────────────

/**
 * Re-scans the user's transactions and updates their detected items.
 * Run after every transaction sync, and whenever something that affects
 * detection changes (hiding an account, re-categorizing, disconnecting).
 *
 * The rules that keep the user in control:
 *  - Items the user edited keep their name, category, amount and frequency;
 *    only the facts from the bank (last payment, dates) update.
 *  - Items the user dismissed stay dismissed, even when detected again.
 *  - Items no longer detected are deleted, unless the user edited or
 *    dismissed them: those are kept (marked inactive) so their choice sticks.
 */
export async function refreshRecurringStreams(userId: string, today = todayISO()) {
  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      account: { isHidden: false },
      isPending: false,
      flow: { not: "TRANSFER" },
      date: { gte: date(addMonths(today, -HISTORY_MONTHS)) },
    },
    select: {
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
    },
  });

  const detected = detectRecurring(
    rows.map((r) => ({
      ...r,
      amount: Number(r.amount),
      date: toISODate(r.date),
      category: r.userCategory ?? r.categoryPrimary ?? "OTHER",
    })),
    today,
  );

  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.recurringStream.findMany({ where: { userId, source: "DETECTED" } });
      const byKey = new Map(existing.map((s) => [s.detectionKey, s]));
      let created = 0;

      for (const d of detected) {
        // Facts from the bank: always refreshed.
        const observed = {
          accountId: d.accountId,
          merchantName: d.merchantName,
          logoUrl: d.logoUrl,
          lastAmount: d.lastAmount,
          firstDate: date(d.firstDate),
          lastDate: date(d.lastDate),
          transactionCount: d.transactionCount,
          isActive: d.isActive,
        };
        const current = byKey.get(d.key);
        byKey.delete(d.key);

        if (!current) {
          await tx.recurringStream.create({
            data: {
              userId,
              source: "DETECTED",
              detectionKey: d.key,
              ...observed,
              name: d.name,
              category: d.category,
              isIncome: d.isIncome,
              averageAmount: d.averageAmount,
              frequency: d.frequency,
              nextDate: date(d.nextDate),
            },
          });
          created++;
        } else if (current.userModified) {
          await tx.recurringStream.update({
            where: { id: current.id },
            data: { ...observed, nextDate: date(occurrence(d.lastDate, current.frequency, 1)) },
          });
        } else {
          await tx.recurringStream.update({
            where: { id: current.id },
            data: {
              ...observed,
              name: d.name,
              category: d.category,
              averageAmount: d.averageAmount,
              frequency: d.frequency,
              nextDate: date(d.nextDate),
            },
          });
        }
      }

      // Not detected any more (account hidden or disconnected, pattern ended).
      const gone = [...byKey.values()];
      const keep = gone.filter((s) => s.userModified || s.isDismissed).map((s) => s.id);
      const remove = gone.filter((s) => !s.userModified && !s.isDismissed).map((s) => s.id);
      if (keep.length) await tx.recurringStream.updateMany({ where: { id: { in: keep } }, data: { isActive: false } });
      if (remove.length) await tx.recurringStream.deleteMany({ where: { id: { in: remove } } });

      return { detected: detected.length, created, removed: remove.length };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

/**
 * Same as refreshRecurringStreams, but never throws: a detection problem
 * shouldn't make a bank refresh or a category change look like it failed.
 */
export async function rescanRecurring(userId: string): Promise<void> {
  try {
    await refreshRecurringStreams(userId);
  } catch (error) {
    console.error("[recurring] re-scan failed", error);
  }
}

// ── Database → pages ───────────────────────────────────────────────────

export type RecurringStatus = "active" | "late" | "stopped";

export interface RecurringRow extends RecurringItem {
  source: "DETECTED" | "MANUAL";
  merchantName: string | null;
  logoUrl: string | null;
  lastAmount: number | null;
  firstDate: string | null;
  transactionCount: number;
  accountLabel: string | null;
  status: RecurringStatus;
  isDismissed: boolean;
  userModified: boolean;
}

const rowInclude = {
  account: { select: { name: true, mask: true } },
} satisfies Prisma.RecurringStreamInclude;

type StreamWithAccount = Prisma.RecurringStreamGetPayload<{ include: typeof rowInclude }>;

/**
 * Converts a database row into what the UI shows. Status and next date
 * are worked out for *today*, since the stored values are from the last scan.
 */
function toRow(s: StreamWithAccount, today: string): RecurringRow {
  const lastDate = iso(s.lastDate);
  const storedNext = iso(s.nextDate);
  let status: RecurringStatus = "active";
  let nextDate: string | null = storedNext;

  if (s.source === "MANUAL") {
    // No bank evidence to go on: just move the date forward.
    nextDate = storedNext ? nextOccurrence(storedNext, s.frequency, today) : null;
  } else if (!lastDate || !isStillActive(lastDate, s.frequency, today)) {
    status = "stopped";
    nextDate = null;
  } else if (storedNext && storedNext < today) {
    status = "late"; // expected, not seen yet
  }

  return {
    id: s.id,
    name: s.name,
    accountId: s.accountId,
    category: s.category ?? "OTHER",
    isIncome: s.isIncome,
    averageAmount: Number(s.averageAmount),
    frequency: s.frequency,
    lastDate,
    nextDate,
    isActive: status !== "stopped",
    source: s.source,
    merchantName: s.merchantName,
    logoUrl: s.logoUrl,
    lastAmount: s.lastAmount === null ? null : Number(s.lastAmount),
    firstDate: iso(s.firstDate),
    transactionCount: s.transactionCount,
    accountLabel: s.account ? `${s.account.name}${s.account.mask ? ` ···· ${s.account.mask}` : ""}` : null,
    status,
    isDismissed: s.isDismissed,
    userModified: s.userModified,
  };
}

/** All of the user's recurring items, dismissed ones included (the page shows them separately). */
export async function getRecurringItems(userId: string, today = todayISO()): Promise<RecurringRow[]> {
  const streams = await prisma.recurringStream.findMany({
    where: { userId },
    include: rowInclude,
    orderBy: [{ averageAmount: "desc" }, { id: "asc" }],
  });
  return streams.map((s) => toRow(s, today));
}

// ── User edits ─────────────────────────────────────────────────────────

export interface RecurringInput {
  name: string;
  amount: number;
  isIncome: boolean;
  frequency: DetectedFrequency;
  category: CategoryKey;
  /** Manual items only: the next due date. */
  nextDate?: string;
  /** Manual items only: optional account it's paid from / into. */
  accountId?: string | null;
}

export class RecurringInputError extends Error {}

async function assertOwnAccount(userId: string, accountId: string | null | undefined) {
  if (!accountId) return;
  const owned = await prisma.financialAccount.count({ where: { id: accountId, userId } });
  if (!owned) throw new RecurringInputError("That account wasn't found.");
}

export async function createManualRecurring(userId: string, input: RecurringInput) {
  if (!input.nextDate) throw new RecurringInputError("Pick the next due date.");
  await assertOwnAccount(userId, input.accountId);
  const stream = await prisma.recurringStream.create({
    data: {
      userId,
      source: "MANUAL",
      name: input.name,
      category: input.category,
      isIncome: input.isIncome,
      averageAmount: input.amount,
      frequency: input.frequency,
      nextDate: date(input.nextDate),
      accountId: input.accountId ?? null,
    },
  });
  return stream.id;
}

/**
 * Edits an item. For a detected item only the name, category, amount and
 * frequency can change (direction, account and dates come from the bank),
 * and it's flagged `userModified` so re-scans keep the edit.
 * Returns false if the item isn't this user's.
 */
export async function updateRecurring(userId: string, id: string, input: RecurringInput): Promise<boolean> {
  const stream = await prisma.recurringStream.findFirst({ where: { id, userId } });
  if (!stream) return false;

  const shared = { name: input.name, category: input.category, averageAmount: input.amount, frequency: input.frequency };

  if (stream.source === "DETECTED") {
    const lastDate = iso(stream.lastDate);
    await prisma.recurringStream.update({
      where: { id },
      data: {
        ...shared,
        userModified: true,
        nextDate: lastDate ? date(occurrence(lastDate, input.frequency, 1)) : stream.nextDate,
      },
    });
    return true;
  }

  if (!input.nextDate) throw new RecurringInputError("Pick the next due date.");
  await assertOwnAccount(userId, input.accountId);
  await prisma.recurringStream.update({
    where: { id },
    data: { ...shared, isIncome: input.isIncome, nextDate: date(input.nextDate), accountId: input.accountId ?? null },
  });
  return true;
}

/** "Not recurring" (or undo). Only for detected items; manual ones are deleted instead. */
export async function setRecurringDismissed(userId: string, id: string, dismissed: boolean): Promise<boolean> {
  const { count } = await prisma.recurringStream.updateMany({
    where: { id, userId, source: "DETECTED" },
    data: { isDismissed: dismissed },
  });
  return count > 0;
}

export async function deleteManualRecurring(userId: string, id: string): Promise<boolean> {
  const { count } = await prisma.recurringStream.deleteMany({ where: { id, userId, source: "MANUAL" } });
  return count > 0;
}

/** Throws away the user's edits to a detected item and re-scans. */
export async function revertRecurring(userId: string, id: string): Promise<boolean> {
  const { count } = await prisma.recurringStream.updateMany({
    where: { id, userId, source: "DETECTED", userModified: true },
    data: { userModified: false },
  });
  if (count === 0) return false;
  await refreshRecurringStreams(userId);
  return true;
}

