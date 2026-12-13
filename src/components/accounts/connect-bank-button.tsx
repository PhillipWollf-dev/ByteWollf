"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, Plus } from "lucide-react";
import { usePlaidLink, type PlaidLinkOnExit, type PlaidLinkOnSuccess } from "react-plaid-link";
import { toast } from "sonner";
import { createLinkTokenAction } from "@/app/(app)/accounts/actions";
import { clearPendingLink, finishConnect, savePendingLink } from "@/components/accounts/plaid-link-flow";
import { Button } from "@/components/ui/button";

type Props = Pick<React.ComponentProps<typeof Button>, "variant" | "size" | "className"> & {
  label?: string;
};

/**
 * Connect-a-bank flow, browser side:
 *  1. Click → ask our server for a link token (server talks to Plaid).
 *  2. Open Plaid Link with it. The user picks their bank and signs in
 *     *inside Plaid's window* — their bank password never touches our app.
 *  3. Plaid gives us a temporary public token → we send it to our server,
 *     which exchanges it for the permanent (encrypted) access token.
 *  4. We ask the server to import the transaction history.
 * Banks that use OAuth may finish on /oauth-return instead (see plaid-link-flow.ts).
 */
export function ConnectBankButton({ label = "Connect a bank", variant, size, className }: Props) {
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSuccess = useCallback<PlaidLinkOnSuccess>(async (publicToken) => {
    setLinkToken(null);
    clearPendingLink();
    await finishConnect(publicToken);
    setBusy(false);
  }, []);

  const onExit = useCallback<PlaidLinkOnExit>((error) => {
    setLinkToken(null);
    clearPendingLink();
    setBusy(false);
    // `error` is null when the user simply closed the window.
    if (error) toast.error(error.display_message || "The bank connection didn't finish. Please try again.");
  }, []);

  const { open, ready } = usePlaidLink({ token: linkToken, onSuccess, onExit });

  // Open Link as soon as the token has arrived and Plaid's script is loaded.
  useEffect(() => {
    if (linkToken && ready) open();
  }, [linkToken, ready, open]);

  async function start() {
    setBusy(true);
    const result = await createLinkTokenAction();
    if (!result.ok) {
      toast.error(result.error);
      setBusy(false);
      return;
    }
    // Kept for /oauth-return, in case the bank's sign-in leaves this page.
    savePendingLink({ mode: "connect", linkToken: result.data.linkToken });
    setLinkToken(result.data.linkToken);
  }

  return (
    <Button onClick={start} disabled={busy} variant={variant} size={size} className={className}>
      {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
      {label}
    </Button>
  );
}
