/**
 * What to do about each Plaid webhook. Pure: payload in, plan out, so
 * it's unit-tested without Plaid or a database (scripts/test-webhooks.ts).
 *
 * https://plaid.com/docs/api/webhooks/
 */
import type { ItemStatus } from "@/generated/prisma/enums";
import { itemStatusForErrorCode } from "@/lib/plaid/item-status";

export interface WebhookPayload {
  webhook_type: string;
  webhook_code: string;
  item_id?: string;
  error?: { error_code?: string } | null;
  consent_expiration_time?: string | null;
}

export type WebhookPlan =
  | { kind: "ignore"; reason: string }
  | {
      kind: "act";
      /** Queue a background sync of the connection. */
      sync: boolean;
      /** New connection status to save, if any. */
      status?: ItemStatus;
      errorCode?: string | null;
      consentExpiresAt?: Date | null;
    };

export function planWebhook(p: WebhookPayload): WebhookPlan {
  const { webhook_type: type, webhook_code: code } = p;

  if (type === "TRANSACTIONS") {
    switch (code) {
      case "SYNC_UPDATES_AVAILABLE": // the one /transactions/sync users get
      case "DEFAULT_UPDATE": // older webhooks Plaid may still send
      case "INITIAL_UPDATE":
      case "HISTORICAL_UPDATE":
      case "TRANSACTIONS_REMOVED":
        return { kind: "act", sync: true };
      default:
        // e.g. RECURRING_TRANSACTIONS_UPDATE: ByteWollf detects recurring bills itself.
        return { kind: "ignore", reason: "not used" };
    }
  }

  if (type === "LIABILITIES" && code === "DEFAULT_UPDATE") return { kind: "act", sync: true };

  if (type === "ITEM") {
    switch (code) {
      case "ERROR": {
        const errorCode = p.error?.error_code;
        const status = itemStatusForErrorCode(errorCode);
        return status
          ? { kind: "act", sync: false, status, errorCode: errorCode ?? null }
          : { kind: "ignore", reason: "temporary error" };
      }
      case "LOGIN_REPAIRED": // the user signed in again (possibly in another app using Plaid)
        return { kind: "act", sync: true, status: "ACTIVE", errorCode: null };
      case "PENDING_EXPIRATION": // access ends soon unless the user renews consent
      case "PENDING_DISCONNECT":
        return {
          kind: "act",
          sync: false,
          status: "PENDING_EXPIRATION",
          ...(p.consent_expiration_time ? { consentExpiresAt: new Date(p.consent_expiration_time) } : {}),
        };
      case "USER_PERMISSION_REVOKED": // the user removed access at the bank or at my.plaid.com
      case "USER_ACCOUNT_REVOKED":
        return { kind: "act", sync: false, status: "REVOKED", errorCode: p.error?.error_code ?? code };
      case "NEW_ACCOUNTS_AVAILABLE": // the bank has accounts the user hasn't shared yet
        return { kind: "act", sync: true };
      default:
        return { kind: "ignore", reason: "not used" }; // e.g. WEBHOOK_UPDATE_ACKNOWLEDGED
    }
  }

  return { kind: "ignore", reason: "not used" };
}
