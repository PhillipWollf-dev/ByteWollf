import "server-only";
import type { Plaid } from "plaid";
import type { Prisma } from "@/generated/prisma/client";
import type { AccountType } from "@/generated/prisma/enums";
import { parseISODate, todayISO } from "@/lib/dates";

/**
 * Turning Plaid account data into database rows.
 *
 * Used both when a bank is first connected and on every refresh, so both
 * paths save accounts in exactly the same way.
 */

export function mapAccountType(type: Plaid.AccountType): AccountType {
  switch (type) {
    case "depository":
      return "DEPOSITORY";
    case "credit":
      return "CREDIT";
    case "loan":
      return "LOAN";
    case "investment":
      return "INVESTMENT";
    default:
      return "OTHER";
  }
}

/** Plaid sends JSON numbers; Prisma Decimal accepts strings exactly. */
const money = (value: number | null | undefined) => (value == null ? null : String(value));

function accountData(account: Plaid.AccountBase, now: Date) {
  return {
    name: account.name,
    officialName: account.official_name ?? null,
    mask: account.mask ?? null,
    type: mapAccountType(account.type),
    subtype: account.subtype ?? null,
    currentBalance: money(account.balances.current),
    availableBalance: money(account.balances.available),
    creditLimit: money(account.balances.limit),
    isoCurrencyCode: account.balances.iso_currency_code ?? account.balances.unofficial_currency_code ?? "USD",
    balanceUpdatedAt: now,
  };
}

export interface ApplyAccountsResult {
  total: number;
  added: number;
  closed: number;
}

/**
 * Makes our copy of one Item's accounts match what Plaid just returned:
 *
 *  - known accounts  → balances and names updated (and re-opened if they
 *                      had been marked closed)
 *  - new accounts    → created (e.g. the user opened a new card)
 *  - missing ones    → marked closed, NOT deleted: Plaid only returns open
 *                      accounts, and deleting would wipe their history
 *
 * Then records today's balance for each account in `balance_snapshot`.
 * There's one row per account per day (a unique constraint), so refreshing
 * five times today just overwrites today's row. These rows become the
 * "balance over time" and "net worth over time" charts in Phase 8.
 *
 * Must run inside a transaction so a failure halfway leaves nothing
 * half-updated.
 */
export async function applyAccounts(
  tx: Prisma.TransactionClient,
  userId: string,
  itemId: string,
  plaidAccounts: Plaid.AccountBase[],
): Promise<ApplyAccountsResult> {
  const now = new Date();
  const today = parseISODate(todayISO());

  // Scoped to this user's Item: we only ever touch rows we own.
  const existing = await tx.financialAccount.findMany({
    where: { userId, itemId },
    select: { id: true, plaidAccountId: true, closedAt: true },
  });
  const byPlaidId = new Map(existing.map((a) => [a.plaidAccountId, a]));
  const returnedIds = new Set(plaidAccounts.map((a) => a.account_id));

  let added = 0;
  for (const account of plaidAccounts) {
    const data = accountData(account, now);
    const known = byPlaidId.get(account.account_id);

    const saved = known
      ? await tx.financialAccount.update({
          where: { id: known.id },
          data: { ...data, closedAt: null },
          select: { id: true },
        })
      : await tx.financialAccount.create({
          data: { ...data, userId, itemId, plaidAccountId: account.account_id, source: "PLAID" },
          select: { id: true },
        });
    if (!known) added++;

    if (data.currentBalance !== null) {
      await tx.balanceSnapshot.upsert({
        where: { accountId_date: { accountId: saved.id, date: today } },
        create: {
          userId,
          accountId: saved.id,
          date: today,
          currentBalance: data.currentBalance,
          availableBalance: data.availableBalance,
        },
        update: { currentBalance: data.currentBalance, availableBalance: data.availableBalance },
      });
    }
  }

  const disappeared = existing.filter((a) => a.plaidAccountId && !returnedIds.has(a.plaidAccountId) && !a.closedAt);
  if (disappeared.length > 0) {
    await tx.financialAccount.updateMany({
      where: { userId, id: { in: disappeared.map((a) => a.id) } },
      data: { closedAt: now },
    });
  }

  return { total: plaidAccounts.length, added, closed: disappeared.length };
}
