import type { Metadata } from "next";
import Link from "next/link";
import { CreditCard, HandCoins, Info, Landmark, TrendingUp } from "lucide-react";
import { z } from "zod";
import { AccountsOverview } from "@/components/dashboard/accounts-overview";
import { CashFlowChart } from "@/components/dashboard/cash-flow-chart";
import { CategoryBreakdown } from "@/components/dashboard/category-breakdown";
import { PeriodSelector } from "@/components/dashboard/period-selector";
import { RecentTransactions } from "@/components/dashboard/recent-transactions";
import { StatCard } from "@/components/dashboard/stat-card";
import { UpcomingPayments } from "@/components/dashboard/upcoming-payments";
import { Money } from "@/components/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PERIOD_LABELS } from "@/lib/finance/calculations";
import { getDashboardData } from "@/lib/finance/dashboard";
import { plural, formatCurrency, formatPercent, formatShortDate } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Dashboard" };

// Never trust URL input: anything other than these three falls back to "month".
const periodSchema = z.enum(["month", "quarter", "year"]).catch("month");

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const user = await requireUser();
  const period = periodSchema.parse((await searchParams).period);
  const data = await getDashboardData(user.id, period);
  const { balances, cashFlow, recurringTotals } = data;
  const periodLabel = PERIOD_LABELS[period];
  const loanCount = data.accounts.filter((a) => a.type === "LOAN").length;
  // With real data shown, flag the one card that's still sample data.
  const recurringSampleTag = data.isLive && data.isSampleRecurring ? <SampleBadge /> : null;

  return (
    <div className="flex flex-col gap-6">
      {/* Greeting + period selector */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">
            Welcome back, {user.name.split(" ")[0]}
          </h2>
          <p className="text-sm text-muted-foreground">
            Here’s where your money stands · {formatShortDate(data.range.start)} – {formatShortDate(data.today)}
          </p>
        </div>
        <PeriodSelector value={period} />
      </div>

      {!data.isLive ? (
        <Notice>
          <span className="font-medium">You’re viewing sample data.</span>{" "}
          <span className="text-muted-foreground">
            Connect a bank on the <Link href="/accounts" className="underline underline-offset-2">Accounts</Link> page
            and your real balances and transactions appear here.
          </span>
        </Notice>
      ) : !data.hasTransactions ? (
        <Notice>
          <span className="font-medium">Your balances are live; transactions are on their way.</span>{" "}
          <span className="text-muted-foreground">
            Your bank is still preparing your history. Click Refresh on the{" "}
            <Link href="/accounts" className="underline underline-offset-2">Accounts</Link> page in a minute or two.
          </span>
        </Notice>
      ) : null}

      {/* Headline balances */}
      <section aria-label="Balances" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Net worth"
          amount={balances.netWorth}
          icon={TrendingUp}
          footnote={
            <>
              {formatCurrency(balances.assets)} assets − {formatCurrency(balances.liabilities)} debt
            </>
          }
        />
        <StatCard
          label="Cash"
          amount={balances.cash}
          icon={Landmark}
          tone="positive"
          footnote="Checking and savings"
        />
        <StatCard
          label="Credit card debt"
          amount={balances.creditCardDebt}
          icon={CreditCard}
          tone="negative"
          footnote={plural(data.accounts.filter((a) => a.type === "CREDIT").length, "card")}
        />
        <StatCard
          label="Loan debt"
          amount={balances.loanDebt}
          icon={HandCoins}
          tone="negative"
          footnote={
            data.loans[0]?.monthlyPayment
              ? `${formatCurrency(data.loans.reduce((s, l) => s + (l.monthlyPayment ?? 0), 0))}/mo in payments`
              : loanCount > 0
                ? `${loanCount} ${loanCount === 1 ? "loan" : "loans"}`
                : "No active loans"
          }
        />
      </section>

      {/* Cash flow + upcoming */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Income vs. spending
            </CardTitle>
            <CardDescription>Transfers between your own accounts are excluded</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <dl className="grid grid-cols-3 gap-4 rounded-lg bg-muted/50 p-4">
              <div>
                <dt className="text-xs text-muted-foreground">Income · {periodLabel.toLowerCase()}</dt>
                <dd className="tabular mt-1 text-lg font-semibold text-positive md:text-xl">
                  {formatCurrency(cashFlow.income)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Spending</dt>
                <dd className="tabular mt-1 text-lg font-semibold md:text-xl">{formatCurrency(cashFlow.spending)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Left over</dt>
                <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <Money
                    amount={cashFlow.net}
                    signed
                    tone={cashFlow.net >= 0 ? "positive" : "negative"}
                    className="text-lg font-semibold md:text-xl"
                  />
                  {cashFlow.savingsRate !== null && cashFlow.net > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {formatPercent(cashFlow.savingsRate)} saved
                    </span>
                  )}
                </dd>
              </div>
            </dl>
            <CashFlowChart data={data.cashFlowSeries} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Upcoming payments
              {recurringSampleTag}
            </CardTitle>
            <CardDescription>Next 30 days</CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/recurring">View all</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4">
            <UpcomingPayments payments={data.upcoming} />
            <dl className="mt-auto grid grid-cols-2 gap-3 border-t pt-4 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Recurring bills / mo</dt>
                <dd className="tabular font-medium">{formatCurrency(recurringTotals.monthlyExpenses)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Per year</dt>
                <dd className="tabular font-medium">{formatCurrency(recurringTotals.annualExpenses)}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      {/* Accounts */}
      <Card>
        <CardHeader>
          <CardTitle>Accounts</CardTitle>
          <CardDescription>{data.accounts.length} accounts across your institutions</CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/accounts">Manage</Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <AccountsOverview accounts={data.accounts} />
        </CardContent>
      </Card>

      {/* Transactions + categories */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Recent transactions
            </CardTitle>
            <CardDescription>Latest activity across all accounts</CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/transactions">View all</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {data.recentTransactions.length > 0 ? (
              <RecentTransactions transactions={data.recentTransactions} accountLabels={data.accountLabels} />
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">No transactions yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Spending by category
            </CardTitle>
            <CardDescription>{periodLabel}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <CategoryBreakdown categories={data.categories} />
            {data.largestExpenses.length > 0 && (
              <div className="border-t pt-4">
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Largest expenses
                </h3>
                <ul className="flex flex-col gap-2 text-sm">
                  {data.largestExpenses.slice(0, 3).map((t) => (
                    <li key={t.id} className="flex justify-between gap-3">
                      <span className="truncate">
                        {t.merchantName ?? t.name}
                        <span className="text-muted-foreground"> · {formatShortDate(t.date)}</span>
                      </span>
                      <Money amount={Math.abs(t.amount)} className="font-medium" />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function SampleBadge() {
  return (
    <Badge
      variant="outline"
      className="font-normal text-muted-foreground"
      title="Sample data until recurring payments are detected from your transactions (next update)"
    >
      Sample
    </Badge>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/8 px-4 py-3 text-sm">
      <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <p>{children}</p>
    </div>
  );
}
