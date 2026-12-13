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

  // Phase 10: where OAuth banks send the user back after they sign in,
  // e.g. https://bytewollf.example.com/oauth-return. Must also be added to
  // "Allowed redirect URIs" in the Plaid dashboard. http:// only on localhost.
  PLAID_REDIRECT_URI: optional(
    z.url().refine((v) => v.startsWith("https://") || /^http:\/\/localhost(:\d+)?\//.test(v), {
      message: "PLAID_REDIRECT_URI must be https:// (http://localhost is allowed for development)",
    }),
  ),

  // 32 random bytes, base64-encoded. Encrypts Plaid access tokens at rest.
  TOKEN_ENCRYPTION_KEY: optional(
    z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, {
        message: "TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded (see .env.example)",
      }),
  ),

  // Phase 9/10: background jobs. Locally INNGEST_DEV=1 talks to the Inngest
  // Dev Server; in production the Inngest Vercel integration sets the keys.
  INNGEST_DEV: optional(z.string()),
  INNGEST_EVENT_KEY: optional(z.string().min(1)),
  INNGEST_SIGNING_KEY: optional(z.string().min(1)),
})
  // Production-only rules: catch a half-configured deployment at startup.
  .superRefine((e, ctx) => {
    if (e.NODE_ENV !== "production") return;
    const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(e.BETTER_AUTH_URL);
    if (!local && !e.BETTER_AUTH_URL.startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_URL"], message: "Must be an https:// URL in production" });
    }
    if (e.PLAID_CLIENT_ID && e.PLAID_SECRET && !e.TOKEN_ENCRYPTION_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["TOKEN_ENCRYPTION_KEY"],
        message: "Required when Plaid is configured (access tokens are encrypted with it)",
      });
    }
    if (!local && e.INNGEST_DEV !== "1" && (!e.INNGEST_EVENT_KEY || !e.INNGEST_SIGNING_KEY)) {
      ctx.addIssue({
        code: "custom",
        path: ["INNGEST_SIGNING_KEY"],
        message: "INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY are required in production (install the Inngest Vercel integration)",
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", z.treeifyError(parsed.error));
  throw new Error("Invalid environment variables. Check your .env file against .env.example.");
}

export const env = parsed.data;
