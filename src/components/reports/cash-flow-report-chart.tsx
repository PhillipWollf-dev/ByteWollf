"use client";

import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import type { MonthRow } from "@/lib/finance/reports";
import { formatCompactCurrency, formatMonth, formatMonthShortYear, formatMonthYear } from "@/lib/format";
import { TooltipCard, type TooltipProps } from "./chart-tooltip";

/**
 * Income and spending as paired bars per month, with what you saved
 * (income − spending) as a line on the same dollar axis.
 *
 * The current month is drawn lighter because it isn't over yet. Months
 * before your transaction history starts have no bars at all.
 */
const chartConfig = {
  income: { label: "Income", color: "var(--income)" },
  spending: { label: "Spending", color: "var(--expense)" },
  net: { label: "Saved", color: "var(--foreground)" },
} satisfies ChartConfig;

type Datum = MonthRow & { label: string };

function CashFlowTooltip({ active, payload }: TooltipProps<Datum>) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  if (d.coverage === "none") return <TooltipCard title={formatMonthYear(d.month)} note="before your history" rows={[]} />;
  return (
    <TooltipCard
      title={formatMonthYear(d.month)}
      note={d.coverage === "partial" ? "partial month" : undefined}
      rows={[
        { label: "Income", value: d.income, color: "var(--income)" },
        { label: "Spending", value: d.spending, color: "var(--expense)" },
      ]}
      total={{ label: d.net >= 0 ? "Saved" : "Overspent", value: d.net, tone: d.net >= 0 ? "positive" : "negative" }}
    />
  );
}

export function CashFlowReportChart({ data }: { data: MonthRow[] }) {
  const multiYear = new Set(data.map((d) => d.month.slice(0, 4))).size > 1;
  const rows: Datum[] = data.map((d) => ({
    ...d,
    label: multiYear ? formatMonthShortYear(d.month) : formatMonth(d.month),
  }));
  // Hide the line where there's no data instead of drawing it at $0.
  const lineData = rows.map((d) => ({ ...d, net: d.coverage === "none" ? null : d.net }));

  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-80 w-full">
      <ComposedChart data={lineData} barGap={2} barCategoryGap="24%" margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} />
        <YAxis tickLine={false} axisLine={false} width={56} tickCount={5} tickFormatter={(v: number) => formatCompactCurrency(v)} />
        <ReferenceLine y={0} stroke="var(--border)" />
        <ChartTooltip cursor={{ fillOpacity: 0.5 }} content={<CashFlowTooltip />} />
        <ChartLegend content={<ChartLegendContent className="flex-wrap gap-x-4 gap-y-1.5 [&>div]:whitespace-nowrap" />} />
        {(["income", "spending"] as const).map((key) => (
          <Bar key={key} dataKey={key} fill={`var(--color-${key})`} radius={[4, 4, 0, 0]} maxBarSize={24}>
            {rows.map((d) => (
              <Cell key={d.month} fill={`var(--color-${key})`} fillOpacity={d.coverage === "full" ? 1 : 0.5} />
            ))}
          </Bar>
        ))}
        <Line
          dataKey="net"
          type="monotone"
          stroke="var(--color-net)"
          strokeWidth={2}
          dot={{ r: 3, strokeWidth: 2, fill: "var(--card)" }}
          activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
          connectNulls={false}
        />
      </ComposedChart>
    </ChartContainer>
  );
}
