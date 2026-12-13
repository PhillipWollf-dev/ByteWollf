"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Merchant logo from Plaid's logo CDN, falling back to the first letter
 * when there's no logo or it fails to load.
 */
export function MerchantLogo({ src, name, className }: { src: string | null; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const base = cn("size-9 shrink-0 rounded-full", className);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- small remote logos; next/image would need remote config
      <img
        src={src}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn(base, "bg-white object-cover")}
      />
    );
  }
  return (
    <span className={cn(base, "flex items-center justify-center bg-muted text-sm font-semibold text-muted-foreground")} aria-hidden>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
