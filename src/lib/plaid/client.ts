import "server-only";
import { PlaidClient, PlaidEnvironment } from "plaid";
import { isEncryptionConfigured } from "@/lib/crypto";
import { env } from "@/lib/env";

/**
 * Server-only Plaid API client.
 *
 * The client ID and secret are sent as request headers by the SDK. They
 * come from server environment variables and never reach the browser:
 * `server-only` makes the build fail if a Client Component imports this.
 */

export class PlaidNotConfiguredError extends Error {
  constructor(missing: string[]) {
    super(`Plaid is not configured. Missing in .env: ${missing.join(", ")}`);
    this.name = "PlaidNotConfiguredError";
  }
}

/** Lists what's missing for bank connections to work (empty = ready). */
export function missingPlaidConfig(): string[] {
  const missing: string[] = [];
  if (!env.PLAID_CLIENT_ID) missing.push("PLAID_CLIENT_ID");
  if (!env.PLAID_SECRET) missing.push("PLAID_SECRET");
  if (!isEncryptionConfigured()) missing.push("TOKEN_ENCRYPTION_KEY");
  return missing;
}

let client: PlaidClient | undefined;

export function getPlaidClient(): PlaidClient {
  const missing = missingPlaidConfig();
  if (missing.length > 0) throw new PlaidNotConfiguredError(missing);

  client ??= new PlaidClient({
    environment: env.PLAID_ENV === "production" ? PlaidEnvironment.Production : PlaidEnvironment.Sandbox,
    clientId: env.PLAID_CLIENT_ID,
    secret: env.PLAID_SECRET,
    timeoutInSeconds: 30,
    maxRetries: 2, // retries network failures and 429/5xx responses
  });
  return client;
}
