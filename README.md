# Ledgerly — Personal Finance Tracker

A personal finance dashboard (balances, spending, recurring bills, debt) built with
Next.js, TypeScript, Tailwind CSS, shadcn/ui, PostgreSQL + Prisma and Better Auth.
Banks connect through Plaid (Sandbox for development). The dashboard still shows generated
sample data until transactions sync arrives in Phase 5.

![Ledgerly dashboard](docs/screenshots/dashboard-dark.png)

> **New here?** Read [`docs/phase-1-guide.md`](docs/phase-1-guide.md) (setup, auth, dashboard)
> and then [`docs/phase-3-guide.md`](docs/phase-3-guide.md) (Plaid, token encryption).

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
```

Open <http://localhost:3000>, create an account, and you'll land on the dashboard.
To try Plaid, open **Accounts → Connect a bank**, pick *First Platypus Bank* and sign in
with `user_good` / `pass_good`.

## Scripts

| Command              | What it does                                              |
| -------------------- | --------------------------------------------------------- |
| `npm run dev`        | Development server with hot reload                        |
| `npm run build`      | Generate Prisma client + production build                 |
| `npm start`          | Run the production build                                  |
| `npm run lint`       | ESLint                                                    |
| `npm run typecheck`  | TypeScript, no output                                     |
| `npm run db:migrate` | Create/apply migrations after editing `schema.prisma`     |
| `npm run db:deploy`  | Apply existing migrations (production / CI)               |
| `npm run db:studio`  | Browse the database in Prisma Studio                      |
| `npm run test:plaid` | End-to-end check of the Plaid flow against Sandbox        |

## Project structure

```
prisma/
  schema.prisma            Database models (auth + financial data)
  migrations/              SQL migrations, committed to git
prisma.config.ts           Prisma CLI config (schema path, DATABASE_URL)
src/
  proxy.ts                 Fast redirect of signed-out visitors (Next.js "proxy", formerly middleware)
  app/
    layout.tsx             Root: fonts, theme, toasts
    (auth)/                Signed-out pages: /sign-in, /sign-up
    (app)/                 Signed-in pages; layout verifies the session
      dashboard/           Overview with sample data
      accounts/            Connected banks; actions.ts = server actions for Plaid
      transactions/ recurring/ loans/ reports/   Placeholders for later phases
      settings/
    api/auth/[...all]/     Better Auth HTTP endpoints
  components/
    ui/                    shadcn/ui components (generated, editable)
    layout/                Sidebar, header, user menu, theme toggle
    dashboard/             Dashboard widgets
    accounts/              Connect button (Plaid Link), institution card, disconnect dialog
    auth/ settings/
  lib/
    env.ts                 Validated server environment variables
    db.ts                  Prisma client singleton
    auth.ts                Better Auth server config
    auth-client.ts         Browser auth client
    session.ts             getSession / requireUser (the authorization boundary)
    crypto.ts              AES-256-GCM encryption for Plaid access tokens
    plaid/                 Plaid client, error mapping, connect/disconnect logic (server-only)
    finance/               Types, calculations, sample data, dashboard data loader
  generated/prisma/        Generated Prisma client (git-ignored)
scripts/
  test-plaid-flow.ts       Sandbox integration test (npm run test:plaid)
```

## Roadmap

- [x] **Phase 1–2** — Project setup, database, authentication, navigation, dashboard with sample data
- [x] **Phase 3** — Plaid Link + encrypted access tokens
- [ ] Phase 4 — Accounts & balances
- [ ] Phase 5 — Transactions sync, search & filters
- [ ] Phase 6 — Recurring transactions
- [ ] Phase 7 — Loans & debt
- [ ] Phase 8 — Reports
- [ ] Phase 9 — Background sync (Inngest) & webhooks
- [ ] Phase 10 — Security review & deployment
