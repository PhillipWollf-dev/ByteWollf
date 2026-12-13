import "server-only";
import type { LoanType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { addMonths, parseISODate, todayISO, toISODate } from "@/lib/dates";
import { sumMoney } from "@/lib/finance/calculations";
import { estimateCardMinimum, payoffEstimate } from "@/lib/finance/payoff";
import { nextOccurrence } from "@/lib/finance/recurring-detection";

/**
 * Debts (loans and credit cards) for the pages, and the user's edits.
 * Every function is scoped to one user.
 */

export const REVOLVING: readonly LoanType[] = ["CREDIT_CARD", "LINE_OF_CREDIT"];

export interface DebtRow {
  id: string;
  name: string;
  lender: string | null;
  loanType: LoanType;
  source: "PLAID" | "MANUAL";
  accountId: string | null;
  accountLabel: string | null;
  /** Credit cards and lines of credit: you can borrow again as you repay. */
  isRevolving: boolean;
  balance: number;
  creditLimit: number | null;
  interestRate: number | null;
  monthlyPayment: number | null;
  /** True when we estimated a card's minimum payment (the bank didn't say). */
  paymentIsEstimated: boolean;
  nextPaymentDate: string | null;
  /** True when the bank's due date had passed and we moved it forward a month at a time. */
  nextPaymentIsEstimated: boolean;
  originalPrincipal: number | null;
  originationDate: string | null;
  maturityDate: string | null;
  termMonths: number | null;
  lastPaymentAmount: number | null;
  lastPaymentDate: string | null;
  statementBalance: number | null;
  isOverdue: boolean;
  hasBankDetails: boolean;
  userModified: boolean;
  /** Paying only the current payment. null when the rate or payment is unknown. */
  payoff: { months: number | null; totalInterest: number; date: string | null } | null;
  /** Details needed for payoff estimates that are still missing. */
  missing: ("interest rate" | "payment")[];
}

const num = (d: { toString(): string } | null) => (d === null ? null : Number(d));
const iso = (d: Date | null) => (d ? toISODate(d) : null);

/**
 * The user's debts that count: manual ones, and bank ones whose account
 * isn't hidden or closed (the same rule as the balance totals).
 */
export async function getDebts(userId: string, today = todayISO()): Promise<DebtRow[]> {
  const loans = await prisma.loan.findMany({
    where: { userId, OR: [{ accountId: null, source: "MANUAL" }, { account: { isHidden: false, closedAt: null } }] },
    include: { account: { select: { name: true, mask: true, currentBalance: true, creditLimit: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  return loans
    .map((l): DebtRow => {
      const isRevolving = REVOLVING.includes(l.loanType);
      // Bank debts: the account balance is refreshed most often.
      const balance = l.account ? Math.max(0, Number(l.account.currentBalance ?? 0)) : Number(l.outstandingBalance);
      const interestRate = num(l.interestRate);

      let monthlyPayment = num(l.monthlyPayment);
      let paymentIsEstimated = false;
      if (monthlyPayment === null && isRevolving && balance > 0) {
        monthlyPayment = estimateCardMinimum(balance, interestRate ?? 0);
        paymentIsEstimated = true;
      }

      let nextPaymentDate = iso(l.nextPaymentDate);
      let nextPaymentIsEstimated = false;
      if (nextPaymentDate && nextPaymentDate < today) {
        nextPaymentDate = nextOccurrence(nextPaymentDate, "MONTHLY", today);
        nextPaymentIsEstimated = true;
      }

      const missing: DebtRow["missing"] = [];
      if (interestRate === null) missing.push("interest rate");
      if (monthlyPayment === null) missing.push("payment");

      const estimate =
        balance > 0 && interestRate !== null && monthlyPayment !== null
          ? payoffEstimate({ balance, rate: interestRate, payment: monthlyPayment })
          : null;

      return {
        id: l.id,
        name: l.name,
        lender: l.lender,
        loanType: l.loanType,
        source: l.source,
        accountId: l.accountId,
        accountLabel: l.account ? `${l.account.name}${l.account.mask ? ` ···· ${l.account.mask}` : ""}` : null,
        isRevolving,
        balance,
        creditLimit: num(l.account?.creditLimit ?? null) ?? num(l.creditLimit),
        interestRate,
        monthlyPayment,
        paymentIsEstimated,
        nextPaymentDate,
        nextPaymentIsEstimated,
        originalPrincipal: num(l.originalPrincipal),
        originationDate: iso(l.originationDate),
        maturityDate: iso(l.maturityDate),
        termMonths: l.termMonths,
        lastPaymentAmount: num(l.lastPaymentAmount),
        lastPaymentDate: iso(l.lastPaymentDate),
        statementBalance: num(l.statementBalance),
        isOverdue: l.isOverdue,
        hasBankDetails: l.hasBankDetails,
        userModified: l.userModified,
        payoff: estimate && {
          ...estimate,
          date: estimate.months === null ? null : addMonths(today, estimate.months),
        },
        missing: balance > 0 ? missing : [],
      };
    })
    .sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue) || b.balance - a.balance);
}

export interface DebtSummary {
  totalDebt: number;
  cardDebt: number;
  loanDebt: number;
  monthlyPayments: number;
  /** Balance-weighted average APR of debts with a known rate. */
  averageRate: number | null;
  /** Interest added per month at today's balances (estimate). */
  monthlyInterest: number;
  /** Card balances ÷ card limits (only cards with a limit). */
  utilization: number | null;
}

export function summarizeDebts(debts: DebtRow[]): DebtSummary {
  const owed = debts.filter((d) => d.balance > 0);
  const withRate = owed.filter((d) => d.interestRate !== null);
  const rated = sumMoney(withRate.map((d) => d.balance));
  const cardsWithLimit = owed.filter((d) => d.loanType === "CREDIT_CARD" && d.creditLimit);
  const limits = sumMoney(cardsWithLimit.map((d) => d.creditLimit!));
  return {
    totalDebt: sumMoney(owed.map((d) => d.balance)),
    cardDebt: sumMoney(owed.filter((d) => d.isRevolving).map((d) => d.balance)),
    loanDebt: sumMoney(owed.filter((d) => !d.isRevolving).map((d) => d.balance)),
    monthlyPayments: sumMoney(owed.map((d) => d.monthlyPayment ?? 0)),
    averageRate: rated > 0 ? withRate.reduce((s, d) => s + d.balance * d.interestRate!, 0) / rated : null,
    monthlyInterest: sumMoney(withRate.map((d) => (d.balance * d.interestRate!) / 1200)),
    utilization: limits > 0 ? sumMoney(cardsWithLimit.map((d) => d.balance)) / limits : null,
  };
}

// ── User edits ─────────────────────────────────────────────────────────

export interface DebtInput {
  name: string;
  loanType: LoanType;
  lender: string | null;
  interestRate: number | null;
  monthlyPayment: number | null;
  nextPaymentDate: string | null;
  originalPrincipal: number | null;
  /** Manual debts only. */
  balance?: number;
  creditLimit?: number | null;
}

const editableFields = (input: DebtInput) => ({
  name: input.name,
  loanType: input.loanType,
  lender: input.lender,
  interestRate: input.interestRate,
  monthlyPayment: input.monthlyPayment,
  nextPaymentDate: input.nextPaymentDate ? parseISODate(input.nextPaymentDate) : null,
  originalPrincipal: input.originalPrincipal,
});

export async function createManualDebt(userId: string, input: DebtInput & { balance: number }) {
  const loan = await prisma.loan.create({
    data: {
      userId,
      source: "MANUAL",
      ...editableFields(input),
      outstandingBalance: input.balance,
      creditLimit: input.creditLimit ?? null,
    },
  });
  return loan.id;
}

/**
 * Bank debts: the user can fill in or correct the details (not the
 * balance, which comes from the bank), and syncs keep their values.
 * Manual debts: everything, including the balance.
 */
export async function updateDebt(userId: string, id: string, input: DebtInput): Promise<boolean> {
  const loan = await prisma.loan.findFirst({ where: { id, userId }, select: { source: true } });
  if (!loan) return false;
  await prisma.loan.update({
    where: { id },
    data:
      loan.source === "PLAID"
        ? { ...editableFields(input), userModified: true }
        : {
            ...editableFields(input),
            ...(input.balance !== undefined ? { outstandingBalance: input.balance } : {}),
            creditLimit: input.creditLimit ?? null,
          },
  });
  return true;
}

export async function deleteManualDebt(userId: string, id: string): Promise<boolean> {
  const { count } = await prisma.loan.deleteMany({ where: { id, userId, source: "MANUAL" } });
  return count > 0;
}

/**
 * Forgets the user's edits to a bank debt. Returns the connection to
 * re-sync (so the bank's values come back), or null if not found.
 */
export async function clearDebtEdits(userId: string, id: string): Promise<string | null> {
  const loan = await prisma.loan.findFirst({
    where: { id, userId, source: "PLAID", userModified: true },
    select: { account: { select: { itemId: true } } },
  });
  if (!loan) return null;
  await prisma.loan.update({
    where: { id },
    data: {
      userModified: false,
      // Cleared here; the re-sync fills in whatever the bank has.
      interestRate: null,
      monthlyPayment: null,
      nextPaymentDate: null,
      originalPrincipal: null,
      originationDate: null,
      maturityDate: null,
      termMonths: null,
    },
  });
  return loan.account?.itemId ?? null;
}
