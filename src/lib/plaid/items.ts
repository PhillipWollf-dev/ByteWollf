import "server-only";
import { APP_NAME } from "@/lib/app-config";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { applyAccounts, mapAccountType } from "@/lib/plaid/account-data";
import { getPlaidClient } from "@/lib/plaid/client";
import { plaidErrorCode } from "@/lib/plaid/errors";

/**
 * Everything to do with Plaid "Items" (one Item = one login at one bank).
 *
 * Every function takes the signed-in user's id and scopes every database
 * read and write to it. The callers (Server Actions) get that id from the
 * verified session, never from the browser.
 */

// ── Link token ─────────────────────────────────────────────────────────

/**
 * Step 1 of connecting a bank: a short-lived (4 hour), single-use token
 * that lets the browser open Plaid Link for this specific user.
 *
 * Products:
 *  - transactions: required — the core of this app. Only banks that
 *    support it are shown. Balances come with every product.
 *  - liabilities: optional — loan/credit details where the bank supports
 *    them; never blocks a bank from appearing.
 *  We deliberately do NOT request Auth (account & routing numbers): this
 *  app never moves money, so it shouldn't hold that data.
 */
/**
 * Optional URLs on every link token:
 * - webhook (Phase 9): where Plaid tells us about new transactions and
 *   connection problems.
 * - redirect_uri (Phase 10): where banks that sign in with OAuth (Chase,
 *   Wells Fargo, …) send the user back to — our /oauth-return page.
 */
function linkUrls() {
  return {
    ...(env.PLAID_WEBHOOK_URL ? { webhook: env.PLAID_WEBHOOK_URL } : {}),
    ...(env.PLAID_REDIRECT_URI ? { redirect_uri: env.PLAID_REDIRECT_URI } : {}),
  };
}

export async function createLinkToken(userId: string): Promise<string> {
  const response = await getPlaidClient().link.createToken({
    client_name: APP_NAME,
    language: "en",
    country_codes: ["US"],
    user: { client_user_id: userId }, // our internal id; never an email or name
    products: ["transactions"],
    optional_products: ["liabilities"],
    transactions: { days_requested: 730 }, // ask for up to 2 years of history
    ...linkUrls(),
  });
  return response.link_token;
}

/**
 * A link token for Plaid Link "update mode": instead of connecting a new
 * bank, Link opens straight onto the existing connection so the user can
 * sign in again (expired password, new MFA, consent renewal).
 *
 * Passing the access token is what selects update mode, and it stays on
 * the server: the browser only ever receives the resulting link token.
 * No `products` list: they're already set on the Item.
 * Returns null if the Item doesn't exist or isn't this user's.
 */
export async function createUpdateLinkToken(userId: string, itemId: string): Promise<string | null> {
  const item = await prisma.plaidItem.findFirst({
    where: { id: itemId, userId },
    select: { encryptedAccessToken: true },
  });
  if (!item) return null;

  const response = await getPlaidClient().link.createToken({
    client_name: APP_NAME,
    language: "en",
    country_codes: ["US"],
    user: { client_user_id: userId },
    access_token: decryptSecret(item.encryptedAccessToken),
    ...linkUrls(),
  });
  return response.link_token;
}

// ── Public token exchange ──────────────────────────────────────────────

export class DuplicateConnectionError extends Error {
  constructor(public institutionName: string) {
    super(`${institutionName} is already connected.`);
    this.name = "DuplicateConnectionError";
  }
}

async function fetchInstitution(institutionId: string) {
  try {
    const { institution } = await getPlaidClient().institutions.getById({
      institution_id: institutionId,
      country_codes: ["US"],
      options: { include_optional_metadata: true },
    });
    return institution;
  } catch {
    return null; // Branding is nice-to-have; never fail a connection over it.
  }
}

/**
 * Step 2: the browser hands us a `public_token` from Plaid Link. We swap it
 * for a permanent `access_token`, encrypt that, and save the Item plus its
 * accounts. Nothing from the browser is trusted except the token itself:
 * institution and account details are fetched from Plaid server-side.
 */
