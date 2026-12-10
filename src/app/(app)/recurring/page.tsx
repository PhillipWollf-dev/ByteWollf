import type { Metadata } from "next";
import { Repeat } from "lucide-react";
import { ComingSoon } from "@/components/coming-soon";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Recurring" };

export default async function RecurringPage() {
  await requireUser();
  return (
    <ComingSoon
      icon={Repeat}
      title="Recurring"
      description="Bills, subscriptions and paychecks detected automatically."
      phase="Phase 6"
      bullets={[
        "Automatic detection via Plaid Recurring Transactions",
        "Monthly and annual totals, expected cash flow",
        "Next predicted payment date",
        "Add, edit or correct recurring items manually",
      ]}
    />
  );
}
