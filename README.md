# ByteWollf — Personal Finance Tracker

A personal finance dashboard (balances, spending, recurring bills, debt) built with
Next.js, TypeScript, Tailwind CSS, shadcn/ui, PostgreSQL + Prisma and Better Auth.
Banks connect through Plaid (Sandbox for development); balances and transactions stay in
sync, and you can search, filter and re-categorize every transaction. Recurring bills,
subscriptions and paychecks are detected automatically, and loans and credit cards show
their rates, payments and payoff dates, with a payoff planner. Reports chart cash flow,
spending trends and net worth over any period. Background jobs (Inngest) and Plaid webhooks
keep everything up to date without opening the app. Settings covers your profile, password,
connected banks and full account deletion. The app ships with security headers, rate limits,
encrypted tokens and a Vercel deployment guide. Without a connected bank the app shows
sample data.

![ByteWollf dashboard](docs/screenshots/dashboard-dark.png)

> **New here?** Read [`docs/phase-1-guide.md`](docs/phase-1-guide.md) (setup, auth, dashboard)
> then [`docs/phase-3-guide.md`](docs/phase-3-guide.md) (Plaid, token encryption),
> [`docs/phase-4-guide.md`](docs/phase-4-guide.md) (balance sync, reconnecting, hiding accounts),
> [`docs/phase-5-guide.md`](docs/phase-5-guide.md) (transaction sync, categories, search & filters),
> [`docs/phase-6-guide.md`](docs/phase-6-guide.md) (recurring detection, manual bills),
> [`docs/phase-7-guide.md`](docs/phase-7-guide.md) (loans & debt, Plaid Liabilities, payoff planner),
> [`docs/phase-8-guide.md`](docs/phase-8-guide.md) (reports, balance history, net worth over time),
> [`docs/phase-9-guide.md`](docs/phase-9-guide.md) (background sync with Inngest, Plaid webhooks) and
> [`docs/phase-10-guide.md`](docs/phase-10-guide.md) (security review, Settings, **deploying to Vercel**).

## Quick start

Requirements: **Node.js 22+**, **npm 10+**, and **PostgreSQL 16** (via Docker or a local install).

```bash
# 1. Install dependencies (also generates the Prisma client)
npm install

# 2. Create your local env file, then fill in the secrets it lists
cp .env.example .env
openssl rand -base64 32   # paste into BETTER_AUTH_SECRET, run again for TOKEN_ENCRYPTION_KEY
# add PLAID_CLIENT_ID and your Sandbox PLAID_SECRET from dashboard.plaid.com

# 3. Start Postgres (skip if you run Postgres yourself)
docker compose up -d

# 4. Create the database tables
npm run db:migrate

# 5. Run the app
npm run dev

# 6. (Optional) In a second terminal: background jobs (scheduled sync, webhooks)
npm run inngest:dev        # dashboard at http://localhost:8288
```

Create your account (public sign-up is off; this is a personal app):

```bash
npm run create-owner -- you@example.com "Your Name"
```

Open <http://localhost:3000> and sign in, or click **Explore with sample data** for the
read-only demo.
To try Plaid, open **Accounts → Connect a bank**, pick *First Platypus Bank* and sign in
with `user_transactions_dynamic` and any password (lots of realistic transactions), or
`user_good` / `pass_good`. Use `1234` if asked for a code.

## Scripts

| Command              | What it does                                              |
| -------------------- | --------------------------------------------------------- |
| `npm run dev`        | Development server with hot reload                        |
| `npm run build`      | Generate Prisma client + production build                 |
| `npm run vercel-build` | What Vercel runs: build + apply database migrations     |
| `npm start`          | Run the production build                                  |
| `npm run lint`       | ESLint                                                    |
| `npm run typecheck`  | TypeScript, no output                                     |
| `npm run db:migrate` | Create/apply migrations after editing `schema.prisma`     |
| `npm run db:deploy`  | Apply existing migrations (production / CI)               |
| `npm run db:studio`  | Browse the database in Prisma Studio                      |
| `npm run create-owner -- <email> "<name>"` | Create your account (sign-up is off) |
| `npm run test:plaid` | End-to-end check of the Plaid flow against Sandbox        |
| `npm run inngest:dev` | Inngest Dev Server: runs the background jobs locally (next to `npm run dev`) |
| `npm run test:unit`  | All unit tests (recurring, payoff, reports, webhooks)     |
| `npm run test:recurring` | Unit tests for recurring detection (no database needed) |
| `npm run test:payoff` | Unit tests for the debt payoff math                       |
| `npm run test:reports` | Unit tests for the report calculations                  |
| `npm run test:webhooks` | Unit tests for webhook signature checks and handling   |
| `npm run plaid:set-webhook` | Point already-connected banks at `PLAID_WEBHOOK_URL` |
| `npm run sandbox:reset-login` | Sandbox only: expire a bank login to test Reconnect |

