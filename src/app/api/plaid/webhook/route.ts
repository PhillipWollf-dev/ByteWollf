import { missingPlaidConfig } from "@/lib/plaid/client";
import { fetchPlaidVerificationKey, handlePlaidWebhook, parseWebhook } from "@/lib/plaid/webhooks";
import { verifyPlaidWebhook, WebhookVerificationError } from "@/lib/plaid/webhook-verify";

/**
 * POST /api/plaid/webhook — where Plaid tells us about new transactions
 * and connection problems.
 *
 * This route is public (Plaid has no session cookie), so it trusts
 * nothing until the signature checks out. Responses are short and never
 * echo the request: a stranger learns nothing from probing it.
 *
 *   200  verified (handled or deliberately ignored)
 *   401  not signed by Plaid
 *   503  we couldn't queue the work; Plaid will retry the webhook later
 */

const MAX_BODY_BYTES = 64 * 1024; // real webhooks are a few hundred bytes

export async function POST(request: Request) {
  if (missingPlaidConfig().length > 0) return Response.json({ error: "not configured" }, { status: 503 });

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return Response.json({ error: "too large" }, { status: 413 });
  // Verify against the exact bytes Plaid sent: re-serialized JSON would hash differently.
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) return Response.json({ error: "too large" }, { status: 413 });

  try {
    await verifyPlaidWebhook(rawBody, request.headers.get("plaid-verification"), fetchPlaidVerificationKey);
  } catch (error) {
    const reason = error instanceof WebhookVerificationError ? error.message : "verification failed";
    console.warn(`[plaid] webhook rejected: ${reason}`);
    return Response.json({ error: "invalid signature" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return Response.json({ ok: true }); // signed but unreadable: nothing to do, don't make Plaid retry
  }
  const payload = parseWebhook(json);
  if (!payload) return Response.json({ ok: true });

  try {
    await handlePlaidWebhook(payload);
  } catch {
    console.error(`[plaid] webhook ${payload.webhook_type}/${payload.webhook_code} could not be processed`);
    return Response.json({ error: "try again later" }, { status: 503 });
  }
  return Response.json({ ok: true });
}
