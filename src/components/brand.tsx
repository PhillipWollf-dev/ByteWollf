import { APP_NAME } from "@/lib/app-config";
import { cn } from "@/lib/utils";

/**
 * The ByteWollf wolf: a front-facing wolf head drawn in a cybersigilism
 * style (sharp, symmetric thorns and barbs). One solid shape with the
 * eyes, ears and markings cut out (`fill-rule="evenodd"`), plus the spike
 * between the ears. It uses `currentColor`, so it takes the text color of
 * wherever it's placed. The same drawing is the browser tab icon (src/app/icon.svg).
 */
export const WOLF_PATHS = [
  "M32 20L26 18.5C22 12 18 6 14 0C14 5 13.6 9 13.2 12.5C10.5 12 8 10.5 5.5 8C7.5 12 10 15.5 12.3 18.5L12 21.5C8 21.5 4 20.5 0.5 18C3.5 23 7 26.5 11 29C7 30.5 3.5 33.5 0.5 38.5C4.5 37 8.5 36.8 12.8 37.5C10.5 41.5 9 46.5 9 53C11.5 49 14 46.5 17.2 45C20 49 23 53 27 56.5L32 63.5L37 56.5C41 53 44 49 46.8 45C50 46.5 52.5 49 55 53C55 46.5 53.5 41.5 51.2 37.5C55.5 36.8 59.5 37 63.5 38.5C60.5 33.5 57 30.5 53 29C57 26.5 60.5 23 63.5 18C60 20.5 56 21.5 52 21.5L51.7 18.5C54 15.5 56.5 12 58.5 8C56 10.5 53.5 12 50.8 12.5C50.4 9 50 5 50 0C46 6 42 12 38 18.5L32 20ZM23.3 17.6C21 13 18.8 9.5 16.6 6C16.6 10.5 16.6 15 16.7 19.6ZM40.7 17.6C43 13 45.2 9.5 47.4 6C47.4 10.5 47.4 15 47.3 19.6ZM17 31C22 29.5 27 31 30.2 34.6C25.2 35.6 20.6 34.2 17 31ZM47 31C42 29.5 37 31 33.8 34.6C38.8 35.6 43.4 34.2 47 31ZM17.6 30.4C16 28 15.2 25.5 15.4 22.5C17 25.5 18.4 28 19.8 30.1ZM46.4 30.4C48 28 48.8 25.5 48.6 22.5C47 25.5 45.6 28 44.2 30.1ZM13.5 39.6C18.5 41.2 23 44.5 26.6 50.4C22 46.6 18 43.6 13.5 39.6ZM50.5 39.6C45.5 41.2 41 44.5 37.4 50.4C42 46.6 46 43.6 50.5 39.6ZM32 24L33 31.5L32 45L31 31.5ZM32 50.5L34.4 53.2L32 56L29.6 53.2Z",
  "M32 3 L33.1 12 L32 19.2 L30.9 12 Z",
] as const;

export function WolfLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="currentColor" className={className} aria-hidden>
      <path fillRule="evenodd" d={WOLF_PATHS[0]} />
      <path d={WOLF_PATHS[1]} />
    </svg>
  );
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <WolfLogo className="size-6" />
      </div>
      <span className="text-base font-semibold tracking-tight">{APP_NAME}</span>
    </div>
  );
}
