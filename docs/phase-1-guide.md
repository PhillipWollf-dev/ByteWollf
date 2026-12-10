# Phase 1 Guide — Foundation

This guide explains how the project foundation was built, step by step, and why each
piece exists. You can follow it to reproduce the setup on your own machine, or read it
alongside the code to understand what you're running.

**What exists at the end of Phase 1 (and the UI half of Phase 2):**

- A Next.js 16 app (React 19, TypeScript, Tailwind CSS v4, shadcn/ui)
- PostgreSQL with a Prisma schema covering users, auth, bank connections, accounts,
  transactions, recurring items, loans and balance history
- Email + password authentication with database sessions and rate limiting
- A protected app shell: sidebar navigation, header, light/dark theme, mobile drawer
- A dashboard driven by realistic generated sample data
- Placeholder pages for every section on the roadmap

Versions used: Node 22, Next.js 16.5, React 19.3, Tailwind 4.3, Prisma 7.10,
Better Auth 1.7, Recharts 3, Zod 4, PostgreSQL 16.

---

## 1. Install the development tools

| Tool | Why | How |
| --- | --- | --- |
| **Node.js 22 LTS** (includes npm) | Runs Next.js, Prisma and every build tool | <https://nodejs.org> installer, or `nvm install 22` |
| **Git** | Version control | <https://git-scm.com> |
| **Docker Desktop** *(recommended)* | Runs PostgreSQL in a container: no system install, easy to reset | <https://www.docker.com/products/docker-desktop> |
| *or* **PostgreSQL 16** | If you prefer a native install | Postgres.app (macOS), the EDB installer (Windows), or `apt install postgresql` |
| **VS Code** + extensions | Editor | Extensions: *Prisma*, *Tailwind CSS IntelliSense*, *ESLint* |

Check the installs:

```bash
node -v
```

```bash
npm -v
```

```bash
docker --version
```

---

## 2. Create the Next.js project

```bash
npx create-next-app@latest finance-tracker --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm
```

| Flag | Meaning |
| --- | --- |
| `--ts` | TypeScript everywhere |
| `--tailwind` | Tailwind CSS v4 pre-wired |
| `--eslint` | Linting with Next.js rules |
| `--app` | The **App Router** (`src/app/`): folders are routes and Server Components are the default |
| `--src-dir` | Keeps app code in `src/`, away from config files |
| `--import-alias "@/*"` | `import { x } from "@/lib/x"` instead of `../../../lib/x` |

**Two Next.js 16 changes to know about:**

1. **Middleware is now called "Proxy"**: the file is `src/proxy.ts` and exports `proxy()`.
2. **Cache Components is on by default** (`cacheComponents: true` in `next.config.ts`).
   Pages are prerendered into a static "shell" at build time. Anything that reads the
   request (cookies, headers, the session) **must sit inside a `<Suspense>` boundary**, so
   the shell can be sent instantly and the personal data streamed in after. You'll see
   this pattern in `src/app/(app)/layout.tsx`.

The project ships its own docs for the installed Next.js version under
`node_modules/next/dist/docs/`. When in doubt, those beat blog posts written for older
versions.

---

## 3. TypeScript

`create-next-app` already configured `tsconfig.json` with `"strict": true`, which is
what we want. Strict mode makes TypeScript complain about possibly-`null` values, implicit
`any`, and similar issues. That's exactly the class of bug you don't want in financial
calculations.

Two habits used throughout the code:

- **Types for data, inferred types for functions.** `src/lib/finance/types.ts` defines the
  shapes the UI works with; functions mostly let TypeScript infer their return type.
- **Validate untrusted input with Zod.** TypeScript types disappear at runtime, so
  anything from outside (form data, URL params, environment variables) is checked with a
  Zod schema. See `src/lib/env.ts` and `periodSchema` in the dashboard page.

Run the type checker at any time:

```bash
npm run typecheck
```

---

## 4. Tailwind CSS v4

Tailwind v4 has **no `tailwind.config.js`**. Configuration lives in CSS, in
`src/app/globals.css`:

- `:root { --background: …; --income: …; }` defines **design tokens** for light mode.
- `.dark { … }` overrides them for dark mode.
- `@theme inline { --color-income: var(--income); }` turns each token into Tailwind
  classes such as `bg-income`, `text-positive` and `border-border`.

Components only use semantic names (`bg-card`, `text-muted-foreground`,
`text-positive`), never raw colors. To restyle the app, you change the tokens, not 200
components.

**Finance colors.** Income and spending are teal and red-orange rather than pure green
and red. Pure red/green is the most common color-blindness confusion. This pair was
checked with a color-vision-deficiency validator, and it still reads as "money in /
money out". Text uses separate `--positive` / `--negative` tokens with stronger
contrast than the chart fills.

