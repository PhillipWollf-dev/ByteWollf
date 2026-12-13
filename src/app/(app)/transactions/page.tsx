import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Landmark } from "lucide-react";
import { z } from "zod";
import { Money } from "@/components/money";
import { TransactionFilters } from "@/components/transactions/transaction-filters";
import { TransactionList } from "@/components/transactions/transaction-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CATEGORY_OPTIONS } from "@/lib/finance/categories";
import {
  countTransactions,
  getAccountFilterOptions,
  PAGE_SIZE,
  searchTransactions,
  type TransactionFilters as Filters,
} from "@/lib/finance/transactions";
import { formatCurrency, formatShortDate } from "@/lib/format";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Transactions" };

/**
 * URL parameters come from the browser, so every one is validated. Anything
 * invalid is simply ignored (`.catch(undefined)`) rather than erroring.
 */
const isoDate = z.iso.date();
const paramsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  from: isoDate.optional().catch(undefined),
  to: isoDate.optional().catch(undefined),
  account: z.cuid().optional().catch(undefined),
  category: z.enum(CATEGORY_OPTIONS).optional().catch(undefined),
  type: z.enum(["INCOME", "EXPENSE", "TRANSFER"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const user = await requireUser();
  const raw = await searchParams;
  const p = paramsSchema.parse(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, first(v)])));
  const filters: Filters = {
    q: p.q || undefined,
    from: p.from,
    to: p.to,
    accountId: p.account,
    category: p.category,
    type: p.type,
    page: p.page,
  };

  const [totalEver, accounts] = await Promise.all([countTransactions(user.id), getAccountFilterOptions(user.id)]);

  const header = (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">Transactions</h2>
      <p className="text-sm text-muted-foreground">Everything that moved in or out of your accounts.</p>
    </div>
  );

  if (totalEver === 0) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
              {accounts.length === 0 ? <Landmark className="size-6" aria-hidden /> : <ArrowLeftRight className="size-6" aria-hidden />}
            </span>
            <div className="max-w-md">
              <p className="font-medium">{accounts.length === 0 ? "No banks connected yet" : "No transactions yet"}</p>
              <p className="text-sm text-muted-foreground">
                {accounts.length === 0
                  ? "Connect a bank and your transaction history is imported automatically."
                  : "Your bank may still be preparing your history. Click Refresh on the Accounts page in a minute or two."}
              </p>
            </div>
            <Button asChild>
              <Link href="/accounts">Go to Accounts</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const data = await searchTransactions(user.id, filters);
  const page = Math.min(filters.page, data.pageCount);
  const firstShown = data.total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const lastShown = Math.min(page * PAGE_SIZE, data.total);

  const pageHref = (n: number) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(raw)) {
      const value = first(v);
      if (value && k !== "page") next.set(k, value);
    }
    if (n > 1) next.set("page", String(n));
    const query = next.toString();
    return query ? `/transactions?${query}` : "/transactions";
  };

  return (
    <div className="flex flex-col gap-6">
      {header}
      <TransactionFilters accounts={accounts} />

      <section aria-label="Totals for these transactions" className="grid grid-cols-3 gap-3">
        {[
          { label: "Income", value: <Money amount={data.summary.income} tone="positive" /> },
          { label: "Spending", value: <Money amount={data.summary.spending} /> },
          {
            label: "Net",
            value: <Money amount={data.summary.net} signed tone={data.summary.net >= 0 ? "positive" : "negative"} />,
          },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border bg-card px-4 py-3">
            <div className="text-xs text-muted-foreground">{s.label}</div>
            <div className="mt-0.5 text-lg font-semibold tracking-tight md:text-xl">{s.value}</div>
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>
              {data.total.toLocaleString()} {data.total === 1 ? "transaction" : "transactions"}
            </CardTitle>
            <CardDescription>
              {data.total > 0 ? `Showing ${firstShown}–${lastShown}. ` : ""}Transfers between your own accounts don’t count
              as income or spending.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {data.rows.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No transactions match these filters.</p>
            ) : (
              <TransactionList rows={data.rows} />
            )}

            {data.pageCount > 1 && (
              <nav aria-label="Pages" className="flex items-center justify-between border-t pt-4">
                {page > 1 ? (
                  <Button variant="outline" size="sm" asChild>
                    <Link href={pageHref(page - 1)} scroll={false}>
                      <ChevronLeft aria-hidden />
                      Newer
                    </Link>
                  </Button>
                ) : (
                  <span />
                )}
                <span className="text-sm text-muted-foreground">
                  Page {page} of {data.pageCount}
                </span>
                {page < data.pageCount ? (
                  <Button variant="outline" size="sm" asChild>
                    <Link href={pageHref(page + 1)} scroll={false}>
                      Older
                      <ChevronRight aria-hidden />
                    </Link>
                  </Button>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Monthly totals</CardTitle>
              <CardDescription>For the transactions shown</CardDescription>
            </CardHeader>
            <CardContent>
              {data.monthly.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing to total.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      <th className="pb-2 text-left font-medium">Month</th>
                      <th className="pb-2 text-right font-medium">Income</th>
                      <th className="pb-2 text-right font-medium">Spending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.monthly.map((m) => (
                      <tr key={m.month}>
                        <td className="py-2">{monthFmt.format(new Date(`${m.month}-01T00:00:00Z`))}</td>
                        <td className="tabular py-2 text-right text-positive">{formatCurrency(m.income)}</td>
                        <td className="tabular py-2 text-right">{formatCurrency(m.spending)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Largest expenses</CardTitle>
              <CardDescription>For the transactions shown</CardDescription>
            </CardHeader>
            <CardContent>
              {data.largest.length === 0 ? (
                <p className="text-sm text-muted-foreground">No spending here.</p>
              ) : (
                <ol className="flex flex-col gap-3 text-sm">
                  {data.largest.map((t) => (
                    <li key={t.id} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{t.merchantName ?? t.name}</span>
                        <span className="text-xs text-muted-foreground">{formatShortDate(t.date)}</span>
                      </span>
                      <Money amount={Math.abs(t.amount)} className="font-medium" />
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
