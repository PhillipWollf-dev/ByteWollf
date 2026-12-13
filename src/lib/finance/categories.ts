/**
 * Human-readable labels for Plaid's `personal_finance_category.primary`
 * values. Using Plaid's taxonomy from the start means sample data and
 * real data share the same category keys.
 * https://plaid.com/documents/pfc-taxonomy-all.csv
 */
const CATEGORY_LABELS: Record<string, string> = {
  INCOME: "Income",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  LOAN_PAYMENTS: "Loan payments",
  LOAN_DISBURSEMENTS: "Loan disbursements",
  BANK_FEES: "Bank fees",
  ENTERTAINMENT: "Entertainment",
  FOOD_AND_DRINK: "Food & drink",
  GENERAL_MERCHANDISE: "Shopping",
  HOME_IMPROVEMENT: "Home",
  MEDICAL: "Medical",
  PERSONAL_CARE: "Personal care",
  GENERAL_SERVICES: "Services & insurance",
  GOVERNMENT_AND_NON_PROFIT: "Government & charity",
  TRANSPORTATION: "Transportation",
  TRAVEL: "Travel",
  RENT_AND_UTILITIES: "Rent & utilities",
  OTHER: "Other",
};

export function categoryLabel(category: string | null | undefined) {
  if (!category) return "Uncategorized";
  return (
    CATEGORY_LABELS[category] ??
    category
      .toLowerCase()
      .split("_")
      .map((w, i) => (i === 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
      .join(" ")
  );
}

/** Categories a user can pick when re-categorizing, in menu order. */
export const CATEGORY_OPTIONS = [
  "INCOME",
  "FOOD_AND_DRINK",
  "GENERAL_MERCHANDISE",
  "RENT_AND_UTILITIES",
  "TRANSPORTATION",
  "TRAVEL",
  "ENTERTAINMENT",
  "PERSONAL_CARE",
  "MEDICAL",
  "HOME_IMPROVEMENT",
  "GENERAL_SERVICES",
  "GOVERNMENT_AND_NON_PROFIT",
  "BANK_FEES",
  "LOAN_PAYMENTS",
  "TRANSFER_IN",
  "TRANSFER_OUT",
  "LOAN_DISBURSEMENTS",
  "OTHER",
] as const;

export type CategoryKey = (typeof CATEGORY_OPTIONS)[number];

export function isCategoryKey(value: string): value is CategoryKey {
  return (CATEGORY_OPTIONS as readonly string[]).includes(value);
}

/**
 * Decides whether a transaction is INCOME, an EXPENSE, or a TRANSFER
 * (money moving between your own accounts, which is neither).
 *
 * Getting this right is what keeps "spending" honest. Without it, paying
 * off a $900 credit card from checking would count as $900 of spending on
 * top of the $900 of purchases already made on the card.
 *
 * Rules, in order:
 *  1. Any activity *on a loan account* is a transfer: the real cost
 *     (the car payment leaving checking) is already counted there.
 *     Only applies when the user hasn't picked a category themselves.
 *  2. Income categories → INCOME.
 *  3. Transfers, loan disbursements and credit-card payments → TRANSFER.
 *  4. Everything else (including car/mortgage/student loan payments made
 *     from checking) → EXPENSE. A positive amount there is a refund,
 *     which reduces spending.
 */
export function classifyFlow(input: {
  category: string | null; // effective primary category (user's choice wins)
  detailed: string | null; // Plaid's detailed category, when the user hasn't overridden it
  accountType: string;
  userOverride: boolean;
}): "INCOME" | "EXPENSE" | "TRANSFER" {
  if (!input.userOverride && input.accountType === "LOAN") return "TRANSFER";
  switch (input.category) {
    case "INCOME":
      return "INCOME";
    case "TRANSFER_IN":
    case "TRANSFER_OUT":
    case "LOAN_DISBURSEMENTS":
      return "TRANSFER";
    case "LOAN_PAYMENTS":
      return input.detailed === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" ? "TRANSFER" : "EXPENSE";
    default:
      return "EXPENSE";
  }
}
