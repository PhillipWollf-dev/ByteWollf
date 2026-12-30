---
title: Conventions
tags: [bytewollf, conventions, workflow]
status: active
updated: 2026-12-30
---

# Conventions

How code is written and work is done in ByteWollf. Back to [[_index]] · see also
[[Architecture]] and [[Decisions]].

## Before writing code

- Read [[_index]], then the relevant note.
- **This is Next.js 16** with breaking changes. Read the relevant guide in
  `node_modules/next/dist/docs/` before using a Next.js API.
  For Prisma 7, Better Auth 1.7, Plaid SDK v52 and Inngest 4, check the installed package's
  types and docs rather than memory.

## Security rules (non-negotiable)

These come straight from the spec:

- Plaid secrets and access tokens **never** reach the browser. Modules that touch them import
  `server-only`. Plaid calls live only in `src/lib/plaid/`.
- Access tokens are stored encrypted (`encryptSecret` / `decryptSecret`) and are never logged.
  Logs contain error codes and internal ids only.
- Users can only read and change their own data. See *Data access* below.
- Validate every server-side input with Zod: actions, webhooks, events and env.
- Don't paste secrets into chat. Credentials go through the secure form or `.env`.
- No new third-party script or iframe hosts without updating the CSP in `next.config.ts`.

## Data access

- Library functions take `userId` as their **first argument** and filter every query by it:
  `where: { id, userId }`, or a lookup scoped by `userId` before an update by id.
  - "Not yours" and "doesn't exist" look the same: the function returns `false`, `null` or
    `"not_found"`.
- Use `updateMany` / `deleteMany` with `{ id, userId }` when no lookup is needed.
- Convert `Decimal` → `number` (and drop secrets like the transaction cursor) **at the edge**,
  so pages receive plain serialisable data.
- Business logic lives in `src/lib/finance/` and `src/lib/plaid/`, not in components.

## Server Actions

The pattern in every `src/app/(app)/<feature>/actions.ts`:

```ts
export async function doThingAction(input: unknown): Promise<ActionResult<T>> {
  const user = await requireUser();                 // 1. session, every time
  if (isDemoUser(user)) return DEMO_READ_ONLY;      //    the demo account is read-only (D25)
  const parsed = schema.safeParse(input);           // 2. Zod
  if (!parsed.success) return { ok: false, error: "Readable message" };
  try {
    const result = await libFunction(user.id, parsed.data); // 3. user-scoped lib
    if (!result) return { ok: false, error: "Thing not found." };
    revalidatePath("/feature");                     // 4. re-render affected pages
    return { ok: true, data: … };
  } catch (error) {
    return { ok: false, error: toPlaidFailure(error, "context").userMessage };
  }
}
```

