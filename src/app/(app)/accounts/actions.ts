"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { setAccountHidden } from "@/lib/finance/accounts";
import { rescanRecurring } from "@/lib/finance/recurring";
import { toPlaidFailure } from "@/lib/plaid/errors";
import {
  connectItem,
  createLinkToken,
  createUpdateLinkToken,
  disconnectItem,
  DuplicateConnectionError,
} from "@/lib/plaid/items";
import { syncLiabilitiesSafely } from "@/lib/plaid/liabilities";
import { refreshAllItems, refreshItem, type RefreshAllSummary } from "@/lib/plaid/sync";
import { importInitialTransactions } from "@/lib/plaid/transactions";
import { DEMO_READ_ONLY, isDemoUser } from "@/lib/demo-user";
import { requireUser } from "@/lib/session";

/**
 * Server Actions for bank connections.
 *
 * "use server" turns each exported function into a POST endpoint the
 * browser can call like a normal async function. Because anyone can call
 * an endpoint, every action:
 *   1. re-checks the session (`requireUser`) — never trusts the page,
 *   2. validates its arguments with Zod,
 *   3. returns a plain { ok, ... } result instead of throwing, so the UI
 *      gets a readable message (thrown errors are hidden in production).
 */

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function createLinkTokenAction(): Promise<ActionResult<{ linkToken: string }>> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  try {
    return { ok: true, data: { linkToken: await createLinkToken(user.id) } };
  } catch (error) {
    return { ok: false, error: toPlaidFailure(error, "link token").userMessage };
  }
}

const publicTokenSchema = z.string().trim().min(1).max(500).startsWith("public-");

export async function exchangePublicTokenAction(
  publicToken: string,
): Promise<ActionResult<{ itemId: string; institutionName: string; accountCount: number }>> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = publicTokenSchema.safeParse(publicToken);
  if (!parsed.success) return { ok: false, error: "Invalid connection token. Please try again." };

  try {
    const { itemId, institutionName, accountCount } = await connectItem(user.id, parsed.data);
    // Debt details (rates, payments) for any cards and loans. Best effort.
    await syncLiabilitiesSafely(user.id, itemId);
    revalidateMoneyPages();
    return { ok: true, data: { itemId, institutionName, accountCount } };
  } catch (error) {
    if (error instanceof DuplicateConnectionError) {
      return { ok: false, error: `${error.institutionName} is already connected. Disconnect it first to reconnect.` };
    }
    return { ok: false, error: toPlaidFailure(error, "token exchange").userMessage };
  }
}

const itemIdSchema = z.cuid();

function revalidateMoneyPages() {
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
  revalidatePath("/transactions");
  revalidatePath("/recurring");
  revalidatePath("/loans");
}

export async function disconnectItemAction(itemId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = itemIdSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "Connection not found." };

  try {
    const removed = await disconnectItem(user.id, parsed.data);
    if (!removed) return { ok: false, error: "Connection not found." };
    // Its transactions are gone, so its detected bills and paychecks go too.
    await rescanRecurring(user.id);
    revalidateMoneyPages();
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toPlaidFailure(error, "disconnect").userMessage };
  }
}

// ── Phase 4: sync, reconnect, hide ────────────────────────────────────

export async function refreshItemAction(
  itemId: string,
): Promise<ActionResult<{ skipped: boolean; added: number; closed: number; newTransactions: number }>> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = itemIdSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "Connection not found." };

  try {
    const result = await refreshItem(user.id, parsed.data);
    if (result.outcome === "not_found") return { ok: false, error: "Connection not found." };
    revalidateMoneyPages();
    if (result.outcome === "skipped") {
      return { ok: true, data: { skipped: true, added: 0, closed: 0, newTransactions: 0 } };
    }
    return {
      ok: true,
      data: {
        skipped: false,
        added: result.added,
        closed: result.closed,
        newTransactions: result.transactions?.added ?? 0,
      },
    };
  } catch (error) {
    // The status (e.g. "sign-in required") was saved before the error was
    // thrown, so re-render the page to show it.
    revalidateMoneyPages();
    return { ok: false, error: toPlaidFailure(error, "refresh").userMessage };
  }
}

export async function refreshAllAction(): Promise<ActionResult<RefreshAllSummary>> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const summary = await refreshAllItems(user.id);
  revalidateMoneyPages();
  return { ok: true, data: summary };
}

/** Link token for "Reconnect" (Plaid Link update mode). */
export async function createUpdateLinkTokenAction(itemId: string): Promise<ActionResult<{ linkToken: string }>> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = itemIdSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "Connection not found." };

  try {
    const linkToken = await createUpdateLinkToken(user.id, parsed.data);
    if (!linkToken) return { ok: false, error: "Connection not found." };
    return { ok: true, data: { linkToken } };
  } catch (error) {
    return { ok: false, error: toPlaidFailure(error, "update link token").userMessage };
  }
}

/**
 * Called after the user finishes Link in update mode. Nothing to exchange:
 * the existing access token works again. We refresh immediately so the
 * status flips back to healthy and balances are current.
 */
export async function completeReconnectAction(itemId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = itemIdSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "Connection not found." };

  try {
    const result = await refreshItem(user.id, parsed.data, { force: true });
    if (result.outcome === "not_found") return { ok: false, error: "Connection not found." };
    revalidateMoneyPages();
    if (result.outcome === "refreshed" && result.status === "LOGIN_REQUIRED") {
      return { ok: false, error: "The bank still needs you to sign in. Please try reconnecting again." };
    }
    return { ok: true, data: undefined };
  } catch (error) {
    revalidateMoneyPages();
    return { ok: false, error: toPlaidFailure(error, "reconnect").userMessage };
  }
}

const hideSchema = z.object({ accountId: z.cuid(), hidden: z.boolean() });

export async function setAccountHiddenAction(accountId: string, hidden: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = hideSchema.safeParse({ accountId, hidden });
  if (!parsed.success) return { ok: false, error: "Account not found." };

  const updated = await setAccountHidden(user.id, parsed.data.accountId, parsed.data.hidden);
  if (!updated) return { ok: false, error: "Account not found." };
  // Hidden accounts don't count, so their bills drop out of Recurring.
  await rescanRecurring(user.id);
  revalidateMoneyPages();
  return { ok: true, data: undefined };
}

// ── Phase 5: first transaction import ─────────────────────────────────

/**
 * Called by the browser right after a bank is connected. Plaid needs a few
 * seconds to prepare the history, so this retries briefly (see
 * importInitialTransactions). Kept separate from the connect action so the
 * "Connected" message appears immediately.
 */
export async function importTransactionsAction(
  itemId: string,
): Promise<ActionResult<{ added: number; historyComplete: boolean }>> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = itemIdSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "Connection not found." };

  try {
    const result = await importInitialTransactions(user.id, parsed.data);
    if (!result) return { ok: false, error: "Connection not found." };
    revalidateMoneyPages();
    return { ok: true, data: { added: result.added, historyComplete: result.updateStatus === "HISTORICAL_UPDATE_COMPLETE" } };
  } catch (error) {
    return { ok: false, error: toPlaidFailure(error, "transactions import").userMessage };
  }
}