---

## 5. shadcn/ui

shadcn/ui is not a dependency you import from `node_modules`. It's a CLI that **copies
component source code into your project** (`src/components/ui/`). You own the code and
can edit it freely.

```bash
npx shadcn@latest init -b radix -p nova
```

This created `components.json` (CLI settings), `src/lib/utils.ts` (the `cn()` class-merging
helper) and the theme variables in `globals.css`. Then the components were added:

```bash
npx shadcn@latest add button card input label badge table select dropdown-menu separator avatar tabs skeleton sheet sidebar tooltip chart sonner field progress
```

Notable ones:

- **`sidebar`**: collapsible desktop sidebar that becomes a slide-out sheet on mobile
- **`chart`**: a thin wrapper around Recharts that wires chart colors to CSS variables
- **`field`**: accessible form field layout (label, input, error message)
- **`sonner`**: toast notifications

One generated file was edited: `src/hooks/use-mobile.ts` now uses `useSyncExternalStore`
instead of setting state inside an effect, which the React lint rules flag.

---

## 6. PostgreSQL

**Option A: Docker (recommended).** The repo includes `docker-compose.yml`:

```bash
docker compose up -d
```

This starts Postgres 16 on `localhost:5432` with user `finance`, password
`finance_dev_pw` and database `finance_tracker`, matching `.env.example`. Data persists
in a Docker volume. `docker compose down -v` wipes it.

**Option B: native install.** Create the same user and database:

```bash
psql -U postgres -c "CREATE USER finance WITH PASSWORD 'finance_dev_pw' CREATEDB;"
```

```bash
psql -U postgres -c "CREATE DATABASE finance_tracker OWNER finance;"
```

Then create your env file:

```bash
cp .env.example .env
```

```bash
openssl rand -base64 32
```

Paste that random string into `BETTER_AUTH_SECRET` in `.env`. **`.env` is git-ignored:
never commit it.** `.env.example` documents which variables exist, with no real secrets.

---

## 7. Prisma (database access)

### Install

```bash
npm install @prisma/client @prisma/adapter-pg pg
```

```bash
npm install -D prisma dotenv @types/pg
```

```bash
npx prisma init --datasource-provider postgresql
```

> `prisma init` in Prisma 7 also drops AI-editor "skill" folders (`.agents/`, `.claude/`,
> `.windsurf/`) into the project. They were deleted, since they're not part of the app.

### What Prisma 7 changed

- **`prisma.config.ts`** holds CLI settings (schema path, migrations folder,
  `DATABASE_URL`). It loads `.env` itself via `import "dotenv/config"`.
- **The client is generated into your source tree** (`src/generated/prisma`, git-ignored)
  and imported from `@/generated/prisma/client`.
- **Driver adapters are required.** Prisma talks to Postgres through the regular `pg`
  driver (`@prisma/adapter-pg`). See `src/lib/db.ts`.
- `prisma migrate dev` no longer runs `prisma generate` automatically. `npm install` runs
  it (`postinstall` script) and so does `npm run build`.

### The schema (`prisma/schema.prisma`)

| Model | Purpose |
| --- | --- |
| `User`, `Session`, `Account`, `Verification`, `RateLimit` | Authentication (generated by Better Auth). Note: `Account` here means a *login method*, not a bank account. |
| `PlaidItem` | One connection to one institution: encrypted access token, health status, sync cursor |
| `FinancialAccount` | A checking/savings/credit/loan account and its balances |
| `Transaction` | One transaction, stored so history can be analysed without re-calling Plaid |
| `RecurringStream` | A recurring bill or income, detected by Plaid or entered manually |
| `Loan` | Loan details (Plaid Liabilities or manual entry) |
| `BalanceSnapshot` | One balance per account per day, for net-worth and balance history charts |

Design decisions worth understanding:

1. **Every financial table has `userId` + an index.** Every query filters by the
   signed-in user's id. This is how one user's data is isolated from another's.
2. **`onDelete: Cascade`** from `User` to every child table: deleting a user deletes
   all their data in one statement. This is the basis of "delete my account".
3. **Money is `Decimal(19,4)`**, never `Float`. Floats can't represent 0.10 exactly.
   Prisma returns these as `Decimal` objects. Convert them to numbers only when sending
   data to the UI.
4. **Sign convention: positive = money in.** Plaid uses the opposite (positive = money
   out). We'll flip the sign once, on import, so the rest of the app never has to think
   about it.
5. **`plaidTransactionId` is `@unique`**, so syncs can *upsert* (insert or update) and
   never create duplicates.
