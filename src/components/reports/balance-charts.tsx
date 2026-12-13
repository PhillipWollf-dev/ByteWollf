"use client";

import { useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { BalancePoint, Granularity } from "@/lib/finance/reports";
import type { AccountType } from "@/lib/finance/types";
import { formatCompactCurrency, formatLongDate, formatMonth, formatMonthShortYear, formatShortDate } from "@/lib/format";
import { TooltipCard, type TooltipProps } from "./chart-tooltip";

type Point = BalancePoint & { label: string };

function useLabels(history: BalancePoint[], granularity: Granularity): Point[] {
  const multiYear = new Set(history.map((p) => p.date.slice(0, 4))).size > 1;
  return history.map((p, i) => ({
    ...p,
    label:
      i === 0
        ? "Start"
        : granularity === "week"
          ? formatShortDate(p.date)
          : multiYear
            ? formatMonthShortYear(p.date)
            : formatMonth(p.date),
  }));
}

// ── Net worth ──────────────────────────────────────────────────────────

const netWorthConfig = {
  netWorth: { label: "Net worth", color: "var(--chart-1)" },
  assets: { label: "Assets", color: "var(--income)" },
  liabilities: { label: "Debt", color: "var(--expense)" },
} satisfies ChartConfig;

function NetWorthTooltip({ active, payload }: TooltipProps<Point>) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <TooltipCard
      title={formatLongDate(d.date)}
      rows={[
        { label: "Assets", value: d.assets, color: "var(--income)" },
        { label: "Debt", value: d.liabilities, color: "var(--expense)" },
      ]}
      total={{ label: "Net worth", value: d.netWorth, tone: d.netWorth >= 0 ? "positive" : "negative" }}
    />
  );
}

/**
 * Net worth as a filled area, with assets and debt as thin lines on the
 * same dollar axis so you can see which one moved it.
 */
export function NetWorthChart({ history, granularity }: { history: BalancePoint[]; granularity: Granularity }) {
  const data = useLabels(history, granularity);
  const crossesZero = data.some((d) => d.netWorth < 0);
  return (
    <ChartContainer config={netWorthConfig} className="aspect-auto h-80 w-full">
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
        <defs>
          <linearGradient id="net-worth-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-netWorth)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-netWorth)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
        <YAxis tickLine={false} axisLine={false} width={60} tickCount={5} tickFormatter={(v: number) => formatCompactCurrency(v)} />
        {crossesZero && <ReferenceLine y={0} stroke="var(--border)" />}
        <ChartTooltip cursor={{ strokeDasharray: "3 3" }} content={<NetWorthTooltip />} />
        <ChartLegend content={<ChartLegendContent className="flex-wrap gap-x-4 gap-y-1.5 [&>div]:whitespace-nowrap" />} />
        <Area
          dataKey="assets"
          type="monotone"
          stroke="var(--color-assets)"
          strokeWidth={1.5}
          strokeDasharray="5 4"
          fill="none"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
        />
        <Area
          dataKey="liabilities"
          type="monotone"
          stroke="var(--color-liabilities)"
          strokeWidth={1.5}
          strokeDasharray="5 4"
          fill="none"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
        />
        <Area
          dataKey="netWorth"
          type="monotone"
          stroke="var(--color-netWorth)"
          strokeWidth={2}
          fill="url(#net-worth-fill)"
          dot={false}
          activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
        />
      </AreaChart>
    </ChartContainer>
  );
}

// ── One account ────────────────────────────────────────────────────────

type AccountOption = { id: string; name: string; mask: string | null; type: AccountType; institutionName: string };

const GROUPS: { label: string; types: AccountType[] }[] = [
  { label: "Cash", types: ["DEPOSITORY"] },
  { label: "Credit cards", types: ["CREDIT"] },
  { label: "Loans", types: ["LOAN"] },
  { label: "Investments & other", types: ["INVESTMENT", "OTHER"] },
];

const accountLabel = (a: AccountOption) => `${a.name}${a.mask ? ` ···· ${a.mask}` : ""}`;

function BalanceTooltip({ active, payload, label }: TooltipProps<Point & { balance: number }> & { label: string }) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return <TooltipCard title={formatLongDate(d.date)} rows={[{ label, value: d.balance, color: "var(--chart-1)" }]} />;
}

/**
 * One account's balance over the period. For cards and loans the line is
 * what you owe, so a falling line is good news.
 */
export function AccountBalanceChart({
  history,
  granularity,
  accounts,
}: {
  history: BalancePoint[];
  granularity: Granularity;
  accounts: AccountOption[];
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const account = accounts.find((a) => a.id === accountId);
  const data = useLabels(history, granularity).map((p) => ({ ...p, balance: p.accounts[accountId] ?? 0 }));
  const isDebt = account?.type === "CREDIT" || account?.type === "LOAN";
  const config = { balance: { label: isDebt ? "Owed" : "Balance", color: "var(--chart-1)" } } satisfies ChartConfig;

  if (!account) return null;

  return (
    <div className="flex flex-col gap-4">
      <Select value={accountId} onValueChange={setAccountId}>
        <SelectTrigger size="sm" className="w-full max-w-72" aria-label="Account to show">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {GROUPS.map((group) => {
            const options = accounts.filter((a) => group.types.includes(a.type));
            if (options.length === 0) return null;
            return (
              <SelectGroup key={group.label}>
                <SelectLabel>{group.label}</SelectLabel>
                {options.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {accountLabel(a)}
                  </SelectItem>
                ))}
              </SelectGroup>
            );
          })}
        </SelectContent>
      </Select>

      <ChartContainer config={config} className="aspect-auto h-64 w-full">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={60}
            tickCount={5}
            domain={["auto", "auto"]}
            tickFormatter={(v: number) => formatCompactCurrency(v)}
          />
          <ChartTooltip cursor={{ strokeDasharray: "3 3" }} content={<BalanceTooltip label={isDebt ? "Owed" : "Balance"} />} />
          <Line
            dataKey="balance"
            type="monotone"
            stroke="var(--color-balance)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }}
          />
        </LineChart>
      </ChartContainer>
    </div>
  );
}
