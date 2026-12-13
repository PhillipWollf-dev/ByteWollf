import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { APP_NAME } from "@/lib/app-config";
import { APIError } from "better-auth/api";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { disconnectAllItems } from "@/lib/plaid/items";

/**
 * Server-side authentication configuration (Better Auth).
 *
 * - Users, sessions and credentials live in our own Postgres database
 *   (via the Prisma adapter), so every financial record can reference
 *   a real `User` row with a foreign key.
 * - Sessions are stored in the database and referenced by an HTTP-only,
 *   signed cookie. Because every request checks the database, a session
 *   can be revoked instantly (e.g. "sign out everywhere").
 * - Passwords are hashed with scrypt by Better Auth; we never see them.
 */
export const auth = betterAuth({
  appName: APP_NAME,
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
  },

  user: {
    // Settings → Delete account. The browser must send the current password
    // (re-authentication), and the endpoint is rate-limited below.
    deleteUser: {
      enabled: true,
      // Revoke every bank connection at Plaid BEFORE the user row is deleted
      // (the database cascade then removes all their financial data). If
      // Plaid can't be reached we abort, so no live access token is orphaned.
      beforeDelete: async (user) => {
        try {
          await disconnectAllItems(user.id);
        } catch (error) {
          console.error("[account-deletion] could not disconnect banks", { userId: user.id, error: String(error) });
          throw new APIError("SERVICE_UNAVAILABLE", {
            message: "We couldn't disconnect your banks at Plaid, so nothing was deleted. Please try again in a few minutes.",
          });
        }
      },
    },
  },

  // Server-side validation for profile fields (sign-up and Settings).
  databaseHooks: {
    user: {
      create: { before: async (user) => ({ data: { ...user, name: validName(user.name) } }) },
      update: {
        before: async (user) =>
          user.name === undefined ? undefined : { data: { ...user, name: validName(user.name) } },
      },
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh expiry at most once a day
    // Sensitive actions (e.g. deleting the account) require a session
    // created within the last 15 minutes.
    freshAge: 60 * 15,
  },

  // Brute-force protection for sign-in/sign-up. Stored in Postgres so
  // limits hold across serverless instances on Vercel.
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60 * 10, max: 5 },
      // Both check the current password, so limit guessing.
      "/change-password": { window: 60, max: 5 },
      "/delete-user": { window: 60, max: 5 },
    },
  },

  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
  },

  // `nextCookies` lets Server Actions set auth cookies. It must be last.
  plugins: [nextCookies()],
});

/** Trims a display name and enforces 1–100 characters. */
function validName(name: unknown): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed.length < 1 || trimmed.length > 100) {
    throw new APIError("BAD_REQUEST", { message: "Name must be between 1 and 100 characters." });
  }
  return trimmed;
}

export type Session = typeof auth.$Infer.Session;
