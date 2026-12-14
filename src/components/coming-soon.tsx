import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

type Props = {
  icon: LucideIcon;
  title: string;
  description: string;
  phase: string;
  bullets: string[];
};

/** Placeholder for sections that later roadmap phases will build. */
export function ComingSoon({ icon: Icon, title, description, phase, bullets }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Icon className="size-6" aria-hidden />
          </span>
          <div>
            <p className="font-medium">Arrives in {phase}</p>
            <p className="text-sm text-muted-foreground">This page will include:</p>
          </div>
          <ul className="flex max-w-md flex-col gap-1 text-sm text-muted-foreground">
            {bullets.map((b) => (
              <li key={b}>• {b}</li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
