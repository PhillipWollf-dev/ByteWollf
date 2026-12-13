"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { EyeOff, ListFilter, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import {
  deleteRecurringAction,
  revertRecurringAction,
  setRecurringDismissedAction,
} from "@/app/(app)/recurring/actions";
import type { ActionResult } from "@/app/(app)/accounts/actions";
import { RecurringFormDialog, type AccountOption } from "@/components/recurring/recurring-form-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { RecurringRow } from "@/lib/finance/recurring";

/**
 * Opening a dialog bumps `version`, which remounts the form so it starts
 * from the item's current values (not whatever was typed last time).
 */
function useDialog() {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  return {
    open,
    version,
    show: () => {
      setVersion((v) => v + 1);
      setOpen(true);
    },
    setOpen,
  };
}

export function AddRecurringButton({ accounts, today }: { accounts: AccountOption[]; today: string }) {
  const dialog = useDialog();
  return (
    <>
      <Button onClick={dialog.show}>
        <Plus aria-hidden />
        Add recurring
      </Button>
      <RecurringFormDialog
        key={dialog.version}
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        accounts={accounts}
        today={today}
      />
    </>
  );
}

/** The "⋯" menu on each recurring item. */
export function RecurringItemMenu({
  item,
  accounts,
  today,
}: {
  item: RecurringRow;
  accounts: AccountOption[];
  today: string;
}) {
  const edit = useDialog();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  function run(action: () => Promise<ActionResult>, success: string, undo?: () => Promise<ActionResult>) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(success, undo ? { action: { label: "Undo", onClick: () => void undo() } } : undefined);
    });
  }

  const search = new URLSearchParams({ q: item.merchantName ?? item.name });
  if (item.accountId) search.set("account", item.accountId);

  return (
    <>
      {/* modal={false}: lets the edit dialog take focus after the menu closes. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${item.name}`} disabled={isPending}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {!item.isDismissed && (
            <DropdownMenuItem onSelect={edit.show}>
              <Pencil aria-hidden />
              Edit
            </DropdownMenuItem>
          )}
          {item.source === "DETECTED" && (
            <DropdownMenuItem asChild>
              <Link href={`/transactions?${search}`}>
                <ListFilter aria-hidden />
                View transactions
              </Link>
            </DropdownMenuItem>
          )}
          {item.userModified && !item.isDismissed && (
            <DropdownMenuItem onSelect={() => run(() => revertRecurringAction(item.id), "Back to the detected values")}>
              <RotateCcw aria-hidden />
              Undo my changes
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          {item.source === "MANUAL" ? (
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
              <Trash2 aria-hidden />
              Delete
            </DropdownMenuItem>
          ) : item.isDismissed ? (
            <DropdownMenuItem
              onSelect={() => run(() => setRecurringDismissedAction(item.id, false), `“${item.name}” restored`)}
            >
              <Undo2 aria-hidden />
              Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={() =>
                run(
                  () => setRecurringDismissedAction(item.id, true),
                  `“${item.name}” hidden`,
                  () => setRecurringDismissedAction(item.id, false),
                )
              }
            >
              <EyeOff aria-hidden />
              Not recurring
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <RecurringFormDialog
        key={edit.version}
        open={edit.open}
        onOpenChange={edit.setOpen}
        item={item}
        accounts={accounts}
        today={today}
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{item.name}”?</AlertDialogTitle>
            <AlertDialogDescription>This removes the item you added. It doesn’t affect any bank data.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => run(() => deleteRecurringAction(item.id), `“${item.name}” deleted`)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