- Every action that changes data needs the demo check, or the shared demo account could be
  edited ([[Decisions#D25 — Personal app: no sign-up, plus a read-only public demo]]).
- Return an `ActionResult` and don't throw: thrown errors are hidden in production.
- Ids are validated as cuids (`z.cuid()`).
- Auth-related forms (profile, password, delete) call Better Auth's endpoints through
  `authClient` so they get its rate limiting and origin checks.

## Components and pages

- Server Components by default. Add `"use client"` only for interactivity, charts or browser
  APIs. Client components receive already-computed props.
- `components/ui/` holds unmodified-style shadcn primitives. Feature components live in
  `components/<feature>/`.
- Every signed-in page folder has a `loading.tsx` that re-exports
  `components/layout/page-loading.tsx`. Runtime data (session, cookies, uncached queries) must
  sit inside `<Suspense>`, as low in the tree as possible. Don't add request-dependent work
  that wraps `{children}` in `(app)/layout.tsx` ([[Decisions#D13 — Session lookup out of the shared layout]]).
- Page titles: an `<h2 className="text-2xl font-semibold tracking-tight">`. The header owns
  the `<h1>`.
- Money goes through `<Money>` / `lib/format.ts`. Dates are ISO `YYYY-MM-DD` strings handled
  by `lib/dates.ts`.
- Recharts tooltips and legends are top-level components passed via `content={<X …/>}`. The
  lint rule `react-hooks/static-components` enforces this. Legends wrap on mobile.

## Error handling

- Plaid errors are mapped by `lib/plaid/errors.ts` (`toPlaidFailure`, `plaidErrorCode`) and
  `item-status.ts`.
- Best-effort side work uses a `…Safely` wrapper (e.g. `syncLiabilitiesSafely`), so a failure
  never breaks the main flow.
- Background code rethrows sanitised errors. Needs-user-action errors become `NonRetriableError`.

## Testing

| Command | What |
| --- | --- |
| `npm run test:unit` | Pure-module tests: recurring, payoff, reports, webhooks, affordability. No database needed. |
| `npm run test:affordability` | Affordability math and input validation only (runs inside `test:unit` too). |
| `npm run test:plaid` | End-to-end against Plaid **Sandbox** + the local database, including cross-user isolation and account deletion. Refuses to run unless `PLAID_ENV=sandbox`. |
| `npm run lint`, `npm run typecheck`, `npm run build` | Must be clean |
| CI (`.github/workflows/ci.yml`) | Lint, typecheck, unit tests, migrations on an empty database and the build, on every push to `main` and every pull request |
| `npm audit` | Should stay at 0 |
| secret scan | Grep `.next/static` for the values of `PLAID_SECRET`, `BETTER_AUTH_SECRET` and `TOKEN_ENCRYPTION_KEY` |

- New pure logic gets a pure module plus a `scripts/test-*.ts` suite wired into `test:unit`.
- New user-owned data gets a "someone-else can't touch it" check in `test-plaid-flow.ts`.
- UI changes are checked in a real browser (Playwright), including phone width and dark mode.
- **Sandbox logins:**
  - `user_transactions_dynamic` has realistic income and recurring patterns; best for
    Reports and Recurring.
  - `user_good` / `pass_good` has full Liabilities details.

## Database changes

- Edit `prisma/schema.prisma`, then `npm run db:migrate` (creates and applies a migration).
  Commit the migration folder.
- In a non-interactive shell, use `npx prisma migrate diff --from-config-datasource
  --to-schema prisma/schema.prisma --script` to write the SQL, then `migrate deploy` and
  `prisma generate`.
- Production applies migrations through `vercel-build`.

## Docs and notes

- Each phase gets a guide in `docs/phase-N-guide.md`, written for the owner as a learner:
  - what changed and why
  - exact file paths
  - a "Files added or changed" table
  - a "Testing it" section
- Update `README.md` when features or scripts change. The folder map is only in [[Architecture]].

### Keeping the notes current

- **Pull first** (`git pull`). The owner edits notes in Obsidian, and those edits are
  auto-committed to `main` as `vault: notes update <timestamp>`.
- Read [[_index]] at the start of every task. This is a standing instruction from the owner
  (2026-12-15): read the index before each task and keep the notes updated.
- **Whenever a decision is made**, add a numbered entry to [[Decisions]]. Supersede old
  entries; don't rewrite them. Then update the note it affects: [[Architecture]] for
  structure, this note for how-we-work, [[Roadmap]] for status.
- When something ships or the status changes, update *Current status* in [[_index]] and
  [[Roadmap]].
- Bump the `updated:` frontmatter date on every note you edit. Keep `tags` and `status`.
  - `status` is `active` (maintained), `draft` or `archived`.
- Link notes with `[[wikilinks]]`. Link repo files with relative Markdown links
  (`../docs/…`).
- Commit note changes together with the code change they describe, and push them, so the
  owner's vault picks them up on its next pull.

## Working with the owner

- Act as a mentor: explain what changed and why, give exact file paths, and avoid unnecessary
  complexity.
- One phase or task at a time. Don't advance until the current one works and is verified.
- The owner is on **Windows** (PowerShell; project at
  `D:\Everything Programming\finance-tracker\finance-tracker`; Postgres in Docker). Give
  PowerShell commands for their machine. The old `C:\dev\finance-tracker\…` copy is retired;
  don't send the owner there.
- Before suggesting a destructive git command on the owner's machine (`reset --hard`,
  force-push, `clean`), have them run `git status -sb` and `git log --oneline` first:
  their folder may hold work that isn't on GitHub.
- Delivery: after finishing work, send a full-project zip ([[Decisions#D21 — Delivery as full-project zips]]),
  unless the work is pushed to GitHub and the owner prefers that.
- Commits: `Phase N: <summary>` for phase work, otherwise an imperative summary.
- **Commits are authored as the owner** (Phillip Wollf). Don't add co-author, session or
  tool attribution lines to commits or pull requests
  ([[Decisions#D23 — Commits carry only the owner's name]]).
  A settings file on the owner's computer turns the lines off; a fresh clone doesn't have it, so
  check commit messages before pushing.
  Standing rule from the owner (2026-12-30), for every repo:
  - Commit messages, branch names, folder names and pull requests describe the change itself.
    They never name or hint at the tools used to write it.
  - Check before each push: `git log origin/main..HEAD --format="%h %an %cn %B"`.
  Commit email: the owner's Gmail, which must also be added to the `PhillipWollf-dev`
  account so commits link to it.

## Cloud-session quirks (for agents)

- Start Postgres with `service postgresql start`. The local database is `finance_tracker`,
  user `finance`.
- Plaid scripts and `npm start` need `NODE_USE_ENV_PROXY=1`. tsx scripts that import server
  modules need `--conditions=react-server`.
- If auth tests hit rate limits, clear them with `DELETE FROM "rateLimit";`.
- Blocked hosts such as `inn.gs`, `telemetry.nextjs.org` and `checkpoint.prisma.io` are
  harmless.
