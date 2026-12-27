# ByteWollf

[![CI](https://github.com/PhillipWollf-dev/ByteWollf/actions/workflows/ci.yml/badge.svg)](https://github.com/PhillipWollf-dev/ByteWollf/actions/workflows/ci.yml)

A personal finance app that connects to your bank, keeps itself up to date in the background,
and shows where your money goes: spending, recurring bills, debt payoff, net worth, and what
home or car you can afford.

<!-- Live demo: add the link here once the app is deployed. -->

![ByteWollf dashboard with balances, monthly income and spending, and upcoming bills](docs/screenshots/dashboard-dark.png)

**Built with** Next.js 16 · React 19 · TypeScript · PostgreSQL · Prisma 7 · Better Auth · Plaid ·
Inngest · Tailwind CSS 4

| | |
| --- | --- |
| ![Reports page with twelve months of cash flow](docs/screenshots/reports.png) | ![Loans page with a debt payoff planner](docs/screenshots/loans.png) |
| ![Recurring bills found automatically](docs/screenshots/recurring.png) | ![Affordability page based on take-home income](docs/screenshots/affordability.png) |

<sub>Every name and number in the screenshots is sample data.</sub>

## What it does

- **Connects banks** through Plaid, and walks you through reconnecting when a login expires.
- **Stays current** with webhooks and a scheduled sync, even when nobody has the app open.
- **Finds recurring bills and paychecks** in your transactions and predicts the next date.
- **Plans debt payoff**, comparing the avalanche and snowball methods and the effect of paying extra.
- **Reports** cash flow, spending trends and net worth over any period.
- **Estimates the home and car you can afford** from the income that actually reached your account.

## How it works

```mermaid
flowchart LR
  Bank[Plaid] -- signed webhook --> Hook[Webhook route]
  Cron[Every 6 hours] --> Queue[Inngest job queue]
  Hook -- verified --> Queue
  Queue -- one sync at a time per bank --> Sync[Sync job]
  Sync -- fetch changes since cursor --> Bank
  Sync --> DB[(PostgreSQL)]
  Browser -- session cookie --> App[Server Components and Actions]
  App -- queries scoped to the user --> DB
```

## Problems worth a look

**Syncing without losing or repeating transactions.** Plaid sends changes in pages. The sync
collects every page first, then writes the changes and the new cursor in one database
transaction. If anything fails, nothing is saved and the next run starts from the old cursor.
Jobs run one at a time per bank, and a burst of webhooks becomes a single sync.
[`transactions.ts`](src/lib/plaid/transactions.ts) · [`functions.ts`](src/inngest/functions.ts)

**Trusting a public endpoint.** Anyone can send a request to the webhook URL, so nothing runs
until the request is proven to come from Plaid: an ES256 signature, issued in the last five
minutes, with a hash that matches the exact body received.
[`webhook-verify.ts`](src/lib/plaid/webhook-verify.ts)

**Protecting bank access.** Plaid access tokens are encrypted with AES-256-GCM before they are
stored, and never reach the browser. Every page and action checks the session itself, and every
query is limited to that user. Deleting an account revokes bank access at Plaid first, and stops
if that fails. [`crypto.ts`](src/lib/crypto.ts) · [`session.ts`](src/lib/session.ts)

**Counting money once.** Paying a $900 card bill isn't $900 of new spending: the purchases were
already counted. Each transaction is classed as income, expense or transfer, so moving money
between your own accounts doesn't distort the totals.
[`categories.ts`](src/lib/finance/categories.ts)

**Finding recurring bills.** Bank descriptions change from month to month, so payments are
grouped by a cleaned-up merchant name, then matched on timing and amount. It is plain, tested
code that works on any list of transactions, not a paid API.
[`recurring-detection.ts`](src/lib/finance/recurring-detection.ts)

The reasoning and trade-offs behind these choices are in the [decision log](notes/Decisions.md).

## Tests

Financial calculations are pure functions, separate from the database and the UI.

- `npm run test:unit` runs about 150 checks on recurring detection, debt payoff, reports,
  webhook verification and affordability.
- `npm run test:plaid` runs about 115 more against Plaid's Sandbox and a real database, including
  that one user can't read or change another user's data. It needs Sandbox keys, so it's run by hand.
- [CI](.github/workflows/ci.yml) runs lint, type checking, the unit tests, every migration
  on an empty database, and a production build.

## Run it locally

You need Node.js 22 or newer and Docker.

```bash
npm install
cp .env.example .env        # then set BETTER_AUTH_SECRET: openssl rand -base64 32
docker compose up -d        # PostgreSQL
npm run db:deploy           # create the tables
npm run dev                 # http://localhost:3000
```

Open the app and click **Explore with sample data** for a read-only tour. No account or Plaid
keys are needed.

**To use it yourself:** public sign-up is off because this is a personal app, so create your
login from the terminal, then sign in:

```bash
npm run create-owner -- you@example.com "Your Name"
```

**To connect a test bank:** add free Sandbox keys from [dashboard.plaid.com](https://dashboard.plaid.com)
and a `TOKEN_ENCRYPTION_KEY` (also `openssl rand -base64 32`) to `.env`. Then go to
**Accounts → Connect a bank**, pick *First Platypus Bank*, and sign in as
`user_transactions_dynamic` with any password.

**To run the background jobs:** start `npm run inngest:dev` in a second terminal.

<details>
<summary>All scripts</summary>

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Development server, production build, run the build |
| `npm run lint` / `typecheck` | ESLint, TypeScript |
| `npm run test:unit` | All unit tests. One suite: `test:recurring`, `test:payoff`, `test:reports`, `test:webhooks`, `test:affordability` |
| `npm run test:plaid` | End-to-end checks against Plaid Sandbox |
| `npm run create-owner -- <email> "<name>"` | Create your login (public sign-up is off) |
| `npm run db:migrate` | Create and apply a migration after editing `schema.prisma` |
| `npm run db:deploy` / `db:studio` | Apply existing migrations, browse the database |
| `npm run inngest:dev` | Run background jobs locally (dashboard on port 8288) |
| `npm run plaid:set-webhook` | Point connected banks at `PLAID_WEBHOOK_URL` |
| `npm run sandbox:reset-login` / `sandbox:fire-webhook` | Sandbox only: expire a bank login, send a test webhook |
| `npm run vercel-build` | What Vercel runs: migrations, then build |

</details>

## More documentation

- [Architecture](notes/Architecture.md): folders, request flow, data model, security layers
- [Decisions](notes/Decisions.md): what was chosen, why, and what it costs
- [Deployment guide](docs/phase-10-guide.md): Vercel, Neon and Inngest, with the security review
- [Build guides](docs/): step-by-step notes from each phase, starting with [phase 1](docs/phase-1-guide.md)
