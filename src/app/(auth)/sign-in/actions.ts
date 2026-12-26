"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { DEMO_EMAIL } from "@/lib/demo-user";
import { demoPassword, ensureDemoUser } from "@/lib/user-accounts";

/**
 * "Explore with sample data" (D25): signs the visitor into the shared,
 * read-only demo account. The demo password never leaves the server; the
 * `nextCookies` plugin puts the session cookie on this action's response.
 */
export async function demoSignInAction(): Promise<{ ok: false; error: string }> {
  try {
    await ensureDemoUser();
    await auth.api.signInEmail({
      body: { email: DEMO_EMAIL, password: demoPassword(), rememberMe: false },
      headers: await headers(),
    });
  } catch (error) {
    console.error("[demo-sign-in] failed", { error: String(error) });
    return { ok: false, error: "The demo isn't available right now. Please try again in a minute." };
  }
  redirect("/dashboard");
}
