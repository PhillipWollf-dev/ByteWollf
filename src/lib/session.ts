import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

/**
 * Data Access Layer for authentication.
 *
 * Every Server Component, Server Action and Route Handler that touches
 * user data calls `requireUser()` first and then filters every database
 * query by the returned `user.id`. This is the real security boundary —
 * `proxy.ts` only does a fast, optimistic redirect.
 *
 * `cache()` de-duplicates the lookup within one request, so a layout and
 * a page can both call it without hitting the database twice.
 */
export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

export async function requireUser() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session.user;
}
