/**
 * Plain, serialisable types used by the UI.
 *
 * They mirror the Prisma models but use `number` for money and ISO
 * `YYYY-MM-DD` strings for dates, because data passed from Server
 * Components to Client Components must be serialisable (Prisma's
 * `Decimal` and `Date` objects are not). Database rows get converted
 * into these shapes in one place: the data-access functions.
 *
 * Sign conventions:
 *  - Transaction.amount: positive = money in, negative = money out.
 *  - Account.currentBalance for CREDIT and LOAN accounts: positive =
 *    amount owed (this matches Plaid).
 */

export type AccountType = "DEPOSITORY" | "CREDIT" | "LOAN" | "INVESTMENT" | "OTHER";
export type TransactionFlow = "INCOME" | "EXPENSE" | "TRANSFER";
export type RecurringFrequency =
  | "WEEKLY"
  | "BIWEEKLY"
  | "SEMI_MONTHLY"
  | "MONTHLY"
  | "QUARTERLY"
  | "ANNUALLY"
  | "UNKNOWN";
export type LoanType = "AUTO" | "STUDENT" | "MORTGAGE" | "PERSONAL" | "CREDIT_CARD" | "LINE_OF_CREDIT" | "OTHER";

export type Period = "month" | "quarter" | "year";

export interface Account {
  id: string;
  name: string;
  institutionName: string;
  mask: string | null;
  type: AccountType;
  subtype: string | null;
  currentBalance: number;
  availableBalance: number | null;
  creditLimit: number | null;
  currency: string;
}

export interface Transaction {
  id: string;
  accountId: string;
  name: string;
  merchantName: string | null;
  amount: number;
  date: string; // YYYY-MM-DD
  category: string; // Plaid personal_finance_category.primary
  flow: TransactionFlow;
  isPending: boolean;
}

export interface RecurringItem {
  id: string;
  name: string;
  accountId: string | null;
  category: string;
  isIncome: boolean;
  averageAmount: number; // positive magnitude
  frequency: RecurringFrequency;
  lastDate: string | null;
  nextDate: string | null;
  isActive: boolean;
}

export interface Loan {
  id: string;
  accountId: string | null;
  name: string;
  lender: string | null;
  loanType: LoanType;
  outstandingBalance: number;
  monthlyPayment: number | null;
  interestRate: number | null; // percent, e.g. 6.49
  nextPaymentDate: string | null;
}

export interface DateRange {
  start: string; // inclusive
  end: string; // inclusive
}
