import "server-only";
import { prisma } from "@/lib/db";
import type { Account } from "@/lib/finance/types";

/**
 * The user's accounts that count toward totals: not hidden, not closed.
 * Returned in the plain `Account` shape the dashboard components already
 * use (numbers instead of Decimals), so the dashboard works unchanged.
 */
export async function getUserAccounts(userId: string): Promise<Account[]> {
  const rows = await prisma.financialAccount.findMany({
    where: { userId, isHidden: false, closedAt: null },
    orderBy: [{ type: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      mask: true,
      type: true,
      subtype: true,
      currentBalance: true,
      availableBalance: true,
      creditLimit: true,
      isoCurrencyCode: true,
      item: { select: { institutionName: true } },
    },
  });

  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    institutionName: a.item?.institutionName ?? "Manual",
    mask: a.mask,
    type: a.type,
    subtype: a.subtype,
    // A missing balance (rare: some banks don't report one) counts as 0.
    currentBalance: a.currentBalance === null ? 0 : Number(a.currentBalance),
    availableBalance: a.availableBalance === null ? null : Number(a.availableBalance),
    creditLimit: a.creditLimit === null ? null : Number(a.creditLimit),
    currency: a.isoCurrencyCode,
  }));
}

/**
 * Hide or show an account. `updateMany` with both id AND userId means the
 * update silently matches nothing if the account belongs to someone else.
 * Returns whether an account was updated.
 */
export async function setAccountHidden(userId: string, accountId: string, hidden: boolean): Promise<boolean> {
  const { count } = await prisma.financialAccount.updateMany({
    where: { id: accountId, userId },
    data: { isHidden: hidden },
  });
  return count > 0;
}
