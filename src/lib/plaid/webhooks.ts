import "server-only";
import { z } from "zod";
import type { ItemStatus } from "@/generated/prisma/enums";
import { inngest, itemSyncRequested } from "@/inngest/client";
import { prisma } from "@/lib/db";
import { getPlaidClient } from "@/lib/plaid/client";
import { planWebhook, type WebhookPayload } from "@/lib/plaid/webhook-plan";
import type { PlaidJWK } from "@/lib/plaid/webhook-verify";

/**
 * Acting on a verified Plaid webhook.
 *
 * Webhooks only *tell* us something changed; they carry no account or
 * transaction data. So the work is small and fast:
 *   - "new data ready"      → queue a background sync (Inngest)
 *   - "connection problem"  → save the new status, so Accounts shows Reconnect
 * The route answers Plaid within milliseconds; the sync itself runs in the
 * background job, where it can retry.
 */

const payloadSchema = z.looseObject({
  webhook_type: z.string(),
  webhook_code: z.string(),
  item_id: z.string().optional(),
  error: z.looseObject({ error_code: z.string().optional() }).nullish(),
  consent_expiration_time: z.string().nullish(),
});

export function parseWebhook(json: unknown): WebhookPayload | null {
  const parsed = payloadSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export type Enqueue = (itemId: string) => Promise<void>;

/** Queues a forced sync: Plaid just told us there's new data. */
export const enqueueSync: Enqueue = async (itemId) => {
  await inngest.send(itemSyncRequested.create({ itemId, reason: "webhook", force: true }));
};

export type WebhookOutcome = { handled: string };

export async function handlePlaidWebhook(payload: WebhookPayload, enqueue: Enqueue = enqueueSync): Promise<WebhookOutcome> {
  const plan = planWebhook(payload);
  const label = `${payload.webhook_type}/${payload.webhook_code}`;
  if (plan.kind === "ignore") return { handled: `ignored ${label} (${plan.reason})` };
  if (!payload.item_id) return { handled: `ignored ${label} (no item)` };

  // Plaid's item_id → our row. The owner comes from our database, not from the webhook.
  const item = await prisma.plaidItem.findUnique({ where: { plaidItemId: payload.item_id }, select: { id: true, status: true } });
  // Unknown item: disconnected in the meantime, or not ours. Answer 200 so Plaid doesn't retry.
  if (!item) return { handled: `ignored ${label} (unknown item)` };

  if (plan.status) {
    const data: { status: ItemStatus; errorCode?: string | null; consentExpiresAt?: Date | null } = { status: plan.status };
    if (plan.errorCode !== undefined) data.errorCode = plan.errorCode;
    if (plan.consentExpiresAt !== undefined) data.consentExpiresAt = plan.consentExpiresAt;
    // A revoked connection stays revoked; only reconnecting the bank fixes it.
    if (item.status !== "REVOKED" || plan.status === "REVOKED") {
      await prisma.plaidItem.update({ where: { id: item.id }, data });
    }
  }
  if (plan.sync) await enqueue(item.id);

  console.info(`[plaid] webhook ${label} item=${item.id}${plan.status ? ` status=${plan.status}` : ""}${plan.sync ? " sync queued" : ""}`);
  return { handled: label };
}

// ── Plaid's signing keys ───────────────────────────────────────────────

/**
 * Plaid rotates its webhook signing keys rarely, so keep each one for an
 * hour instead of asking Plaid on every webhook.
 */
const KEY_CACHE_MS = 60 * 60 * 1000;
const keyCache = new Map<string, { key: PlaidJWK; fetchedAt: number }>();

export async function fetchPlaidVerificationKey(kid: string): Promise<PlaidJWK | null> {
  const cached = keyCache.get(kid);
  if (cached && Date.now() - cached.fetchedAt < KEY_CACHE_MS) return cached.key;
  try {
    const { key } = await getPlaidClient().webhook.getVerificationKey({ key_id: kid });
    const jwk = key as unknown as PlaidJWK;
    keyCache.set(kid, { key: jwk, fetchedAt: Date.now() });
    return jwk;
  } catch {
    return null; // unknown key id (or Plaid unreachable): treat the webhook as unverified
  }
}
