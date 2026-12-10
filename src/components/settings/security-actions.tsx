"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** Revokes every session for this user except the current browser. */
export function RevokeOtherSessionsButton() {
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    const { error } = await authClient.revokeOtherSessions();
    setPending(false);
    if (error) toast.error("Could not sign out other devices.");
    else toast.success("Signed out of all other devices.");
  }

  return (
    <Button variant="outline" onClick={onClick} disabled={pending} className="self-start">
      {pending && <LoaderCircle className="animate-spin" aria-hidden />}
      Sign out other devices
    </Button>
  );
}
