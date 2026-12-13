import "server-only";
import type { Plaid } from "plaid";
import type { Prisma } from "@/generated/prisma/client";
import { decryptSecret } from "@/lib/crypto";
import { parseISODate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { classifyFlow } from "@/lib/finance/categories";
import { rescanRecurring } from "@/lib/finance/recurring";
import { getPlaidClient } from "@/lib/plaid/client";
import { plaidErrorCode } from "@/lib/plaid/errors";

/**
 * Transaction sync with Plaid's /transactions/sync.
 *
 * How the cursor works:
 *   Each connection stores a `transactionsCursor`, a bookmark Plaid gives
 *   us. We send it back and Plaid replies with only what changed since:
 *     added    → new transactions
 *     modified → transactions whose details changed (amount, name, category…)
 *     removed  → transactions that no longer exist (usually a pending one that
 *                posted and came back as a new transaction)
 *   No cursor = "give me everything" (the first import).
 *
 * Plaid can split one sync into several pages (`has_more`). We collect
 * every page first and only then write to the database, together with the
 * new cursor, in a single transaction. If anything fails, nothing is
 * saved and the next sync simply starts from the old cursor again, so we
 * never skip or double-apply changes.
 */

export interface TransactionChanges {
  added: Plaid.Transaction[];
  modified: Plaid.Transaction[];
  removed: Plaid.RemovedTransaction[];
}

export interface SyncTransactionsResult {
  added: number;
  modified: number;
  removed: number;
  /** Plaid's status: NOT_READY means the first import is still being prepared. */
  updateStatus: Plaid.TransactionsUpdateStatus;
}

const MAX_PAGINATION_RESTARTS = 3;

/** Fetches every page of changes since `cursor`. */
async function fetchChanges(accessToken: string, cursor: string | undefined) {
  const plaid = getPlaidClient();

  for (let attempt = 0; ; attempt++) {
    const changes: TransactionChanges = { added: [], modified: [], removed: [] };
    let next = cursor;
    let updateStatus: Plaid.TransactionsUpdateStatus = "NOT_READY";
    try {
      let hasMore = true;
      while (hasMore) {
        const page = await plaid.transactions.sync({
          access_token: accessToken,
          cursor: next,
          count: 500,
          options: { include_personal_finance_category: true },
        });
        changes.added.push(...page.added);
        changes.modified.push(...page.modified);
        changes.removed.push(...page.removed);
        hasMore = page.has_more;
        next = page.next_cursor;
        updateStatus = page.transactions_update_status;
      }
      return { changes, nextCursor: next, updateStatus };
    } catch (error) {
      // Plaid's data changed while we were paging. Its docs say: start the
      // whole loop again from the original cursor.
      if (plaidErrorCode(error) === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" && attempt < MAX_PAGINATION_RESTARTS) {
        continue;
      }
      throw error;
    }
  }
}

/** Syncs one connection's transactions. Returns null if the Item isn't this user's. */
export async function syncItemTransactions(userId: string, itemId: string): Promise<SyncTransactionsResult | null> {
  const item = await prisma.plaidItem.findFirst({
    where: { id: itemId, userId },
    select: { id: true, encryptedAccessToken: true, transactionsCursor: true },
  });
  if (!item) return null;

  const { changes, nextCursor, updateStatus } = await fetchChanges(
    decryptSecret(item.encryptedAccessToken),
    item.transactionsCursor ?? undefined,
  );

  const counts = await prisma.$transaction(
    (tx) => applyTransactionChanges(tx, userId, item.id, changes, nextCursor),
    // A first import can be a few thousand rows; allow more than the 5s default.
    { timeout: 60_000, maxWait: 10_000 },
  );
  return { ...counts, updateStatus };
}

/**
 * Paychecks are sometimes mislabelled by Plaid. Example from Sandbox:
 * "Sweetgreen inc payroll ppd" (a paycheck from Sweetgreen) arrives as
 * FOOD_AND_DRINK_RESTAURANT, which would count every paycheck as a huge
 * restaurant refund. Money coming *into* a bank account whose description
 * clearly says payroll / direct deposit is income, whatever the category.
 * (The user can still change it; their choice always wins.)
 */
const PAYROLL = /\b(payroll|direct dep(osit)?|dir dep|salary|paycheck)\b/i;

function correctedCategory(t: Plaid.Transaction, accountType: string) {
  const primary = t.personal_finance_category?.primary ?? null;
  const detailed = t.personal_finance_category?.detailed ?? null;
  const moneyIn = t.amount < 0; // Plaid's sign: negative = money in
  const description = `${t.name} ${t.original_description ?? ""}`;
  if (accountType === "DEPOSITORY" && moneyIn && primary !== "INCOME" && PAYROLL.test(description)) {
    return { primary: "INCOME", detailed: "INCOME_WAGES" };
  }
  return { primary, detailed };
}

/** Plaid: positive = money out. Ours: positive = money in. Flip once, here. */
const money = (plaidAmount: number) => String(-plaidAmount);
const date = (iso: string | null | undefined) => (iso ? parseISODate(iso) : null);

/**
 * Writes one batch of changes. Exported so the test script can feed it
 * hand-made changes (e.g. a pending transaction posting).
 */
export async function applyTransactionChanges(
  tx: Prisma.TransactionClient,
  userId: string,
  itemId: string,
  changes: TransactionChanges,
  nextCursor: string | undefined,
) {
  // Plaid account id → our account (only this user's accounts on this Item).
  const accounts = await tx.financialAccount.findMany({
    where: { userId, itemId },
    select: { id: true, plaidAccountId: true, type: true },
  });
  const accountByPlaidId = new Map(accounts.map((a) => [a.plaidAccountId, a]));

  // The same transaction can appear twice across pages (added, then
  // modified). Keep only its latest version.
  const latest = new Map<string, Plaid.Transaction>();
  for (const t of [...changes.added, ...changes.modified]) latest.set(t.transaction_id, t);
  const incoming = [...latest.values()];
  const incomingIds = incoming.map((t) => t.transaction_id);
  const pendingIds = incoming.map((t) => t.pending_transaction_id).filter((id): id is string => Boolean(id));

  // What we already have for these ids: needed to keep the user's own
  // category when Plaid sends an update, or when a pending charge posts.
  const existing = await tx.transaction.findMany({
    where: { userId, plaidTransactionId: { in: [...incomingIds, ...pendingIds] } },
    select: { plaidTransactionId: true, userCategory: true },
  });
  const userCategoryById = new Map(existing.map((e) => [e.plaidTransactionId, e.userCategory]));
  const existingIds = new Set(existing.map((e) => e.plaidTransactionId));

  // 1. Removed (often: the pending version of something that just posted).
  const removedIds = changes.removed.map((r) => r.transaction_id);
  const { count: removed } = removedIds.length
    ? await tx.transaction.deleteMany({ where: { userId, plaidTransactionId: { in: removedIds } } })
    : { count: 0 };

  // 2. Added + modified.
  const toCreate: Prisma.TransactionCreateManyInput[] = [];
  let modified = 0;
  for (const t of incoming) {
    const account = accountByPlaidId.get(t.account_id);
    if (!account) continue; // account no longer exists on our side; nothing to attach it to

    const userCategory =
      userCategoryById.get(t.transaction_id) ??
      (t.pending_transaction_id ? userCategoryById.get(t.pending_transaction_id) : null) ??
      null;
    const { primary, detailed } = correctedCategory(t, account.type);

    const data = {
      accountId: account.id,
      pendingTransactionId: t.pending_transaction_id ?? null,
      name: t.name,
      merchantName: t.merchant_name ?? null,
      amount: money(t.amount),
      isoCurrencyCode: t.iso_currency_code ?? t.unofficial_currency_code ?? "USD",
      date: parseISODate(t.date),
      authorizedDate: date(t.authorized_date),
      categoryPrimary: primary,
      categoryDetailed: detailed,
      flow: classifyFlow({
        category: userCategory ?? primary,
        detailed: userCategory ? null : detailed,
        accountType: account.type,
        userOverride: Boolean(userCategory),
      }),
      isPending: t.pending,
      paymentChannel: t.payment_channel ?? null,
      logoUrl: t.logo_url ?? null,
    };

    if (existingIds.has(t.transaction_id)) {
      // Never overwrite the user's own category.
      await tx.transaction.update({ where: { plaidTransactionId: t.transaction_id }, data });
      modified++;
    } else {
      toCreate.push({ ...data, userId, plaidTransactionId: t.transaction_id, source: "PLAID", userCategory });
    }
  }

  // createMany = one INSERT for the whole batch (fast first imports).
  // skipDuplicates + the unique plaidTransactionId make duplicates impossible.
  const { count: added } = toCreate.length
    ? await tx.transaction.createMany({ data: toCreate, skipDuplicates: true })
    : { count: 0 };

  await tx.plaidItem.update({
    where: { id: itemId },
    // Plaid returns "" while the first import isn't ready: store "no cursor yet".
    data: { transactionsCursor: nextCursor || null },
  });

  return { added, modified, removed };
}

/**
 * Right after connecting a bank, Plaid prepares the history in two steps:
 *   1. NOT_READY → INITIAL_UPDATE_COMPLETE: the last ~30 days, in seconds.
 *   2. → HISTORICAL_UPDATE_COMPLETE: everything older (up to 2 years).
 * Recurring detection needs the older history (a monthly bill needs three
 * payments), so keep syncing until step 2 is done, up to ~25 seconds.
 * Anything that isn't ready by then arrives with the next Refresh (and,
 * from Phase 9, automatically via webhooks).
 */
export async function importInitialTransactions(userId: string, itemId: string, attempts = 10, delayMs = 2500) {
  let total: SyncTransactionsResult = { added: 0, modified: 0, removed: 0, updateStatus: "NOT_READY" };
  for (let i = 0; i < attempts; i++) {
    const result = await syncItemTransactions(userId, itemId);
    if (!result) return null;
    total = {
      added: total.added + result.added,
      modified: total.modified + result.modified,
      removed: total.removed + result.removed,
      updateStatus: result.updateStatus,
    };
    if (total.updateStatus === "HISTORICAL_UPDATE_COMPLETE") break;
    if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  if (total.added > 0) await rescanRecurring(userId);
  return total;
}
