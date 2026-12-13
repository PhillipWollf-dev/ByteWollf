import "server-only";
import { decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import type { ItemStatus } from "@/generated/prisma/enums";
import { applyAccounts } from "@/lib/plaid/account-data";
import { syncLiabilitiesSafely } from "@/lib/plaid/liabilities";
import { getPlaidClient } from "@/lib/plaid/client";
import { itemStatusForErrorCode, plaidErrorCode, toPlaidFailure } from "@/lib/plaid/errors";
import { rescanRecurring } from "@/lib/finance/recurring";
import { syncItemTransactions, type SyncTransactionsResult } from "@/lib/plaid/transactions";

/**
 * Synchronization: brings our copy of a connection's accounts, balances and
 * transactions up to date with Plaid, and keeps track of the connection's
 * health. Accounts go first, so every transaction has an account to belong to.
 *
 * Which endpoint, and why:
 *   We call /accounts/get. It's free and returns the balances Plaid cached
 *   the last time it updated the Item. For Items with Transactions (all of
 *   ours) Plaid updates them roughly once a day, or more often.
 *   /accounts/balance/get forces a live call to the bank but is billed per
 *   request in Production. For a personal tracker, daily balances are
 *   plenty; switching later is a one-line change below.
 *
 * It runs when the user clicks Refresh, and (Phase 9) from the background
 * job: every 6 hours and whenever a Plaid webhook says new data is ready
 * (see src/inngest/functions.ts and src/lib/plaid/background.ts).
 */

/** Don't call Plaid again if this connection synced less than a minute ago. */
const MIN_REFRESH_INTERVAL_MS = 60_000;

/** Ask the user to renew access this long before it expires. */
const CONSENT_WARNING_MS = 7 * 24 * 60 * 60 * 1000;

export type RefreshResult =
  | {
      outcome: "refreshed";
      status: ItemStatus;
      total: number;
      added: number;
      closed: number;
      /** null when the connection is unhealthy and transactions weren't synced. */
      transactions: SyncTransactionsResult | null;
    }
  | { outcome: "skipped" } // synced very recently
  | { outcome: "not_found" };

/**
 * Refreshes one connection. Throws Plaid errors after recording what they
 * mean for the connection's status (e.g. LOGIN_REQUIRED), so the caller
 * can show a message.
 */
export async function refreshItem(
  userId: string,
  itemId: string,
  options: { force?: boolean } = {},
): Promise<RefreshResult> {
  const item = await prisma.plaidItem.findFirst({
    where: { id: itemId, userId },
    select: { id: true, encryptedAccessToken: true, status: true, lastSyncedAt: true },
  });
  if (!item) return { outcome: "not_found" };

  const recentlySynced = item.lastSyncedAt && Date.now() - item.lastSyncedAt.getTime() < MIN_REFRESH_INTERVAL_MS;
  if (!options.force && item.status === "ACTIVE" && recentlySynced) return { outcome: "skipped" };

  let response;
  try {
    response = await getPlaidClient().accounts.get({ access_token: decryptSecret(item.encryptedAccessToken) });
  } catch (error) {
    await recordItemError(item.id, plaidErrorCode(error));
    throw error;
  }

  const { accounts, item: plaidItem } = response;
  const consentExpiresAt = plaidItem.consent_expiration_time ? new Date(plaidItem.consent_expiration_time) : null;

  // The call can succeed while Plaid still reports a problem on the Item
  // (it returns the last known balances). Respect that problem.
  const itemErrorCode = plaidItem.error?.error_code;
  const status: ItemStatus =
    (itemErrorCode && itemStatusForErrorCode(itemErrorCode)) ||
    (consentExpiresAt && consentExpiresAt.getTime() - Date.now() < CONSENT_WARNING_MS ? "PENDING_EXPIRATION" : "ACTIVE");

  const result = await prisma.$transaction(async (tx) => {
    const applied = await applyAccounts(tx, userId, item.id, accounts);
    await tx.plaidItem.update({
      where: { id: item.id },
      data: { status, errorCode: itemErrorCode ?? null, consentExpiresAt, lastSyncedAt: new Date() },
    });
    return applied;
  });

  // Transactions: only for healthy connections (an expired login would fail anyway).
  let transactions: SyncTransactionsResult | null = null;
  if (status === "ACTIVE" || status === "PENDING_EXPIRATION") {
    try {
      transactions = await syncItemTransactions(userId, item.id);
    } catch (error) {
      await recordItemError(item.id, plaidErrorCode(error));
      throw error;
    }
    // Phase 6: look for recurring bills and paychecks in the updated history.
    await rescanRecurring(userId);
    // Phase 7: interest rates, payments and due dates for cards and loans.
    await syncLiabilitiesSafely(userId, item.id);
  }

  return { outcome: "refreshed", status, ...result, transactions };
}

/** Saves what a failed call says about the connection (temporary errors change nothing). */
async function recordItemError(itemId: string, code: string | undefined) {
  const status = itemStatusForErrorCode(code);
  if (!status) return;
  await prisma.plaidItem.update({ where: { id: itemId }, data: { status, errorCode: code ?? null } });
}

export interface RefreshAllSummary {
  refreshed: number;
  skipped: number;
  failed: { institutionName: string; message: string }[];
}

/**
 * Refreshes every connection the user has, one after another. One bank
 * failing doesn't stop the others.
 */
export async function refreshAllItems(userId: string): Promise<RefreshAllSummary> {
  const items = await prisma.plaidItem.findMany({
    where: { userId, status: { not: "REVOKED" } },
    select: { id: true, institutionName: true },
    orderBy: { createdAt: "asc" },
  });

  const summary: RefreshAllSummary = { refreshed: 0, skipped: 0, failed: [] };
  for (const item of items) {
    try {
      const result = await refreshItem(userId, item.id);
      if (result.outcome === "refreshed") summary.refreshed++;
      else summary.skipped++;
    } catch (error) {
      summary.failed.push({
        institutionName: item.institutionName ?? "A bank",
        message: toPlaidFailure(error, "refresh").userMessage,
      });
    }
  }
  return summary;
}
