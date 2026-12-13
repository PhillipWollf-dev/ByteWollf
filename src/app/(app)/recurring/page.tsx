import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, Landmark, PiggyBank, Receipt, Repeat, Wallet } from "lucide-react";
import { StatCard } from "@/components/dashboard/stat-card";
import { UpcomingPayments } from "@/components/dashboard/upcoming-payments";
import { AddRecurringButton } from "@/components/recurring/recurring-actions";
import { RecurringList } from "@/components/recurring/recurring-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { todayISO } from "@/lib/dates";
import { monthlyEquivalent, sumMoney, summarizeRecurring, upcomingPayments } from "@/lib/finance/calculations";
import { getRecurringItems } from "@/lib/finance/recurring";
import { getAccountFilterOptions } from "@/lib/finance/transactions";
import { formatCurrency, plural } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Recurring" };

export default async function RecurringPage() {
  const user = await requireUser();
  const today = todayISO();
  const [items, accountRows] = await Promise.all([getRecurringItems(user.id, today), getAccountFilterOptions(user.id)]);

  const accounts = accountRows
    .filter((a) => !a.isHidden)
    .map((a) => ({ id: a.id, label: `${a.name}${a.mask ? ` ···· ${a.mask}` : ""}` }));

  const visible = items.filter((i) => !i.isDismissed);
  const current = visible.filter((i) => i.status !== "stopped");
  const bills = current.filter((i) => !i.isIncome);
  const income = current.filter((i) => i.isIncome);
  const stopped = visible.filter((i) => i.status === "stopped");
  const hidden = items.filter((i) => i.isDismissed);

  const totals = summarizeRecurring(current);
  const upcoming = upcomingPayments(current, today);
  const dueSoon = sumMoney(upcoming.map((p) => p.averageAmount));

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Recurring</h2>
        <p className="text-sm text-muted-foreground">Bills, subscriptions and paychecks that repeat on a schedule.</p>
      </div>
      <AddRecurringButton accounts={accounts} today={today} />
    </div>
  );

  if (items.length === 0) {
    const noBanks = accountRows.length === 0;
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
              {noBanks ? <Landmark className="size-6" aria-hidden /> : <Repeat className="size-6" aria-hidden />}
            </span>
            <div className="max-w-md">
              <p className="font-medium">{noBanks ? "No banks connected yet" : "No recurring payments found yet"}</p>
              <p className="text-sm text-muted-foreground">
                {noBanks
                  ? "Connect a bank and ByteWollf finds your bills, subscriptions and paychecks automatically. You can also add them yourself."
                  : "ByteWollf looks for payments that repeat on a schedule, which usually needs about three months of history. You can add items yourself in the meantime."}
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

  const monthlyTotal = (list: typeof items) => formatCurrency(sumMoney(list.map(monthlyEquivalent)));

  return (
    <div className="flex flex-col gap-6">
      {header}

      <section aria-label="Recurring totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Bills per month"
          amount={totals.monthlyExpenses}
          icon={Receipt}
          footnote={`${plural(bills.length, "bill")} and subscriptions`}
        />
        <StatCard
          label="Income per month"
          amount={totals.monthlyIncome}
          icon={Wallet}
          tone="positive"
          footnote={`From ${plural(income.length, "source")}`}
        />
        <StatCard
          label="Left over each month"
          amount={totals.monthlyCashFlow}
          icon={PiggyBank}
          tone={totals.monthlyCashFlow >= 0 ? "positive" : "negative"}
          footnote="Recurring income minus bills"
        />
        <StatCard
          label="Bills per year"
          amount={totals.annualExpenses}
          icon={CalendarClock}
          footnote="What your bills cost over 12 months"
        />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Bills & subscriptions</CardTitle>
              <CardDescription>
                {plural(bills.length, "item")} · about {monthlyTotal(bills)} a month
              </CardDescription>
            </CardHeader>
            <CardContent>
              <RecurringList items={bills} accounts={accounts} today={today} empty="No recurring bills found." />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Income</CardTitle>
              <CardDescription>
                {plural(income.length, "source")} · about {monthlyTotal(income)} a month
              </CardDescription>
            </CardHeader>
            <CardContent>
              <RecurringList items={income} accounts={accounts} today={today} empty="No recurring income found." />
            </CardContent>
          </Card>

          {stopped.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Stopped</CardTitle>
                <CardDescription>No payment for a while, so these don’t count in your totals.</CardDescription>
              </CardHeader>
              <CardContent>
                <RecurringList items={stopped} accounts={accounts} today={today} empty="" />
              </CardContent>
            </Card>
          )}

          {hidden.length > 0 && (
            <Card>
              <details className="group">
                <summary className="cursor-pointer list-none px-6 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  <span className="text-muted-foreground group-open:hidden">Show</span>
                  <span className="hidden text-muted-foreground group-open:inline">Hide</span> {plural(hidden.length, "item")}{" "}
                  you marked as not recurring
                </summary>
                <CardContent className="pt-4">
                  <RecurringList items={hidden} accounts={accounts} today={today} empty="" />
                </CardContent>
              </details>
            </Card>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Coming up</CardTitle>
              <CardDescription>
                {upcoming.length > 0
                  ? `${plural(upcoming.length, "bill")} · ${formatCurrency(dueSoon)} due in the next month`
                  : "Bills due in the next month."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <UpcomingPayments payments={upcoming} limit={10} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>How this works</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
              <p>
                ByteWollf looks for payments to the same merchant that repeat weekly, monthly, yearly and so on, for
                similar amounts. It checks again every time your banks refresh.
              </p>
              <p>
                Something wrong? Use <span className="font-medium text-foreground">⋯</span> to edit it or mark it as not
                recurring. Your changes are kept.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
