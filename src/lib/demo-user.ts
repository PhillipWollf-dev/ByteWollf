/**
 * The public demo account (D25).
 *
 * The sign-in page has an "Explore with sample data" button that signs a
 * visitor into this one shared account. It has no bank connections, so every
 * page shows the built-in sample data.
 *
 * Because everyone shares it, the account is READ-ONLY, enforced on the
 * server (never just by hiding buttons):
 *   - every Server Action that changes data returns DEMO_READ_ONLY,
 *   - Better Auth blocks the account endpoints in DEMO_BLOCKED_AUTH_PATHS
 *     (see the `hooks.before` in `src/lib/auth.ts`).
 *
 * This file has no imports so both `auth.ts` and the actions can use it
 * without an import cycle.
 */

/** example.com is reserved for examples, so it can never be a real person's address. */
export const DEMO_EMAIL = "demo@example.com";
export const DEMO_NAME = "Demo User";

export const DEMO_READ_ONLY_MESSAGE =
  "The demo account is read-only, so changes aren't saved. Everything you see is sample data.";

export const DEMO_READ_ONLY = { ok: false as const, error: DEMO_READ_ONLY_MESSAGE };

export function isDemoUser(user: { email: string }): boolean {
  return user.email.toLowerCase() === DEMO_EMAIL;
}

/** Better Auth endpoints the demo account may not call. */
export const DEMO_BLOCKED_AUTH_PATHS = new Set([
  "/update-user",
  "/change-email",
  "/change-password",
  "/set-password",
  "/delete-user",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
]);
