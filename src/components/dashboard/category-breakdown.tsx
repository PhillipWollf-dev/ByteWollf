import type { CategoryTotal } from "@/lib/finance/calculations";
import { formatCurrency, formatPercent } from "@/lib/format";

/**
 * Spending by category as a ranked list of bars. Plain HTML instead of
 * a chart library: every value is printed next to its bar, it's readable
 * by screen readers as a list, and it needs no client JavaScript.
 */
export function CategoryBreakdown({ categories }: { categories: CategoryTotal[] }) {
  if (categories.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No spending in this period yet.</p>;
  }

  const max = Math.max(...categories.map((c) => c.amount));

  return (
    <ul className="flex flex-col gap-3.5">
      {categories.map((c) => (
        <li key={c.category} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{c.label}</span>
            <span className="flex shrink-0 items-baseline gap-2">
              <span className="tabular font-medium">{formatCurrency(c.amount)}</span>
              <span className="tabular w-9 text-right text-xs text-muted-foreground">{formatPercent(c.share)}</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-chart-1" style={{ width: `${(c.amount / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