6. **`TransactionFlow` = INCOME / EXPENSE / TRANSFER.** Paying a credit card from checking
   is a transfer, not spending. Without this, card purchases would be counted twice (once
   when you buy, once when you pay the card).
7. **`BalanceSnapshot` exists because Plaid only returns *current* balances.** To chart
   balances over time, we have to record our own history from the day an account is
   connected.
8. **`userModified` on `RecurringStream`** stops background syncs from overwriting your
   manual corrections.

### Create the tables

```bash
npm run db:migrate
```

This runs `prisma migrate dev`. It compares the schema with the database, writes a SQL
migration into `prisma/migrations/` (commit these!) and applies it. Every time you change
`schema.prisma`, run it again and give the change a name.

To browse the data:

```bash
npm run db:studio
```

### The Prisma client singleton (`src/lib/db.ts`)

In development, Next.js reloads modules on every save. Creating a new `PrismaClient` each
time would open a new connection pool each time and exhaust Postgres. So the client is
cached on `globalThis` in development.

`import "server-only"` at the top makes the **build fail** if any Client Component ever
imports this file. Database credentials can never end up in browser JavaScript.

---

## 8. Authentication

### Why Better Auth instead of Auth.js

Your spec says "Auth.js or suitable managed authentication". Auth.js v5 never left beta,
and the Auth.js project is now maintained by the Better Auth team, who recommend Better
Auth for new projects. It also fits this app better:

- **Email + password** works out of the box (Auth.js discourages credentials login).
- **Database sessions**: a session can be revoked instantly ("sign out other devices").
- **Built-in rate limiting** against password guessing.
- **Plugins for two-factor auth and passkeys**, both on the security roadmap, without
  switching libraries later.
- Users live in **your own Postgres**, so every financial row has a real foreign key to
  `User`.

### The pieces and how they talk to each other

```
Browser                                  Server
───────                                  ──────
AuthForm (client component)
  └─ signIn.email()  ──POST /api/auth/sign-in/email──▶  app/api/auth/[...all]/route.ts
                                                          └─ auth (lib/auth.ts)
                                                              ├─ checks rate limit (DB)
                                                              ├─ verifies scrypt password hash (DB)
                                                              └─ creates Session row (DB)
     ◀── Set-Cookie: session token (HTTP-only, signed) ──

Every later request:
  GET /dashboard  ───────────────────────────────▶  proxy.ts       (cookie present? else → /sign-in)
                                                     (app)/layout   requireUser(): look up session in DB
                                                     dashboard/page requireUser() again, then load data for user.id
```

| File | Role |
| --- | --- |
| `src/lib/auth.ts` | Server config: database adapter, password rules (12+ chars), session lifetime, rate limits (5 sign-in attempts per minute), secure cookies in production |
| `src/app/api/auth/[...all]/route.ts` | Mounts Better Auth's endpoints under `/api/auth/*` |
| `src/lib/auth-client.ts` | Browser client: `signIn`, `signUp`, `signOut`. It only calls your own API. |
| `src/lib/session.ts` | **The authorization boundary.** `getSession()` and `requireUser()` (redirects if signed out). Wrapped in React `cache()`, so it hits the DB once per request. |
| `src/proxy.ts` | Fast, *optimistic* check: if there's no session cookie at all, redirect to `/sign-in?next=…` before rendering anything |

**Why check the session in three places?** The proxy only sees *whether a cookie exists*.
It can't tell whether the session was revoked or expired, so it's a UX shortcut, not
security. Layouts and pages render in parallel, so a layout check doesn't protect a page
by itself. The rule: **every page, Server Action and Route Handler that touches user data
calls `requireUser()` and filters by `user.id`.**

Other security details in the forms:

- Sign-in errors always say "Incorrect email or password", never "no such user", so
  attackers can't discover which emails are registered.
- `?next=` redirects are only followed for paths on this site (`/settings`, not
  `//evil.com`), which prevents open-redirect phishing.

The auth tables were generated from the config with Better Auth's CLI. Re-run it if you
add plugins such as two-factor auth (then run `npm run db:migrate`):

```bash
npx auth@latest generate --config src/lib/auth.ts --output prisma/schema.prisma
```

> The CLI can't load files that `import "server-only"`. Comment that line out in
> `auth.ts`, `db.ts` and `env.ts` while you run it, then restore it.

---

## 9. Folder structure and conventions

```
src/app/
  (auth)/            Route group: parentheses = not part of the URL.
    layout.tsx       Centered layout; redirects to /dashboard if already signed in
    sign-in/ sign-up/
  (app)/             Route group for signed-in pages
    layout.tsx       Verifies session, renders sidebar + header
    dashboard/ accounts/ transactions/ recurring/ loans/ reports/ settings/
src/components/
  ui/                shadcn primitives: generic, no business logic
  layout/            App chrome
  dashboard/         Feature components: know about finance types
src/lib/
  finance/           Pure business logic and data loading (no React)
```