## Project structure

```
prisma/
  schema.prisma            Database models (auth + financial data)
  migrations/              SQL migrations, committed to git
prisma.config.ts           Prisma CLI config (schema path, DATABASE_URL / DATABASE_URL_UNPOOLED)
next.config.ts             Next.js config + security headers (CSP, HSTS, …)
src/
  proxy.ts                 Fast redirect of signed-out visitors (Next.js "proxy", formerly middleware)
  app/
    layout.tsx             Root: fonts, theme, toasts
    (auth)/                Signed-out pages: /sign-in (+ demo sign-in)
    (app)/                 Signed-in pages; each page verifies the session (requireUser)
      dashboard/           Overview (real data once a bank is connected)
      accounts/            Connected banks; actions.ts = server actions for Plaid
      transactions/        Search, filters, re-categorize; actions.ts = category server action
      recurring/           Detected + manual bills and income; actions.ts = edit/hide/add
      loans/               Debts, payoff planner; actions.ts = add/edit/delete debts
      reports/             Cash flow, spending trends, net worth & balance history
      settings/            Profile, password, connected banks, sessions, delete account
      oauth-return/        Where OAuth banks send you back to finish Plaid Link
    api/auth/[...all]/     Better Auth HTTP endpoints
    api/inngest/           Endpoint Inngest calls to run background jobs (signed in production)
    api/plaid/webhook/     Plaid webhooks (signature-verified)
  components/
    ui/                    shadcn/ui components (generated, editable)
    layout/                Sidebar, header, user menu, theme toggle
    dashboard/             Dashboard widgets
    accounts/              Connect/Reconnect (Plaid Link + OAuth resume), institution card, refresh, hide, disconnect
    transactions/          Filter bar, transaction list, category picker, merchant logo
    recurring/             Recurring list, add/edit dialog, item menu
    loans/                 Debt list, add/edit dialog, payoff planner
    reports/               Report charts (Recharts), range picker, report tables
    auth/                  Sign-in form with the demo button
    settings/              Profile, password and delete-account forms
  inngest/                 Inngest client, events and background jobs (scheduled + per-bank sync)
  lib/
    env.ts                 Validated server environment variables
    db.ts                  Prisma client singleton
    auth.ts                Better Auth server config
    auth-client.ts         Browser auth client
    session.ts             getSession / requireUser (the authorization boundary)
    crypto.ts              AES-256-GCM encryption for Plaid access tokens
    plaid/                 Plaid client, errors, connect/disconnect, account, transaction and
                           liabilities sync, background sync, webhook verification & handling
    finance/               Types, calculations, categories, accounts, transactions, recurring
                           (+ recurring-detection.ts, pure), debts, payoff.ts (pure),
                           reports.ts (pure) + report-data.ts, sample data, dashboard loader
  generated/prisma/        Generated Prisma client (git-ignored)
scripts/
  test-plaid-flow.ts       Sandbox integration test (npm run test:plaid)
  test-recurring.ts        Recurring detection unit tests (npm run test:recurring)
  test-payoff.ts           Payoff math unit tests (npm run test:payoff)
  test-reports.ts          Report calculation unit tests (npm run test:reports)
  test-webhooks.ts         Webhook verification unit tests (npm run test:webhooks)
  plaid-set-webhook.ts     Set PLAID_WEBHOOK_URL on existing connections
  sandbox-reset-login.ts   Simulate an expired bank login (Sandbox only)
```

## Roadmap

- [x] **Phase 1–2** — Project setup, database, authentication, navigation, dashboard with sample data
- [x] **Phase 3** — Plaid Link + encrypted access tokens
- [x] **Phase 4** — Account & balance sync, reconnect, hide accounts
- [x] **Phase 5** — Transactions sync, search, filters & categories
- [x] **Phase 6** — Recurring bills, subscriptions & income
- [x] **Phase 7** — Loans & debt, Plaid Liabilities, payoff planner
- [x] **Phase 8** — Reports: cash flow, spending trends, net worth & balance history
- [x] **Phase 9** — Background sync (Inngest) & Plaid webhooks; new wolf logo
- [x] **Phase 10** — Security review, complete Settings (incl. account deletion), security headers, OAuth banks, deployment guide
