import type { Metadata } from "next";
import { CreditCard, HandCoins, Info, Landmark, ShieldCheck, TrendingUp, TriangleAlert } from "lucide-react";
import { ConnectBankButton } from "@/components/accounts/connect-bank-button";
import { InstitutionCard } from "@/components/accounts/institution-card";
import { RefreshAllButton } from "@/components/accounts/refresh-buttons";
import { StatCard } from "@/components/dashboard/stat-card";
import { Card, CardContent } from "@/components/ui/card";
import { env } from "@/lib/env";
import { getUserAccounts } from "@/lib/finance/accounts";
import { addManualDebts, summarizeBalances } from "@/lib/finance/calculations";
import { getDebts } from "@/lib/finance/debts";
import { plural, formatCurrency } from "@/lib/format";
import { missingPlaidConfig } from "@/lib/plaid/client";
import { getConnections } from "@/lib/plaid/items";
import { isDemoUser } from "@/lib/demo-user";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Accounts" };

export default async function AccountsPage() {
  const user = await requireUser();
  const missing = missingPlaidConfig();
  const [connections, accounts, debts] = await Promise.all([
    getConnections(user.id),
    getUserAccounts(user.id),
    getDebts(user.id),
  ]);
  const isDemo = isDemoUser(user);
  // The read-only demo account never connects banks (D25).
  const canConnect = missing.length === 0 && !isDemo;
  const bankTotals = summarizeBalances(accounts);
  // Debts added by hand count too, so net worth matches the dashboard and reports.
  const totals = addManualDebts(bankTotals, debts);
  const addedByHand = (total: number, fromBanks: number) =>
    total > fromBanks ? `Includes ${formatCurrency(total - fromBanks)} added by hand` : null;
  const excludedCount = connections.reduce(
    (n, c) => n + c.accounts.filter((a) => a.isHidden || a.closedAt !== null).length,
    0,
  );
  const needsAttention = connections.filter((c) => c.status !== "ACTIVE").length;
  // Read after the session check, so this page is rendered per request.
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Accounts</h2>
          <p className="text-sm text-muted-foreground">
            Your connected banks, cards and loans.
            {connections.length > 0 && " They update automatically every few hours and when your bank has new transactions."}
          </p>
        </div>
        {connections.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {canConnect && <RefreshAllButton />}
            {canConnect && <ConnectBankButton />}
          </div>
        )}
      </div>

      {isDemo && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <div>
            <p className="font-medium">You’re exploring the demo.</p>
            <p className="text-muted-foreground">
              It’s read-only and can’t connect banks. Every page shows sample data.
            </p>
          </div>
        </div>
      )}

      {missing.length > 0 && !isDemo && (
        <div className="flex items-start gap-3 rounded-xl border border-expense/40 bg-expense/8 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-negative" aria-hidden />
          <div>
            <p className="font-medium">Bank connections aren’t set up yet.</p>
            <p className="text-muted-foreground">
              Add these to your <code className="rounded bg-muted px-1">.env</code> file and restart the app:{" "}
              {missing.map((m, i) => (
                <span key={m}>
                  <code className="rounded bg-muted px-1">{m}</code>
                  {i < missing.length - 1 ? ", " : ""}
                </span>
              ))}
              . See <code className="rounded bg-muted px-1">docs/phase-3-guide.md</code>.
            </p>
          </div>
        </div>
      )}

      {connections.length > 0 && (
        <section aria-label="Totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Net worth"
            amount={totals.netWorth}
            icon={TrendingUp}
            footnote={
              <>
                {formatCurrency(totals.assets)} assets − {formatCurrency(totals.liabilities)} debt
                {excludedCount > 0 && ` · ${excludedCount} not counted`}
              </>
            }
          />
          <StatCard label="Cash" amount={totals.cash} icon={Landmark} tone="positive" footnote="Checking, savings and similar" />
          <StatCard
            label="Credit card debt"
            amount={totals.creditCardDebt}
            icon={CreditCard}
            tone="negative"
            footnote={
              addedByHand(totals.creditCardDebt, bankTotals.creditCardDebt) ??
              plural(accounts.filter((a) => a.type === "CREDIT").length, "card")
            }
          />
          <StatCard
            label="Loans"
            amount={totals.loanDebt}
            icon={HandCoins}
            tone="negative"
            footnote={addedByHand(totals.loanDebt, bankTotals.loanDebt) ?? "Mortgage, auto, student and other loans"}
          />
        </section>
      )}

      {needsAttention > 0 && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-expense/40 bg-expense/8 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-negative" aria-hidden />
          <p>
            <span className="font-medium">
              {needsAttention === 1 ? "1 connection needs" : `${needsAttention} connections need`} your attention.
            </span>{" "}
            <span className="text-muted-foreground">Balances from affected banks may be out of date. See the details below.</span>
          </p>
        </div>
      )}

      {canConnect && env.PLAID_ENV === "sandbox" && (
        <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/8 px-4 py-3 text-sm">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p>
            <span className="font-medium">Sandbox mode — test banks only.</span>{" "}
            <span className="text-muted-foreground">
              Pick “First Platypus Bank” and sign in with username{" "}
              <code className="rounded bg-muted px-1">user_transactions_dynamic</code> and any password for
              realistic transactions and subscriptions, or{" "}
              <code className="rounded bg-muted px-1">user_good</code> /{" "}
              <code className="rounded bg-muted px-1">pass_good</code> for full loan details (mortgage, auto, student
              loan). If asked for a code, use{" "}
              <code className="rounded bg-muted px-1">1234</code>.
            </span>
          </p>
        </div>
      )}

      {connections.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Landmark className="size-6" aria-hidden />
            </span>
            <div className="max-w-md">
              <p className="font-medium">No accounts connected yet</p>
              <p className="text-sm text-muted-foreground">
                Connect your bank through Plaid. You sign in on Plaid’s secure window; this app never sees or
                stores your bank password.
              </p>
            </div>
            {canConnect && <ConnectBankButton size="lg" />}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {connections.map((connection) => (
            <InstitutionCard key={connection.id} connection={connection} now={now} />
          ))}
        </div>
      )}
    </div>
  );
}
