import { WalletMinimal } from "lucide-react";
import { APP_NAME } from "@/lib/app-config";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <WalletMinimal className="size-4.5" aria-hidden />
      </div>
      <span className="text-base font-semibold tracking-tight">{APP_NAME}</span>
    </div>
  );
}
