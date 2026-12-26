"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/app/(app)/accounts/actions";
import { clearDebtEdits, createManualDebt, deleteManualDebt, updateDebt } from "@/lib/finance/debts";
import { syncLiabilitiesSafely } from "@/lib/plaid/liabilities";
import { DEMO_READ_ONLY, isDemoUser } from "@/lib/demo-user";
import { requireUser } from "@/lib/session";

/**
 * Server Actions for Loans & Debt: session check, Zod validation, and
 * user-scoped database functions (lib/finance/debts.ts), as everywhere.
 */

const LOAN_TYPES = ["CREDIT_CARD", "LINE_OF_CREDIT", "AUTO", "STUDENT", "MORTGAGE", "PERSONAL", "OTHER"] as const;

const money = (label: string, max = 1_000_000_000) =>
  z
    .number({ error: `Enter the ${label}.` })
    .min(0, `The ${label} can't be negative.`)
    .max(max, `That ${label} is too large.`)
    .transform((n) => Math.round(n * 100) / 100);

const inputSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80, "Keep the name under 80 characters."),
  loanType: z.enum(LOAN_TYPES, { error: "Pick a type." }),
  lender: z.string().trim().max(80, "Keep the lender under 80 characters.").nullable().transform((s) => s || null),
  interestRate: z
    .number({ error: "Enter the interest rate." })
    .min(0, "The interest rate can't be negative.")
    .max(100, "Enter the rate as a percentage, e.g. 6.5.")
    .nullable(),
  monthlyPayment: money("payment", 10_000_000).nullable(),
  nextPaymentDate: z.iso.date({ error: "Pick a valid due date." }).nullable(),
  originalPrincipal: money("original amount").nullable(),
  balance: money("balance").optional(),
  creditLimit: money("credit limit").nullable().optional(),
});

export type DebtFormInput = z.input<typeof inputSchema>;

const idSchema = z.cuid();

function revalidate() {
  revalidatePath("/loans");
  revalidatePath("/dashboard");
}

/** Adds a manual debt (no id) or edits one. */
export async function saveDebtAction(id: string | null, input: DebtFormInput): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the form." };
  if (id !== null && !idSchema.safeParse(id).success) return { ok: false, error: "Debt not found." };

  if (id === null) {
    if (parsed.data.balance === undefined) return { ok: false, error: "Enter the balance." };
    await createManualDebt(user.id, { ...parsed.data, balance: parsed.data.balance });
  } else if (!(await updateDebt(user.id, id, parsed.data))) {
    return { ok: false, error: "Debt not found." };
  }

  revalidate();
  return { ok: true, data: undefined };
}

/** Manual debts only; bank debts disappear by hiding or disconnecting the account. */
export async function deleteDebtAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Debt not found." };
  if (!(await deleteManualDebt(user.id, id))) return { ok: false, error: "Debt not found." };
  revalidate();
  return { ok: true, data: undefined };
}

/** Bank debts: forget the user's edits and use the bank's details again. */
export async function clearDebtEditsAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Debt not found." };
  const itemId = await clearDebtEdits(user.id, id);
  if (!itemId) return { ok: false, error: "Debt not found." };
  await syncLiabilitiesSafely(user.id, itemId);
  revalidate();
  return { ok: true, data: undefined };
}
