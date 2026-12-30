---
title: ByteWollf — project index
tags: [bytewollf, index, moc]
status: active
updated: 2026-12-30
---

# ByteWollf — project index

**Start here.** These notes are the source of truth for how ByteWollf is built, why, and
what's next. Read this page at the start of every task, then the note that's relevant.
When a decision is made, record it in [[Decisions]] and update any note it affects.

## What ByteWollf is

A personal finance tracker in the style of Mint / Rocket Money. It's built for personal
use and as a portfolio piece, and is ready for more than one user. Real banks connect
through Plaid. It covers:

- balances
- transactions with search, filters and re-categorizing
- recurring bills, subscriptions and paychecks, detected automatically
- loans and debt with a payoff planner
- reports: cash flow, spending trends and net worth over time
- what home and car you can afford on your real take-home income, by state
- background sync, so data stays fresh without opening the app

Stack: Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind 4 ·
shadcn/ui · PostgreSQL + Prisma 7 · Better Auth · Plaid · Inngest · Recharts · Zod 4.
Deploy target: Vercel + Neon + the Inngest integration.

## Current status (2026-12-27)

- **Personal app (2026-12-26):** sign-up is off. Visitors get a read-only demo with sample
  data ([[Decisions#D25 — Personal app: no sign-up, plus a read-only public demo]]). `test:plaid`:
  117 pass / 0 fail.
- **The D:-only work is merged (2026-12-27):** affordability, CI, the recurring-bill fix and the
  new README are now on `main` next to the demo and login change
  ([[Decisions#D31 — The affordability branch is merged; its decisions are renumbered]]).
- **Last verified (2026-12-27, after the merge):** lint, typecheck, unit tests, migrations on an
  empty database, production build, `test:plaid` (117 pass / 0 fail), no secrets in browser
  files, and a browser pass over every page as the demo user.
- **`npm audit` reports 2 high (2026-12-27):** `mysql2`, which Prisma and Better Auth bring in. We
  use PostgreSQL and never load it. The offered fix is Prisma 8, a breaking upgrade, so don't run
  `npm audit fix --force`; plan that upgrade separately.
- **All 10 build phases are complete.** See [[Roadmap]].
- **Added after Phase 10:** an affordability calculator at `/affordability`, ported from
  FinApp ([[Decisions#D27 — Affordability calculator ported from FinApp]]),
  based on take-home income from the last 12 months
  ([[Decisions#D28 — Affordability uses real take-home income]]).
  Verified 2026-12-16: unit tests, typecheck, lint on `src` and `scripts`, production build,
  and a browser check in light and dark at desktop and phone widths. `test:plaid` was not
  re-run, because no Plaid or database code changed.
- **CI added 2026-12-16** ([[Decisions#D29 — CI on GitHub Actions; README written for a quick reader]]).
  It runs on GitHub on every push to `main`.
- **Verified in Phase 10:** typecheck, lint and all unit-test suites pass;
  `test:plaid` is 116 pass / 0 fail against Sandbox; the production build passes, with no
  secrets in client bundles; `npm audit` reports 0 vulnerabilities.
- **Plaid environment:** Sandbox only. No real bank has been connected yet.
- **Not deployed yet.** The deploy steps are written up in
  [Phase 10 guide §5](../docs/phase-10-guide.md).
- **Next up:** test with the owner's real bank via Plaid's free limited Production access,
  or deploy to Vercel first. See *Next* in [[Roadmap]] and the open questions below.

### Open questions and known gaps

- Plaid's free real-bank tier (name, limits, whether it needs a card) could not be checked
  from the cloud session. Check it in the Plaid dashboard before switching `PLAID_ENV`.
- OAuth banks (Chase, Wells Fargo, BofA, Capital One) need an `https://` redirect URI in
  Production, so they likely can't be tested from `localhost`. The `/oauth-return` flow
  hasn't been tested end to end, because no redirect URI is registered with Plaid yet.
- Real webhook delivery from Plaid has not been seen yet, because it needs a public URL.
  The signature verification and the handler are unit-tested and Sandbox-tested.
- `src/components/coming-soon.tsx` was re-added on 2026-12-14 but no page uses it yet.
  Decide whether it's for a new section, or remove it.
- Repo: GitHub `PhillipWollf-dev/ByteWollf`, branch `main`, a new repo since 2026-12-27
  ([[Decisions#D26 — ByteWollf is a new repo, not a transferred one]]). The owner works on Windows in
  **`D:\Everything Programming\finance-tracker\finance-tracker`** (Postgres in Docker; Obsidian
  with the Obsidian Git plugin). `C:\dev\finance-tracker\finance-tracker` is an old copy, being
  retired.

## Notes

| Note | What's in it |
| --- | --- |
| [[Architecture]] | How the pieces fit: folders, request flow, auth, Plaid, data model, jobs, security layers, deployment |
| [[Decisions]] | Every significant decision and why (an ADR-style log, newest last) |
| [[Conventions]] | How code is written here: actions, data access, testing, docs, workflow |
| [[Roadmap]] | Phases 1–10 (done), what's next, later ideas |

## Other docs in the repo

- [README](../README.md): quick start, scripts, project structure
- Phase guides (written for the owner as a learner, with step-by-step explanations):
  - [Phase 1: foundation, auth, dashboard](../docs/phase-1-guide.md)
  - [Phase 3: Plaid Link, token encryption](../docs/phase-3-guide.md)
  - [Phase 4: balance sync, reconnect, hiding](../docs/phase-4-guide.md)
  - [Phase 5: transactions, categories, search](../docs/phase-5-guide.md)
  - [Phase 6: recurring detection](../docs/phase-6-guide.md)
  - [Phase 7: loans, Liabilities, payoff planner](../docs/phase-7-guide.md)
  - [Phase 8: reports](../docs/phase-8-guide.md)
  - [Phase 9: background sync, webhooks](../docs/phase-9-guide.md)
  - [Phase 10: security review, Settings, deployment](../docs/phase-10-guide.md)
- Local tool settings aren't in the repo ([[Decisions#D32 — Local tool settings stay out of the repo]]).
  How we work is written in [[Conventions]].

> The phase guides are snapshots from when each phase shipped. Where a guide and these notes
> disagree, **the notes win**. For example, the Phase 1 guide says the `(app)` layout verifies
> the session; since Phase 10 the pages do (see [[Architecture#Request flow]]).
