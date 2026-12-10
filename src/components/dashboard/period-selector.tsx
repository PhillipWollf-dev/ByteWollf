import Link from "next/link";
import type { Period } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

const OPTIONS: { value: Period; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
];

/**
 * The selected period lives in the URL (`?period=quarter`) instead of
 * React state. That makes it shareable/bookmarkable, keeps the back
 * button working, and lets the Server Component compute the numbers —
 * no client-side JavaScript needed for this control.
 */
export function PeriodSelector({ value }: { value: Period }) {
  return (
    <nav aria-label="Reporting period" className="inline-flex rounded-lg bg-muted p-1">
      {OPTIONS.map((option) => {
        const active = option.value === value;
        return (
          <Link
            key={option.value}
            href={option.value === "month" ? "/dashboard" : `/dashboard?period=${option.value}`}
            aria-current={active ? "page" : undefined}
            scroll={false}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}
