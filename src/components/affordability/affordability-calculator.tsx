"use client";

import { useId, useState } from "react";
import { CalendarClock, Car, House, Wallet } from "lucide-react";
import { StatCard } from "@/components/dashboard/stat-card";
import { AffordabilityResults } from "@/components/affordability/affordability-results";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { calculateAffordability, parseAffordabilityInput, type AffordabilityInput } from "@/lib/finance/affordability";
import { STATE_MARKETS } from "@/lib/finance/home-market-data";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

type FieldName = keyof AffordabilityInput;
/** The form keeps the raw text, so the user can type freely. */
type FormState = Record<FieldName, string>;

const DEFAULTS: FormState = {
  state: "",
  homeDownPayment: "0",
  carDownPayment: "0",
  annualMiles: "12000",
  otherMonthlyDebts: "0",
};

const STATE_OPTIONS = STATE_MARKETS.map((s) => ({ value: s.name, label: s.name }));

/** "$1,234.50" → 1234.5. Empty or unreadable text → NaN, which validation reports. */
function toNumber(text: string): number {
  const cleaned = text.replace(/[$,%\s]/g, "");
  return cleaned === "" ? Number.NaN : Number(cleaned);
}

/**
 * "What home and car can I afford?" The server provides the user's take-home income;
 * the rest runs in the browser (pure math, nothing is saved), so results update on
 * every keystroke.
 */
export function AffordabilityCalculator({
  monthlyIncome,
  knownDebtPayments,
}: {
  monthlyIncome: number;
  /** Monthly payments on the debts listed on Loans & Debt; 0 when there are none. */
  knownDebtPayments: number;
}) {
  const id = useId();
  const [form, setForm] = useState<FormState>(DEFAULTS);

  const parsed = parseAffordabilityInput({
    state: form.state,
    homeDownPayment: toNumber(form.homeDownPayment),
    carDownPayment: toNumber(form.carDownPayment),
    annualMiles: toNumber(form.annualMiles),
    otherMonthlyDebts: toNumber(form.otherMonthlyDebts),
  });
  const result = parsed.ok ? calculateAffordability(parsed.data, monthlyIncome) : null;
  const errors = parsed.ok ? {} : parsed.errors;
  // The state starts empty; that's "not filled in yet", not a mistake.
  const hasMistake = (Object.keys(errors) as FieldName[]).some((name) => name !== "state");
  const setField = (name: FieldName, value: string) => setForm((prev) => ({ ...prev, [name]: value }));

  const bind = (name: FieldName) => ({
    id: `${id}-${name}`,
    value: form[name],
    onChange: (value: string) => setField(name, value),
    error: errors[name],
  });

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Your plans</CardTitle>
          <CardDescription>Nothing you type here is saved.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SelectField label="State" placeholder="Choose a state" options={STATE_OPTIONS} {...bind("state")} />
            <NumberField label="Home down payment" prefix="$" {...bind("homeDownPayment")} />
            <NumberField label="Car down payment" prefix="$" {...bind("carDownPayment")} />
            <NumberField label="Miles driven per year" {...bind("annualMiles")} />
            <NumberField
              label="Other monthly debts"
              prefix="$"
              hint={
                knownDebtPayments > 0 ? (
                  <>
                    Your Loans & Debt page adds up to {formatCurrency(knownDebtPayments)} a month.{" "}
                    <button
                      type="button"
                      className="underline underline-offset-2 hover:text-foreground"
                      onClick={() => setField("otherMonthlyDebts", String(knownDebtPayments))}
                    >
                      Use it
                    </button>
                  </>
                ) : (
                  "Student loans, card minimums and other fixed payments."
                )
              }
              {...bind("otherMonthlyDebts")}
            />
          </FieldGroup>
        </CardContent>
      </Card>

      {parsed.ok && result ? (
        <>
          <section aria-label="What you can afford" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Max home price"
              amount={result.home.maxPrice}
              whole
              icon={House}
              footnote={
                result.home.maxHousingPayment === 0
                  ? "Your other debts already use the 36% debt limit"
                  : result.home.limitedBy === "housing-ratio"
                    ? "Keeps housing at 28% of take-home"
                    : "Keeps housing and other debts at 36% of take-home"
              }
            />
            <StatCard
              label="Housing budget per month"
              amount={result.home.maxHousingPayment}
              whole
              icon={CalendarClock}
              footnote="Loan, property tax and insurance"
            />
            <StatCard
              label="Max car price"
              amount={result.car.maxPrice}
              whole
              icon={Car}
              footnote={
                result.car.maxPrice === 0
                  ? `Insurance, gas and registration alone are about ${formatCurrency(result.car.monthlyInsurance + result.car.monthlyGas + result.car.monthlyRegistration, { whole: true })} a month, over your car budget`
                  : `Down payment plus a ${formatCurrency(result.car.maxPayment, { whole: true })} a month loan`
              }
            />
            <StatCard
              label="Car budget per month"
              amount={result.car.maxTransportBudget}
              whole
              icon={Wallet}
              footnote="10% of take-home, including insurance and gas"
            />
          </section>
          <AffordabilityResults input={parsed.data} result={result} />
        </>
      ) : (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {hasMistake
              ? "Fix the highlighted fields to see your results."
              : "Choose a state to see what you can afford."}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

type FieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  placeholder?: string;
};

function NumberField({ id, label, value, onChange, error, placeholder, prefix, hint }: FieldProps & { prefix?: string; hint?: React.ReactNode }) {
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        {prefix && (
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">{prefix}</span>
        )}
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-help` : undefined}
          className={cn("tabular", prefix && "pl-6")}
        />
      </div>
      {error ? (
        <FieldError id={`${id}-help`}>{error}</FieldError>
      ) : (
        hint && <FieldDescription id={`${id}-help`}>{hint}</FieldDescription>
      )}
    </Field>
  );
}

function SelectField({ id, label, value, onChange, placeholder, options }: FieldProps & { options: { value: string; label: string }[] }) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
