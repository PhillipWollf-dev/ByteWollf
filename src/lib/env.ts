import "server-only";
import { z } from "zod";

/**
 * Server-side environment variables, validated once at startup.
 *
 * Why: a missing or malformed secret should fail loudly at boot,
 * not halfway through a request with a confusing error. Importing
 * `server-only` makes the build fail if a client component ever
 * imports this file, so secrets cannot leak into browser bundles.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters (use `openssl rand -base64 32`)"),
  BETTER_AUTH_URL: z.url(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", z.treeifyError(parsed.error));
  throw new Error("Invalid environment variables. Check your .env file against .env.example.");
}

export const env = parsed.data;
