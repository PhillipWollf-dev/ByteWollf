import { ArrowLeftRight } from "lucide-react";
import { Money } from "@/components/money";
import { CategorySelect } from "@/components/transactions/category-select";
import { MerchantLogo } from "@/components/transactions/merchant-logo";
import { Badge } from "@/components/ui/badge";
import type { TransactionRow } from "@/lib/finance/transactions";

const dayFmt = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC", // dates are calendar dates, stored as UTC midnight
});

function groupByDay(rows: TransactionRow[]) {
  const groups: { date: string; rows: TransactionRow[] }[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last?.date === row.date) last.rows.push(row);
    else groups.push({ date: row.date, rows: [row] });
  }
  return groups;
}

function Amount({ row }: { row: TransactionRow }) {
  if (row.flow === "TRANSFER") {
    return (
      <span className="flex items-center justify-end gap-1 text-muted-foreground">
        <ArrowLeftRight className="size-3.5" aria-label="Transfer" />
        <Money amount={row.amount} signed className="font-medium" />
      </span>
    );
  }
  return <Money amount={row.amount} signed tone={row.flow === "INCOME" ? "positive" : "auto"} className="font-medium" />;
}

function Row({ row }: { row: TransactionRow }) {
  const title = row.merchantName ?? row.name;
  return (
    <li className="flex items-center gap-3 py-3">
      <MerchantLogo src={row.logoUrl} name={title} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{title}</span>
          {row.isPending && (
            <Badge variant="outline" className="shrink-0 text-[0.65rem]">
              Pending
            </Badge>
          )}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {row.accountName}
          {row.accountMask && ` ··${row.accountMask}`}
          {row.merchantName && row.merchantName !== row.name && <span className="max-sm:hidden"> · {row.name}</span>}
        </div>
        <div className="mt-1.5 md:hidden">
          <CategorySelect transactionId={row.id} category={row.category} isEdited={row.isCategoryEdited} />
        </div>
      </div>
      <div className="hidden w-48 justify-end md:flex">
        <CategorySelect transactionId={row.id} category={row.category} isEdited={row.isCategoryEdited} />
      </div>
      <div className="w-28 shrink-0 text-right text-sm">
        <Amount row={row} />
      </div>
    </li>
  );
}

export function TransactionList({ rows }: { rows: TransactionRow[] }) {
  return (
    <div className="flex flex-col gap-4">
      {groupByDay(rows).map((group) => (
        <section key={group.date} aria-label={dayFmt.format(new Date(`${group.date}T00:00:00Z`))}>
          <h3 className="sticky top-0 z-10 -mx-1 bg-card/95 px-1 py-1 text-xs font-medium tracking-wide text-muted-foreground uppercase backdrop-blur">
            {dayFmt.format(new Date(`${group.date}T00:00:00Z`))}
          </h3>
          <ul className="divide-y">
            {group.rows.map((row) => (
              <Row key={row.id} row={row} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
