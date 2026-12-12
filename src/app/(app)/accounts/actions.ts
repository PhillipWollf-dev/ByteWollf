"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toPlaidFailure } from "@/lib/plaid/errors";
import { connectItem, createLinkToken, disconnectItem, DuplicateConnectionError } from "@/lib/plaid/items";
import { requireUser } from "@/lib/session";

/**
 * Server Actions for bank connections.
 *
 * "use server" turns each exported function into a POST endpoint the
 * browser can call like a normal async function. Because anyone can call
 * an endpoint, every action:
 *   1. re-checks the session (`requireUser`) — never trusts the page,
 *   2. validates its arguments with Zod,
 *   3. returns a plain { ok, ... } result instead of throwing, so the UI
 *      gets a readable message (thrown errors are hidden in production).
 */

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export async function createLinkTokenAction(): Promise<ActionResult<{ linkToken: string }>> {
  const user = await requireUser();
  try {
    return { ok: true, data: { linkToken: await createLinkToken(user.id) } };
  } catch (error) {
    return { ok: false, error: toPlaidFailure(error, "link token").userMessage };
  }
}

const publicTokenSchema = z.string().trim().min(1).max(500).startsWith("public-");

export async function exchangePublicTokenAction(
  publicToken: string,
): Promise<ActionResult<{ institutionName: string; accountCount: number }>> {
  const user = await requireUser();
  const parsed = publicTokenSchema.safeParse(publicToken);
  if (!parsed.success) return { ok: false, error: "Invalid connection token. Please try again." };

  try {
    const { institutionName, accountCount } = await connectItem(user.id, parsed.data);
    revalidatePath("/accounts");
    revalidatePath("/dashboard");
    return { ok: true, data: { institutionName, accountCount } };
  } catch (error) {
    if (error instanceof DuplicateConnectionError) {
      return { ok: false, error: `${error.institutionName} is already connected. Disconnect it first to reconnect.` };
    }
    return { ok: false, error: toPlaidFailure(error, "token exchange").userMessage };
  }
}

const itemIdSchema = z.cuid();

export async function disconnectItemAction(itemId: string): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = itemIdSchema.safeParse(itemId);
  if (!parsed.success) return { ok: false, error: "Connection not found." };

  try {
    const removed = await disconnectItem(user.id, parsed.data);
    if (!removed) return { ok: false, error: "Connection not found." };
    revalidatePath("/accounts");
    revalidatePath("/dashboard");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toPlaidFailure(error, "disconnect").userMessage };
  }
}
