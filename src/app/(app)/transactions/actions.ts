"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/app/(app)/accounts/actions";
import { CATEGORY_OPTIONS } from "@/lib/finance/categories";
import { rescanRecurring } from "@/lib/finance/recurring";
import { setTransactionCategory } from "@/lib/finance/transactions";
import { DEMO_READ_ONLY, isDemoUser } from "@/lib/demo-user";
import { requireUser } from "@/lib/session";

const schema = z.object({
  transactionId: z.cuid(),
  // null = undo the user's choice and go back to the bank's category
  category: z.enum(CATEGORY_OPTIONS).nullable(),
});

export async function setTransactionCategoryAction(
  transactionId: string,
  category: string | null,
): Promise<ActionResult> {
  const user = await requireUser();
  if (isDemoUser(user)) return DEMO_READ_ONLY;
  const parsed = schema.safeParse({ transactionId, category });
  if (!parsed.success) return { ok: false, error: "Invalid category." };

  const updated = await setTransactionCategory(user.id, parsed.data.transactionId, parsed.data.category);
  if (!updated) return { ok: false, error: "Transaction not found." };

  // A new category can change the flow (e.g. to a transfer) or a
  // recurring item's category, so re-scan.
  await rescanRecurring(user.id);
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/recurring");
  return { ok: true, data: undefined };
}
