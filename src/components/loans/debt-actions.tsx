"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ListFilter, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { clearDebtEditsAction, deleteDebtAction } from "@/app/(app)/loans/actions";
import { DebtFormDialog } from "@/components/loans/debt-form-dialog";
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
import type { DebtRow } from "@/lib/finance/debts";

/** Re-mounts the form on every open so it starts from the current values. */
function useDialog() {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  return {
    open,
    version,
    setOpen,
    show: () => {
      setVersion((v) => v + 1);
      setOpen(true);
    },
  };
}

export function AddDebtButton() {
  const dialog = useDialog();
  return (
    <>
      <Button onClick={dialog.show}>
        <Plus aria-hidden />
        Add debt
      </Button>
      <DebtFormDialog key={dialog.version} open={dialog.open} onOpenChange={dialog.setOpen} />
    </>
  );
}

/** "Add details" shortcut shown when a debt is missing its rate or payment. */
export function AddDetailsButton({ debt }: { debt: DebtRow }) {
  const dialog = useDialog();
  return (
    <>
      <Button variant="outline" size="sm" onClick={dialog.show}>
        Add details
      </Button>
      <DebtFormDialog key={dialog.version} open={dialog.open} onOpenChange={dialog.setOpen} debt={debt} />
    </>
  );
}

export function DebtMenu({ debt }: { debt: DebtRow }) {
  const edit = useDialog();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isPending, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) toast.success(success);
      else toast.error(result.error ?? "Something went wrong.");
    });
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${debt.name}`} disabled={isPending}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={edit.show}>
            <Pencil aria-hidden />
            {debt.source === "PLAID" ? "Edit details" : "Edit"}
          </DropdownMenuItem>
          {debt.accountId && (
            <DropdownMenuItem asChild>
              <Link href={`/transactions?account=${debt.accountId}`}>
                <ListFilter aria-hidden />
                View transactions
              </Link>
            </DropdownMenuItem>
          )}
          {debt.source === "PLAID" && debt.userModified && (
            <DropdownMenuItem onSelect={() => run(() => clearDebtEditsAction(debt.id), "Using your bank’s details again")}>
              <RotateCcw aria-hidden />
              Undo my changes
            </DropdownMenuItem>
          )}
          {debt.source === "MANUAL" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden />
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <DebtFormDialog key={edit.version} open={edit.open} onOpenChange={edit.setOpen} debt={debt} />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{debt.name}”?</AlertDialogTitle>
            <AlertDialogDescription>This removes the debt you added. Bank data isn’t affected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => run(() => deleteDebtAction(debt.id), `“${debt.name}” deleted`)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
