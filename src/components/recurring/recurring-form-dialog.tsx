"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveRecurringAction, type RecurringFormInput } from "@/app/(app)/recurring/actions";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CATEGORY_OPTIONS, categoryLabel } from "@/lib/finance/categories";
import type { RecurringRow } from "@/lib/finance/recurring";
import { formatFrequency } from "@/lib/format";

const FREQUENCIES = ["WEEKLY", "BIWEEKLY", "SEMI_MONTHLY", "MONTHLY", "QUARTERLY", "ANNUALLY"] as const;
const NO_ACCOUNT = "__none";

export interface AccountOption {
  id: string;
  label: string;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Omit to add a new item. */
  item?: RecurringRow;
  accounts: AccountOption[];
  today: string;
};

/**
 * Add a recurring item by hand, or edit one. For detected items only the
 * name, amount, frequency and category can be edited: the direction,
 * account and dates come from your bank data.
 */
export function RecurringFormDialog({ open, onOpenChange, item, accounts, today }: Props) {
  const id = useId();
  const isDetected = item?.source === "DETECTED";
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [isIncome, setIsIncome] = useState(item?.isIncome ?? false);
  const [name, setName] = useState(item?.name ?? "");
  const [amount, setAmount] = useState(item ? String(item.averageAmount) : "");
  const [frequency, setFrequency] = useState<string>(
    item && item.frequency !== "UNKNOWN" ? item.frequency : "MONTHLY",
  );
  const [category, setCategory] = useState<string>(
    item && (CATEGORY_OPTIONS as readonly string[]).includes(item.category) ? item.category : isIncome ? "INCOME" : "",
  );
  const [nextDate, setNextDate] = useState(item?.nextDate ?? today);
  const [accountId, setAccountId] = useState(item?.accountId ?? NO_ACCOUNT);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const input: RecurringFormInput = {
      name,
      amount: amount.trim() === "" ? Number.NaN : Number(amount.replace(/[$,\s]/g, "")),
      isIncome,
      frequency: frequency as RecurringFormInput["frequency"],
      category: category as RecurringFormInput["category"],
      ...(isDetected ? {} : { nextDate, accountId: accountId === NO_ACCOUNT ? null : accountId }),
    };
    startTransition(async () => {
      const result = await saveRecurringAction(item?.id ?? null, input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(item ? `Saved “${name.trim()}”` : `Added “${name.trim()}”`);
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} onChange={() => setError(null)} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{item ? "Edit recurring item" : "Add a recurring item"}</DialogTitle>
            <DialogDescription>
              {isDetected
                ? "Your changes are kept when your bank data refreshes. Dates are predicted from your payments."
                : "For bills or income your bank doesn’t show, like rent paid in cash."}
            </DialogDescription>
          </DialogHeader>

          <FieldGroup>
            {!isDetected && (
              <Tabs
                value={isIncome ? "income" : "bill"}
                onValueChange={(v) => {
                  const income = v === "income";
                  setIsIncome(income);
                  if (income && !category) setCategory("INCOME");
                  if (!income && category === "INCOME") setCategory("");
                }}
              >
                <TabsList className="w-full" aria-label="Type">
                  <TabsTrigger value="bill">Bill or subscription</TabsTrigger>
                  <TabsTrigger value="income">Income</TabsTrigger>
                </TabsList>
              </Tabs>
            )}

            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isIncome ? "Paycheck" : "Rent"}
                maxLength={80}
                autoComplete="off"
                required
              />
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel htmlFor={`${id}-amount`}>Amount</FieldLabel>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                    $
                  </span>
                  <Input
                    id={`${id}-amount`}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    inputMode="decimal"
                    placeholder="0.00"
                    className="pl-6 tabular"
                    required
                  />
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-frequency`}>How often</FieldLabel>
                <Select value={frequency} onValueChange={setFrequency}>
                  <SelectTrigger id={`${id}-frequency`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FREQUENCIES.map((f) => (
                      <SelectItem key={f} value={f}>
                        {formatFrequency(f)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor={`${id}-category`}>Category</FieldLabel>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id={`${id}-category`} className="w-full">
                  <SelectValue placeholder="Pick a category" />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_OPTIONS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {categoryLabel(c)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {!isDetected && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor={`${id}-date`}>Next date</FieldLabel>
                  <Input
                    id={`${id}-date`}
                    type="date"
                    value={nextDate}
                    onChange={(e) => setNextDate(e.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${id}-account`}>Account</FieldLabel>
                  <Select value={accountId} onValueChange={setAccountId}>
                    <SelectTrigger id={`${id}-account`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_ACCOUNT}>Not linked</SelectItem>
                      {accounts.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            )}

            {isDetected && item?.lastAmount != null && item.lastDate && (
              <FieldDescription>
                Your bank shows {item.transactionCount} payments; the last one was ${item.lastAmount.toFixed(2)}.
              </FieldDescription>
            )}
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
              {isPending ? "Saving…" : item ? "Save changes" : "Add item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
