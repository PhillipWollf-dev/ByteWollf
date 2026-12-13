"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/app/(app)/accounts/actions";
import { CATEGORY_OPTIONS } from "@/lib/finance/categories";
import { setTransactionCategory } from "@/lib/finance/transactions";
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
  const parsed = schema.safeParse({ transactionId, category });
  if (!parsed.success) return { ok: false, error: "Invalid category." };

  const updated = await setTransactionCategory(user.id, parsed.data.transactionId, parsed.data.category);
  if (!updated) return { ok: false, error: "Transaction not found." };

  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  return { ok: true, data: undefined };
}
