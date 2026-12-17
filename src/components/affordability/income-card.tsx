import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { IncomeSummary } from "@/lib/finance/income";
import { formatCurrency, formatLongDate } from "@/lib/format";

/** The income everything on the page is based on, and where it came from. */
export function IncomeCard({ income, isLive }: { income: IncomeSummary; isLive: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Your take-home income</CardTitle>
        <CardDescription>
          {income.isFullYear ? "Last 12 months" : "Since your history starts"} · {formatLongDate(income.start)} –{" "}
          {formatLongDate(income.end)}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <div>
          <p className="tabular text-3xl font-semibold tracking-tight">
            {formatCurrency(income.monthly, { whole: true })}
            <span className="text-base font-normal text-muted-foreground"> a month</span>
          </p>
          <p className="text-sm text-muted-foreground">{formatCurrency(income.total)} in total, averaged per month.</p>
          {!income.isFullYear && (
            <p className="mt-2 text-sm text-muted-foreground">
              You have less than 12 months of transactions, so this may change as more history comes in.
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2 text-sm">
          <ul className="flex flex-col gap-1.5">
            {income.sources.map((s, i) => (
              <li key={i} className="flex items-baseline justify-between gap-4">
                <span className="min-w-0 truncate" title={s.name}>
                  {s.name}
                </span>
                <span className="tabular shrink-0">{formatCurrency(s.amount)}</span>
              </li>
            ))}
          </ul>
          {isLive && (
            <p className="text-xs text-muted-foreground">
              Something here isn’t income, or is missing? Change its category on{" "}
              <Link href="/transactions" className="underline underline-offset-2">
                Transactions
              </Link>
              .
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
