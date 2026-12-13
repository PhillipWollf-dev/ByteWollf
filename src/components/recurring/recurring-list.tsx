import { Money } from "@/components/money";
import { RecurringItemMenu } from "@/components/recurring/recurring-actions";
import type { AccountOption } from "@/components/recurring/recurring-form-dialog";
import { MerchantLogo } from "@/components/transactions/merchant-logo";
import { Badge } from "@/components/ui/badge";
import { monthlyEquivalent } from "@/lib/finance/calculations";
import { categoryLabel } from "@/lib/finance/categories";
import type { RecurringRow } from "@/lib/finance/recurring";
import { formatCurrency, formatDateNear, formatFrequency } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Date line under the amount: when it's next due, or when it was last seen. */
function dateLine(item: RecurringRow, today: string) {
  if (item.status === "stopped") return item.lastDate ? `Last ${formatDateNear(item.lastDate, today)}` : "Stopped";
  if (!item.nextDate) return null;
  if (item.status === "late") return `Expected ${formatDateNear(item.nextDate, today)}`;
  if (item.nextDate === today) return "Today";
  return `Next ${formatDateNear(item.nextDate, today)}`;
}

export function RecurringList({
  items,
  accounts,
  today,
  empty,
}: {
  items: RecurringRow[];
  accounts: AccountOption[];
  today: string;
  empty: string;
}) {
  if (items.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;

  return (
    <ul className="flex flex-col divide-y">
      {items.map((item) => {
        const perMonth = monthlyEquivalent(item);
        const muted = item.status === "stopped" || item.isDismissed;
        return (
          <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <MerchantLogo src={item.logoUrl} name={item.name} className={cn(muted && "opacity-60")} />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={cn("truncate font-medium", muted && "text-muted-foreground")}>{item.name}</span>
                {item.status === "late" && (
                  <Badge variant="outline" className="border-negative/40 text-negative">
                    Late
                  </Badge>
                )}
                {item.source === "MANUAL" && <Badge variant="secondary">Added by you</Badge>}
                {item.userModified && <Badge variant="secondary">Edited</Badge>}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {formatFrequency(item.frequency)} · {categoryLabel(item.category)}
                {item.accountLabel && <span className="hidden sm:inline"> · {item.accountLabel}</span>}
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end text-right">
              <Money
                amount={item.averageAmount}
                tone={item.isIncome && !muted ? "positive" : "neutral"}
                className={cn("text-sm font-semibold", muted && "text-muted-foreground")}
              />
              <span className="text-xs text-muted-foreground">
                {dateLine(item, today)}
                {item.frequency !== "MONTHLY" && !muted && (
                  <span className="hidden sm:inline"> · ≈{formatCurrency(perMonth)}/mo</span>
                )}
              </span>
            </div>

            <RecurringItemMenu item={item} accounts={accounts} today={today} />
          </li>
        );
      })}
    </ul>
  );
}
