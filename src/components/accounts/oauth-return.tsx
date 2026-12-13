"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { usePlaidLink, type PlaidLinkOnExit, type PlaidLinkOnSuccess } from "react-plaid-link";
import { toast } from "sonner";
import {
  clearPendingLink,
  finishConnect,
  finishReconnect,
  loadPendingLink,
  type PendingLink,
} from "@/components/accounts/plaid-link-flow";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Resumes Plaid Link after a bank's OAuth sign-in. Plaid needs the same
 * link token as before plus the full URL we were sent back to
 * (`receivedRedirectUri`, which carries `oauth_state_id`).
 */
export function OAuthReturn() {
  const router = useRouter();
  // undefined = not read yet (sessionStorage only exists in the browser).
  const [pending, setPending] = useState<PendingLink | null | undefined>(undefined);
  const [redirectUri, setRedirectUri] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  useEffect(() => {
    const link = loadPendingLink();
    const url = window.location.href;
    // Reading browser-only storage after hydration is exactly what effects are for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPending(link);
    setRedirectUri(url.includes("oauth_state_id=") ? url : null);
  }, []);

  const onSuccess = useCallback<PlaidLinkOnSuccess>(
    async (publicToken) => {
      if (!pending) return;
      setFinishing(true);
      clearPendingLink();
      if (pending.mode === "connect") await finishConnect(publicToken);
      else await finishReconnect(pending.itemId, pending.institutionName);
      router.replace("/accounts");
    },
    [pending, router],
  );

  const onExit = useCallback<PlaidLinkOnExit>(
    (error) => {
      clearPendingLink();
      if (error) toast.error(error.display_message || "The bank connection didn't finish. Please try again.");
      router.replace("/accounts");
    },
    [router],
  );

  const usable = pending && redirectUri;
  const { open, ready } = usePlaidLink({
    token: usable ? pending.linkToken : null,
    receivedRedirectUri: usable ? redirectUri : undefined,
    onSuccess,
    onExit,
  });

  useEffect(() => {
    if (usable && ready) open();
  }, [usable, ready, open]);

  if (pending === undefined || usable) {
    return (
      <div className="flex items-center gap-3 text-sm text-muted-foreground" role="status">
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
        {finishing ? "Finishing your bank connection…" : "Returning from your bank…"}
      </div>
    );
  }

  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>This bank connection can’t be resumed</CardTitle>
        <CardDescription>
          It may have taken too long, or was started in another tab or browser. Please start again from the Accounts
          page.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href="/accounts">Back to Accounts</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
