import type { LoanType } from "@/lib/finance/types";

/** Display names for debt types, in the order the "Type" picker shows them. */
export const LOAN_TYPE_LABELS: Record<LoanType, string> = {
  CREDIT_CARD: "Credit card",
  LINE_OF_CREDIT: "Line of credit",
  AUTO: "Auto loan",
  STUDENT: "Student loan",
  MORTGAGE: "Mortgage",
  PERSONAL: "Personal loan",
  OTHER: "Other loan",
};
