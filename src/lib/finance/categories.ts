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
