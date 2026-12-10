import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props = {
  amount: number;
  currency?: string;
  /** Show "+" on positive amounts. */
  signed?: boolean;
  /**
   * "auto": positive amounts get the positive (green) color, negatives stay
   * neutral. Expenses are the norm in a transaction list; painting every
   * one red would be noisy, so red is reserved for debt and warnings.
   */
  tone?: "auto" | "positive" | "negative" | "neutral";
  className?: string;
};

/** Renders a currency amount with aligned digits and consistent coloring. */
export function Money({ amount, currency, signed = false, tone = "neutral", className }: Props) {
  const color =
    tone === "positive" || (tone === "auto" && amount > 0)
      ? "text-positive"
      : tone === "negative"
        ? "text-negative"
        : undefined;

  return (
    <span className={cn("tabular whitespace-nowrap", color, className)}>
      {formatCurrency(amount, { currency, signed })}
    </span>
  );
}
