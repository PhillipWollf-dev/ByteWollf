import { Suspense } from "react";
import { cookies } from "next/headers";
import { AppHeader } from "@/components/layout/app-header";
import { AppShellSkeleton, PageSkeleton } from "@/components/layout/skeletons";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { requireUser } from "@/lib/session";

/**
 * Layout for every signed-in page (the `(app)` route group).
 *
 * This project uses Next.js "Cache Components": anything that reads the
 * request (cookies, headers, the session) must sit inside <Suspense>.
 * The skeleton below is sent instantly; the real shell streams in as soon
 * as the session has been verified.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}

async function AuthenticatedShell({ children }: { children: React.ReactNode }) {
  // Verifies the session against the database; redirects to /sign-in if
  // it is missing or expired. Pages still call `requireUser()` themselves
  // before loading data — never rely on a layout check alone.
  const user = await requireUser();
  // Remember whether the sidebar was collapsed (cookie set by shadcn's Sidebar).
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";

  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar user={{ name: user.name, email: user.email }} />
      <SidebarInset>
        <AppHeader />
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-6 md:py-8">
          <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
