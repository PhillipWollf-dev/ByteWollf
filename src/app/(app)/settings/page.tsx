import type { Metadata } from "next";
import { RevokeOtherSessionsButton } from "@/components/settings/security-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/lib/db";
import { formatMonthYear } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { toISODate } from "@/lib/dates";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();

  // Example of a user-scoped query: always filter by the signed-in user's id.
  const activeSessions = await prisma.session.count({
    where: { userId: user.id, expiresAt: { gt: new Date() } },
  });

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Settings</h2>
        <p className="text-sm text-muted-foreground">Manage your profile, security and connected institutions.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Your account details</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">Name</dt>
              <dd className="font-medium">{user.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Email</dt>
              <dd className="font-medium break-all">{user.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Member since</dt>
              <dd className="font-medium">{formatMonthYear(toISODate(user.createdAt))}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>
            You have {activeSessions} active {activeSessions === 1 ? "session" : "sessions"}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <RevokeOtherSessionsButton />
          <p className="text-xs text-muted-foreground">
            Manage connected banks on the Accounts page. Two-factor authentication, passkeys and account deletion are
            added in later phases.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
