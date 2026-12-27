import type { Metadata } from "next";
import Link from "next/link";
import { AffordabilityCalculator } from "@/components/affordability/affordability-calculator";
import { IncomeCard } from "@/components/affordability/income-card";
import { Notice } from "@/components/notice";
import { Card, CardContent } from "@/components/ui/card";
import { getAffordabilityData, type AffordabilityData } from "@/lib/finance/affordability-data";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Affordability" };

type MissingIncome = Exclude<AffordabilityData["income"]["status"], "ok">;

const NO_INCOME: Record<MissingIncome, { title: string; detail: string }> = {
  "no-history": {
    title: "No transactions yet",
    detail: "Your bank is still preparing your history. Refresh it on the Accounts page in a minute or two.",
  },
  "short-history": {
    title: "Not enough history yet",
    detail: "We need at least 30 days of transactions to work out your monthly income.",
  },
  "no-income": {
    title: "No income found in the last 12 months",
    detail: "If a deposit is your pay, set its category to Income on the Transactions page.",
  },
};

export default async function AffordabilityPage() {
  const user = await requireUser();
  const { isLive, income, knownDebtPayments } = await getAffordabilityData(user.id);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Affordability</h2>
        <p className="text-sm text-muted-foreground">The home and car you can afford on what you actually take home.</p>
      </div>

      {!isLive && (
        <Notice>
          <span className="font-medium">You’re viewing sample income.</span>{" "}
          <span className="text-muted-foreground">
            Connect a bank on the <Link href="/accounts" className="underline underline-offset-2">Accounts</Link> page to use
            your own.
          </span>
        </Notice>
      )}

      {income.status === "ok" ? (
        <>
          <IncomeCard income={income.income} isLive={isLive} />
          <AffordabilityCalculator monthlyIncome={income.income.monthly} knownDebtPayments={knownDebtPayments} />
        </>
      ) : (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="font-medium">{NO_INCOME[income.status].title}</p>
            <p className="text-sm text-muted-foreground">{NO_INCOME[income.status].detail}</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
