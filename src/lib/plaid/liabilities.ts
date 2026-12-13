import "server-only";
import type { Plaid } from "plaid";
import type { LoanType } from "@/generated/prisma/enums";
import { decryptSecret } from "@/lib/crypto";
import { parseISODate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { getPlaidClient } from "@/lib/plaid/client";
import { plaidErrorCode, toPlaidFailure } from "@/lib/plaid/errors";

/**
 * Debt details from Plaid Liabilities: interest rates, payments, due dates.
 *
 * Every credit card and loan account gets one `Loan` row, whether or not
 * the bank supports Liabilities. Where it does, the row is filled in from
 * Plaid; where it doesn't (most auto loans, some banks, or a Plaid plan
 * without Liabilities), the user can fill in the details themselves.
 */

/** Liabilities isn't available for this connection; not an error. */
const NOT_AVAILABLE = new Set([
  "PRODUCTS_NOT_SUPPORTED",
  "NO_LIABILITY_ACCOUNTS",
  "PRODUCT_NOT_READY",
  "ADDITIONAL_CONSENT_REQUIRED",
  "PRODUCT_NOT_ENABLED",
  "INVALID_PRODUCT",
]);

/** The details we keep, in our units (APR in percent, dates as YYYY-MM-DD). */
export interface BankDebtDetails {
  interestRate: number | null;
  monthlyPayment: number | null;
  nextPaymentDate: string | null;
  originalPrincipal: number | null;
  originationDate: string | null;
  maturityDate: string | null;
  termMonths: number | null;
  lastPaymentAmount: number | null;
  lastPaymentDate: string | null;
  statementBalance: number | null;
  isOverdue: boolean;
}

const EMPTY: BankDebtDetails = {
  interestRate: null,
  monthlyPayment: null,
  nextPaymentDate: null,
  originalPrincipal: null,
  originationDate: null,
  maturityDate: null,
  termMonths: null,
  lastPaymentAmount: null,
  lastPaymentDate: null,
  statementBalance: null,
  isOverdue: false,
};

/** Credit cards list several APRs; the purchase APR is the one that matters day to day. */
function mainApr(aprs: Plaid.Apr[] | undefined): number | null {
  if (!aprs?.length) return null;
  return (aprs.find((a) => a.apr_type === "purchase_apr") ?? aprs[0]!).apr_percentage;
}

/** "30 year" → 360, "15 years" → 180, "360 months" → 360. */
function parseTerm(term: string | null): number | null {
  if (!term) return null;
  const years = /(\d+)\s*y/i.exec(term);
  if (years) return Number(years[1]) * 12;
  const months = /(\d+)\s*m/i.exec(term);
  return months ? Number(months[1]) : null;
}

/** Plaid's five liability shapes → one shape, keyed by Plaid account id. Pure. */
export function liabilityDetails(l: Plaid.LiabilitiesObject): Map<string, BankDebtDetails> {
  const details = new Map<string, BankDebtDetails>();
  const put = (accountId: string | null, d: Partial<BankDebtDetails>) => {
    if (accountId) details.set(accountId, { ...EMPTY, ...d });
  };

  for (const c of l.credit ?? []) {
    put(c.account_id, {
      interestRate: mainApr(c.aprs),
      monthlyPayment: c.minimum_payment_amount,
      nextPaymentDate: c.next_payment_due_date,
      lastPaymentAmount: c.last_payment_amount,
      lastPaymentDate: c.last_payment_date,
      statementBalance: c.last_statement_balance,
      isOverdue: c.is_overdue ?? false,
    });
  }
  for (const s of l.student ?? []) {
    put(s.account_id, {
      interestRate: s.interest_rate_percentage,
      monthlyPayment: s.minimum_payment_amount,
      nextPaymentDate: s.next_payment_due_date,
      originalPrincipal: s.origination_principal_amount,
      originationDate: s.origination_date,
      maturityDate: s.expected_payoff_date,
      lastPaymentAmount: s.last_payment_amount,
      lastPaymentDate: s.last_payment_date,
      statementBalance: s.last_statement_balance ?? null,
      isOverdue: s.is_overdue ?? false,
    });
  }
  for (const m of l.mortgage ?? []) {
    put(m.account_id, {
      interestRate: m.interest_rate.percentage,
      monthlyPayment: m.next_monthly_payment,
      nextPaymentDate: m.next_payment_due_date,
      originalPrincipal: m.origination_principal_amount,
      originationDate: m.origination_date,
      maturityDate: m.maturity_date,
      termMonths: parseTerm(m.loan_term),
      lastPaymentAmount: m.last_payment_amount,
      lastPaymentDate: m.last_payment_date,
      isOverdue: (m.past_due_amount ?? 0) > 0,
    });
  }
  for (const loan of l.loan ?? []) {
    put(loan.account_id, {
      interestRate: loan.interest_rate?.percentage ?? null,
      monthlyPayment: loan.next_payment_amount,
      nextPaymentDate: loan.next_payment_due_date,
      originalPrincipal: loan.origination_principal_amount,
      originationDate: loan.origination_date,
      maturityDate: loan.maturity_date,
      termMonths: loan.loan_term_months,
      lastPaymentAmount: loan.last_payment_amount,
      lastPaymentDate: loan.last_payment_date,
    });
  }
  for (const loc of l.line_of_credit ?? []) {
    put(loc.account_id, {
      interestRate: loc.interest_rate?.percentage ?? mainApr(loc.aprs),
      monthlyPayment: loc.minimum_payment_amount ?? loc.next_payment_amount,
      nextPaymentDate: loc.next_payment_due_date,
      lastPaymentAmount: loc.last_payment_amount,
      lastPaymentDate: loc.last_payment_date,
      statementBalance: loc.last_statement_balance,
      isOverdue: (loc.past_due_amount ?? 0) > 0,
    });
  }
  return details;
}

/** Which kind of debt an account is, from Plaid's type and subtype. */
export function loanTypeFor(type: string, subtype: string | null): LoanType {
  if (type === "CREDIT") return "CREDIT_CARD";
  switch (subtype) {
    case "auto":
      return "AUTO";
    case "student":
      return "STUDENT";
    case "mortgage":
      return "MORTGAGE";
    case "home equity":
    case "line of credit":
      return "LINE_OF_CREDIT";
    case "consumer":
    case "personal":
      return "PERSONAL";
    default:
      return "OTHER";
  }
}

const date = (iso: string | null) => (iso ? parseISODate(iso) : null);

/**
 * Creates/updates a Loan row for every credit card and loan account of one
 * connection. Returns null if the connection isn't this user's.
 *
 * Fields the user can edit (rate, payment, due date, amounts, term) follow
 * the same rule as recurring items: once the user has edited a debt, their
 * values win and Plaid only fills in what they left empty. Facts like the
 * last payment and "overdue" always come from the bank.
 */
export async function syncLiabilities(userId: string, itemId: string) {
  const item = await prisma.plaidItem.findFirst({
    where: { id: itemId, userId },
    select: {
      encryptedAccessToken: true,
      institutionName: true,
      accounts: {
        where: { type: { in: ["CREDIT", "LOAN"] } },
        select: { id: true, plaidAccountId: true, name: true, type: true, subtype: true, currentBalance: true },
      },
    },
  });
  if (!item) return null;
  if (item.accounts.length === 0) return { debts: 0, detailed: 0, available: true };

  let details = new Map<string, BankDebtDetails>();
  let available = true;
  try {
    const response = await getPlaidClient().liabilities.get({ access_token: decryptSecret(item.encryptedAccessToken) });
    details = liabilityDetails(response.liabilities);
  } catch (error) {
    if (!NOT_AVAILABLE.has(plaidErrorCode(error) ?? "")) throw error;
    available = false; // still create the rows, so the user can add details
  }

  await prisma.$transaction(
    async (tx) => {
      for (const account of item.accounts) {
        const bank = (account.plaidAccountId && details.get(account.plaidAccountId)) || null;
        const d = bank ?? EMPTY;
        const existing = await tx.loan.findUnique({ where: { accountId: account.id } });
        const keepUser = existing?.userModified ?? false;
        const pick = <U, B>(userValue: U | null | undefined, bankValue: B | null): U | B | null =>
          keepUser ? (userValue ?? bankValue) : bankValue;

        const facts = {
          outstandingBalance: Math.max(0, Number(account.currentBalance ?? 0)),
          lastPaymentAmount: d.lastPaymentAmount,
          lastPaymentDate: date(d.lastPaymentDate),
          statementBalance: d.statementBalance,
          isOverdue: d.isOverdue,
          hasBankDetails: bank !== null,
        };
        const editable = {
          interestRate: pick(existing?.interestRate, d.interestRate),
          monthlyPayment: pick(existing?.monthlyPayment, d.monthlyPayment),
          nextPaymentDate: pick(existing?.nextPaymentDate, date(d.nextPaymentDate)),
          originalPrincipal: pick(existing?.originalPrincipal, d.originalPrincipal),
          originationDate: pick(existing?.originationDate, date(d.originationDate)),
          maturityDate: pick(existing?.maturityDate, date(d.maturityDate)),
          termMonths: pick(existing?.termMonths, d.termMonths),
        };

        if (!existing) {
          await tx.loan.create({
            data: {
              userId,
              accountId: account.id,
              source: "PLAID",
              name: account.name,
              lender: item.institutionName,
              loanType: loanTypeFor(account.type, account.subtype),
              ...facts,
              ...editable,
            },
          });
        } else {
          await tx.loan.update({
            where: { id: existing.id },
            data: {
              ...facts,
              ...editable,
              ...(keepUser ? {} : { name: account.name, loanType: loanTypeFor(account.type, account.subtype) }),
            },
          });
        }
      }
    },
    { timeout: 30_000, maxWait: 10_000 },
  );

  return { debts: item.accounts.length, detailed: details.size, available };
}

/**
 * Same as syncLiabilities but never throws: debt details are a bonus, so a
 * problem here must not make a refresh or a new connection look failed.
 */
export async function syncLiabilitiesSafely(userId: string, itemId: string) {
  try {
    return await syncLiabilities(userId, itemId);
  } catch (error) {
    toPlaidFailure(error, "liabilities"); // logs the code and request id
    return null;
  }
}
