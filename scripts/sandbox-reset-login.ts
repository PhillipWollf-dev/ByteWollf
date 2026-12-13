/**
 * Sandbox only: simulates a bank login expiring, so you can test the
 * "Sign-in required" → Reconnect flow.
 *
 * Run:  npm run sandbox:reset-login                 (most recently connected bank)
 *       npm run sandbox:reset-login -- you@example.com   (that user's latest bank)
 *
 * Afterwards, wait a minute (refresh cooldown) and click Refresh all.
 */
import "dotenv/config";

async function main() {
  const { env } = await import("@/lib/env");
  if (env.PLAID_ENV !== "sandbox") throw new Error("Refusing to run: PLAID_ENV must be 'sandbox'.");

  const { prisma } = await import("@/lib/db");
  const { decryptSecret } = await import("@/lib/crypto");
  const { getPlaidClient } = await import("@/lib/plaid/client");

  const email = process.argv[2];
  const item = await prisma.plaidItem.findFirst({
    where: email ? { user: { email } } : undefined,
    orderBy: { createdAt: "desc" },
    select: { institutionName: true, encryptedAccessToken: true, user: { select: { email: true } } },
  });
  if (!item) throw new Error(email ? `No connected bank for ${email}.` : "No connected banks found.");

  await getPlaidClient().sandbox.resetItemLogin({ access_token: decryptSecret(item.encryptedAccessToken) });
  console.log(`Login reset for ${item.institutionName} (${item.user.email}).`);
  console.log("Wait a minute, then click Refresh all on the Accounts page.");
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error("FAILED:", error instanceof Error ? error.message : error);
  process.exit(1);
});
