import type { ReactNode } from "react";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The hover card shared by every report chart: a title, then one row per
 * series with a color swatch, and an optional total row. Values use text
 * colors, never the series color, so they stay readable in both themes.
 */
export function TooltipCard({
  title,
  note,
  rows,
  total,
}: {
  title: string;
  note?: string;
  rows: { label: string; value: number; color?: string; signed?: boolean }[];
  total?: { label: string; value: number; tone?: "positive" | "negative" };
}) {
  return (
    <div className="min-w-48 max-w-64 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <div className="mb-1.5 font-medium">
        {title}
        {note && <span className="font-normal text-muted-foreground"> · {note}</span>}
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        {rows.map((row) => (
          <Row key={row.label} label={row.label} color={row.color}>
            {formatCurrency(row.value, { signed: row.signed })}
          </Row>
        ))}
        {total && (
          <>
            <dt className="border-t pt-1 text-muted-foreground">{total.label}</dt>
            <dd
              className={cn(
                "tabular border-t pt-1 text-right font-medium",
                total.tone === "positive" && "text-positive",
                total.tone === "negative" && "text-negative",
              )}
            >
              {formatCurrency(total.value, { signed: total.tone !== undefined })}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

function Row({ label, color, children }: { label: string; color?: string; children: ReactNode }) {
  return (
    <>
      <dt className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        {color && <span className="size-2 shrink-0 rounded-[2px]" style={{ background: color }} aria-hidden />}
        <span className="truncate">{label}</span>
      </dt>
      <dd className="tabular text-right">{children}</dd>
    </>
  );
}

/** Recharts passes this shape to custom tooltip components. */
export type TooltipProps<T> = { active?: boolean; payload?: { payload: T }[] };
