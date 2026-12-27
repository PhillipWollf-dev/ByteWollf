---
title: Architecture
tags: [bytewollf, architecture]
status: active
updated: 2026-12-27
---

# Architecture

How ByteWollf fits together. For *why* things are this way, see [[Decisions]]. For how to
write code within it, see [[Conventions]]. Back to [[_index]].

## Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| Framework | Next.js 16.5 (App Router) | `cacheComponents: true`, `partialPrefetching: true`. Middleware is `src/proxy.ts`. Version-specific docs are in `node_modules/next/dist/docs/`. |
| UI | React 19, Tailwind 4, shadcn/ui (Radix), lucide icons, sonner toasts, next-themes | Light and dark themes |
| Charts | Recharts 3 via shadcn `chart.tsx` | Client components only |
| Database | PostgreSQL 16 + Prisma 7.10 (`@prisma/adapter-pg`) | Client generated into `src/generated/prisma` (git-ignored) |
| Auth | Better Auth 1.7 (email + password, database sessions) | [[Decisions#D1 — Better Auth instead of Auth.js]] |
| Bank data | Plaid (SDK v52, `react-plaid-link`) | Products: Transactions, plus optional Liabilities. No Auth product. |
| Background jobs | Inngest 4 | [[Decisions#D11 — Inngest for background jobs]] |
| Validation | Zod 4 | Shared by Inngest through an npm override |
| Webhook crypto | jose (ES256 JWT) | |
| Hosting (planned) | Vercel + Neon Postgres + the Inngest Vercel integration | |

## Folder map

```
prisma/                 schema.prisma + migrations/ (committed)
.github/workflows/      ci.yml: checks on every push to main and pull request
prisma.config.ts        Prisma CLI config; migrations use DATABASE_URL_UNPOOLED if set
next.config.ts          Cache Components + security headers (CSP, HSTS, …)
src/
  proxy.ts              Fast redirect of visitors with no session cookie (UX only, not security)
  app/
    (auth)/             /sign-in (+ demo sign-in action); /sign-up only redirects to /sign-in
    (app)/              Signed-in pages: dashboard, accounts, transactions, recurring,
                        loans, affordability, reports, settings, oauth-return
                        layout.tsx = sidebar + header shell; each page has loading.tsx
                        <feature>/actions.ts = Server Actions for that feature
    api/auth/[...all]/  Better Auth endpoints
    api/inngest/        Inngest serve endpoint (signed in production)
    api/plaid/webhook/  Plaid webhooks (signature-verified)
    icon.svg, apple-icon.png, favicon.ico   Browser and app icons
  components/
    ui/                 shadcn primitives (no business logic)
    layout/             Sidebar, header, user menu, skeletons, page-loading
    <feature>/          dashboard, accounts, transactions, recurring, loans, affordability, reports, settings, auth
    brand.tsx           Wolf logo (inline SVG)
    coming-soon.tsx     Placeholder for unbuilt sections (re-added 2026-12-14; not used by any page yet)
  inngest/              client.ts (client + typed events), functions.ts (jobs)
  lib/
    env.ts              Zod-validated server env (server-only), incl. production-only rules
    db.ts               Prisma singleton
    auth.ts             Better Auth config (rate limits, deleteUser hook, name validation)
    auth-client.ts      Browser auth client
    session.ts          getSession / requireUser — THE authorization boundary
    crypto.ts           AES-256-GCM for Plaid access tokens
    format.ts, dates.ts Money/date formatting; ISO calendar-date helpers
    plaid/              client, errors, item-status, items (connect/disconnect/link tokens),
                        account-data, sync, transactions, liabilities, background,
                        webhook-verify (pure), webhook-plan (pure), webhooks
    finance/            types, calculations, categories, accounts, transactions,
                        recurring-detection (pure) + recurring, debts, payoff (pure),
                        reports (pure) + report-data, dashboard, sample-data,
                        income (pure), affordability (pure) + affordability-data,
                        home-market-data (state figures)
scripts/                tsx test scripts and Plaid/Sandbox utilities
docs/                   Phase guides + screenshots
notes/                  This vault — source of truth
```

## Request flow

```
Browser ─▶ proxy.ts         no session cookie? → /sign-in?next=…   (optimistic, cookie only)
        ─▶ (app)/layout.tsx  static shell: sidebar + header (reads sidebar cookie)
              └─ <Suspense> <SidebarUser>  requireUser() → user menu (redirects if invalid)
        ─▶ <page>/loading.tsx  skeleton shows instantly on client navigation
        ─▶ <page>/page.tsx    requireUser() → lib function(user.id, …) → Prisma (scoped by userId)
                              → plain serialisable data → client components (charts, forms)

Mutation: client component ─▶ Server Action (actions.ts)
            requireUser() → Zod parse → lib function(user.id, …) → revalidatePath(…)
            ◀─ ActionResult { ok: true, data } | { ok: false, error }
```

- Since Phase 10, the shared layout does **not** wrap pages in the session lookup. This keeps
  client navigations instant under Next.js Instant Navigation validation
  ([[Decisions#D13 — Session lookup out of the shared layout]]).
- Every page and every action calls `requireUser()` itself. `proxy.ts` is only a UX shortcut.

## Authentication

- Better Auth with the Prisma adapter. `User`, `Session`, `Account` and `Verification` live in
  our Postgres.
- **No public sign-up** ([[Decisions#D25 — Personal app: no sign-up, plus a read-only public demo]]).
  Accounts are created server-side by `createCredentialUser()` in `src/lib/user-accounts.ts`
  (used by `npm run create-owner` and the demo account).
- **Demo account** `demo@example.com` (`src/lib/demo-user.ts`): read-only. Every Server
  Action checks `isDemoUser(user)` right after `requireUser()` and returns `DEMO_READ_ONLY`.
  `hooks.before` in `auth.ts` returns 403 on `DEMO_BLOCKED_AUTH_PATHS`.
- Email + password: 12–128 characters, scrypt hashing. Sessions last 7 days and refresh daily.
  `freshAge` is 15 minutes.
- Rate limits are stored in the database, so they hold across serverless instances:
  - sign-in: 5 per minute
  - `/change-password`: 5 per minute
  - `/delete-user`: 5 per minute
- `databaseHooks` trim names and enforce 1–100 characters on create and update.
- Account deletion: `deleteUser.beforeDelete` → `disconnectAllItems()` revokes every Plaid
  Item first, and aborts with 503 if Plaid fails. The cascade then deletes everything.
- Cookies: HttpOnly and SameSite=Lax, plus Secure in production. Better Auth checks the
  origin, and Next.js checks the Origin header on Server Actions.

## Plaid integration

```
Connect:  createLinkTokenAction ─▶ items.createLinkToken (webhook + redirect_uri if set)
          browser: Plaid Link (token also saved in sessionStorage for OAuth return)
          onSuccess(public_token) ─▶ exchangePublicTokenAction ─▶ items.connectItem
              exchange → encrypt access token → save PlaidItem + FinancialAccounts
              → syncLiabilitiesSafely → importTransactionsAction (retries while Plaid prepares)
OAuth:    bank redirects to /oauth-return?oauth_state_id=… → reopen Link with receivedRedirectUri
Refresh:  refreshItem: /accounts/get (cached, free) + /transactions/sync (cursor)
          1-minute cooldown for healthy items; status from error codes (item-status.ts)
Reconnect: update-mode link token (access token stays server-side) → completeReconnectAction
Disconnect: /item/remove, then delete the Item (cascades); Plaid-sourced loans deleted too
```

- Access tokens are encrypted at rest with AES-256-GCM using `TOKEN_ENCRYPTION_KEY`. They are
  never sent to the browser or logged.
- Statuses: `ACTIVE`, `LOGIN_REQUIRED`, `PENDING_EXPIRATION`, `REVOKED` and `ERROR`, mapped in
  `lib/plaid/item-status.ts`. Users see friendly messages via `toPlaidFailure`.
- Transactions sync: `added` rows are inserted, `modified` rows are updated (keeping the
  user's category), and `removed` rows are deleted. The cursor is stored on `PlaidItem`.
- Every transaction gets a **flow** (`INCOME` / `EXPENSE` / `TRANSFER`) from `classifyFlow`,
  so card payments and transfers never count as spending
  ([[Decisions#D7 — Transaction flow classification]]).

## Data model (Prisma)

| Model | Purpose |
| --- | --- |
| `User`, `Session`, `Account`, `Verification`, `RateLimit` | Better Auth |
| `PlaidItem` | One bank connection: encrypted token, cursor, status, institution branding, consent expiry |
| `FinancialAccount` | Bank accounts (`DEPOSITORY`, `CREDIT`, `LOAN`, `INVESTMENT`, …), balances, `isHidden`, `closedAt` |
| `Transaction` | Plaid transactions, with `categoryPrimary/Detailed`, a `userCategory` override, and `flow` |
| `RecurringStream` | Detected or manual bills/income. `detectionKey` is unique per user. User edits are preserved. |
| `Loan` | One row per debt account (`PLAID`) or manual debt (`MANUAL`); `userModified` keeps edits |
| `BalanceSnapshot` | Daily balances for net-worth and balance history |

Every financial model has `userId` with `onDelete: Cascade`. Migrations so far: `init`,
`plaid_institution_branding`, `account_closed_at`, `recurring_detection`, `debts`.

## Domain logic

- **Dashboard:** `getDashboardData(userId, period)`. Users without banks see generated sample
  data in the same shape.
- **Recurring:** a home-grown detector (`recurring-detection.ts`, pure) runs over two years of
  counted transactions ([[Decisions#D8 — Own recurring detection instead of Plaid's recurring endpoint]]).
- **Debts:** `liabilityDetails()` normalises Plaid's five liability shapes. `payoff.ts` does
  avalanche/snowball math (pure).
- **Affordability:** `getAffordabilityData(userId)` averages 12 months of take-home income on the
  server (`income.ts`, pure). `affordability.ts` (pure) then runs in the browser on that number
  and what the user types. Nothing is saved ([[Decisions#D28 — Affordability uses real take-home income]]).
- **Reports:** `getReportData(userId, range)`. `reports.ts` is pure (cash flow with coverage,
  period comparison, category trends, balance history rebuilt backwards from snapshots).
  The browser only receives finished numbers.

## Background jobs and webhooks

```
Inngest cron "TZ=UTC 17 */6 * * *" ─▶ scheduled-bank-sync ─▶ itemsDueForSync()
     ─▶ fan-out event plaid/item.sync-requested {itemId, reason, force}
Plaid webhook ─▶ /api/plaid/webhook (64 KB limit, ES256 verify, 5-min age, body sha256)
     ─▶ planWebhook (pure) → status update and/or enqueue the same event
sync-bank-connection: concurrency 1 per itemId, debounce 15 s, retries 4;
     needs-user-action errors → NonRetriableError
```

- `background.ts` looks the owner up from the database (there's no signed-in user here). It
  skips `REVOKED` items, and skips `LOGIN_REQUIRED` items unless forced.
- Local development uses `INNGEST_DEV=1` with `npm run inngest:dev` (Dev Server on :8288). In
  production, `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` are required.

## Security layers (summary)

The full review is in the [Phase 10 guide §3](../docs/phase-10-guide.md).

1. `server-only` on every secret-touching module. A secret scan of `.next/static` is part of
   the checks.
2. `requireUser()`, then queries scoped by `userId`. Cross-user tests live in `test:plaid`.
3. Zod on every action, webhook and event.
4. Security headers in `next.config.ts`:
   - CSP that allows only self and `cdn.plaid.com` (plus the Plaid API hosts for connect)
   - HSTS in production
   - `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`
5. `env.ts` production rules: an https `BETTER_AUTH_URL`, `TOKEN_ENCRYPTION_KEY` whenever
   Plaid is configured, and the Inngest keys.

## Environment variables

`DATABASE_URL`, `DATABASE_URL_UNPOOLED` (prod), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`,
`PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV` (`sandbox` | `production`),
`TOKEN_ENCRYPTION_KEY`, `PLAID_WEBHOOK_URL` (https), `PLAID_REDIRECT_URI`
(https, or http://localhost in dev), `INNGEST_DEV` (dev only), `INNGEST_EVENT_KEY`,
`INNGEST_SIGNING_KEY`. See `.env.example`.

## Deployment topology (planned)

Vercel runs `vercel-build` (`prisma generate && prisma migrate deploy && next build`).
Neon provides `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED`. The Inngest Vercel
integration sets its keys and syncs `/api/inngest`. Plaid's webhook URL is
`https://<domain>/api/plaid/webhook` and its OAuth return is `https://<domain>/oauth-return`.
See the [Phase 10 guide §5](../docs/phase-10-guide.md).
