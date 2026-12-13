import { Car, CreditCard, Landmark, LineChart, PiggyBank, TriangleAlert, Wallet } from "lucide-react";
import { DisconnectButton } from "@/components/accounts/disconnect-button";
import { HideAccountButton } from "@/components/accounts/hide-account-button";
import { ReconnectButton } from "@/components/accounts/reconnect-button";
import { RefreshItemButton } from "@/components/accounts/refresh-buttons";
import { Money } from "@/components/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAccountSubtype, formatRelativeTime } from "@/lib/format";
import type { Connection } from "@/lib/plaid/items";
import { cn } from "@/lib/utils";

type ConnectionAccount = Connection["accounts"][number];

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** What to tell the user about an unhealthy connection, and whether they can fix it with Reconnect. */
function statusNotice(connection: Connection): { badge: string; message: string; canReconnect: boolean } | null {
  switch (connection.status) {
    case "ACTIVE":
      return null;
    case "LOGIN_REQUIRED":
      return {
        badge: "Sign-in required",
        message: "Your bank needs you to sign in again. Balances below are from the last successful update.",
        canReconnect: true,
      };
    case "PENDING_EXPIRATION":
      return {
        badge: "Access expiring",
        message: connection.consentExpiresAt
          ? `Your permission for this connection ends ${dateFmt.format(connection.consentExpiresAt)}. Reconnect to keep it updating.`
          : "Your permission for this connection ends soon. Reconnect to keep it updating.",
        canReconnect: true,
      };
    case "REVOKED":
      return {
        badge: "Access revoked",
        message: "This connection no longer works at Plaid. Disconnect it, then connect the bank again.",
        canReconnect: false,
      };
    case "ERROR":
      return {
        badge: "Sync problem",
        message: `Plaid reported a problem${connection.errorCode ? ` (${connection.errorCode})` : ""}. Try Refresh later, or reconnect if it continues.`,
        canReconnect: true,
      };
  }
}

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
        className="size-10 shrink-0 rounded-lg bg-white object-contain p-1"
      />
    );
  }
  const initials = (connection.institutionName ?? "?").replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("");
  return (
    <span
      className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-semibold"
      style={connection.institutionColor ? { backgroundColor: connection.institutionColor, color: "white" } : undefined}
    >
      {initials || "?"}
    </span>
  );
}

function AccountRow({ account }: { account: ConnectionAccount }) {
  const isLiability = account.type === "CREDIT" || account.type === "LOAN";
  const isClosed = account.closedAt !== null;
  const excluded = isClosed || account.isHidden;

  return (
    <li className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          isLiability ? "bg-expense/12 text-negative" : "bg-income/12 text-positive",
          excluded && "opacity-50",
        )}
      >
        <AccountIcon account={account} />
      </span>
      <div className={cn("min-w-0 flex-1", excluded && "opacity-60")}>
        <div className="flex items-center gap-2 text-sm font-medium">
          <span className="truncate">
            {account.name}
            {account.mask && <span className="font-normal text-muted-foreground"> ···· {account.mask}</span>}
          </span>
          {isClosed ? (
            <Badge variant="outline" className="shrink-0">Closed</Badge>
          ) : account.isHidden ? (
            <Badge variant="outline" className="shrink-0">Hidden</Badge>
          ) : null}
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
      <div className={cn("text-right", excluded && "opacity-60")}>
        {account.currentBalance !== null ? (
          <Money amount={account.currentBalance} currency={account.isoCurrencyCode} className="text-sm font-semibold" />
        ) : (
          <span className="text-sm text-muted-foreground">—</span>
        )}
        <div className="text-xs text-muted-foreground">{isLiability ? "owed" : "balance"}</div>
      </div>
      {isClosed ? (
        <span className="size-8 shrink-0" aria-hidden />
      ) : (
        <HideAccountButton accountId={account.id} accountName={account.name} isHidden={account.isHidden} />
      )}
    </li>
  );
}

export function InstitutionCard({ connection, now }: { connection: Connection; now: Date }) {
  const notice = statusNotice(connection);
  const name = connection.institutionName ?? "Unknown institution";
  const openCount = connection.accounts.filter((a) => a.closedAt === null).length;

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center gap-3">
        <InstitutionLogo connection={connection} />
        <div className="min-w-0 flex-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            {name}
            {notice && (
              <Badge variant="outline" className="border-expense/40 text-negative">
                {notice.badge}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            {openCount} {openCount === 1 ? "account" : "accounts"} ·{" "}
            {connection.lastSyncedAt ? `updated ${formatRelativeTime(connection.lastSyncedAt, now)}` : "not synced yet"}
          </CardDescription>
        </div>
        <div className="flex items-center gap-1">
          {connection.status !== "REVOKED" && <RefreshItemButton itemId={connection.id} institutionName={name} />}
          <DisconnectButton itemId={connection.id} institutionName={name} />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!notice && !connection.transactionsImported && (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
            Transaction history is still being prepared by your bank. Click Refresh in a minute or two.
          </p>
        )}
        {notice && (
          <div
            role="status"
            className="flex flex-col gap-3 rounded-lg border border-expense/40 bg-expense/8 p-3 text-sm sm:flex-row sm:items-center"
          >
            <TriangleAlert className="size-4 shrink-0 text-negative max-sm:hidden" aria-hidden />
            <p className="flex-1 text-muted-foreground">{notice.message}</p>
            {notice.canReconnect && <ReconnectButton itemId={connection.id} institutionName={name} />}
          </div>
        )}
        <ul className="divide-y">
          {connection.accounts.map((account) => (
            <AccountRow key={account.id} account={account} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
