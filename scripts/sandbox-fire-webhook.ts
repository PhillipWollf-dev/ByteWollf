/**
 * Sandbox only: asks Plaid to send a webhook for your most recently
 * connected bank, to test the webhook route end to end. Plaid sends it to
 * the bank's webhook URL, so PLAID_WEBHOOK_URL must be a public HTTPS
 * address that reaches your app (e.g. a tunnel; see docs/phase-9-guide.md).
 *
 * Run:  npm run sandbox:fire-webhook                         (new transactions)
 *       npm run sandbox:fire-webhook -- ERROR                (login expired)
 *       npm run sandbox:fire-webhook -- LOGIN_REPAIRED
 *       npm run sandbox:fire-webhook -- PENDING_EXPIRATION
 */
import "dotenv/config";
import type { Plaid } from "plaid";

type FireRequest = Parameters<import("plaid").PlaidClient["sandbox"]["fireItemWebhook"]>[0];

const ALLOWED = ["SYNC_UPDATES_AVAILABLE", "ERROR", "LOGIN_REPAIRED", "PENDING_EXPIRATION", "USER_PERMISSION_REVOKED", "NEW_ACCOUNTS_AVAILABLE"];

async function main() {
  const { env } = await import("@/lib/env");
  if (env.PLAID_ENV !== "sandbox") throw new Error("Refusing to run: PLAID_ENV must be 'sandbox'.");
  if (!env.PLAID_WEBHOOK_URL) throw new Error("Set PLAID_WEBHOOK_URL first (Plaid can't reach localhost).");
  const code = process.argv[2] ?? "SYNC_UPDATES_AVAILABLE";
  if (!ALLOWED.includes(code)) throw new Error(`Unknown webhook code. Use one of: ${ALLOWED.join(", ")}`);

  const { prisma } = await import("@/lib/db");
  const { decryptSecret } = await import("@/lib/crypto");
  const { getPlaidClient } = await import("@/lib/plaid/client");
  const item = await prisma.plaidItem.findFirst({ orderBy: { createdAt: "desc" }, select: { institutionName: true, encryptedAccessToken: true } });
  if (!item) throw new Error("No connected banks found.");

  const access_token = decryptSecret(item.encryptedAccessToken);
  // Make sure Plaid knows where to send it (banks connected before the URL was set).
  await getPlaidClient().item.updateWebhook({ access_token, webhook: env.PLAID_WEBHOOK_URL });
  await getPlaidClient().sandbox.fireItemWebhook({
    access_token,
    webhook_code: code as FireRequest["webhook_code"],
    ...(code === "SYNC_UPDATES_AVAILABLE" ? { webhook_type: "TRANSACTIONS" as Plaid.WebhookType } : {}),
  });
  console.log(`Plaid is sending ${code} for ${item.institutionName} to ${env.PLAID_WEBHOOK_URL}`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error("FAILED:", error instanceof Error ? error.message : error);
  process.exit(1);
});
