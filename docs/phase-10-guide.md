# Phase 10 guide: security review & deployment

The last phase gets ByteWollf ready for the internet:

- **The three issues you reported are fixed**: the Next.js "Instant" insight, the stale
  `wallet-minimal` module error, and the npm audit warnings (now **0 vulnerabilities**).
- **Settings is complete** (spec section G): edit your name, change your password, see and
  disconnect banks, sign out other devices, and **delete your account and all its data**.
  Deleting revokes every bank's access at Plaid first.
- **Security hardening**: browser security headers (Content-Security-Policy, HSTS, …), stricter
  production checks for environment variables, and rate limits on password checks.
- **Ready for real banks**: optional OAuth support (`PLAID_REDIRECT_URI` + `/oauth-return`)
  for banks like Chase and Wells Fargo, which sign you in on their own website.
- **Deployment**: a `vercel-build` script that applies database migrations, and the
  step-by-step guide below (Vercel + Neon Postgres + Inngest + Plaid).

## 1. The issues you reported

### 1a. "Next.js encountered uncached data during prerendering or a navigation"

**What it meant.** This app uses Next.js *Cache Components*. When you click between pages,
Next.js only re-renders the part **below the shared layout** (`src/app/(app)/layout.tsx`).
Our layout used to wrap every page in a component that first looked up your session in the
database. In dev mode, Next.js checks every navigation ("Instant Navigation validation")
and flagged that each page had to wait for that lookup before it could show anything.

It was a *performance* warning, not a bug. Nothing was broken or insecure.

**The fix** (two parts):

1. The layout no longer wraps pages in the session lookup. It renders the sidebar and header
   straight away, and the lookup moved into a small `<SidebarUser>` component inside its own
   `<Suspense>`. Only the user menu at the bottom of the sidebar waits for it.
2. Every page folder now has its own `loading.tsx` (they all re-use
   `src/components/layout/page-loading.tsx`). A `loading.tsx` above the shared layout doesn't
   help on client navigations, because that part doesn't re-render. One inside each page
   folder does, so the skeleton appears the instant you click.

**Security is unchanged.** `src/proxy.ts` still bounces visitors without a session cookie,
`<SidebarUser>` still redirects if the session is invalid, and every page and server action
still calls `requireUser()` itself before touching data. I tested that a forged session
cookie and a missing cookie both still end up on `/sign-in`.

### 1b. "Module … wallet-minimal.mjs … module factory is not available"

**Not a code problem.** The old logo used lucide's `WalletMinimal` icon. The new wolf logo
replaced it, but your browser and the dev server's cache still held a chunk that referred to
the old icon. To fix it, stop `npm run dev` (Ctrl+C), then in PowerShell:

```powershell
Remove-Item -Recurse -Force .next
npm run dev
```

Then hard-reload the page with **Ctrl+F5**. Since you replace the whole folder each phase,
this is also the right habit after each new zip: delete `.next` if it came along, then start.

### 1c. npm audit: "13 vulnerabilities (6 moderate, 7 high)"

All 13 were in **development tools or their installers**, not in code that runs in the app:

| Source | What I did |
| --- | --- |
| `inngest-cli` (dev dependency): its installer used old `tar` and `adm-zip` | Removed it from `package.json`. `npm run inngest:dev` now runs a pinned version through `npx` (`inngest-cli@1.53.0`), so nothing vulnerable is installed in the project. |
| `glob` and `effect` (pulled in by tooling) | Pinned to fixed versions with `overrides` in `package.json`. |
| `zod` 3 bundled inside `inngest` | Inngest supports zod 4, so an override makes it share our zod 4.6.7. I re-tested background sync end to end afterwards. |

Result: `npm audit` → **found 0 vulnerabilities**.

