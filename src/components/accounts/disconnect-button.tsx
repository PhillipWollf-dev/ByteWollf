"use client";

import { useTransition } from "react";
import { LoaderCircle, Unlink } from "lucide-react";
import { toast } from "sonner";
import { disconnectItemAction } from "@/app/(app)/accounts/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export function DisconnectButton({ itemId, institutionName }: { itemId: string; institutionName: string }) {
  const [pending, startTransition] = useTransition();

  function disconnect() {
    startTransition(async () => {
      const result = await disconnectItemAction(itemId);
      if (result.ok) toast.success(`Disconnected ${institutionName}`);
      else toast.error(result.error);
    });
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={pending} className="text-muted-foreground hover:text-negative">
          {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : <Unlink aria-hidden />}
          Disconnect
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Disconnect {institutionName}?</AlertDialogTitle>
          <AlertDialogDescription>
            This revokes the app’s access at Plaid and permanently deletes these accounts and their transaction
            history from the app. Your actual bank accounts are not affected. You can reconnect at any time.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={disconnect}>
            Disconnect
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
