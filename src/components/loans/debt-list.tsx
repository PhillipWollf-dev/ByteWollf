import { Car, CreditCard, GraduationCap, HandCoins, House, Landmark, Wallet, type LucideIcon } from "lucide-react";
import { AddDetailsButton, DebtMenu } from "@/components/loans/debt-actions";
import { Money } from "@/components/money";
import { Badge } from "@/components/ui/badge";
import type { DebtRow } from "@/lib/finance/debts";
import { LOAN_TYPE_LABELS } from "@/lib/finance/loan-types";
import { formatCurrency, formatDateNear, formatDuration, formatMonthYear, formatPercent, formatRate } from "@/lib/format";
import { cn } from "@/lib/utils";

const ICONS: Record<DebtRow["loanType"], LucideIcon> = {
  CREDIT_CARD: CreditCard,
  LINE_OF_CREDIT: Landmark,
  AUTO: Car,
  STUDENT: GraduationCap,
  MORTGAGE: House,
  PERSONAL: HandCoins,
  OTHER: Wallet,
};

/** A thin bar; `tone` "warn" for high card utilization. */
function Bar({ value, tone = "default", label }: { value: number; tone?: "default" | "warn"; label: string }) {
  const pct = Math.max(0, Math.min(100, value * 100));
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className={cn("h-full rounded-full", tone === "warn" ? "bg-expense" : "bg-primary")} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm leading-snug font-medium">{children}</dd>
    </div>
  );
}

function Payoff({ debt }: { debt: DebtRow }) {
  if (debt.balance <= 0) return <span className="text-positive">Paid off</span>;
  if (!debt.payoff) return <span className="text-muted-foreground">Needs rate & payment</span>;
  if (debt.payoff.months === null) return <span className="text-negative">Payment doesn’t cover interest</span>;
  return (
    <span title={`About ${formatCurrency(debt.payoff.totalInterest)} in interest`}>
      {formatMonthYear(debt.payoff.date!)} <span className="font-normal text-muted-foreground">· {formatDuration(debt.payoff.months)}</span>
    </span>
  );
}

function DebtItem({ debt, today }: { debt: DebtRow; today: string }) {
  const Icon = ICONS[debt.loanType];
  const utilization = debt.isRevolving && debt.creditLimit ? debt.balance / debt.creditLimit : null;
  const paidOff =
    !debt.isRevolving && debt.originalPrincipal && debt.originalPrincipal > 0
      ? Math.max(0, 1 - debt.balance / debt.originalPrincipal)
      : null;

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-medium">{debt.name}</span>
            {debt.isOverdue && <Badge variant="destructive">Overdue</Badge>}
            {debt.source === "MANUAL" && <Badge variant="secondary">Added by you</Badge>}
            {debt.userModified && <Badge variant="secondary">Edited</Badge>}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {LOAN_TYPE_LABELS[debt.loanType]}
            {debt.lender && ` · ${debt.lender}`}
            {debt.accountLabel && <span className="hidden sm:inline"> · {debt.accountLabel}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <Money amount={debt.balance} className="text-base font-semibold" />
          <span className="text-xs text-muted-foreground">owed</span>
        </div>
        <DebtMenu debt={debt} />
      </div>

      {utilization !== null && (
        <div className="flex flex-col gap-1.5 sm:pl-12">
          <Bar value={utilization} tone={utilization > 0.3 ? "warn" : "default"} label="Credit used" />
          <span className="text-xs text-muted-foreground">
            Using {formatPercent(utilization)} of a {formatCurrency(debt.creditLimit!)} limit
            {utilization > 0.3 && " · keeping it under 30% helps your credit score"}
          </span>
        </div>
      )}
      {paidOff !== null && (
        <div className="flex flex-col gap-1.5 sm:pl-12">
          <Bar value={paidOff} label="Paid off" />
          <span className="text-xs text-muted-foreground">
            {formatPercent(paidOff)} paid off of {formatCurrency(debt.originalPrincipal!)}
          </span>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-muted/40 px-3 py-2.5 sm:ml-12 md:grid-cols-4">
        <Fact label="Interest rate">{debt.interestRate === null ? "—" : formatRate(debt.interestRate)}</Fact>
        <Fact label={debt.isRevolving ? "Minimum payment" : "Monthly payment"}>
          {debt.monthlyPayment === null ? (
            "—"
          ) : (
            <>
              {formatCurrency(debt.monthlyPayment)}
              {debt.paymentIsEstimated && <span className="font-normal text-muted-foreground"> est.</span>}
            </>
          )}
        </Fact>
        <Fact label="Next due">
          {debt.nextPaymentDate ? (
            <>
              {formatDateNear(debt.nextPaymentDate, today)}
              {debt.nextPaymentIsEstimated && <span className="font-normal text-muted-foreground"> est.</span>}
            </>
          ) : (
            "—"
          )}
        </Fact>
        <Fact label="Paid off by">
          <Payoff debt={debt} />
        </Fact>
      </dl>

      {debt.missing.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 sm:ml-12">
          <p className="text-xs text-muted-foreground">
            {debt.source === "PLAID" ? "Your bank didn’t share the " : "Add the "}
            {debt.missing.join(" and ")} to see when it’s paid off.
          </p>
          <AddDetailsButton debt={debt} />
        </div>
      )}
    </li>
  );
}

export function DebtList({ debts, today, empty }: { debts: DebtRow[]; today: string; empty: string }) {
  if (debts.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-col divide-y">
      {debts.map((d) => (
        <DebtItem key={d.id} debt={d} today={today} />
      ))}
    </ul>
  );
}
