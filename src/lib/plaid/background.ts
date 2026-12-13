import "server-only";
import { prisma } from "@/lib/db";
import { itemStatusForErrorCode, plaidErrorCode, toPlaidFailure } from "@/lib/plaid/errors";
import { refreshItem } from "@/lib/plaid/sync";

/**
 * Syncs one bank connection without a signed-in user: the background job
 * and webhooks only know the connection's id, so the owner is looked up
 * from the database, never taken from the event.
 *
 * Returns a small summary (counts only) because Inngest stores what a
 * step returns. Errors are rethrown with just Plaid's error code, so no
 * request details end up in Inngest's logs.
 */
export type BackgroundSyncResult =
  | { outcome: "synced"; status: string; added: number; modified: number; removed: number }
  | { outcome: "skipped"; reason: string }
  | { outcome: "not_found" };

/** Errors the user has to fix (sign in again, reconnect): retrying won't help. */
export class NeedsUserActionError extends Error {
  constructor(public readonly code: string) {
    super(`Connection needs the user's attention (${code})`);
    this.name = "NeedsUserActionError";
  }
}

export async function syncItemInBackground(itemId: string, options: { force: boolean }): Promise<BackgroundSyncResult> {
  const item = await prisma.plaidItem.findUnique({ where: { id: itemId }, select: { userId: true, status: true } });
  if (!item) return { outcome: "not_found" }; // disconnected since the event was sent
  if (item.status === "REVOKED") return { outcome: "skipped", reason: "connection revoked" };
  // A connection waiting for the user to sign in again would just fail.
  // Plaid sends LOGIN_REPAIRED once they do, which queues a forced sync.
  if (item.status === "LOGIN_REQUIRED" && !options.force) return { outcome: "skipped", reason: "login required" };

  try {
    const result = await refreshItem(item.userId, itemId, { force: options.force });
    if (result.outcome !== "refreshed") return { outcome: "skipped", reason: result.outcome };
    return {
      outcome: "synced",
      status: result.status,
      added: result.transactions?.added ?? 0,
      modified: result.transactions?.modified ?? 0,
      removed: result.transactions?.removed ?? 0,
    };
  } catch (error) {
    const code = plaidErrorCode(error);
    // refreshItem already saved the new status (e.g. LOGIN_REQUIRED) for the Accounts page.
    if (code && itemStatusForErrorCode(code) !== null) throw new NeedsUserActionError(code);
    throw new Error(`Sync failed: ${toPlaidFailure(error, "background sync").code}`);
  }
}

/** Connections the schedule keeps fresh: everything except ones only the user can fix. */
export async function itemsDueForSync(): Promise<string[]> {
  const items = await prisma.plaidItem.findMany({
    where: { status: { in: ["ACTIVE", "PENDING_EXPIRATION", "ERROR"] } },
    select: { id: true },
    orderBy: { lastSyncedAt: { sort: "asc", nulls: "first" } },
  });
  return items.map((i) => i.id);
}
