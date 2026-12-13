import "server-only";
import { z } from "zod";

/**
 * Server-side environment variables, validated once at startup.
 *
 * Why: a missing or malformed secret should fail loudly at boot,
 * not halfway through a request with a confusing error. Importing
 * `server-only` makes the build fail if a client component ever
 * imports this file, so secrets cannot leak into browser bundles.
 *
 * The Plaid variables are optional so the app still runs (on sample
 * data) before you have Plaid keys. Code that needs them calls
 * `getPlaidConfig()` in `src/lib/plaid/client.ts`, which explains
 * exactly what is missing.
 */

/** Empty strings in .env (e.g. `PLAID_SECRET=""`) count as "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters (use `openssl rand -base64 32`)"),
  BETTER_AUTH_URL: z.url(),

  // Plaid (https://dashboard.plaid.com → Developers → Keys)
  PLAID_CLIENT_ID: optional(z.string().min(1)),
  PLAID_SECRET: optional(z.string().min(1)),
  PLAID_ENV: z.enum(["sandbox", "production"]).default("sandbox"),

  // Phase 9: the public HTTPS address Plaid sends webhooks to, e.g.
  // https://bytewollf.example.com/api/plaid/webhook. Optional: without it,
  // the scheduled background sync still keeps data fresh.
  PLAID_WEBHOOK_URL: optional(
    z.url().refine((v) => v.startsWith("https://"), { message: "PLAID_WEBHOOK_URL must start with https://" }),
  ),

  // 32 random bytes, base64-encoded. Encrypts Plaid access tokens at rest.
  TOKEN_ENCRYPTION_KEY: optional(
    z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, {
        message: "TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded (see .env.example)",
      }),
  ),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", z.treeifyError(parsed.error));
  throw new Error("Invalid environment variables. Check your .env file against .env.example.");
}

export const env = parsed.data;
