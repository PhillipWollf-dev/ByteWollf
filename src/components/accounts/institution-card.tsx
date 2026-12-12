import { Car, CreditCard, Landmark, LineChart, PiggyBank, Wallet } from "lucide-react";
import { DisconnectButton } from "@/components/accounts/disconnect-button";
import { Money } from "@/components/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAccountSubtype } from "@/lib/format";
import type { Connection } from "@/lib/plaid/items";
import { cn } from "@/lib/utils";

type ConnectionAccount = Connection["accounts"][number];

const STATUS: Record<Connection["status"], { label: string; className: string } | null> = {
  ACTIVE: null,
  LOGIN_REQUIRED: { label: "Sign-in required", className: "border-expense/40 text-negative" },
  PENDING_EXPIRATION: { label: "Access expiring soon", className: "border-expense/40 text-negative" },
  REVOKED: { label: "Access revoked", className: "border-expense/40 text-negative" },
  ERROR: { label: "Connection error", className: "border-expense/40 text-negative" },
};

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

function AccountIcon({ account }: { account: ConnectionAccount }) {
  const props = { className: "size-4", "aria-hidden": true } as const;
  if (account.type === "CREDIT") return <CreditCard {...props} />;
  if (account.type === "LOAN") return account.subtype === "auto" ? <Car {...props} /> : <Wallet {...props} />;
  if (account.type === "INVESTMENT") return <LineChart {...props} />;
  if (account.subtype === "savings") return <PiggyBank {...props} />;
  return <Landmark {...props} />;
}

function InstitutionLogo({ connection }: { connection: Connection }) {
  if (connection.institutionLogo) {
    return (
      // A small data: URI from Plaid — next/image adds nothing here.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`data:image/png;base64,${connection.institutionLogo}`}
        alt=""
        className="size-10 rounded-lg bg-white object-contain p-1"
      />
    );
  }
  const initials = (connection.institutionName ?? "?").replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("");
  return (
    <span
      className="flex size-10 items-center justify-center rounded-lg bg-muted text-sm font-semibold"
      style={connection.institutionColor ? { backgroundColor: connection.institutionColor, color: "white" } : undefined}
    >
      {initials || "?"}
    </span>
  );
}

function AccountRow({ account }: { account: ConnectionAccount }) {
  const isLiability = account.type === "CREDIT" || account.type === "LOAN";
  return (
    <li className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          isLiability ? "bg-expense/12 text-negative" : "bg-income/12 text-positive",
        )}
      >
        <AccountIcon account={account} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">
          {account.name}
          {account.mask && <span className="font-normal text-muted-foreground"> ···· {account.mask}</span>}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {formatAccountSubtype(account.subtype ?? account.type)}
          {account.type === "DEPOSITORY" && account.availableBalance !== null && (
            <span>
              {" "}
              · <Money amount={account.availableBalance} currency={account.isoCurrencyCode} /> available
            </span>
          )}
          {account.type === "CREDIT" && account.creditLimit !== null && (
            <span>
              {" "}
              · <Money amount={account.creditLimit} currency={account.isoCurrencyCode} /> limit
            </span>
          )}
        </div>
      </div>
      <div className="text-right">
        {account.currentBalance !== null ? (
          <Money amount={account.currentBalance} currency={account.isoCurrencyCode} className="text-sm font-semibold" />
        ) : (
          <span className="text-sm text-muted-foreground">—</span>
        )}
        <div className="text-xs text-muted-foreground">{isLiability ? "owed" : "balance"}</div>
      </div>
    </li>
  );
}

export function InstitutionCard({ connection }: { connection: Connection }) {
  const status = STATUS[connection.status];
  const name = connection.institutionName ?? "Unknown institution";

  return (
    <Card>
      <CardHeader className="flex items-center gap-3">
        <InstitutionLogo connection={connection} />
        <div className="min-w-0 flex-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            {name}
            {status && (
              <Badge variant="outline" className={status.className}>
                {status.label}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            {connection.accounts.length} {connection.accounts.length === 1 ? "account" : "accounts"} · connected{" "}
            {dateFmt.format(connection.createdAt)}
          </CardDescription>
        </div>
        <CardAction className="self-center">
          <DisconnectButton itemId={connection.id} institutionName={name} />
        </CardAction>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {connection.accounts.map((account) => (
            <AccountRow key={account.id} account={account} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
