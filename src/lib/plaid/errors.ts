import "server-only";
import { PlaidError, PlaidTimeoutError } from "plaid";
import type { ItemStatus } from "@/generated/prisma/enums";
import { PlaidNotConfiguredError } from "@/lib/plaid/client";

/**
 * Turns any error from a Plaid call into (a) a safe log line and (b) a
 * message we can show the user.
 *
 * Security: we log ONLY Plaid's error code, type and request id. Never log
 * whole error objects from API calls — they can contain request details,
 * and an access token in a log file is as good as a stolen password.
 */

export interface PlaidFailure {
  code: string;
  userMessage: string;
}

/** Plaid error codes we expect and can explain. https://plaid.com/docs/errors/ */
const FRIENDLY: Record<string, string> = {
  ITEM_LOGIN_REQUIRED: "Your bank needs you to sign in again to keep this connection working.",
  INVALID_CREDENTIALS: "The bank username or password was incorrect.",
  INSTITUTION_DOWN: "This bank isn't responding right now. Please try again later.",
  INSTITUTION_NOT_RESPONDING: "This bank isn't responding right now. Please try again later.",
  INSTITUTION_NOT_AVAILABLE: "This bank isn't available right now. Please try again later.",
  INSTITUTION_NO_LONGER_SUPPORTED: "This bank is no longer supported.",
  PRODUCTS_NOT_SUPPORTED: "This bank doesn't support the data this app needs.",
  NO_ACCOUNTS: "No supported accounts were found at this bank.",
  RATE_LIMIT_EXCEEDED: "Too many requests to the bank. Please wait a minute and try again.",
  INVALID_PUBLIC_TOKEN: "The bank connection expired before it finished. Please try connecting again.",
  INVALID_API_KEYS: "The app's Plaid keys are invalid. Check PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV.",
  ITEM_NOT_FOUND: "This connection no longer exists at Plaid.",
  INVALID_ACCESS_TOKEN: "This connection is no longer valid. Disconnect it and connect the bank again.",
  ACCESS_NOT_GRANTED: "Access to this bank was not granted. Reconnect it to share your accounts.",
  ITEM_LOCKED: "Your bank account is locked after too many sign-in attempts. Unlock it with your bank, then reconnect.",
  USER_SETUP_REQUIRED: "Your bank needs you to finish an action on its website (e.g. accept new terms), then reconnect.",
  INVALID_MFA: "The verification code was incorrect. Please reconnect and try again.",
  INVALID_UPDATED_USERNAME: "Your bank username changed. Reconnect with the new one.",
};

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

export function plaidErrorCode(error: unknown): string | undefined {
  if (error instanceof PlaidError) {
    const body = error.body as { error_code?: unknown } | undefined;
    return typeof body?.error_code === "string" ? body.error_code : undefined;
  }
  return undefined;
}

export function toPlaidFailure(error: unknown, context: string): PlaidFailure {
  if (error instanceof PlaidNotConfiguredError) {
    console.error(`[plaid] ${context}: ${error.message}`);
    return { code: "NOT_CONFIGURED", userMessage: "Bank connections aren't set up yet. " + error.message };
  }

  if (error instanceof PlaidTimeoutError) {
    console.error(`[plaid] ${context}: timeout`);
    return { code: "TIMEOUT", userMessage: "The bank took too long to respond. Please try again." };
  }

  if (error instanceof PlaidError) {
    const body = (error.body ?? {}) as {
      error_code?: string;
      error_type?: string;
      display_message?: string | null;
      request_id?: string;
    };
    const code = body.error_code ?? `HTTP_${error.statusCode ?? "UNKNOWN"}`;
    console.error(
      `[plaid] ${context}: ${body.error_type ?? "ERROR"}/${code} status=${error.statusCode ?? "?"} request_id=${error.requestId ?? body.request_id ?? "?"}`,
    );
    return {
      code,
      userMessage: FRIENDLY[code] ?? body.display_message ?? "Something went wrong talking to your bank. Please try again.",
    };
  }

  // Not a Plaid error (e.g. database). Log the message only.
  console.error(`[plaid] ${context}: ${error instanceof Error ? `${error.name}: ${error.message}` : "unknown error"}`);
  return { code: "INTERNAL", userMessage: "Something went wrong. Please try again." };
}
