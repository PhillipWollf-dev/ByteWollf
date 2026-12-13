"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, LoaderCircle } from "lucide-react";
import { usePlaidLink, type PlaidLinkOnExit, type PlaidLinkOnSuccess } from "react-plaid-link";
import { toast } from "sonner";
import { createUpdateLinkTokenAction } from "@/app/(app)/accounts/actions";
import { clearPendingLink, finishReconnect, savePendingLink } from "@/components/accounts/plaid-link-flow";
import { Button } from "@/components/ui/button";

/**
 * "Reconnect" for a connection whose bank login expired.
 *
 * Same steps as Connect, with one difference: the link token is created
 * in *update mode* for this specific connection, so Plaid Link skips the
 * bank picker and asks the user to sign in to that bank again. When it
 * finishes there's no token to exchange; the existing connection simply
 * works again, so we just refresh it.
 */
export function ReconnectButton({ itemId, institutionName }: { itemId: string; institutionName: string }) {
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSuccess = useCallback<PlaidLinkOnSuccess>(async () => {
    setLinkToken(null);
    clearPendingLink();
    await finishReconnect(itemId, institutionName);
    setBusy(false);
  }, [itemId, institutionName]);

  const onExit = useCallback<PlaidLinkOnExit>((error) => {
    setLinkToken(null);
    clearPendingLink();
    setBusy(false);
    if (error) toast.error(error.display_message || "Reconnecting didn't finish. Please try again.");
  }, []);

  const { open, ready } = usePlaidLink({ token: linkToken, onSuccess, onExit });

  useEffect(() => {
    if (linkToken && ready) open();
  }, [linkToken, ready, open]);

  async function start() {
    setBusy(true);
    const result = await createUpdateLinkTokenAction(itemId);
    if (!result.ok) {
      toast.error(result.error);
      setBusy(false);
      return;
    }
    savePendingLink({ mode: "reconnect", linkToken: result.data.linkToken, itemId, institutionName });
    setLinkToken(result.data.linkToken);
  }

  return (
    <Button size="sm" onClick={start} disabled={busy}>
      {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
      Reconnect
    </Button>
  );
}
