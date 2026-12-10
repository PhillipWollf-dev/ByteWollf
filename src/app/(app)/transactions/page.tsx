import type { Metadata } from "next";
import { ArrowLeftRight } from "lucide-react";
import { ComingSoon } from "@/components/coming-soon";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Transactions" };

export default async function TransactionsPage() {
  await requireUser();
  return (
    <ComingSoon
      icon={ArrowLeftRight}
      title="Transactions"
      description="Search and filter everything that moved in or out of your accounts."
      phase="Phase 5"
      bullets={[
        "Full-text search across merchants and descriptions",
        "Filter by date, category and account",
        "Pending vs. posted status",
        "Re-categorize transactions",
      ]}
    />
  );
}
