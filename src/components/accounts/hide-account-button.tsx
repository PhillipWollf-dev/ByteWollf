"use client";

import { useTransition } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { setAccountHiddenAction } from "@/app/(app)/accounts/actions";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Hide an account from totals (e.g. a joint account you don't want in your
 * net worth, or a business card). Hidden accounts keep syncing.
 */
export function HideAccountButton({
  accountId,
  accountName,
  isHidden,
}: {
  accountId: string;
  accountName: string;
  isHidden: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const label = isHidden ? `Include ${accountName} in totals` : `Hide ${accountName} from totals`;

  function toggle() {
    startTransition(async () => {
      const result = await setAccountHiddenAction(accountId, !isHidden);
      if (!result.ok) toast.error(result.error);
    });
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={toggle}
          disabled={isPending}
          aria-label={label}
          aria-pressed={isHidden}
          className="text-muted-foreground"
        >
          {isHidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{isHidden ? "Hidden from totals — click to include" : "Hide from totals"}</TooltipContent>
    </Tooltip>
  );
}
