import "server-only";
import { createHmac } from "node:crypto";
import { auth } from "@/lib/auth";
import { env } from "@/lib/env";
import { DEMO_EMAIL, DEMO_NAME } from "@/lib/demo-user";

/**
 * Creating accounts now that public sign-up is off (D25).
 *
 * Better Auth's sign-up endpoint is disabled, so accounts are created here,
 * on the server, with Better Auth's own internals: the same scrypt password
 * hashing and the same `user` + `account` rows a normal sign-up makes.
 */

export async function createCredentialUser(input: { email: string; name: string; password: string }) {
  const ctx = await auth.$context;
  const email = input.email.trim().toLowerCase();
  if (await ctx.internalAdapter.findUserByEmail(email)) {
    throw new Error(`An account for ${email} already exists.`);
  }
  const user = await ctx.internalAdapter.createUser(
    { email, name: input.name, emailVerified: true },
    { method: "email-password" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash(input.password),
  });
  return user;
}

/**
 * The demo account's password. It's derived from BETTER_AUTH_SECRET, so it
 * exists only on the server, is never shown to anyone, and needs no extra
 * environment variable. Visitors sign in through `demoSignInAction` instead.
 */
export function demoPassword(): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET).update("bytewollf-demo-account").digest("hex");
}

/**
 * Makes sure the demo account exists and its password matches the current
 * secret (it changes if BETTER_AUTH_SECRET is rotated).
 */
export async function ensureDemoUser(): Promise<void> {
  const ctx = await auth.$context;
  const existing = await ctx.internalAdapter.findUserByEmail(DEMO_EMAIL, { includeAccounts: true });
  if (!existing) {
    await createCredentialUser({ email: DEMO_EMAIL, name: DEMO_NAME, password: demoPassword() });
    return;
  }
  const credential = existing.accounts.find((a) => a.providerId === "credential");
  const matches = credential?.password ? await ctx.password.verify({ hash: credential.password, password: demoPassword() }) : false;
  if (!matches) {
    const hash = await ctx.password.hash(demoPassword());
    if (credential) await ctx.internalAdapter.updatePassword(existing.user.id, hash);
    else
      await ctx.internalAdapter.linkAccount({
        userId: existing.user.id,
        providerId: "credential",
        accountId: existing.user.id,
        password: hash,
      });
  }
}
