import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "positive" | "negative";

const toneStyles: Record<Tone, string> = {
  neutral: "bg-primary/12 text-primary",
  positive: "bg-income/15 text-positive",
  negative: "bg-expense/15 text-negative",
};

type Props = {
  label: string;
  /** null shows "—", for a figure that doesn't apply. */
  amount: number | null;
  /** Drop the cents, for estimates. */
  whole?: boolean;
  icon: LucideIcon;
  tone?: Tone;
  footnote?: React.ReactNode;
};

/** Headline number tile: label, big amount, optional supporting line. */
export function StatCard({ label, amount, whole, icon: Icon, tone = "neutral", footnote }: Props) {
  return (
    <Card className="gap-0">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-muted-foreground">{label}</span>
          <span className={cn("flex size-8 items-center justify-center rounded-lg", toneStyles[tone])}>
            <Icon className="size-4" aria-hidden />
          </span>
        </div>
        <div className="tabular text-2xl font-semibold tracking-tight md:text-[1.7rem]">
          {amount === null ? "—" : formatCurrency(amount, { whole })}
        </div>
        {footnote && <div className="text-xs text-muted-foreground">{footnote}</div>}
      </CardContent>
    </Card>
  );
}
