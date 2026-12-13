"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CATEGORY_OPTIONS, categoryLabel } from "@/lib/finance/categories";

/**
 * Filter bar for the Transactions page.
 *
 * The URL is the single source of truth (?q=…&from=…&account=…). The
 * page is a Server Component that reads those params and queries the
 * database; this component only rewrites the URL. That gives us
 * bookmarkable, shareable views and a working Back button for free.
 */

type AccountOption = { id: string; name: string; mask: string | null; isHidden: boolean };

const ALL = "all";

// Date presets, computed from the viewer's own calendar date.
function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function presetRange(preset: string): { from?: string; to?: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case "this-month":
      return { from: iso(new Date(y, m, 1)) };
    case "last-month":
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case "30d":
      return { from: iso(new Date(y, m, now.getDate() - 29)) };
    case "90d":
      return { from: iso(new Date(y, m, now.getDate() - 89)) };
    case "this-year":
      return { from: iso(new Date(y, 0, 1)) };
    case "last-year":
      return { from: iso(new Date(y - 1, 0, 1)), to: iso(new Date(y - 1, 11, 31)) };
    default:
      return {};
  }
}
const PRESETS: [string, string][] = [
  ["all", "All time"],
  ["this-month", "This month"],
  ["last-month", "Last month"],
  ["30d", "Last 30 days"],
  ["90d", "Last 90 days"],
  ["this-year", "This year"],
  ["last-year", "Last year"],
];

export function TransactionFilters({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;
  const matchingPreset = PRESETS.find(([key]) => {
    const r = presetRange(key);
    return r.from === from && r.to === to;
  })?.[0];
  const [customDates, setCustomDates] = useState(false);
  const period = customDates || !matchingPreset ? "custom" : matchingPreset;

  function update(patch: Record<string, string | undefined>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete("page"); // new filters start at page 1
    const query = next.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  // Search: wait until the user pauses typing (300 ms) before updating the URL.
  const [q, setQ] = useState(params.get("q") ?? "");
  const lastPushed = useRef(params.get("q") ?? "");
  useEffect(() => {
    const value = q.trim();
    if (value === lastPushed.current) return;
    const timer = setTimeout(() => {
      lastPushed.current = value;
      update({ q: value || undefined });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `update` changes every render; only q matters
  }, [q]);

  const hasFilters = ["q", "from", "to", "account", "category", "type"].some((k) => params.has(k));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative lg:max-w-xs lg:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search merchants and descriptions"
            aria-label="Search transactions"
            className="pl-8"
            maxLength={100}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select
            value={period}
            onValueChange={(value) => {
              if (value === "custom") {
                setCustomDates(true);
                return;
              }
              setCustomDates(false);
              update(presetRange(value));
            }}
          >
            <SelectTrigger aria-label="Filter by date range" className="w-full sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESETS.map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
              <SelectItem value="custom">Custom range…</SelectItem>
            </SelectContent>
          </Select>

          <Select value={params.get("account") ?? ALL} onValueChange={(v) => update({ account: v === ALL ? undefined : v })}>
            <SelectTrigger aria-label="Filter by account" className="w-full sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All accounts</SelectItem>
              <SelectSeparator />
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                  {a.mask ? ` ··${a.mask}` : ""}
                  {a.isHidden ? " (hidden)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={params.get("category") ?? ALL} onValueChange={(v) => update({ category: v === ALL ? undefined : v })}>
            <SelectTrigger aria-label="Filter by category" className="w-full sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All categories</SelectItem>
              <SelectSeparator />
              {CATEGORY_OPTIONS.map((c) => (
                <SelectItem key={c} value={c}>
                  {categoryLabel(c)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={params.get("type") ?? ALL} onValueChange={(v) => update({ type: v === ALL ? undefined : v })}>
            <SelectTrigger aria-label="Filter by type" className="w-full sm:w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All types</SelectItem>
              <SelectItem value="INCOME">Income</SelectItem>
              <SelectItem value="EXPENSE">Spending</SelectItem>
              <SelectItem value="TRANSFER">Transfers</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2 lg:ml-auto">
          {isPending && <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQ("");
                lastPushed.current = "";
                setCustomDates(false);
                startTransition(() => router.replace(pathname, { scroll: false }));
              }}
            >
              <X aria-hidden />
              Clear filters
            </Button>
          )}
        </div>
      </div>

      {period === "custom" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">From</span>
            <Input type="date" value={from ?? ""} max={to} onChange={(e) => update({ from: e.target.value || undefined })} className="w-40" />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">To</span>
            <Input type="date" value={to ?? ""} min={from} onChange={(e) => update({ to: e.target.value || undefined })} className="w-40" />
          </label>
        </div>
      )}
    </div>
  );
}
