"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveDebtAction, type DebtFormInput } from "@/app/(app)/loans/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DebtRow } from "@/lib/finance/debts";
import { LOAN_TYPE_LABELS } from "@/lib/finance/loan-types";

type LoanTypeKey = DebtFormInput["loanType"];
const TYPES = Object.keys(LOAN_TYPE_LABELS) as LoanTypeKey[];
const isRevolving = (t: string) => t === "CREDIT_CARD" || t === "LINE_OF_CREDIT";

/** "" → null, "1,234.50" → 1234.5, "abc" → NaN (the server rejects it with a message). */
function parseAmount(value: string): number | null {
  const cleaned = value.replace(/[$,%\s]/g, "");
  return cleaned === "" ? null : Number(cleaned);
}

function MoneyInput({ id, value, onChange, placeholder = "0.00" }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">$</span>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" placeholder={placeholder} className="pl-6 tabular" />
    </div>
  );
}

/**
 * Add a debt by hand, or fill in / correct a debt's details. For bank
 * debts the balance comes from the bank and isn't editable here.
 */
export function DebtFormDialog({
  open,
  onOpenChange,
  debt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Omit to add a new debt. */
  debt?: DebtRow;
}) {
  const id = useId();
  const fromBank = debt?.source === "PLAID";
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [name, setName] = useState(debt?.name ?? "");
  const [loanType, setLoanType] = useState<LoanTypeKey>((debt?.loanType as LoanTypeKey) ?? "AUTO");
  const [lender, setLender] = useState(debt?.lender ?? "");
  const [balance, setBalance] = useState(str(debt?.balance));
  const [creditLimit, setCreditLimit] = useState(str(debt?.creditLimit));
  const [interestRate, setInterestRate] = useState(str(debt?.interestRate));
  // An estimated card minimum isn't the user's number; leave it empty.
  const [monthlyPayment, setMonthlyPayment] = useState(debt?.paymentIsEstimated ? "" : str(debt?.monthlyPayment));
  const [nextPaymentDate, setNextPaymentDate] = useState(debt?.nextPaymentDate ?? "");
  const [originalPrincipal, setOriginalPrincipal] = useState(str(debt?.originalPrincipal));

  const revolving = isRevolving(loanType);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const input: DebtFormInput = {
      name,
      loanType,
      lender: lender || null,
      interestRate: parseAmount(interestRate),
      monthlyPayment: parseAmount(monthlyPayment),
      nextPaymentDate: nextPaymentDate || null,
      originalPrincipal: revolving ? null : parseAmount(originalPrincipal),
      ...(fromBank
        ? {}
        : {
            balance: parseAmount(balance) ?? Number.NaN,
            creditLimit: revolving ? parseAmount(creditLimit) : null,
          }),
    };
    startTransition(async () => {
      const result = await saveDebtAction(debt?.id ?? null, input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(debt ? `Saved “${name.trim()}”` : `Added “${name.trim()}”`);
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} onChange={() => setError(null)} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{debt ? (fromBank ? "Edit details" : "Edit debt") : "Add a debt"}</DialogTitle>
            <DialogDescription>
              {fromBank
                ? "The balance comes from your bank. Fill in or correct anything else; your values are kept when your bank refreshes."
                : "For debts at a bank you haven’t connected, or a loan from family or friends. You keep the balance up to date."}
            </DialogDescription>
          </DialogHeader>

          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
                <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Car loan" autoComplete="off" />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-type`}>Type</FieldLabel>
                <Select value={loanType} onValueChange={(v) => setLoanType(v as LoanTypeKey)}>
                  <SelectTrigger id={`${id}-type`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {LOAN_TYPE_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor={`${id}-lender`}>Lender (optional)</FieldLabel>
              <Input id={`${id}-lender`} value={lender} onChange={(e) => setLender(e.target.value)} maxLength={80} placeholder="Toyota Financial" autoComplete="off" />
            </Field>

            {!fromBank && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor={`${id}-balance`}>Balance owed</FieldLabel>
                  <MoneyInput id={`${id}-balance`} value={balance} onChange={setBalance} />
                </Field>
                {revolving && (
                  <Field>
                    <FieldLabel htmlFor={`${id}-limit`}>Credit limit (optional)</FieldLabel>
                    <MoneyInput id={`${id}-limit`} value={creditLimit} onChange={setCreditLimit} />
                  </Field>
                )}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${id}-rate`}>Interest rate (APR)</FieldLabel>
                <div className="relative">
                  <Input
                    id={`${id}-rate`}
                    value={interestRate}
                    onChange={(e) => setInterestRate(e.target.value)}
                    inputMode="decimal"
                    placeholder="6.5"
                    className="pr-7 tabular"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-payment`}>{revolving ? "Minimum payment" : "Monthly payment"}</FieldLabel>
                <MoneyInput id={`${id}-payment`} value={monthlyPayment} onChange={setMonthlyPayment} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${id}-due`}>Next due date</FieldLabel>
                <Input id={`${id}-due`} type="date" value={nextPaymentDate} onChange={(e) => setNextPaymentDate(e.target.value)} />
              </Field>
              {!revolving && (
                <Field>
                  <FieldLabel htmlFor={`${id}-original`}>Original amount (optional)</FieldLabel>
                  <MoneyInput id={`${id}-original`} value={originalPrincipal} onChange={setOriginalPrincipal} />
                </Field>
              )}
            </div>

            <FieldDescription>
              The rate and payment are needed for payoff dates and the payoff planner. You’ll find them on a statement
              or in your lender’s app.
            </FieldDescription>
          </FieldGroup>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving…" : debt ? "Save" : "Add debt"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
