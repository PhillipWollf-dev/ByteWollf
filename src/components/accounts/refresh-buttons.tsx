"use client";

import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { refreshAllAction, refreshItemAction } from "@/app/(app)/accounts/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Refresh buttons. `useTransition` gives us `isPending` while the Server
 * Action runs; the action's revalidatePath then re-renders the page with
 * new balances, so there's no client state to update by hand.
 */

export function RefreshItemButton({ itemId, institutionName }: { itemId: string; institutionName: string }) {
  const [isPending, startTransition] = useTransition();

  function refresh() {
    startTransition(async () => {
      const result = await refreshItemAction(itemId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { skipped, added, closed, newTransactions } = result.data;
      const changes = [
        newTransactions > 0 && `${newTransactions} new ${newTransactions === 1 ? "transaction" : "transactions"}`,
        added > 0 && `${added} new ${added === 1 ? "account" : "accounts"}`,
        closed > 0 && `${closed} closed`,
      ].filter(Boolean);
      toast.success(skipped ? `${institutionName} is already up to date` : `Refreshed ${institutionName}`, {
        description: changes.length > 0 ? changes.join(", ") : undefined,
      });
    });
  }

  return (
    <Button variant="ghost" size="sm" onClick={refresh} disabled={isPending} aria-label={`Refresh ${institutionName}`}>
      <RefreshCw className={cn(isPending && "animate-spin")} aria-hidden />
      <span className="max-sm:sr-only">Refresh</span>
    </Button>
  );
}

export function RefreshAllButton() {
  const [isPending, startTransition] = useTransition();

  function refresh() {
    startTransition(async () => {
      const result = await refreshAllAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const { refreshed, skipped, failed } = result.data;
      for (const f of failed) toast.error(`${f.institutionName}: ${f.message}`);
      if (refreshed + skipped > 0) {
        toast.success(
          refreshed > 0
            ? `Refreshed ${refreshed} ${refreshed === 1 ? "bank" : "banks"}`
            : "Everything is already up to date",
        );
      }
    });
  }

  return (
    <Button variant="outline" onClick={refresh} disabled={isPending}>
      <RefreshCw className={cn(isPending && "animate-spin")} aria-hidden />
      {isPending ? "Refreshing…" : "Refresh all"}
    </Button>
  );
}
