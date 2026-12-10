"use client";

import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import type { CashFlowBucket } from "@/lib/finance/calculations";
import { formatCompactCurrency, formatCurrency } from "@/lib/format";

/**
 * Income vs spending, grouped bars per month/quarter.
 *
 * A Client Component because Recharts measures the DOM and handles hover.
 * The data arrives already computed from the server as plain numbers.
 *
 * Colors come from CSS variables (--income / --expense), so the chart
 * follows light/dark mode automatically.
 */
const chartConfig = {
  income: { label: "Income", color: "var(--income)" },
  spending: { label: "Spending", color: "var(--expense)" },
} satisfies ChartConfig;

type TooltipProps = {
  active?: boolean;
  payload?: { payload: CashFlowBucket }[];
};

function CashFlowTooltip({ active, payload }: TooltipProps) {
  const bucket = payload?.[0]?.payload;
  if (!active || !bucket) return null;
  const net = bucket.income - bucket.spending;

  return (
    <div className="min-w-44 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <div className="mb-1.5 font-medium">
        {bucket.label}
        {bucket.isPartial && <span className="font-normal text-muted-foreground"> · to date</span>}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="flex items-center gap-1.5 text-muted-foreground">
          <span className="size-2 rounded-[2px] bg-income" aria-hidden /> Income
        </dt>
        <dd className="tabular text-right">{formatCurrency(bucket.income)}</dd>
        <dt className="flex items-center gap-1.5 text-muted-foreground">
          <span className="size-2 rounded-[2px] bg-expense" aria-hidden /> Spending
        </dt>
        <dd className="tabular text-right">{formatCurrency(bucket.spending)}</dd>
        <dt className="border-t pt-1 text-muted-foreground">Left over</dt>
        <dd className={`tabular border-t pt-1 text-right font-medium ${net >= 0 ? "text-positive" : "text-negative"}`}>
          {formatCurrency(net, { signed: true })}
        </dd>
      </dl>
    </div>
  );
}

export function CashFlowChart({ data }: { data: CashFlowBucket[] }) {
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-72 w-full">
      <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="0" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={52}
          tickCount={4}
          tickFormatter={(v: number) => formatCompactCurrency(v)}
        />
        <ChartTooltip cursor={{ fillOpacity: 0.5 }} content={<CashFlowTooltip />} />
        <ChartLegend content={<ChartLegendContent />} />
        {(["income", "spending"] as const).map((key) => (
          <Bar key={key} dataKey={key} fill={`var(--color-${key})`} radius={[4, 4, 0, 0]} maxBarSize={28}>
            {data.map((bucket) => (
              // The current period is incomplete, so draw it lighter.
              <Cell key={bucket.key} fill={`var(--color-${key})`} fillOpacity={bucket.isPartial ? 0.5 : 1} />
            ))}
          </Bar>
        ))}
      </BarChart>
    </ChartContainer>
  );
}
