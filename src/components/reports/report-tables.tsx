import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Money } from "@/components/money";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AccountChange, CategoryRow, MonthRow, RecurringReport } from "@/lib/finance/reports";
import { formatCurrency, formatFrequency, formatMonthYear, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The tables on the Reports page. Server Components: plain HTML, no
 * client JavaScript. Every chart has a table next to it with the same
 * numbers, so nothing depends on color or hovering alone.
 */

/** "▲ 12%" — red when spending rose, green when it fell (`higherIsBetter` flips it). */
export function Change({ value, higherIsBetter = false }: { value: number | null; higherIsBetter?: boolean }) {
  if (value === null || !Number.isFinite(value)) return <span className="text-muted-foreground">—</span>;
  if (Math.abs(value) < 0.005) return <span className="text-muted-foreground">0%</span>;
  const up = value > 0;
  const good = up === higherIsBetter;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("tabular inline-flex items-center gap-0.5 whitespace-nowrap", good ? "text-positive" : "text-negative")}>
      <Icon className="size-3.5" aria-hidden />
      <span className="sr-only">{up ? "up" : "down"}</span>
      {formatPercent(Math.abs(value))}
    </span>
  );
}

// ── Spending by category ───────────────────────────────────────────────

export function CategoryTable({ rows, hasPrevious }: { rows: CategoryRow[]; hasPrevious: boolean }) {
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No spending in this period.</p>;
  }
  const max = rows[0]!.amount;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Category</TableHead>
          <TableHead className="text-right">Spent</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Per month</TableHead>
          {hasPrevious && <TableHead className="text-right">vs before</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => (
          <TableRow key={c.category}>
            <TableCell className="w-full max-w-0">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{c.label}</span>
                  <span className="tabular shrink-0 text-xs text-muted-foreground">{formatPercent(c.share)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full rounded-full bg-chart-1" style={{ width: `${(c.amount / max) * 100}%` }} />
                </div>
              </div>
            </TableCell>
            <TableCell className="text-right font-medium">
              <Money amount={c.amount} />
            </TableCell>
            <TableCell className="hidden text-right text-muted-foreground sm:table-cell">
              <Money amount={c.averagePerMonth} />
            </TableCell>
            {hasPrevious && (
              <TableCell className="text-right text-xs" title={`Before: ${formatCurrency(c.previous)}`}>
                <Change value={c.change} />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// ── Month by month ─────────────────────────────────────────────────────

export function MonthlyTable({ rows }: { rows: MonthRow[] }) {
  const shown = rows.filter((r) => r.coverage !== "none").reverse();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Month</TableHead>
          <TableHead className="text-right">Income</TableHead>
          <TableHead className="text-right">Spending</TableHead>
          <TableHead className="text-right">Saved</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Rate</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {shown.map((r) => (
          <TableRow key={r.month}>
            <TableCell className="whitespace-nowrap">
              {formatMonthYear(r.month)}
              {r.coverage === "partial" && <span className="text-xs text-muted-foreground"> · partial</span>}
            </TableCell>
            <TableCell className="text-right">
              <Money amount={r.income} />
            </TableCell>
            <TableCell className="text-right">
              <Money amount={r.spending} />
            </TableCell>
            <TableCell className="text-right font-medium">
              <Money amount={r.net} signed tone={r.net >= 0 ? "positive" : "negative"} />
            </TableCell>
            <TableCell className="hidden text-right text-muted-foreground sm:table-cell">
              {r.savingsRate === null ? "—" : formatPercent(r.savingsRate)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// ── Account balances ───────────────────────────────────────────────────

const TYPE_LABELS: Record<AccountChange["type"], string> = {
  DEPOSITORY: "Cash",
  CREDIT: "Credit card",
  LOAN: "Loan",
  INVESTMENT: "Investment",
  OTHER: "Other",
};

export function AccountChangeTable({ rows, startLabel }: { rows: AccountChange[]; startLabel: string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Account</TableHead>
          <TableHead className="hidden text-right sm:table-cell">{startLabel}</TableHead>
          <TableHead className="text-right">Now</TableHead>
          <TableHead className="text-right">Change</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((a) => (
          <TableRow key={a.id}>
            <TableCell className="max-w-0 w-full">
              <div className="truncate">
                {a.name}
                {a.mask && <span className="text-muted-foreground"> ···· {a.mask}</span>}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {TYPE_LABELS[a.type]} · {a.institutionName}
              </div>
            </TableCell>
            <TableCell className="hidden text-right text-muted-foreground sm:table-cell">
              <Money amount={a.start} />
            </TableCell>
            <TableCell className="text-right">
              <Money amount={a.end} />
            </TableCell>
            <TableCell className="text-right">
              {a.change === 0 ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                <Money amount={a.change} signed tone={a.isImprovement ? "positive" : "negative"} />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell colSpan={4} className="text-xs font-normal whitespace-normal text-muted-foreground">
            For cards and loans the balance is what you owe, so a drop is good news.
          </TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

// ── Recurring ──────────────────────────────────────────────────────────

export function RecurringBreakdown({ report }: { report: RecurringReport }) {
  if (report.count === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No recurring bills found yet.</p>;
  }
  const max = report.byCategory[0]?.monthly ?? 1;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="flex flex-col gap-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">By category · per month</h3>
        <ul className="flex flex-col gap-3">
          {report.byCategory.map((c) => (
            <li key={c.category} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate">{c.label}</span>
                <span className="flex shrink-0 items-baseline gap-2">
                  <Money amount={c.monthly} className="font-medium" />
                  <span className="tabular w-9 text-right text-xs text-muted-foreground">{formatPercent(c.share)}</span>
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className="h-full rounded-full bg-expense" style={{ width: `${(c.monthly / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Biggest bills</h3>
        <ul className="flex flex-col divide-y text-sm">
          {report.biggest.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2 first:pt-0">
              <span className="min-w-0">
                <span className="block truncate">{b.name}</span>
                <span className="text-xs text-muted-foreground">{formatFrequency(b.frequency)}</span>
              </span>
              <span className="shrink-0 text-right">
                <Money amount={b.monthly} className="font-medium" />
                <span className="text-xs text-muted-foreground"> /mo</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
