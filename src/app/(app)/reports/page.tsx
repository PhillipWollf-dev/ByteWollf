import type { Metadata } from "next";
import { ChartColumn } from "lucide-react";
import { ComingSoon } from "@/components/coming-soon";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireUser();
  return (
    <ComingSoon
      icon={ChartColumn}
      title="Reports"
      description="Trends in your spending, saving and net worth."
      phase="Phase 8"
      bullets={[
        "Monthly income vs. expenses and savings",
        "Spending by category over time",
        "Account balance history and net worth trend",
        "Custom reporting periods",
      ]}
    />
  );
}
