import { Money } from "@/components/money";
import type { UpcomingPayment } from "@/lib/finance/calculations";
import { categoryLabel } from "@/lib/finance/categories";
import { parseISODate } from "@/lib/dates";
import { cn } from "@/lib/utils";

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

function dueLabel(days: number) {
  if (days === 0) return "Due today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

export function UpcomingPayments({ payments, limit = 6 }: { payments: UpcomingPayment[]; limit?: number }) {
  if (payments.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Nothing due in the next 30 days.</p>;
  }

  return (
    <ul className="flex flex-col divide-y">
      {payments.slice(0, limit).map((p) => {
        const date = parseISODate(p.nextDate);
        return (
          <li key={p.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
            <div className="flex w-11 shrink-0 flex-col items-center rounded-lg border bg-muted/50 py-1 leading-none">
              <span className="text-[0.65rem] font-medium text-muted-foreground uppercase">{monthFmt.format(date)}</span>
              <span className="tabular text-base font-semibold">{date.getUTCDate()}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{p.name}</div>
              <div className="truncate text-xs text-muted-foreground">
                {categoryLabel(p.category)} ·{" "}
                <span className={cn(p.daysUntil <= 3 && "font-medium text-negative")}>{dueLabel(p.daysUntil)}</span>
              </div>
            </div>
            <Money amount={p.averageAmount} className="text-sm font-medium" />
          </li>
        );
      })}
    </ul>
  );
}
