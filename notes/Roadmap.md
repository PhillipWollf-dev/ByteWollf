---
title: Roadmap
tags: [bytewollf, roadmap, status]
status: active
updated: 2026-12-27
---

# Roadmap

Back to [[_index]] · how things work: [[Architecture]] · why: [[Decisions]]

## Done — the 10 build phases

| Phase | What shipped | Guide |
| --- | --- | --- |
| 1–2 | Next.js setup, Postgres + Prisma schema, Better Auth, app shell (sidebar, header, themes, mobile), dashboard with sample data | [phase-1](../docs/phase-1-guide.md) |
| 3 | Plaid Link, public-token exchange, encrypted access tokens, error handling | [phase-3](../docs/phase-3-guide.md) |
| 4 | Account and balance sync, connection health, Reconnect (update mode), hiding accounts | [phase-4](../docs/phase-4-guide.md) |
| 5 | Transactions sync (cursor), flow classification, search, filters, re-categorizing | [phase-5](../docs/phase-5-guide.md) |
| 6 | Recurring bills, subscriptions and income: own detection plus manual items | [phase-6](../docs/phase-6-guide.md) |
| 7 | Loans and debt: Plaid Liabilities, manual debts, payoff planner | [phase-7](../docs/phase-7-guide.md) |
| 8 | Reports: cash flow, spending trends, net worth and balance history | [phase-8](../docs/phase-8-guide.md) |
| 9 | Background sync (Inngest), verified Plaid webhooks, wolf logo | [phase-9](../docs/phase-9-guide.md) |
| 10 | Security review, complete Settings (incl. account deletion), security headers, OAuth return, `npm audit` 0, deployment prep | [phase-10](../docs/phase-10-guide.md) |

Each phase's decisions are in [[Decisions]] (D1–D21).

## Now / next

0. **Personal app + public demo** ([[Decisions#D25 — Personal app: no sign-up, plus a read-only public demo]]).
   - [x] Sign-up off; "Explore with sample data" read-only demo; `npm run create-owner`.
   - [ ] Merge with the owner's D: work (affordability feature: its actions need the demo check).

1. **Test with a real bank (optional, before deploying).**
   - [ ] Request free limited Production access in the Plaid dashboard, and confirm the limits
     and that no card is needed ([[Decisions#D4 — Plaid Sandbox first, then free real-bank access, no paid features]]).
   - [ ] Disconnect all Sandbox banks **while still on Sandbox**.
   - [ ] Set `PLAID_ENV=production` and the Production `PLAID_SECRET` locally, then connect a
     non-OAuth bank. OAuth banks need https, so test those after deploying.
2. **Deploy** (follow [Phase 10 guide §5](../docs/phase-10-guide.md)).
   - [ ] Put the repo on GitHub (private).
   - [ ] Vercel project, then Neon database, then env vars (new secrets; back up
     `TOKEN_ENCRYPTION_KEY`).
   - [ ] Inngest Vercel integration, and check both functions are registered.
   - [ ] Run through the first-run checklist (sign up, connect a Sandbox bank, invoke the
     scheduled sync, check headers). Create the owner with `npm run create-owner` against
     Neon; sign-up is off. Try the demo button.
3. **After deploying**
   - [ ] Register `https://<domain>/oauth-return` in Plaid and set `PLAID_REDIRECT_URI`.
     Test an OAuth bank end to end.
   - [ ] Set `PLAID_WEBHOOK_URL` and confirm real webhooks arrive and verify (Inngest runs
     with `reason: webhook`).
   - [ ] Switch production to real banks: disconnect Sandbox banks, then `PLAID_ENV=production`.

## After the phases

- [x] **Affordability calculator** at `/affordability` ([[Decisions#D27 — Affordability calculator ported from FinApp]])
- [x] Base it on real take-home income, and offer the user's loan payments as other debts
  ([[Decisions#D28 — Affordability uses real take-home income]])
- [ ] Replace its state figures with sourced ones
- [x] CI, a new README and fresh screenshots ([[Decisions#D29 — CI on GitHub Actions; README written for a quick reader]])
- [x] Fixed: similar purchases at a store you visit often were reported as recurring bills
  ([[Decisions#D30 — Similar purchases need more evidence to count as a bill]])
- [x] Fixed: net worth on Accounts left out debts added by hand. `addManualDebts` in
  `calculations.ts` is now shared, so use it wherever net worth is shown

## Later / ideas

None of these are committed. Record a decision before starting one.

- Two-factor authentication and/or passkeys (Better Auth plugins). Mentioned in Phase 1 as
  security roadmap items.
- A per-user time zone setting ([[Decisions#D20 — Dates are UTC calendar dates]]).
- Making Liabilities switchable if a paid Plaid plan bills it per Item
  ([[Decisions#D5 — Plaid products are Transactions and optional Liabilities, never Auth]]).
- CSV import as a second data source. Recurring detection already works on any transactions.
- Refresh the Phase 1 guide's description of the `(app)` layout (now outdated; see
  [[Architecture#Request flow]]).
