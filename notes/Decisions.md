---
title: Decisions
tags: [bytewollf, decisions, adr]
status: active
updated: 2026-12-30
---

# Decisions

A log of significant decisions, oldest first. Each entry says **what**, **why**, and what we
gave up. Add new entries at the bottom with the next number. Don't rewrite old entries: if
a decision changes, add a new one that supersedes it, and mark the old one
`Superseded by Dnn`. See [[Conventions#Keeping the notes current]].

Back to [[_index]] · related: [[Architecture]] · [[Roadmap]]

---

### D1 — Better Auth instead of Auth.js
*Phase 1 · status: accepted*

- **What:** Better Auth with email + password and database sessions, stored in our own
  Postgres via the Prisma adapter.
- **Why:**
  - The spec allows "Auth.js or suitable managed authentication". Auth.js v5 never left beta,
    and its maintainers (the Better Auth team) recommend Better Auth for new projects.
  - Credentials login is first-class.
  - Sessions can be revoked instantly.
  - Rate limiting is built in.
  - Plugins exist for 2FA and passkeys.
  - Users are real rows, so financial data has foreign keys to them.
- **Trade-off:** a younger library. Its APIs are checked against the installed version.

### D2 — PostgreSQL + Prisma 7, data in our own database
*Phase 1 · accepted*

- **What:** Prisma 7 with the `pg` adapter. The client is generated into `src/generated/prisma`.
  Every financial table has `userId` with cascade delete.
- **Why:** type-safe queries, committed SQL migrations, and a cascade that makes "delete my
  account" complete. Postgres is managed in production (Neon).

### D3 — Encrypt Plaid access tokens at rest
*Phase 3 · accepted*

- **What:** AES-256-GCM (`lib/crypto.ts`) with `TOKEN_ENCRYPTION_KEY` (32 bytes, base64).
  Tampered ciphertext is rejected.
- **Why:** this is a spec requirement. A database leak alone doesn't expose bank access.
- **Trade-off:** losing or rotating the key means every bank must be reconnected. Back it up.

### D4 — Plaid Sandbox first, then free real-bank access, no paid features
*Phase 3 (reaffirmed in Phases 4, 6, 9) · accepted*

- **What:**
  - Develop on Sandbox. Use Plaid's free limited Production access for the owner's real banks.
  - Avoid paid add-ons: balances come from `/accounts/get` (cached, free), not
    `/accounts/balance/get` (billed per call), and recurring detection is our own (see D8).
- **Why:** the owner said: "I do not want to pay for a commercial plan during initial
  development." Only `.env` changes between environments.
- **Open:** the free tier's current name, limits and card requirement haven't been verified.
  Check the Plaid dashboard (see [[_index#Open questions and known gaps]]).

### D5 — Plaid products are Transactions and optional Liabilities, never Auth
*Phase 3 / 7 · accepted*

- **What:** `products: ["transactions"]` and `optional_products: ["liabilities"]`.
  `days_requested: 730`.
- **Why:** the app never moves money, so it shouldn't hold account or routing numbers.
  Liabilities is optional, so banks without it still connect.
- **Possible follow-up:** if a paid plan bills Liabilities per Item, make it switchable.

### D6 — Cursor-based `/transactions/sync`; user edits survive syncs
*Phase 5 · accepted*

- **What:** the cursor is stored per Item. `modified` rows keep `userCategory`. `removed`
  rows are deleted.
- **Why:** incremental, idempotent, and the cheapest way to call Plaid.

### D7 — Transaction flow classification
*Phase 5 · accepted*

- **What:** every transaction is `INCOME`, `EXPENSE` or `TRANSFER`:
  - activity on loan accounts, transfers and credit-card payments are `TRANSFER`
  - positive expenses are refunds
- **Also:** `correctedCategory()` treats payroll / direct-deposit inflows as income. (Sandbox
  labelled paychecks as restaurant spending.)
- **Why:** otherwise paying a credit card double-counts spending, so the numbers wouldn't be
  honest.

### D8 — Own recurring detection instead of Plaid's recurring endpoint
*Phase 6 · accepted*

- **What:** `recurring-detection.ts`, pure and unit-tested, runs over two years of counted
  transactions.
  - The stable `detectionKey` is account + direction + merchant.
  - The user's edits and dismissals survive re-scans.
  - Manual items are supported.
- **Why:**
  - `/transactions/recurring/get` is a paid add-on.
  - Our own version is free on every plan, explainable, testable, and works on any future
    data source (e.g. CSV).

### D9 — One `Loan` row per debt account; manual debts alongside
*Phase 7 · accepted*

- **What:** `syncLiabilities` creates a row for every credit or loan account, even with no
  details.
  - `source` is `PLAID` or `MANUAL`.
  - `userModified` protects the user's edits to bank debts.
  - Plaid debts are deleted on disconnect.
- **Why:** Sandbox and real banks often omit details (auto loans, HELOCs), but the debt must
  still appear and be editable.
- **Also:** `liabilityDetails()` normalises Plaid's five shapes. Cards use the purchase APR.

### D10 — Reports are computed on the server; the browser gets plain numbers
*Phase 8 · accepted*

- **What:** `getReportData` runs Prisma queries plus the pure `reports.ts`. Charts are client
  components only for drawing and hover.
- **Why:** no raw transactions are sent to the browser, the math is unit-testable, and
  switching category or account in the UI is instant.
- **Details:**
  - Period comparison is like-for-like when the range ends today.
  - Balance history is rebuilt backwards from snapshots plus posted transactions.

### D11 — Inngest for background jobs
*Phase 9 · accepted*

- **What:** a 6-hourly cron fans out one event per healthy Item. Webhooks enqueue the same
  event.
  - Concurrency is 1 per Item, with a 15-second debounce and 4 retries.
  - Errors that need the user are non-retriable.
- **Why:** this works on Vercel's serverless functions with no worker to run, gives run
  history, retries and per-Item locking, and has a free tier.
- **Trade-off:** another service and set of keys. Local development needs the Dev Server.

### D12 — Verify every Plaid webhook
*Phase 9 · accepted*

- **What:**
  - An ES256-only JWT with Plaid's key (fetched by `kid`, cached 1 hour) and a 5-minute
    maximum age.
  - The body's SHA-256 is compared in constant time, with a 64 KB body limit.
  - A bad signature gets 401. A failure to enqueue gets 503, so Plaid retries.
- **Why:** the webhook endpoint is public. Unverified webhooks could trigger syncs or change
  statuses.

### D13 — Session lookup out of the shared layout
*Phase 10 · accepted*

- **What:**
  - `(app)/layout.tsx` renders the shell from the sidebar cookie only.
  - `requireUser()` for the user menu runs inside its own `<Suspense>` (`<SidebarUser>`).
  - Every page folder has its own `loading.tsx`, and every page calls `requireUser()`.
- **Why:** Next.js 16 Instant Navigation validation flagged every route. Client navigations
  only re-render below the shared layout, so a lookup wrapping `{children}` blocked them.
  `instant = false` on the layout did *not* clear the warning.
- **Security:** unchanged. It was tested with forged and missing cookies.

### D14 — CSP with `'unsafe-inline'` scripts, no nonces
*Phase 10 · accepted*

- **What:** a static CSP in `next.config.ts`:
  - only self and `cdn.plaid.com` for scripts and frames
  - Plaid hosts for connect
  - `frame-ancestors 'none'`
  - `'unsafe-eval'` in development only
  - `upgrade-insecure-requests` in production only
- **Why:** nonces would force every page to render per request and lose the static shells.
  This is what the Next.js docs recommend for apps without nonces. Plaid Link was verified
  with 0 violations.
- **Trade-off:** inline-script injection isn't blocked by the CSP. React's escaping is the
  main defence there.

### D15 — Account deletion revokes Plaid first, and aborts on failure
*Phase 10 · accepted*

- **What:** Better Auth `deleteUser` requires the password, and the UI also requires typing
  `DELETE`. Then `beforeDelete` runs `disconnectAllItems()`. If Plaid fails, it throws a 503
  and nothing is deleted.
- **Why:** deleting only our rows would leave live access tokens at Plaid.

### D16 — Dependency hygiene: no vulnerable dev tooling installed
*Phase 10 · accepted*

- **What:**
  - `inngest-cli` runs via `npx inngest-cli@1.53.0`; it was removed from devDependencies
    because its installer pulled in old `tar` and `adm-zip`.
  - `overrides`: `effect@3.22.6`, `glob@15.0.3`, and `inngest → zod: $zod`. Inngest supports
    zod 4 and imports `zod/v3`.
  - `allowScripts` allows only Prisma and esbuild, and blocks `protobufjs`.
- **Why:** the goal was `npm audit` = 0, and it is. Background sync was re-tested after the
  zod override.

### D17 — Optional OAuth redirect (`PLAID_REDIRECT_URI` + `/oauth-return`)
*Phase 10 · accepted*

- **What:** link tokens include `redirect_uri` when the variable is set. The link token is
  saved in `sessionStorage` (for 30 minutes), and `/oauth-return` resumes Link with
  `receivedRedirectUri`.
- **Why:** big US banks sign in on their own site, and mobile browsers leave the page.
- **Caveat:**
  - Plaid rejects a URI that isn't registered in the dashboard (`INVALID_FIELD`), so the
    variable is empty by default.
  - Production requires https.

### D18 — Deploy target: Vercel + Neon + Inngest integration
*Phase 10 · accepted*

- **What:**
  - `vercel-build` runs `prisma migrate deploy`.
  - Migrations use `DATABASE_URL_UNPOOLED`.
  - `env.ts` refuses to start production with a missing https auth URL, encryption key or
    Inngest keys.
- **Why:** free tiers fit personal use, preview and production builds come built in, and a
  half-configured deploy fails loudly.
- **Note:** sign-in works only on the `BETTER_AUTH_URL` origin, so preview URLs need their own.

### D19 — Users without banks see sample data
*Phase 1–2 · accepted*

- **What:** the dashboard and other pages fall back to generated sample data in the same shape.
- **Why:** a useful first impression and portfolio demo. The components don't care where the
  data comes from.

### D20 — Dates are UTC calendar dates
*Phase 1 · accepted (revisit later)*

- **What:** dates are stored and compared as `YYYY-MM-DD` in UTC (`lib/dates.ts`).
- **Revisit:** add a per-user time zone if "this month" ever looks wrong locally. See [[Roadmap]].

### D21 — Delivery as full-project zips
*Process · accepted*

- **What:** after each phase, a zip of the whole project with git history, excluding
  `node_modules`, `.next`, `src/generated`, `.env` and `*.tsbuildinfo`. The owner replaces the
  whole folder each time.
- **Why:** the owner's request ("I need everything since I will delete the old and replace
  it").

### D22 — `notes/` is the source of truth (Obsidian vault)
*2026-12-14 · accepted*

- **What:** the repo root is an Obsidian vault; the notes live in `notes/`. `AGENTS.md`
  tells agents to read [[_index]] first and to update the relevant note whenever a decision is
  made.
- **Why:** the phase guides are snapshots and get outdated (e.g. the Phase 1 layout
  description). The notes hold the current truth.
- **Detail:** the whole `.obsidian/` folder is git-ignored (the owner's choice), so each
  person's Obsidian settings stay local. In Obsidian, add `node_modules`, `.next` and
  `src/generated` under Settings → Files and links → Excluded files, to keep them out of
  search and the graph.
- **How it's enforced:** a local settings file imports `AGENTS.md` (added by the owner on
  2026-12-15), so coding agents load the "read the notes first" rule automatically. On
  2026-12-15 the owner reaffirmed it as a standing instruction: "read notes/_index.md before
  each task and keep the notes updated."

### D23 — Commits carry only the owner's name
*2026-12-22 · accepted*

- **What:** every commit is authored and committed as the owner. Commit messages and PRs carry
  no co-author, session or tool attribution lines.
- **Why:** the owner's request. Two earlier notes commits carried another author name. Their
  history was rewritten on 2026-12-22 and force-pushed to `main`.
  Later wording fixes (2026-12-30) changed the ids again, so these notes don't list any.
- **Trade-off:** rewriting `main` changed the ids of those commits and of the owner's
  `vault: notes update` commit after them, so existing clones had to be reset to `origin/main`.

### D24 — Repo lives on the PhillipWollf-dev account
*2026-12-26 · accepted*

- **What:** `ByteWollf` moves from `Phillip-Wollf` to the owner's new professional account
  `PhillipWollf-dev`, via GitHub's *Transfer ownership* (history, stars and issues move with it;
  the old URL redirects).
- **Why:** one profile for the portfolio.
- **Consequences:** local clones point `origin` at `https://github.com/PhillipWollf-dev/ByteWollf.git`.
  The D23 rule still holds, enforced by local settings. Vercel must connect to the
  new account when deploying.

### D25 — Personal app: no sign-up, plus a read-only public demo
*2026-12-26 · accepted*

- **What:**
  - Public sign-up is off: `emailAndPassword.disableSignUp: true`, and `/sign-up` redirects
    to `/sign-in`. The owner's account is created with `npm run create-owner`
    (`scripts/create-owner.ts`).
  - The sign-in page has **Explore with sample data**. It signs the visitor into one shared
    account, `demo@example.com` (`src/lib/demo-user.ts`), which has no banks, so every page
    shows sample data.
  - The demo account is **read-only on the server**. Every Server Action returns
    `DEMO_READ_ONLY`, and a Better Auth `hooks.before` blocks its account endpoints (update
    user, change email or password, delete, revoke sessions) with 403. Accounts and Settings
    hide what it can't use.
  - The demo password is an HMAC of `BETTER_AUTH_SECRET`. It never leaves the server, needs
    no new env var, and is reset automatically if the secret changes.
- **Why:** ByteWollf is for the owner only, but as a portfolio piece visitors (recruiters)
  should be able to look around without an account and without seeing real data.
- **Trade-off:** everyone shares one demo session pool, and the demo can't show write
  features working; edits show the read-only message instead. Accounts created before this
  change can still sign in; delete old test accounts from the database if needed.

### D26 — ByteWollf is a new repo, not a transferred one
*2026-12-27 · accepted · supersedes the "how" of [[#D24 — Repo lives on the PhillipWollf-dev account]]*

- **What:** the owner created an empty public repo, `PhillipWollf-dev/ByteWollf`, and the full
  history was pushed to it. D24 planned to use GitHub's *Transfer ownership* instead.
- **Why:** the old address (`Phillip-Wollf/AI1_Banking`) stopped opening from the cloud session,
  and a push keeps the whole commit history anyway.
- **Trade-off:** stars, issues and the old URL's redirect don't carry over. A merge commit joins
  our history to the "Initial commit" that GitHub made, so no force-push was needed.
- **Consequences:** every clone must point `origin` at
  `https://github.com/PhillipWollf-dev/ByteWollf.git`. The repo is public, so never commit `.env`.

### D27 — Affordability calculator ported from FinApp
*2026-12-16 · accepted · inputs and income superseded by [[#D28 — Affordability uses real take-home income]]*

- **What:** `/affordability` estimates the home and car a user can afford.
  - `lib/finance/affordability.ts` (pure) holds the rules: housing up to 28% of gross income,
    housing plus other debts up to 36%, and all car costs up to 10%.
  - `lib/finance/home-market-data.ts` holds each state's typical home price, property tax and
    car insurance as a typed constant.
  - It runs in the browser, like the payoff planner. Nothing is saved, so there is no Server
    Action, table or migration.
- **Why:** it answers "what can I afford?" next to the user's real finances, and replaces a
  separate app.
- **Same numbers as the original:** the tests compare against values captured by running
  FinApp's own code. Deliberate differences:
  - The home price is solved with a formula instead of a 60-step loop. The loop returned `NaN`
    when other debts used the whole budget; ours returns 0.
  - Paying cash for a car shows no price limit. The original showed $0.
  - Verdicts (fits / stretch / over) count other debts, not only the share of income.
  - A shortfall shows as negative. The original showed $0.
- **Trade-offs:**
  - The state figures and average car prices came from FinApp without a source. Check
    them before relying on them. Changing them is a code change.
  - Mortgage insurance is not calculated; the page says so below 20% down.
  - The maximum home price ignores a new car loan; the page tells the user to add it to their
    other debts.
  - Salary and debts are typed in. Pre-filling them is in [[Roadmap]].

### D28 — Affordability uses real take-home income
*2026-12-16 · accepted · supersedes the typed salary, percent down payments and rate/term inputs of D27*

- **What:** the page works from the user's average monthly take-home income over the last
  12 months. The owner asked for exactly five inputs: state, home down payment ($), car down
  payment ($), miles driven per year, and other monthly debts.
- **Income:** the same INCOME transactions the dashboard and reports count (no transfers,
  refunds or hidden accounts). It is money received, not income minus spending.
  - History shorter than 12 months is averaged over the time it covers, not divided by 12.
    Under 30 days there is no estimate.
  - The page lists the main sources, so a wrongly categorized deposit is easy to spot.
  - Without a bank, it uses the same sample data as the dashboard.
- **Where:** `income.ts` (pure) averages it; `affordability-data.ts` loads it on the server.
  Only totals and source names reach the browser; the calculator still saves nothing.
- **The 28% / 36% / 10% rules now apply to take-home pay.** Lenders use pay before tax, so our
  numbers are more cautious than a lender's. The page says so.
- **Fixed assumptions:** 30-year mortgage at 6.8%, 48-month car loan at 7.5%. They are constants
  in `affordability.ts`, shown on the page, and need updating by hand when rates move.
- **Cars:** if insurance, gas and registration alone pass the 10% budget, the maximum is $0 even
  with a down payment, and the page shows why. This replaces D27's "paying cash" case.
- **Other debts stay typed in.** When Loans & Debt has payments, the page offers the total as a
  one-click fill. It isn't automatic, because that total can include a debt the user is about
  to pay off.

### D29 — CI on GitHub Actions; README written for a quick reader
*2026-12-16 · accepted*

- **CI** (`.github/workflows/ci.yml`) runs on pushes to `main` and on pull requests: lint,
  typecheck, unit tests, all migrations on an empty Postgres 16, a check that the migrations
  match `schema.prisma`, and a production build.
  - It uses throwaway values and no repository secrets. `test:plaid` needs Sandbox keys, so it
    stays a manual step.
- **`typecheck` is now `next typegen && tsc --noEmit`.** The page types are generated, so plain
  `tsc` failed on a fresh clone.
- **README:** what the app does, screenshots and the main engineering problems come first; setup
  is short. The folder map lives only in [[Architecture]], so it can't drift in two places.
- **Screenshots use sample data only**, taken from a separate copy of the app with its own
  database. Never take them from an account with a real bank connected.

### D30 — Similar purchases need more evidence to count as a bill
*2026-12-16 · accepted · refines [[#D8 — Own recurring detection instead of Plaid's recurring endpoint]]*

- **Problem:** when a merchant has no single pattern, the detector tries each group of similar
  amounts (±15%) on its own, to separate two subscriptions from one company. At a store visited
  often, some purchases match by chance. Over a year of sample dates, 232 of 365 days showed at
  least one false monthly, quarterly or yearly bill.
- **Rule:** such a group now counts only if the merchant as a whole charges on a schedule (a
  seasonal electric bill), or if its prices repeat to the cent (subscriptions, including after a
  price rise). See `isSeparateBill` in `recurring-detection.ts`.
- **Result:** 0 of 365 days with a false bill, and no real bill lost.
- **Trade-off:** a varying bill from a store you also shop at often is no longer found. The user
  can add it by hand.

### D31 — The affordability branch is merged; its decisions are renumbered
*2026-12-27 · accepted*

- **What:** the work that existed only in the owner's D: folder (D27 to D30) was moved onto the
  cleaned-up history, pushed as the branch `affordability`, and merged into `main`.
- **Numbering:** both sides had used D23 to D26. The numbers already on GitHub stayed, and the
  branch's became D27 to D30, so those four are dated before D23. The commit message "Rewrite the
  README and refresh the screenshots" still says "D24 to D26"; it means D28 to D30.
- **Demo account:** the affordability page saves nothing and has no Server Action, so it needs no
  `DEMO_READ_ONLY` check. Add one if it ever saves the inputs.
- **Accounts page:** keeps both changes: the demo can't connect banks (D25), and debts added by
  hand count in net worth.

### D32 — Local tool settings stay out of the repo
*2026-12-30 · accepted · changes how D22 and D23 are enforced*

- **What:** editor and tool settings are git-ignored: every dot-folder at the top level except
  `.github`, and every top-level Markdown file except the README.
- **Why:** the owner's request. The app doesn't use them, and people who clone it don't need them.
- **Trade-off:** a fresh clone doesn't load the working rules automatically. They are written in
  [[Conventions]], and [[_index]] is still the place to start.
