"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/app/(app)/accounts/actions";
import { CATEGORY_OPTIONS } from "@/lib/finance/categories";
import {
  createManualRecurring,
  deleteManualRecurring,
  RecurringInputError,
  revertRecurring,
  setRecurringDismissed,
  updateRecurring,
} from "@/lib/finance/recurring";
import { DEMO_READ_ONLY, isDemoUser } from "@/lib/demo-user";
import { requireUser } from "@/lib/session";

/**
 * Server Actions for the Recurring page. As everywhere: check the session,
 * validate the input, and only ever touch the signed-in user's rows (the
 * functions in lib/finance/recurring.ts filter by userId).
 */

const FREQUENCIES = ["WEEKLY", "BIWEEKLY", "SEMI_MONTHLY", "MONTHLY", "QUARTERLY", "ANNUALLY"] as const;

const inputSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(80, "Keep the name under 80 characters."),
  amount: z
    .number({ error: "Enter an amount." })
    .positive("The amount must be more than zero.")
    .max(10_000_000, "That amount is too large.")
    .transform((n) => Math.round(n * 100) / 100),
  isIncome: z.boolean(),
  frequency: z.enum(FREQUENCIES, { error: "Pick how often it happens." }),
  category: z.enum(CATEGORY_OPTIONS, { error: "Pick a category." }),
  nextDate: z.iso.date({ error: "Pick a valid date." }).optional(),
  accountId: z.cuid().nullable().optional(),
});

export type RecurringFormInput = z.input<typeof inputSchema>;

const idSchema = z.cuid();

function revalidate() {
  revalidatePath("/recurring");
  revalidatePath("/dashboard");
}

function parseInput(input: unknown): { ok: true; data: z.output<typeof inputSchema> } | { ok: false; error: string } {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the form." };
  return { ok: true, data: parsed.data };
}

/** Creates a manual item (no id) or edits an existing one. */
export async function saveRecurringAction(id: string | null, input: RecurringFormInput): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = parseInput(input);
  if (!parsed.ok) return parsed;
  if (id !== null && !idSchema.safeParse(id).success) return { ok: false, error: "Item not found." };

  try {
    if (id === null) {
      await createManualRecurring(user.id, parsed.data);
    } else if (!(await updateRecurring(user.id, id, parsed.data))) {
      return { ok: false, error: "Item not found." };
    }
  } catch (error) {
    if (error instanceof RecurringInputError) return { ok: false, error: error.message };
    throw error;
  }

  revalidate();
  return { ok: true, data: undefined };
}

/** Detected items: "Not recurring" (dismissed = true) or "Restore". */
export async function setRecurringDismissedAction(id: string, dismissed: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  if (!idSchema.safeParse(id).success || typeof dismissed !== "boolean") return { ok: false, error: "Item not found." };
  if (!(await setRecurringDismissed(user.id, id, dismissed))) return { ok: false, error: "Item not found." };
  revalidate();
  return { ok: true, data: undefined };
}

/** Manual items only. */
export async function deleteRecurringAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Item not found." };
  if (!(await deleteManualRecurring(user.id, id))) return { ok: false, error: "Item not found." };
  revalidate();
  return { ok: true, data: undefined };
}

/** Detected items: undo the user's edits and use what the bank data says. */
export async function revertRecurringAction(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Item not found." };
  if (!(await revertRecurring(user.id, id))) return { ok: false, error: "Item not found." };
  revalidate();
  return { ok: true, data: undefined };
}
