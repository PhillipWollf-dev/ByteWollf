"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { setTransactionCategoryAction } from "@/app/(app)/transactions/actions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CATEGORY_OPTIONS, categoryLabel } from "@/lib/finance/categories";
import { cn } from "@/lib/utils";

const RESET = "__reset";

/**
 * Inline category picker for one transaction.
 *
 * `useOptimistic` shows the new category immediately while the Server
 * Action saves it; if saving fails, React rolls the display back on its own.
 */
export function CategorySelect({
  transactionId,
  category,
  isEdited,
  className,
}: {
  transactionId: string;
  category: string;
  isEdited: boolean;
  className?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(category);

  function change(value: string) {
    startTransition(async () => {
      if (value !== RESET) setShown(value);
      const result = await setTransactionCategoryAction(transactionId, value === RESET ? null : value);
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <Select value={shown} onValueChange={change} disabled={isPending}>
      <SelectTrigger
        size="sm"
        aria-label={`Category: ${categoryLabel(shown)}${isEdited ? " (changed by you)" : ""}`}
        className={cn("max-w-full border-transparent bg-muted/60 text-xs shadow-none dark:bg-muted/40", className)}
      >
        <SelectValue />
        {isEdited && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden title="Changed by you" />}
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {/* A category Plaid uses that isn't in our menu still needs an item to display. */}
        {!(CATEGORY_OPTIONS as readonly string[]).includes(shown) && (
          <SelectItem value={shown}>{categoryLabel(shown)}</SelectItem>
        )}
        {CATEGORY_OPTIONS.map((c) => (
          <SelectItem key={c} value={c}>
            {categoryLabel(c)}
          </SelectItem>
        ))}
        {isEdited && (
          <>
            <SelectSeparator />
            <SelectItem value={RESET}>Use the bank’s category</SelectItem>
          </>
        )}
      </SelectContent>
    </Select>
  );
}
