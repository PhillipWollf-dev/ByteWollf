/**
 * Points every connected bank at PLAID_WEBHOOK_URL.
 *
 * New connections get the URL automatically (it's in the link token). Run
 * this once after you set or change PLAID_WEBHOOK_URL, for banks that were
 * connected before. Plaid confirms with a WEBHOOK_UPDATE_ACKNOWLEDGED webhook.
 *
 * Run:  npm run plaid:set-webhook
 */
import "dotenv/config";

async function main() {
  const { env } = await import("@/lib/env");
  if (!env.PLAID_WEBHOOK_URL) throw new Error("Set PLAID_WEBHOOK_URL in .env first.");

  const { prisma } = await import("@/lib/db");
  const { decryptSecret } = await import("@/lib/crypto");
  const { getPlaidClient } = await import("@/lib/plaid/client");
  const { toPlaidFailure } = await import("@/lib/plaid/errors");

  const items = await prisma.plaidItem.findMany({
    where: { status: { not: "REVOKED" } },
    select: { id: true, institutionName: true, encryptedAccessToken: true },
  });
  let updated = 0;
  for (const item of items) {
    try {
      await getPlaidClient().item.updateWebhook({
        access_token: decryptSecret(item.encryptedAccessToken),
        webhook: env.PLAID_WEBHOOK_URL,
      });
      updated++;
    } catch (error) {
      console.log(`  ${item.institutionName ?? item.id}: ${toPlaidFailure(error, "update webhook").code}`);
    }
  }
  console.log(`Webhook URL set on ${updated} of ${items.length} connections → ${env.PLAID_WEBHOOK_URL}`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error("FAILED:", error instanceof Error ? error.message : error);
  process.exit(1);
});
