"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/**
 * Adds/removes the `dark` class on <html> and remembers the user's
 * choice in localStorage. Must be a Client Component because it reads
 * browser state.
 */
export function ThemeProvider(props: React.ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider {...props} />;
}
