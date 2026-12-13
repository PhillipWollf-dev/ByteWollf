import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownCircle, ArrowUpCircle, Info, PiggyBank, TrendingUp } from "lucide-react";
import { StatCard } from "@/components/dashboard/stat-card";
import { Money } from "@/components/money";
import { AccountBalanceChart, NetWorthChart } from "@/components/reports/balance-charts";
import { CashFlowReportChart } from "@/components/reports/cash-flow-report-chart";
import { RangePicker } from "@/components/reports/range-picker";
import {
  AccountChangeTable,
  CategoryTable,
  Change,
  MonthlyTable,
  RecurringBreakdown,
} from "@/components/reports/report-tables";
import { SpendingTrendChart } from "@/components/reports/spending-trend-chart";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getReportData } from "@/lib/finance/report-data";
import { percentChange } from "@/lib/finance/reports";
import { formatCurrency, formatLongDate, formatPercent, plural } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Reports" };

const param = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requireUser();
  const params = await searchParams;
  // URL input is validated inside resolveReportRange; bad values fall back to "last 12 months".
  const data = await getReportData(user.id, {
    range: param(params.range),
    from: param(params.from),
    to: param(params.to),
  });
  const { range, summary, previousSummary, history } = data;

  const opening = history[0]!;
  const closing = history.at(-1)!;
  const netWorthChange = closing.netWorth - opening.netWorth;
  const historyStartsLate = data.historyStart !== null && data.historyStart > range.start;
  const fullMonths = data.cashFlow.filter((m) => m.coverage === "full").length;

  return (
    <div className="flex flex-col gap-6">
      {/* Title + period */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Reports</h2>
          <p className="text-sm text-muted-foreground">
            {range.label} · {formatLongDate(range.start)} – {formatLongDate(range.end)}
          </p>
        </div>
        <RangePicker range={range} today={data.today} />
      </div>

      {!data.isLive ? (
        <Notice>
          <span className="font-medium">You’re viewing sample data.</span>{" "}
          <span className="text-muted-foreground">
            Connect a bank on the <Link href="/accounts" className="underline underline-offset-2">Accounts</Link> page
            to see reports on your own money.
          </span>
        </Notice>
      ) : !data.hasHistory ? (
        <Notice>
          <span className="font-medium">No transactions yet.</span>{" "}
          <span className="text-muted-foreground">
            Your bank is still preparing your history. Click Refresh on the{" "}
            <Link href="/accounts" className="underline underline-offset-2">Accounts</Link> page in a minute or two.
          </span>
        </Notice>
      ) : historyStartsLate ? (
        <Notice>
          <span className="font-medium">Your transaction history starts {formatLongDate(data.historyStart!)}.</span>{" "}
          <span className="text-muted-foreground">
            Months before that are left empty, and balances before it are shown flat.
          </span>
        </Notice>
      ) : null}

      {/* Headline numbers */}
      <section aria-label="Totals for the period" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Income"
          amount={summary.income}
          icon={ArrowDownCircle}
          tone="positive"
          footnote={
            <VsPrevious change={previousSummary && percentChange(summary.income, previousSummary.income)} higherIsBetter>
              {formatCurrency(summary.averageIncome)}/mo
            </VsPrevious>
          }
        />
        <StatCard
          label="Spending"
          amount={summary.spending}
          icon={ArrowUpCircle}
          tone="negative"
          footnote={
            <VsPrevious change={previousSummary && percentChange(summary.spending, previousSummary.spending)}>
              {formatCurrency(summary.averageSpending)}/mo
            </VsPrevious>
          }
        />
        <StatCard
          label={summary.net >= 0 ? "Saved" : "Overspent"}
          amount={Math.abs(summary.net)}
          icon={PiggyBank}
          tone={summary.net >= 0 ? "positive" : "negative"}
          footnote={
            summary.savingsRate !== null
              ? `${formatPercent(Math.max(summary.savingsRate, -9.99))} of income · ${formatCurrency(summary.averageNet, { signed: true })}/mo`
              : "No income in this period"
          }
        />
        <StatCard
          label="Net worth change"
          amount={Math.abs(netWorthChange)}
          icon={TrendingUp}
          tone={netWorthChange >= 0 ? "positive" : "negative"}
          footnote={
            <>
              {netWorthChange >= 0 ? "Up" : "Down"} from {formatCurrency(opening.netWorth)} to{" "}
              {formatCurrency(closing.netWorth)}
            </>
          }
        />
      </section>

      {/* Cash flow */}
      <Card>
        <CardHeader>
          <CardTitle>Monthly cash flow</CardTitle>
          <CardDescription>Income, spending and what you saved each month · transfers between your accounts are excluded</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <dl className="grid grid-cols-3 gap-4 rounded-lg bg-muted/50 p-4">
            <Stat label="Avg income" value={<Money amount={summary.averageIncome} tone="positive" />} />
            <Stat label="Avg spending" value={<Money amount={summary.averageSpending} />} />
            <Stat
              label="Avg saved"
              value={<Money amount={summary.averageNet} signed tone={summary.averageNet >= 0 ? "positive" : "negative"} />}
            />
          </dl>
          <CashFlowReportChart data={data.cashFlow} />
          <p className="-mt-3 text-xs text-muted-foreground">
            {fullMonths > 0
              ? `Averages use the ${plural(fullMonths, "finished month")}. Lighter bars are partial months.`
              : "Lighter bars are partial months."}
          </p>
          <Disclosure label="Month-by-month table">
            <MonthlyTable rows={data.cashFlow} />
          </Disclosure>
        </CardContent>
      </Card>

      {/* Spending */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="min-w-0 lg:col-span-3">
          <CardHeader>
            <CardTitle>Spending trends</CardTitle>
            <CardDescription>Monthly spending by category</CardDescription>
          </CardHeader>
          <CardContent>
            <SpendingTrendChart trend={data.trend} />
          </CardContent>
        </Card>
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle>Spending by category</CardTitle>
            <CardDescription>
              {range.label}
              {previousSummary && <> · compared with the {plural(range.months.length, "month")} before</>}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryTable rows={data.categories} hasPrevious={previousSummary !== null} />
          </CardContent>
        </Card>
      </div>

      {/* Net worth */}
      <Card>
        <CardHeader>
          <CardTitle>Net worth over time</CardTitle>
          <CardDescription>
            What you own minus what you owe
            {data.manualDebt > 0 && " · debts you added by hand count at today’s balance"}
          </CardDescription>
          <CardAction className="text-right">
            <div className="text-xs text-muted-foreground">Change</div>
            <Money
              amount={netWorthChange}
              signed
              tone={netWorthChange >= 0 ? "positive" : "negative"}
              className="text-lg font-semibold"
            />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <NetWorthChart history={history} granularity={data.granularity} />
          <p className="text-xs text-muted-foreground">
            Banks only report today’s balance. Earlier balances come from the daily snapshots ByteWollf saves when it
            syncs, and before those they’re worked out from your transactions.
          </p>
        </CardContent>
      </Card>

      {/* Accounts */}
      {data.accounts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Account balances</CardTitle>
            <CardDescription>How each account changed over the period</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <AccountBalanceChart history={history} granularity={data.granularity} accounts={data.accounts} />
            <div className="min-w-0">
              <AccountChangeTable rows={data.accountChanges} startLabel={formatLongDate(opening.date)} />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recurring */}
      <Card>
        <CardHeader>
          <CardTitle>Recurring expenses</CardTitle>
          <CardDescription>Bills and subscriptions you pay on a schedule, as a monthly amount</CardDescription>
          <CardAction>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/recurring">Manage</Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <dl className="grid grid-cols-2 gap-4 rounded-lg bg-muted/50 p-4 md:grid-cols-4">
            <Stat label="Per month" value={<Money amount={data.recurring.monthlyExpenses} />} />
            <Stat label="Per year" value={<Money amount={data.recurring.annualExpenses} />} />
            <Stat
              label="Of your income"
              value={data.recurring.shareOfIncome === null ? "—" : formatPercent(data.recurring.shareOfIncome)}
            />
            <Stat
              label="Of your spending"
              value={data.recurring.shareOfSpending === null ? "—" : formatPercent(data.recurring.shareOfSpending)}
            />
          </dl>
          <RecurringBreakdown report={data.recurring} />
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular mt-1 text-base font-semibold md:text-lg">{value}</dd>
    </div>
  );
}

function VsPrevious({
  change,
  higherIsBetter,
  children,
}: {
  change: number | null;
  higherIsBetter?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="flex flex-wrap items-center gap-x-1.5">
      <span>{children}</span>
      {change !== null && (
        <>
          <span aria-hidden>·</span>
          <Change value={change} higherIsBetter={higherIsBetter} />
          <span>vs before</span>
        </>
      )}
    </span>
  );
}

function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
        {label}
        <span className="text-xs text-muted-foreground group-open:hidden">Show</span>
        <span className="hidden text-xs text-muted-foreground group-open:inline">Hide</span>
      </summary>
      <div className="border-t px-2 pb-2">{children}</div>
    </details>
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
