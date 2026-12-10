import type { Metadata } from "next";
import { Landmark } from "lucide-react";
import { ComingSoon } from "@/components/coming-soon";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Accounts" };

export default async function AccountsPage() {
  await requireUser();
  return (
    <ComingSoon
      icon={Landmark}
      title="Accounts"
      description="Every connected bank, card and loan account in one place."
      phase="Phases 3–4 (Plaid integration)"
      bullets={[
        "Connect institutions securely with Plaid Link",
        "Current and available balances, refreshed automatically",
        "Accounts grouped by institution and type",
        "Disconnect an institution at any time",
      ]}
    />
  );
}
