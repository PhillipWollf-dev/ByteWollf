"use client";

import { toast } from "sonner";
import {
  completeReconnectAction,
  exchangePublicTokenAction,
  importTransactionsAction,
} from "@/app/(app)/accounts/actions";

/**
 * Shared browser-side steps of Plaid Link, used by the Connect and
 * Reconnect buttons *and* by /oauth-return.
 *
 * Why /oauth-return exists: banks like Chase sign users in on their own
 * website (OAuth). On phones especially, that leaves our page entirely and
 * comes back to PLAID_REDIRECT_URI, so the React state that held the link
 * token is gone. We keep the token in sessionStorage (this tab only; a link
 * token is short-lived and useless without our server), and /oauth-return
 * picks it up to finish the flow.
 */

export type PendingLink =
  | { mode: "connect"; linkToken: string }
  | { mode: "reconnect"; linkToken: string; itemId: string; institutionName: string };

const KEY = "bytewollf.pending-plaid-link";
const MAX_AGE_MS = 30 * 60 * 1000;

export function savePendingLink(link: PendingLink) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...link, savedAt: Date.now() }));
  } catch {
    // Storage blocked (private mode): OAuth redirects can't resume, popups still work.
  }
}

export function loadPendingLink(): PendingLink | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as PendingLink & { savedAt?: number };
    if (!value.linkToken || !value.savedAt || Date.now() - value.savedAt > MAX_AGE_MS) return null;
    return value;
  } catch {
    return null;
  }
}

export function clearPendingLink() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** After a successful new connection: exchange the token, then import history. */
export async function finishConnect(publicToken: string | null | undefined): Promise<boolean> {
  if (!publicToken) {
    toast.error("The bank connection didn't finish. Please try again.");
    return false;
  }
  const result = await exchangePublicTokenAction(publicToken);
  if (!result.ok) {
    toast.error(result.error);
    return false;
  }
  const { itemId, institutionName, accountCount } = result.data;
  toast.success(`Connected ${institutionName}`, {
    description: `${accountCount} ${accountCount === 1 ? "account" : "accounts"} added.`,
  });

  // Import transaction history. Plaid may need a few seconds to prepare it.
  const importing = toast.loading("Importing transactions…", {
    description: "This usually takes a few seconds.",
  });
  const imported = await importTransactionsAction(itemId);
  if (!imported.ok) {
    toast.error(imported.error, { id: importing, description: undefined });
  } else if (imported.data.added > 0) {
    toast.success(`Imported ${imported.data.added.toLocaleString()} transactions`, {
      id: importing,
      description: imported.data.historyComplete
        ? "Recurring bills and paychecks were detected too."
        : "Older history is still on its way. Click Refresh in a minute or two to get it.",
    });
  } else {
    toast.info("Transactions are still being prepared", {
      id: importing,
      description: "Click Refresh on the Accounts page in a minute or two.",
    });
  }
  return true;
}

/** After the user signed in again in update mode: refresh that connection. */
export async function finishReconnect(itemId: string, institutionName: string): Promise<boolean> {
  const result = await completeReconnectAction(itemId);
  if (result.ok) toast.success(`${institutionName} is reconnected`);
  else toast.error(result.error);
  return result.ok;
}
