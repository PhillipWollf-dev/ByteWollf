import Link from "next/link";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { REPORT_PRESETS, type ReportPreset, type ReportRange } from "@/lib/finance/reports";
import { cn } from "@/lib/utils";

/**
 * Reporting period picker. Like the dashboard's period selector, the
 * choice lives in the URL (`/reports?range=6m` or
 * `/reports?from=2026-01&to=2026-06`), so the server computes the
 * report and the link can be bookmarked.
 *
 * The custom range is a plain HTML form with month inputs that submits
 * with GET — no client JavaScript needed. The server validates whatever
 * arrives (see resolveReportRange).
 */
export function RangePicker({ range, today }: { range: ReportRange; today: string }) {
  const thisMonth = today.slice(0, 7);
  const lastMonth = range.months.at(-1)!.slice(0, 7);

  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <nav aria-label="Reporting period" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
        {(Object.keys(REPORT_PRESETS) as ReportPreset[]).map((key) => {
          const active = range.key === key;
          return (
            <Link
              key={key}
              href={key === "12m" ? "/reports" : `/reports?range=${key}`}
              aria-current={active ? "page" : undefined}
              scroll={false}
              title={REPORT_PRESETS[key]}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors",
                active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {SHORT_LABELS[key]}
            </Link>
          );
        })}
      </nav>

      <details className="group" open={range.key === "custom" ? true : undefined}>
        <summary
          className={cn(
            "flex cursor-pointer list-none items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground sm:justify-end [&::-webkit-details-marker]:hidden",
            range.key === "custom" && "font-medium text-foreground",
          )}
        >
          <CalendarRange className="size-4" aria-hidden />
          Custom range
        </summary>
        <form action="/reports" method="get" className="mt-2 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            From
            <input
              type="month"
              name="from"
              required
              max={thisMonth}
              defaultValue={range.start.slice(0, 7)}
              className="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            To
            <input
              type="month"
              name="to"
              required
              max={thisMonth}
              defaultValue={lastMonth}
              className="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
            />
          </label>
          <Button type="submit" size="sm">
            Apply
          </Button>
        </form>
      </details>
    </div>
  );
}

const SHORT_LABELS: Record<ReportPreset, string> = {
  "3m": "3M",
  "6m": "6M",
  "12m": "12M",
  ytd: "YTD",
  "last-year": "Last year",
  "24m": "24M",
};