**The `protobufjs` install-scripts warning.** npm 11 asks before letting a package run code
at install time. `protobufjs` (used by Inngest's tracing library) wants to run a script that
only prints a notice. It isn't needed, so `package.json` → `allowScripts` now lists it as
`false`, along with explicit `true` entries for the three packages that do need theirs
(Prisma and esbuild). The warning is gone.

## 2. Settings

`/settings` now has four cards:

| Card | What it does | How it's protected |
| --- | --- | --- |
| **Profile** | Change your display name. | Better Auth's `/update-user` only ever edits the signed-in user. A `databaseHooks` rule in `src/lib/auth.ts` trims the name and enforces 1–100 characters on the server (sign-up too). |
| **Connected institutions** | Every bank, its status and account count, with **Disconnect**. | Same `disconnectItemAction` as the Accounts page: session check, then a query scoped to your user id. |
| **Security** | Change password; sign out other devices. | Needs your current password. Changing it signs out every other device. Limited to 5 attempts per minute. |
| **Delete account** | Permanently deletes everything. | Type `DELETE` **and** enter your password. Limited to 5 attempts per minute. |

### How account deletion works

```
Delete everything ─▶ POST /api/auth/delete-user  (Better Auth)
                       1. rate limit + origin check (CSRF)
                       2. verify your password
                       3. beforeDelete hook  ─▶ disconnectAllItems(userId)
                            for each bank: Plaid /item/remove  (revokes the access token)
                            if Plaid can't be reached: STOP, nothing is deleted
                       4. DELETE user  ─▶ database cascades remove accounts, transactions,
                                          bills, debts, snapshots, sessions
                       5. clear the session cookie
           browser ─▶ /sign-in?deleted=1  ("Your account and all of its data have been deleted.")
```

Step 3 is the important one for privacy. Deleting only our database rows would leave valid
access tokens at Plaid. We revoke them first, and if that fails, we abort so you can retry.

`npm run test:plaid` checks this against Sandbox (section 12): a wrong password is refused,
the right one deletes the user and every related row, and Plaid confirms the old access token
no longer works.

## 3. Security review

I went through the app against your spec's security requirements. Where each one lives:

| Requirement | Where it's handled |
| --- | --- |
| Plaid secret and access tokens never reach the browser | Plaid calls happen only in `src/lib/plaid/*` (marked `server-only`). Access tokens are encrypted with AES-256-GCM (`src/lib/crypto.ts`) before they're stored. I re-scanned the production build: no secret appears in `.next/static`. |
| Users can only see and change their own data | Every server action calls `requireUser()`, then passes `user.id` to a lib function. I checked every Prisma query in `src/lib` and `src/app`: each is filtered by `userId` or follows a lookup that was. `npm run test:plaid` tries changing data as "someone-else" for every kind of record. |
| Validate all server-side requests | Every action validates input with Zod. Ids must be cuids; amounts, dates and text have bounds. |
| CSRF | Server actions: Next.js rejects requests whose `Origin` doesn't match the host. Better Auth endpoints: Better Auth checks the origin too. Cookies are `HttpOnly` and `SameSite=Lax`, and `Secure` in production. |
| Brute force | Database-backed rate limits (they hold across Vercel instances): sign-in, sign-up, change-password and delete-user each allow 5 per minute (sign-up: 5 per 10 minutes). |
| Webhooks can't be forged | ES256 JWT signature check, key from Plaid, a 5-minute age limit, and a body hash compared in constant time (Phase 9). Unsigned requests get 401. |
| Background jobs can't be triggered by strangers | In production, Inngest signs every call to `/api/inngest` with `INNGEST_SIGNING_KEY`, and the SDK rejects unsigned ones. |
| Expired connections, revoked permissions, unsupported institutions, API failures | `src/lib/plaid/errors.ts` and `item-status.ts` map Plaid errors to statuses and friendly messages. Webhooks update statuses (Phase 9). |
| No secrets or tokens in logs | Logs include only error codes and internal ids. A grep found no `console.*` call that prints a token or secret. |
| XSS | React escapes everything rendered. The only `dangerouslySetInnerHTML` is shadcn's chart style tag, built from our own static config. The CSP (below) limits what an injected script could do. |
| Misconfigured production | `src/lib/env.ts` refuses to start in production without an `https://` `BETTER_AUTH_URL`, with Plaid keys but no `TOKEN_ENCRYPTION_KEY`, or without Inngest keys. |
| Dependencies | `npm audit`: 0 vulnerabilities. Install scripts are allow-listed. |

### Security headers (`next.config.ts`)

Every response now carries:

| Header | Why |
| --- | --- |
| `Content-Security-Policy` | The browser loads scripts only from our site and Plaid's CDN, frames only from Plaid, and sends data only to our site and Plaid. If an attacker ever got a script onto a page, it couldn't send your data to their server. |
| `Strict-Transport-Security` | Browsers always use HTTPS for the site, for two years (production only). |
| `X-Frame-Options: DENY` + `frame-ancestors 'none'` | No other site can embed ByteWollf in a frame (clickjacking). |
| `X-Content-Type-Options: nosniff` | Browsers don't guess file types. |
| `Referrer-Policy` | Other sites only see `bytewollf…`, never full URLs. |
| `Permissions-Policy` | Camera, microphone, location, payment and USB are switched off. |

The CSP allows `'unsafe-inline'` scripts because Next.js's bootstrap scripts are inline. The
alternative, per-request nonces, would make every page render on each request and lose the
static shells. This is the trade-off the Next.js docs recommend for apps without nonces. I
tested that Plaid Link opens with **zero** CSP violations.

## 4. Real banks that use OAuth (`PLAID_REDIRECT_URI`)

Many big US banks (Chase, Wells Fargo, Capital One, Bank of America…) don't let you type your
password into Plaid. Instead, Plaid sends you to **the bank's own website**, and the bank
sends you back. On a desktop this happens in a pop-up. On phones it usually leaves our page
entirely, so Plaid needs to know where to send you back. That's what `PLAID_REDIRECT_URI` and the
new `/oauth-return` page are for:

1. When you click **Connect a bank** or **Reconnect**, the link token is also saved in this
   tab's `sessionStorage` (`src/components/accounts/plaid-link-flow.ts`).
2. The bank sends you back to `/oauth-return?oauth_state_id=…`.
3. That page reads the saved token, reopens Plaid Link with `receivedRedirectUri`, and
   finishes exactly like the normal flow: exchange the token, import transactions.

A link token on its own is harmless: it expires after a few hours and can only be used
together with our server. It is not the access token.

**Setup.** This is optional in Sandbox and recommended for real banks:

1. Plaid dashboard → **Developers → API → Allowed redirect URIs** → add
   `http://localhost:3000/oauth-return` (development) and/or
   `https://<your-domain>/oauth-return` (production).
2. Set `PLAID_REDIRECT_URI` to that exact URL.

If the variable is set but the URI isn't on Plaid's list, *Connect a bank* fails with Plaid's
`INVALID_FIELD` error. Leave it empty until you've registered the URI.

## 5. Deploying (Vercel + Neon + Inngest)

Everything below is free for personal use: Vercel Hobby, Neon's free plan and Inngest's free
tier. Your code needs to be on GitHub. If it isn't yet, create a **private** repository and
push this folder. `.env` is git-ignored, so your secrets stay local.

### Step 1 — Import the project into Vercel

1. Go to **vercel.com → Add New… → Project** and import your GitHub repository.
2. Vercel detects Next.js. **Don't deploy yet**: click into **Environment Variables** first,
   or let the first deploy fail and redeploy after step 3. Either is fine.

`package.json` has a `vercel-build` script, which Vercel runs instead of `build`:

```
prisma generate && prisma migrate deploy && next build
```

So every deploy applies any new database migrations before building.

### Step 2 — Create the database (Neon)

1. In your Vercel project: **Storage → Create Database → Neon (Postgres)**. Pick a region
   close to your Vercel functions (e.g. Washington, D.C. / `us-east-1`).
2. Connect it to the project for **all environments**. Vercel then adds `DATABASE_URL`
   (pooled) and `DATABASE_URL_UNPOOLED` (direct).
   `prisma.config.ts` uses the unpooled URL for migrations, and the app uses the pooled one.

### Step 3 — Environment variables

Project → **Settings → Environment Variables**. Use **new** secrets for production, never
your local ones:

| Name | Value |
| --- | --- |
| `BETTER_AUTH_SECRET` | A new random value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `BETTER_AUTH_URL` | `https://<your-project>.vercel.app` (or your custom domain). Must be https. |
| `TOKEN_ENCRYPTION_KEY` | A new random value from the same command. **Back it up somewhere safe**: if it's lost, every connected bank has to be reconnected. |
| `PLAID_CLIENT_ID` | Your client id |
| `PLAID_SECRET` | Your **Sandbox** secret for now (see step 6 for real banks) |
| `PLAID_ENV` | `sandbox` |
| `PLAID_WEBHOOK_URL` | `https://<your-domain>/api/plaid/webhook` |
| `PLAID_REDIRECT_URI` | Optional, see section 4: `https://<your-domain>/oauth-return` |

Do **not** set `INNGEST_DEV` in Vercel. The app refuses to start in production without
Inngest keys, which is deliberate, because otherwise background sync would silently do nothing.

> **Sign-in only works on the URL in `BETTER_AUTH_URL`.** Better Auth rejects requests from
> other origins (CSRF protection), so Vercel's per-commit preview URLs can't sign in unless
> you give the Preview environment its own `BETTER_AUTH_URL`. Use the production URL.

### Step 4 — Background jobs (Inngest)

1. Vercel → **Integrations** (Marketplace) → **Inngest** → add it to this project. It
   creates `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` for you.
2. Deploy (or redeploy). The integration tells Inngest about the new deployment, and Inngest
   calls `https://<your-domain>/api/inngest` to discover the two functions.
3. Check **app.inngest.com → Apps**: ByteWollf should list *Scheduled bank sync* and *Sync a
   bank connection*. If not, click **Sync new app** and enter
   `https://<your-domain>/api/inngest`.

### Step 5 — First-run checklist

1. Open the site, **create your account**, and sign in.
2. **Accounts → Connect a bank** with Sandbox (`user_transactions_dynamic` / any password).
3. In the Inngest dashboard, open *Scheduled bank sync* → **Invoke** to run it once by hand.
   The run should succeed and fan out one *Sync a bank connection* run per bank.
4. Check the headers in your browser's DevTools (Network → the page → Response Headers):
   you should see `content-security-policy` and `strict-transport-security`.
5. **Settings → Delete account** on a throwaway account, to see the whole flow work in
   production.

### Step 6 — Real banks (Plaid Trial / Production)

Sandbox banks are fake. To connect your real accounts without a paid plan:

1. In the Plaid dashboard, complete your **company/app profile** and request Production
   access. Plaid offers limited free production access for building and testing (shown as a
   *Trial* or similar). The dashboard shows what your account qualifies for and its limits
   (for example, the number of connected banks). Choose only **Transactions** and
   **Liabilities**: ByteWollf never moves money, so it doesn't need Auth.
2. Add `https://<your-domain>/oauth-return` to **Allowed redirect URIs** and set
   `PLAID_REDIRECT_URI` (section 4). Some banks (notably Chase) also require Plaid's OAuth
   registration for your app, which the dashboard walks you through and which can take a few days.
3. **Disconnect all Sandbox banks first.** Sandbox tokens don't work against Production.
4. In Vercel, set `PLAID_ENV=production` and `PLAID_SECRET` to your **production** secret, then
   redeploy.

## 6. Files added or changed

| File | What changed |
| --- | --- |
| `src/app/(app)/layout.tsx` | The session lookup moved into `<SidebarUser>`, so pages aren't wrapped in it. |
| `src/app/(app)/*/loading.tsx`, `src/components/layout/page-loading.tsx` | **New.** A loading skeleton in every page folder. |
| `src/components/layout/app-sidebar.tsx`, `skeletons.tsx` | The sidebar takes the user menu as a slot. New `UserMenuSkeleton`. |
| `src/app/(app)/settings/page.tsx` | Profile, connected institutions, security and delete-account cards. |
| `src/components/settings/profile-form.tsx`, `password-form.tsx`, `delete-account-dialog.tsx` | **New.** The Settings forms. |
| `src/lib/auth.ts` | `deleteUser` with the Plaid-revoking `beforeDelete` hook, name validation, and rate limits for change-password and delete-user. |
| `src/lib/plaid/items.ts` | `disconnectAllItems()`, and link tokens include `redirect_uri` when it's set. |
| `src/components/accounts/plaid-link-flow.ts`, `oauth-return.tsx`, `src/app/(app)/oauth-return/page.tsx` | **New.** Shared connect/reconnect steps, and resuming Link after an OAuth bank. |
| `src/components/accounts/connect-bank-button.tsx`, `reconnect-button.tsx` | Use the shared steps and save the link token for OAuth. |
| `src/components/auth/auth-form.tsx` | "Your account has been deleted" notice. |
| `next.config.ts` | Security headers. `X-Powered-By` removed. |
| `src/lib/env.ts`, `.env.example` | `PLAID_REDIRECT_URI`, the Inngest keys, and production-only checks. |
| `prisma.config.ts` | Migrations use `DATABASE_URL_UNPOOLED` when it's set (Neon). |
| `package.json` | `vercel-build`, `inngest:dev` via npx, `overrides`, and `allowScripts`. |
| `scripts/test-plaid-flow.ts` | Section 12: account deletion revokes banks at Plaid. |

## 7. Testing it

On your PC, after replacing the folder:

```powershell
npm install
npx prisma migrate deploy
npm run dev
```

1. Click around every page. The **Instant** insight in the Next.js dev badge should be gone.
   (If you still see the `wallet-minimal` error, see 1b.)
2. **Settings:** change your name and watch the sidebar update. Try changing your password
   with a wrong current password, then with the right one. Create a throwaway account and
   delete it: you land on the sign-in page with a confirmation, and signing in again fails.
3. Run the checks:

```powershell
npm audit
npm run test:unit
npm run test:plaid
npm run lint
npm run typecheck
npm run build
```

`npm audit` should report 0 vulnerabilities, and `test:plaid` should end with only PASS lines
(section 12 is new).