export async function connectItem(userId: string, publicToken: string) {
  const plaid = getPlaidClient();
  const { access_token: accessToken, item_id: plaidItemId } = await plaid.item.exchangePublicToken({
    public_token: publicToken,
  });

  try {
    const { accounts, item } = await plaid.accounts.get({ access_token: accessToken });
    const institution = item.institution_id ? await fetchInstitution(item.institution_id) : null;
    const institutionName = institution?.name ?? item.institution_name ?? "Unknown institution";

    // Plaid best practice: don't let the same bank login be linked twice
    // (it would double-count every balance and transaction).
    if (item.institution_id) {
      const existing = await prisma.financialAccount.findMany({
        where: { userId, item: { institutionId: item.institution_id } },
        select: { name: true, mask: true, type: true },
      });
      const isDuplicate = accounts.some((a) =>
        existing.some((e) => e.mask === a.mask && e.name === a.name && e.type === mapAccountType(a.type)),
      );
      if (isDuplicate) throw new DuplicateConnectionError(institutionName);
    }

    // One transaction: either the Item, its accounts and first balance
    // snapshots are all saved, or none of them are.
    const saved = await prisma.$transaction(async (tx) => {
      const created = await tx.plaidItem.create({
        data: {
          userId,
          plaidItemId,
          encryptedAccessToken: encryptSecret(accessToken),
          institutionId: item.institution_id ?? null,
          institutionName,
          institutionLogo: institution?.logo ?? null,
          institutionColor: institution?.primary_color ?? null,
          consentExpiresAt: item.consent_expiration_time ? new Date(item.consent_expiration_time) : null,
          lastSyncedAt: new Date(),
        },
        select: { id: true },
      });
      const result = await applyAccounts(tx, userId, created.id, accounts);
      return { id: created.id, accountCount: result.total };
    });

    return { itemId: saved.id, institutionName, accountCount: saved.accountCount };
  } catch (error) {
    // Saving failed (or it was a duplicate): remove the new Item at Plaid so
    // we don't leave an orphaned connection that we can no longer reach.
    await plaid.item.remove({ access_token: accessToken }).catch(() => undefined);
    throw error;
  }
}

// ── Disconnect ─────────────────────────────────────────────────────────

/**
 * Revokes the access token at Plaid, then deletes the Item. Database
 * cascades delete its accounts and their transactions too; its debts are
 * deleted explicitly (a debt only loses its account link on cascade).
 * Returns false if the Item doesn't exist or isn't this user's.
 */
export async function disconnectItem(userId: string, itemId: string): Promise<boolean> {
  const item = await prisma.plaidItem.findFirst({
    where: { id: itemId, userId },
    select: { id: true, encryptedAccessToken: true },
  });
  if (!item) return false;

  try {
    await getPlaidClient().item.remove({ access_token: decryptSecret(item.encryptedAccessToken) });
  } catch (error) {
    // Already gone at Plaid? Then just clean up our side.
    const code = plaidErrorCode(error);
    if (code !== "ITEM_NOT_FOUND" && code !== "INVALID_ACCESS_TOKEN") throw error;
  }

  // Debts linked to these accounts came from the bank, so they go too
  // (otherwise they'd be left behind with no account).
  await prisma.$transaction([
    prisma.loan.deleteMany({ where: { userId, source: "PLAID", account: { itemId: item.id } } }),
    prisma.plaidItem.delete({ where: { id: item.id } }),
  ]);
  return true;
}

/**
 * Disconnects every bank for a user — used when they delete their account.
 * Each access token is revoked at Plaid first, so no connection outlives
 * the account. Throws (and deletes nothing more) if Plaid can't be reached;
 * the caller should then abort the account deletion and let the user retry.
 */
export async function disconnectAllItems(userId: string): Promise<number> {
  const items = await prisma.plaidItem.findMany({ where: { userId }, select: { id: true } });
  for (const item of items) await disconnectItem(userId, item.id);
  return items.length;
}

// ── Read model for the Accounts page ───────────────────────────────────

export async function getConnections(userId: string) {
  const items = await prisma.plaidItem.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      institutionName: true,
      institutionLogo: true,
      institutionColor: true,
      status: true,
      errorCode: true,
      consentExpiresAt: true,
      lastSyncedAt: true,
      createdAt: true,
      transactionsCursor: true,
      accounts: {
        // Open accounts first, then by type and name.
        orderBy: [{ closedAt: { sort: "asc", nulls: "first" } }, { type: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          officialName: true,
          mask: true,
          type: true,
          subtype: true,
          currentBalance: true,
          availableBalance: true,
          creditLimit: true,
          isoCurrencyCode: true,
          isHidden: true,
          closedAt: true,
        },
      },
    },
  });

  // Decimal → number at the edge, so the result is plain serialisable data.
  return items.map(({ transactionsCursor, ...item }) => ({
    ...item,
    // The cursor itself stays on the server; the page only needs to know
    // whether the first transaction import has happened.
    transactionsImported: transactionsCursor !== null,
    accounts: item.accounts.map((a) => ({
      ...a,
      currentBalance: a.currentBalance === null ? null : Number(a.currentBalance),
      availableBalance: a.availableBalance === null ? null : Number(a.availableBalance),
      creditLimit: a.creditLimit === null ? null : Number(a.creditLimit),
    })),
  }));
}

export type Connection = Awaited<ReturnType<typeof getConnections>>[number];