- **Server Components by default.** Pages fetch data on the server. Only components that
  need the browser (clicks, hover, charts, theme) have `"use client"`, and they receive
  plain, already-computed data as props.
- **Business logic lives in `src/lib/finance/`, not in components.** `calculations.ts`
  is pure functions (data in, numbers out). The same code will work on real data.
- **One function feeds the dashboard:** `getDashboardData(userId, period)` in
  `src/lib/finance/dashboard.ts`. It reads sample data today. In Phases 4–5 it will query
  Prisma instead and return the same shape, so no dashboard component has to change.

---

## 10. The dashboard

**Data flow:**

```
dashboard/page.tsx (Server Component)
  ├─ requireUser()
  ├─ period from ?period=… (validated by Zod, defaults to "month")
  └─ getDashboardData(user.id, period)
       ├─ getSampleDataset(today)       → accounts, transactions, recurring, loans
       └─ calculations.ts               → totals, chart buckets, categories, upcoming bills
  renders:
    StatCard ×4                 (server)   net worth, cash, card debt, loan debt
    CashFlowChart               (client)   Recharts grouped bars + hover tooltip
    UpcomingPayments            (server)   next 30 days of recurring bills
    AccountsOverview            (server)   account cards, credit utilization bars
    RecentTransactions          (server)   table
    CategoryBreakdown           (server)   ranked bars in plain HTML
```

**Sample data** (`src/lib/finance/sample-data.ts`) generates ~13 months of transactions
relative to today:

- **Recurring items** (paycheck, rent, car payment, insurance, phone, subscriptions…) are
  generated from the same definitions that feed the upcoming-payments list, so the two
  always agree.
- **Discretionary spending** (groceries, dining, gas, shopping…) is random but uses a
  **seeded** random number generator, so the same day always produces the same numbers.
- **Categories use Plaid's taxonomy** (`FOOD_AND_DRINK`, `RENT_AND_UTILITIES`, …), so
  switching to real data needs no category mapping.

**Period selector.** The period is stored in the URL (`?period=quarter`) instead of React
state. Links are shareable, the back button works, and the server does the math, so this
control needs no client JavaScript.

- *Month* = this month to date, and the chart shows the last 6 months
- *Quarter* = this quarter to date, and the chart shows the last 4 quarters
- *Year* = year to date, and the chart shows the last 12 months
- The current, unfinished month or quarter is drawn lighter in the chart and labeled
  "to date" in the tooltip.

**Money math** is summed in integer cents (`sumMoney()`), because `0.1 + 0.2` is not
`0.3` in JavaScript.

---

## 11. Check that it works

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm run build
```

Then run the app:

```bash
npm run dev
```

1. Visit <http://localhost:3000>. You should be redirected to `/sign-in`.
2. Create an account. A password under 12 characters shows an inline error.
3. You land on the dashboard. Switch Month / Quarter / Year and hover the chart bars.
4. Toggle light/dark with the sun/moon button. Collapse the sidebar with the panel icon
   (or press Ctrl/⌘ + B).
5. Narrow the window to phone width. The sidebar becomes a slide-out menu.
6. Sign out from the user menu (bottom of the sidebar), then try `/settings`. You're sent
   to sign-in, and after signing in you return to `/settings`.
7. Try a wrong password 6 times within a minute. The 6th attempt is rate-limited.

All of the above was verified in a headless browser before this guide was written.

---

## 12. Things to know before Phase 3

- **Plaid account.** Sign up at <https://dashboard.plaid.com>. Sandbox is free and uses
  fake banks (username `user_good`, password `pass_good`). You'll need the `client_id` and
  the Sandbox `secret`.
- **Encryption key.** Phase 3 adds a `TOKEN_ENCRYPTION_KEY` (32 random bytes) used to
  encrypt Plaid access tokens with AES-256-GCM before they're stored in `PlaidItem`.
- **Auto loans and Plaid Liabilities.** Plaid Liabilities has historically covered
  credit cards, student loans and mortgages, *not* auto loans. Your car loan will most
  likely show up as a `LOAN` account with a balance, while payment amount, rate and due
  date come from manual entry. That's why the `Loan` model has its own fields and a
  `source` column. We'll confirm current coverage against Plaid's docs in Phase 7.
- **Time zones.** Dates are handled as calendar dates in UTC. Once real data arrives, we
  may add a per-user time zone setting so "this month" matches your local calendar.
