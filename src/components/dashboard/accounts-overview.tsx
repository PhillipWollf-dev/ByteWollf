import { Car, CreditCard, Landmark, LineChart, PiggyBank, Wallet } from "lucide-react";
import { Money } from "@/components/money";
import { Progress } from "@/components/ui/progress";
import type { Account } from "@/lib/finance/types";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

function AccountIcon({ account }: { account: Account }) {
  const props = { className: "size-4.5", "aria-hidden": true } as const;
  if (account.type === "CREDIT") return <CreditCard {...props} />;
  if (account.type === "LOAN") return account.subtype === "auto" ? <Car {...props} /> : <Wallet {...props} />;
  if (account.type === "INVESTMENT") return <LineChart {...props} />;
  if (account.subtype === "savings") return <PiggyBank {...props} />;
  return <Landmark {...props} />;
}

const GROUPS: { title: string; types: Account["type"][] }[] = [
  { title: "Cash", types: ["DEPOSITORY"] },
  { title: "Credit cards", types: ["CREDIT"] },
  { title: "Loans", types: ["LOAN"] },
  { title: "Investments", types: ["INVESTMENT"] },
];

function AccountCard({ account }: { account: Account }) {
  const isLiability = account.type === "CREDIT" || account.type === "LOAN";
  const utilization =
    account.type === "CREDIT" && account.creditLimit ? account.currentBalance / account.creditLimit : null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-accent/40">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-lg",
            isLiability ? "bg-expense/12 text-negative" : "bg-income/12 text-positive",
          )}
        >
          <AccountIcon account={account} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{account.name}</div>
          <div className="truncate text-xs text-muted-foreground">
            {account.institutionName}
            {account.mask && ` ···· ${account.mask}`}
          </div>
        </div>
      </div>

      <div>
        <div className="text-xs text-muted-foreground">{isLiability ? "Balance owed" : "Current balance"}</div>
        <Money amount={account.currentBalance} currency={account.currency} className="text-xl font-semibold tracking-tight" />
      </div>

      {utilization !== null ? (
        <div className="flex flex-col gap-1.5">
          <Progress
            value={Math.min(utilization * 100, 100)}
            aria-label={`Credit utilization ${formatPercent(utilization)}`}
            className={cn("h-1.5", utilization > 0.3 && "[&>[data-slot=progress-indicator]]:bg-expense")}
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{formatPercent(utilization)} utilized</span>
            <span className="tabular">
              <Money amount={account.creditLimit!} /> limit
            </span>
          </div>
        </div>
      ) : account.availableBalance !== null && account.type === "DEPOSITORY" ? (
        <div className="text-xs text-muted-foreground">
          <Money amount={account.availableBalance} /> available
        </div>
      ) : null}
    </div>
  );
}

export function AccountsOverview({ accounts }: { accounts: Account[] }) {
  return (
    <div className="flex flex-col gap-6">
      {GROUPS.map((group) => {
        const items = accounts.filter((a) => group.types.includes(a.type));
        if (items.length === 0) return null;
        return (
          <section key={group.title} aria-label={group.title} className="flex flex-col gap-3">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{group.title}</h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((account) => (
                <AccountCard key={account.id} account={account} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
