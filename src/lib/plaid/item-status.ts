import type { ItemStatus } from "@/generated/prisma/enums";

/**
 * What a Plaid error says about the health of a connection.
 *  - LOGIN_REQUIRED: the user can fix it themselves with "Reconnect"
 *    (Plaid Link update mode).
 *  - REVOKED: the connection is gone at Plaid; the only fix is to
 *    disconnect and connect the bank again.
 *  - null: temporary (bank down, rate limit, timeout) — keep the current
 *    status and just try again later.
 */
export function itemStatusForErrorCode(code: string | undefined): ItemStatus | null {
  switch (code) {
    case "ITEM_LOGIN_REQUIRED":
    case "INVALID_CREDENTIALS":
    case "INVALID_MFA":
    case "INVALID_UPDATED_USERNAME":
    case "ITEM_LOCKED":
    case "USER_SETUP_REQUIRED":
    case "ACCESS_NOT_GRANTED":
      return "LOGIN_REQUIRED";
    case "ITEM_NOT_FOUND":
    case "INVALID_ACCESS_TOKEN":
      return "REVOKED";
    case "INSTITUTION_DOWN":
    case "INSTITUTION_NOT_RESPONDING":
    case "INSTITUTION_NOT_AVAILABLE":
    case "RATE_LIMIT_EXCEEDED":
    case "INTERNAL_SERVER_ERROR":
    case undefined:
      return null;
    default:
      return "ERROR";
  }
}
