"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CategoryTrend } from "@/lib/finance/reports";
import { formatCompactCurrency, formatCurrency, formatMonth, formatMonthShortYear, formatMonthYear } from "@/lib/format";
import { TooltipCard, type TooltipProps } from "./chart-tooltip";

/**
 * Monthly spending over time.
 *
 *  - "Top categories": stacked bars, one color per big category plus a
 *    gray "Everything else". Colors follow the theme's chart palette in a
 *    fixed order.
 *  - A single category: one bar per month with the monthly average as a
 *    dashed line, to spot months that ran high.
 *
 * Switching views is instant because the server already sent every
 * category's monthly totals.
 */
const SLOT_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const REST_COLOR = "color-mix(in oklab, var(--muted-foreground) 45%, transparent)";
const STACKED = "__stacked";

type Row = CategoryTrend["rows"][number] & { label: string };

type Series = { key: string; label: string; color: string };

function TrendTooltip({ active, payload, series, stacked }: TooltipProps<Row> & { series: Series[]; stacked: boolean }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  const note = d.coverage === "none" ? "before your history" : d.coverage === "partial" ? "partial month" : undefined;
  return (
    <TooltipCard
      title={formatMonthYear(d.month)}
      note={note}
      // Top of the stack first, matching what you see in the chart.
      rows={[...series].reverse().map((s) => ({ label: s.label, value: Number(d[s.key] ?? 0), color: s.color }))}
      total={stacked ? { label: "Total spending", value: d.total } : undefined}
    />
  );
}

export function SpendingTrendChart({ trend }: { trend: CategoryTrend }) {
  const [view, setView] = useState(STACKED);
  const multiYear = new Set(trend.rows.map((r) => r.month.slice(0, 4))).size > 1;
  const rows: Row[] = trend.rows.map((r) => ({ ...r, label: multiYear ? formatMonthShortYear(r.month) : formatMonth(r.month) }));

  const series: Series[] =
    view === STACKED
      ? trend.series.map((s, i) => ({ ...s, color: SLOT_COLORS[i] ?? REST_COLOR }))
      : [{ key: view, label: trend.all.find((c) => c.key === view)?.label ?? view, color: "var(--chart-1)" }];
  // The rest bucket is always last, so give it gray rather than a palette slot.
  if (view === STACKED && series.at(-1)?.key === "__rest") series.at(-1)!.color = REST_COLOR;

  const config = Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }])) satisfies ChartConfig;

  const withData = rows.filter((r) => r.coverage === "full");
  const average =
    view !== STACKED && withData.length > 0 ? withData.reduce((sum, r) => sum + Number(r[view] ?? 0), 0) / withData.length : null;

  if (trend.all.length === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">No spending in this period.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select value={view} onValueChange={setView}>
          <SelectTrigger size="sm" className="w-56" aria-label="Category to show">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={STACKED}>Top categories</SelectItem>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>One category</SelectLabel>
              {trend.all.map((c) => (
                <SelectItem key={c.key} value={c.key}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {average !== null && (
          <p className="text-sm text-muted-foreground">
            Average <span className="tabular font-medium text-foreground">{formatCurrency(average)}</span> / month
          </p>
        )}
      </div>

      <ChartContainer config={config} className="aspect-auto h-80 w-full">
        <BarChart data={rows} barCategoryGap="24%" margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} />
          <YAxis tickLine={false} axisLine={false} width={56} tickCount={5} tickFormatter={(v: number) => formatCompactCurrency(v)} />
          <ChartTooltip cursor={{ fillOpacity: 0.5 }} content={<TrendTooltip series={series} stacked={view === STACKED} />} />
          {series.length > 1 && <ChartLegend content={<ChartLegendContent className="flex-wrap gap-x-4 gap-y-1.5 [&>div]:whitespace-nowrap" />} />}
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              stackId="spending"
              fill={`var(--color-${s.key})`}
              // A thin line in the card color separates stacked segments.
              stroke="var(--card)"
              strokeWidth={series.length > 1 ? 1.5 : 0}
              radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={36}
            />
          ))}
          {average !== null && (
            <ReferenceLine
              y={average}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 4"
              label={{ value: "avg", position: "insideTopRight", fill: "var(--muted-foreground)", fontSize: 11 }}
            />
          )}
        </BarChart>
      </ChartContainer>
    </div>
  );
}
