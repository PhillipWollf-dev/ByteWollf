import { Money } from "@/components/money";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { categoryLabel } from "@/lib/finance/categories";
import type { Transaction } from "@/lib/finance/types";
import { formatShortDate } from "@/lib/format";

type Props = {
  transactions: Transaction[];
  /** accountId → "Checking ···· 1234" */
  accountLabels: Record<string, string>;
};

export function RecentTransactions({ transactions, accountLabels }: Props) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-20">Date</TableHead>
          <TableHead>Description</TableHead>
          <TableHead className="hidden md:table-cell">Category</TableHead>
          <TableHead className="text-right">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {transactions.map((t) => (
          <TableRow key={t.id}>
            <TableCell className="text-muted-foreground tabular">{formatShortDate(t.date)}</TableCell>
            <TableCell className="max-w-0 w-full">
              <div className="flex items-center gap-2">
                <span className="truncate font-medium">{t.merchantName ?? t.name}</span>
                {t.isPending && (
                  <Badge variant="outline" className="shrink-0 text-[0.65rem]">
                    Pending
                  </Badge>
                )}
              </div>
              <div className="truncate text-xs text-muted-foreground">{accountLabels[t.accountId]}</div>
            </TableCell>
            <TableCell className="hidden md:table-cell">
              <Badge variant="secondary" className="font-normal">
                {categoryLabel(t.category)}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <Money
                amount={t.amount}
                signed
                tone={t.flow === "INCOME" ? "positive" : "auto"}
                className={t.flow === "TRANSFER" ? "font-medium text-muted-foreground" : "font-medium"}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
