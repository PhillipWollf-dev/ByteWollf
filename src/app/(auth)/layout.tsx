import { Suspense } from "react";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand";
import { getSession } from "@/lib/session";

/**
 * Layout for the signed-out pages. The `(auth)` folder name is a "route
 * group": the parentheses keep it out of the URL, so pages here live at
 * /sign-in while sharing this centered layout (/sign-up now redirects there).
 */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-8 bg-background px-4 py-10">
      <Suspense>
        <RedirectIfSignedIn />
      </Suspense>
      <BrandMark />
      <div className="w-full max-w-sm">{children}</div>
      <p className="max-w-sm text-center text-xs text-muted-foreground">
        Your session is stored in a secure, HTTP-only cookie. Bank credentials are never entered into or stored by
        this app.
      </p>
    </div>
  );
}

/** Already signed in? Skip the form. Reads cookies, so it streams inside Suspense. */
async function RedirectIfSignedIn() {
  if (await getSession()) redirect("/dashboard");
  return null;
}
