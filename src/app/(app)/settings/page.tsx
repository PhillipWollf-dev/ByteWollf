import type { Metadata } from "next";
import Link from "next/link";
import { DisconnectButton } from "@/components/accounts/disconnect-button";
import { DeleteAccountDialog } from "@/components/settings/delete-account-dialog";
import { PasswordForm } from "@/components/settings/password-form";
import { ProfileForm } from "@/components/settings/profile-form";
import { RevokeOtherSessionsButton } from "@/components/settings/security-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { prisma } from "@/lib/db";
import { formatMonthYear, formatRelativeTime } from "@/lib/format";
import { isDemoUser } from "@/lib/demo-user";
import { requireUser } from "@/lib/session";
import { toISODate } from "@/lib/dates";

export const metadata: Metadata = { title: "Settings" };

const STATUS_LABEL: Record<string, { label: string; tone: "ok" | "warn" }> = {
  ACTIVE: { label: "Connected", tone: "ok" },
  LOGIN_REQUIRED: { label: "Sign-in required", tone: "warn" },
  PENDING_EXPIRATION: { label: "Access expiring", tone: "warn" },
  REVOKED: { label: "Access revoked", tone: "warn" },
  ERROR: { label: "Sync problem", tone: "warn" },
};

export default async function SettingsPage() {
  const user = await requireUser();
  // The shared demo account can't change its profile, password or sessions,
  // or delete itself (enforced on the server, D25), so show no forms.
  if (isDemoUser(user)) return <DemoSettings />;
  const now = new Date();

  // User-scoped queries: always filter by the signed-in user's id.
  const [activeSessions, banks] = await Promise.all([
    prisma.session.count({ where: { userId: user.id, expiresAt: { gt: now } } }),
    prisma.plaidItem.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        institutionName: true,
        status: true,
        lastSyncedAt: true,
        _count: { select: { accounts: true } },
      },
    }),
  ]);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Settings</h2>
        <p className="text-sm text-muted-foreground">Manage your profile, security and connected institutions.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>How you appear in the app</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <ProfileForm name={user.name} />
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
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
          <CardTitle>Connected institutions</CardTitle>
          <CardDescription>
            Banks linked through Plaid. Disconnecting revokes access and deletes that bank’s data from the app.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {banks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No banks connected yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {banks.map((bank) => {
                const name = bank.institutionName ?? "Bank";
                const status = STATUS_LABEL[bank.status] ?? { label: bank.status, tone: "warn" as const };
                return (
                  <li key={bank.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{name}</span>
                        <Badge variant={status.tone === "ok" ? "secondary" : "destructive"}>{status.label}</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {bank._count.accounts} {bank._count.accounts === 1 ? "account" : "accounts"}
                        {bank.lastSyncedAt && ` · updated ${formatRelativeTime(bank.lastSyncedAt, now)}`}
                      </p>
                    </div>
                    <DisconnectButton itemId={bank.id} institutionName={name} />
                  </li>
                );
              })}
            </ul>
          )}
          <Button asChild variant="link" className="self-start px-0">
            <Link href="/accounts">{banks.length === 0 ? "Connect a bank" : "Manage accounts"} →</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Security</CardTitle>
          <CardDescription>
            You’re signed in on {activeSessions} {activeSessions === 1 ? "device" : "devices"}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <PasswordForm />
          <Separator />
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              Lost a device or used a shared computer? Sign out everywhere except here.
            </p>
            <RevokeOtherSessionsButton />
          </div>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle>Delete account</CardTitle>
          <CardDescription>
            Permanently delete your account and all of your financial data. Connected banks are disconnected at Plaid
            first.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeleteAccountDialog bankCount={banks.length} />
        </CardContent>
      </Card>
    </div>
  );
}

function DemoSettings() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Settings</h2>
        <p className="text-sm text-muted-foreground">Manage your profile, security and connected institutions.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Demo account</CardTitle>
          <CardDescription>
            You’re exploring ByteWollf with sample data. The demo is shared and read-only, so its profile, password and
            connected banks can’t be changed, and it can’t be deleted.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="link" className="px-0">
            <Link href="/dashboard">Back to the dashboard →</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
