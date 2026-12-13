import { Suspense } from "react";
import { cookies } from "next/headers";
import { AppHeader } from "@/components/layout/app-header";
import {
  AppShellSkeleton,
  PageSkeleton,
  UserMenuSkeleton,
} from "@/components/layout/skeletons";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { UserMenu } from "@/components/layout/user-menu";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { requireUser } from "@/lib/session";

/**
 * Layout for every signed-in page (the `(app)` route group).
 *
 * This project uses Next.js "Cache Components": anything that reads the
 * request (cookies, headers, the session) must sit inside <Suspense>.
 *
 * Instant navigation: the layout itself only reads the sidebar cookie (cheap
 * request data). The session lookup — a database query — lives in the small
 * <SidebarUser> boundary, so it never wraps the pages. Moving between pages
 * then shows each page's own skeleton (`loading.tsx`) immediately instead of
 * waiting on the session check.
 *
 * Security is unchanged: `proxy.ts` redirects requests without a session
 * cookie, <SidebarUser> redirects if the session is invalid, and every page
 * still calls `requireUser()` before it loads any data.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}

async function AppShell({ children }: { children: React.ReactNode }) {
  // Remember whether the sidebar was collapsed (cookie set by shadcn's Sidebar).
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";

  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar
        userMenu={
          <Suspense fallback={<UserMenuSkeleton />}>
            <SidebarUser />
          </Suspense>
        }
      />
      <SidebarInset>
        <AppHeader />
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-6 md:py-8">
          <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** Verifies the session (redirects to /sign-in if invalid) and shows who's signed in. */
async function SidebarUser() {
  const user = await requireUser();
  return <UserMenu user={{ name: user.name, email: user.email }} />;
}
