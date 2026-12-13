"use client";

import { useId, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { addMonths } from "@/lib/dates";
import { planPayoff, type PayoffDebt, type Strategy } from "@/lib/finance/payoff";
import { formatCurrency, formatDuration, formatMonthYear } from "@/lib/format";

const STRATEGY_HELP: Record<Strategy, string> = {
  avalanche: "Highest interest rate first. Saves the most money.",
  snowball: "Smallest balance first. Quick wins keep you motivated.",
};

/**
 * "What if I paid a bit more each month?" Runs the payoff simulation in
 * the browser (it's pure math on numbers already on the page), so moving
 * the slider updates instantly with no server round trip.
 */
export function PayoffPlanner({
  debts,
  excluded,
  today,
}: {
  debts: PayoffDebt[];
  /** Names of debts left out because their rate or payment is unknown. */
  excluded: string[];
  today: string;
}) {
  const id = useId();
  const [extraText, setExtraText] = useState("100");
  const [strategy, setStrategy] = useState<Strategy>("avalanche");
  const extra = Math.max(0, Math.min(100_000, Number(extraText.replace(/[$,\s]/g, "")) || 0));

  // Compare with paying what you pay today (no extra). When a debt is paid
  // off its payment rolls over to the next one, like in the plan.
  const baseline = useMemo(() => planPayoff(debts, { strategy }), [debts, strategy]);
  const plan = useMemo(() => planPayoff(debts, { extra, strategy }), [debts, extra, strategy]);

  if (debts.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {excluded.length > 0
          ? "Add the interest rate and payment to your debts to plan their payoff."
          : "No debts to plan. Nice!"}
      </p>
    );
  }

  const when = (months: number | null) => (months === null ? "Never" : formatMonthYear(addMonths(today, months)));
  const monthsSaved = baseline.months !== null && plan.months !== null ? baseline.months - plan.months : null;
  const interestSaved = baseline.months !== null ? baseline.totalInterest - plan.totalInterest : null;
  const names = new Map(debts.map((d) => [d.id, d.name]));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-extra`} className="text-sm font-medium">
          Extra each month
        </label>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={2000}
            step={25}
            value={Math.min(extra, 2000)}
            onChange={(e) => setExtraText(e.target.value)}
            aria-label="Extra each month"
            className="flex-1 accent-primary"
          />
          <div className="relative w-28">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">$</span>
            <Input
              id={`${id}-extra`}
              value={extraText}
              onChange={(e) => setExtraText(e.target.value)}
              inputMode="decimal"
              className="pl-6 tabular"
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Tabs value={strategy} onValueChange={(v) => setStrategy(v as Strategy)}>
          <TabsList className="w-full" aria-label="Payoff strategy">
            <TabsTrigger value="avalanche">Avalanche</TabsTrigger>
            <TabsTrigger value="snowball">Snowball</TabsTrigger>
          </TabsList>
        </Tabs>
        <p className="text-xs text-muted-foreground">{STRATEGY_HELP[strategy]}</p>
      </div>

      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3" aria-live="polite">
        <div>
          <dt className="text-xs text-muted-foreground">Debt-free</dt>
          <dd className="text-lg font-semibold tracking-tight">{when(plan.months)}</dd>
          <dd className="text-xs text-muted-foreground">Without extra: {when(baseline.months)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Interest you’ll pay</dt>
          <dd className="tabular text-lg font-semibold tracking-tight">
            {plan.months === null ? "—" : formatCurrency(plan.totalInterest)}
          </dd>
          <dd className="text-xs text-muted-foreground">
            {interestSaved !== null && interestSaved > 0.5 ? (
              <span className="text-positive">Saves {formatCurrency(interestSaved)}</span>
            ) : baseline.months === null ? (
              "Without extra it never finishes"
            ) : (
              "Add an extra amount to save"
            )}
          </dd>
        </div>
      </dl>

      {monthsSaved !== null && monthsSaved > 0 && (
        <p className="text-sm">
          Paying <span className="font-medium">{formatCurrency(extra)}</span> extra gets you debt-free{" "}
          <span className="font-medium text-positive">{formatDuration(monthsSaved)} sooner</span>.
        </p>
      )}
      {plan.months === null && (
        <p className="text-sm text-negative">
          At this rate the debts aren’t paid off within 50 years. Try a larger extra amount.
        </p>
      )}
      {baseline.notCoveringInterest.length > 0 && (
        <p className="text-xs text-muted-foreground">
          The payment on {baseline.notCoveringInterest.map((d) => names.get(d)).join(", ")} doesn’t cover its interest.
          On its own it would never be paid off; the plan pays it once other debts are cleared.
        </p>
      )}

      {plan.payoffOrder.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-xs font-medium text-muted-foreground">Payoff order</h4>
          <ol className="flex flex-col gap-1.5">
            {plan.payoffOrder.map((d, i) => (
              <li key={d.id} className="flex items-center gap-2 text-sm">
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-medium text-primary">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="text-muted-foreground">{when(d.month)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {excluded.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Not included (needs an interest rate and payment): {excluded.join(", ")}.
        </p>
      )}
      <p className="text-xs text-muted-foreground">Estimates assume today’s rates and that you don’t borrow more.</p>
    </div>
  );
}
