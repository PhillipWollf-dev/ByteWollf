import type { Metadata } from "next";
import { OAuthReturn } from "@/components/accounts/oauth-return";

export const metadata: Metadata = { title: "Connecting your bank" };

/**
 * PLAID_REDIRECT_URI points here. Banks that sign in with OAuth send the
 * user back to this page, which reopens Plaid Link to finish the flow.
 * Everything happens in the browser component; the server actions it calls
 * check the session as always.
 */
export default function OAuthReturnPage() {
  return <OAuthReturn />;
}
