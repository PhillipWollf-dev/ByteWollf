import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, HandCoins, Landmark, Percent, Receipt } from "lucide-react";
import { StatCard } from "@/components/dashboard/stat-card";
import { AddDebtButton } from "@/components/loans/debt-actions";
import { DebtList } from "@/components/loans/debt-list";
import { PayoffPlanner } from "@/components/loans/payoff-planner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { todayISO } from "@/lib/dates";
import { getDebts, summarizeDebts } from "@/lib/finance/debts";
import { getUserAccounts } from "@/lib/finance/accounts";
import { formatCurrency, formatPercent, formatRate, plural } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Loans & Debt" };

export default async function LoansPage() {
  const user = await requireUser();
  const today = todayISO();
  const [debts, accounts] = await Promise.all([getDebts(user.id, today), getUserAccounts(user.id)]);
  const summary = summarizeDebts(debts);

  const cards = debts.filter((d) => d.isRevolving);
  const loans = debts.filter((d) => !d.isRevolving);
  const owed = debts.filter((d) => d.balance > 0);
  const plannable = owed.filter((d) => d.interestRate !== null && d.monthlyPayment !== null);
  const excluded = owed.filter((d) => d.interestRate === null || d.monthlyPayment === null).map((d) => d.name);

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Loans & Debt</h2>
        <p className="text-sm text-muted-foreground">What you owe, what it costs, and when it’s paid off.</p>
      </div>
      <AddDebtButton />
    </div>
  );

  if (debts.length === 0) {
    const noBanks = accounts.length === 0;
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
              {noBanks ? <Landmark className="size-6" aria-hidden /> : <HandCoins className="size-6" aria-hidden />}
            </span>
            <div className="max-w-md">
              <p className="font-medium">{noBanks ? "No banks connected yet" : "No debts found"}</p>
              <p className="text-sm text-muted-foreground">
                {noBanks
                  ? "Connect a bank and its credit cards and loans show up here with their rates and payments. You can also add a debt yourself."
                  : "None of your connected accounts are credit cards or loans. If you owe money elsewhere, add it yourself."}
              </p>
            </div>
            {noBanks && (
              <Button asChild variant="outline">
                <Link href="/accounts">Go to Accounts</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}

      <section aria-label="Debt totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total debt"
          amount={summary.totalDebt}
          icon={HandCoins}
          tone="negative"
          footnote={`${formatCurrency(summary.cardDebt)} cards & credit lines · ${formatCurrency(summary.loanDebt)} loans`}
        />
        <StatCard
          label="Monthly payments"
          amount={summary.monthlyPayments}
          icon={CalendarClock}
          footnote={`Across ${plural(owed.length, "debt")}`}
        />
        <StatCard
          label="Interest per month"
          amount={summary.monthlyInterest}
          icon={Percent}
          tone="negative"
          footnote={
            summary.averageRate === null
              ? "Add interest rates to see this"
              : `Average rate ${formatRate(summary.averageRate)}`
          }
        />
        <StatCard
          label="Interest per year"
          amount={summary.monthlyInterest * 12}
          icon={Receipt}
          footnote="At today’s balances"
        />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Credit cards & lines of credit</CardTitle>
              <CardDescription>
                {cards.length === 0
                  ? "None"
                  : `${plural(cards.length, "account")} · ${formatCurrency(summary.cardDebt)} owed${
                      summary.utilization !== null ? ` · ${formatPercent(summary.utilization)} of your card limits used` : ""
                    }`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DebtList debts={cards} today={today} empty="No credit cards." />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Loans</CardTitle>
              <CardDescription>
                {loans.length === 0 ? "None" : `${plural(loans.length, "loan")} · ${formatCurrency(summary.loanDebt)} owed`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DebtList debts={loans} today={today} empty="No loans." />
            </CardContent>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Payoff planner</CardTitle>
              <CardDescription>See how extra payments change your debt-free date.</CardDescription>
            </CardHeader>
            <CardContent>
              <PayoffPlanner
                debts={plannable.map((d) => ({
                  id: d.id,
                  name: d.name,
                  balance: d.balance,
                  rate: d.interestRate!,
                  payment: d.monthlyPayment!,
                }))}
                excluded={excluded}
                today={today}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
