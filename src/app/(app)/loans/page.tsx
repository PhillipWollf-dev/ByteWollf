import type { Metadata } from "next";
import { HandCoins } from "lucide-react";
import { ComingSoon } from "@/components/coming-soon";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Loans & Debt" };

export default async function LoansPage() {
  await requireUser();
  return (
    <ComingSoon
      icon={HandCoins}
      title="Loans & Debt"
      description="Track what you owe and when it's due."
      phase="Phase 7"
      bullets={[
        "Balances, payments and interest rates from Plaid Liabilities (where supported)",
        "Manual entry for loans Plaid can't describe in detail (e.g. most auto loans)",
        "Next due dates and payoff progress",
      ]}
    />
  );
}
