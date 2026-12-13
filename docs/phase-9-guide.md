# Phase 9 guide: background sync & webhooks

Until now ByteWollf only talked to your bank when you clicked **Refresh**. Phase 9 makes it
keep itself up to date, even when nobody has the app open:

- **Every 6 hours** a background job syncs every healthy bank connection: balances,
  transactions, recurring bills, loan details, and a daily balance snapshot for Reports.
- **Plaid webhooks:** when your bank has new transactions, Plaid calls ByteWollf, which
  syncs that bank right away. When a login expires or access is revoked, the connection is
  marked straight away, so the Accounts page shows **Reconnect** before you notice anything
  missing.
- **Retries:** a bank that's down or rate-limiting is retried with growing delays. A
  connection that needs *you* (expired password) isn't retried endlessly.
- **New logo:** a wolf head drawn in a cybersigilism style. It's in the sidebar, on the
  sign-in page and in the browser tab.

Your Refresh buttons still work exactly as before.

## 1. The moving parts

```
                    every 6 hours                      Plaid: "new transactions!"
                         │                                       │
                         ▼                                       ▼
              Inngest ─▶ /api/inngest              /api/plaid/webhook  (verify signature)
              scheduled-bank-sync                        │
                 │ finds healthy connections             │ status change? save it
                 │                                       │ new data? ─┐
                 ▼                                                    ▼
      event "plaid/item.sync-requested" { itemId }  ◀─────────────────┘
                 │   (one per connection)
                 ▼
      Inngest ─▶ /api/inngest  sync-bank-connection ─▶ refreshItem()  (same code as Refresh)
```

**Inngest** is the job runner. Our app *sends events* and *serves functions*. Inngest
stores the events, calls `/api/inngest` to run the matching function, and keeps a history of
every run, which is handy for debugging. Nothing extra runs on our side: on Vercel, Inngest
simply makes HTTP calls to the app.

## 2. Files added or changed

| File | What it does |
| --- | --- |
| `src/inngest/client.ts` | **New.** The Inngest client and the typed `plaid/item.sync-requested` event (validated with zod). |
| `src/inngest/functions.ts` | **New.** The two jobs: `scheduled-bank-sync` (cron) and `sync-bank-connection`. |
| `src/app/api/inngest/route.ts` | **New.** The endpoint Inngest calls. |
| `src/lib/plaid/background.ts` | **New.** Syncs one connection without a signed-in user. |
| `src/app/api/plaid/webhook/route.ts` | **New.** Receives Plaid webhooks. |
| `src/lib/plaid/webhook-verify.ts` | **New, pure.** Checks Plaid's signature on a webhook. |
| `src/lib/plaid/webhook-plan.ts` | **New, pure.** Decides what each webhook means. |
| `src/lib/plaid/webhooks.ts` | **New.** Acts on a verified webhook; fetches and caches Plaid's signing keys. |
| `src/lib/plaid/item-status.ts` | **New.** The "error code → connection status" table, now shared by API calls and webhooks. |
| `src/lib/plaid/items.ts` | Link tokens include `PLAID_WEBHOOK_URL` when it's set. |
| `src/lib/env.ts`, `.env.example` | `PLAID_WEBHOOK_URL` (optional, must be https) and the Inngest settings. |
| `scripts/test-webhooks.ts` | **New.** 22 unit tests (`npm run test:webhooks`). |
| `scripts/plaid-set-webhook.ts` | **New.** Sets the webhook URL on banks connected earlier. |
| `scripts/sandbox-fire-webhook.ts` | **New.** Asks Plaid Sandbox to send you a test webhook. |
| `scripts/test-plaid-flow.ts` | Section 9c: webhook and background-sync checks against Sandbox. |
| `src/components/brand.tsx`, `src/app/icon.svg`, `src/app/apple-icon.png` | The wolf logo. `favicon.ico` was removed. |

**No database change.** Everything uses columns that already exist (`status`, `errorCode`,
`consentExpiresAt`, `lastSyncedAt`).

## 3. Inngest, step by step

### The schedule fans out

```ts
triggers: [{ cron: "TZ=UTC 17 */6 * * *" }]   // 00:17, 06:17, 12:17, 18:17 UTC
```

The scheduled job doesn't sync anything itself. It lists the healthy connections and sends
**one event per connection** (`step.sendEvent`). Each connection then syncs in its own run,
so one slow or broken bank can't hold up or fail the others. Minute 17 avoids the
top-of-the-hour rush.

### One connection at a time, and no duplicate work

```ts
concurrency: { limit: 1, key: "event.data.itemId" },
debounce:    { key: "event.data.itemId", period: "15s" },
retries: 4,
```

- **Concurrency per connection:** a bank's transaction sync moves a cursor forward. Two
  syncs of the same bank at once could fight over it, so each bank gets one run at a time.
  Different banks still run in parallel.
- **Debounce:** Plaid often sends webhooks in bursts ("first 30 days ready", then "full
  history ready" a few seconds later). Debounce waits for 15 quiet seconds and syncs once.
- **Retries:** if a bank is down, Inngest retries with increasing delays.
  `NonRetriableError` stops retries when retrying can't help: an expired login needs you
  to click Reconnect.

### Steps

Inside a function, `step.run("name", fn)` saves its result in Inngest. If a later step fails
and the function retries, finished steps aren't run again. That's also why the background
sync returns **only counts**: whatever a step returns is stored by Inngest, so it never
contains account numbers, names or tokens.

### Who owns the data?

Background jobs have no signed-in user. The event carries only our own connection id, and
`syncItemInBackground` looks up the owner **from the database**. It then calls the same
user-scoped `refreshItem(userId, itemId)` as the Refresh button. Nothing a webhook or event
says is trusted as a user id.

## 4. Webhooks

### Why verify?

`/api/plaid/webhook` must be public (Plaid has no login cookie), so **anyone** can POST to
it. Without a check, a stranger could mark your banks as revoked or flood you with syncs.
Every Plaid webhook carries a signed token in the `Plaid-Verification` header, and
`verifyPlaidWebhook` checks it:

1. The token must be **ES256**. Tokens claiming `alg: none` or HMAC are rejected; trusting
   the algorithm a token names is a classic JWT security hole.
2. The signing key is fetched **from Plaid** by its id (`webhook.getVerificationKey`) and
   cached for an hour. Expired or unknown keys are rejected.
3. The signature must be valid, and the token at most **5 minutes old**, so a captured
   webhook can't be replayed later.
4. The token's `request_body_sha256` must match a SHA-256 of the exact body received, so the
   body can't be changed (for example, swapping in another bank's `item_id`). The comparison
   is constant-time.

Only after all four checks is the body even parsed. Rejected requests get a bare `401` and
nothing else.

### What each webhook does

| Webhook | Action |
| --- | --- |
| `TRANSACTIONS / SYNC_UPDATES_AVAILABLE` (and the older transaction codes) | queue a sync |
| `LIABILITIES / DEFAULT_UPDATE` | queue a sync |
| `ITEM / ERROR` with `ITEM_LOGIN_REQUIRED` and similar | status → *Sign-in required* |
| `ITEM / ERROR` with a temporary code (bank down) | nothing; the next sync retries |
| `ITEM / LOGIN_REPAIRED` | status → *Active*, queue a sync |
| `ITEM / PENDING_EXPIRATION`, `PENDING_DISCONNECT` | status → *Expiring soon*, with the date |
| `ITEM / USER_PERMISSION_REVOKED`, `USER_ACCOUNT_REVOKED` | status → *Revoked* |
| `ITEM / NEW_ACCOUNTS_AVAILABLE` | queue a sync |
| anything else (e.g. `RECURRING_TRANSACTIONS_UPDATE`) | ignored with `200` |

The route answers within milliseconds; the sync itself happens in the background job. If the
job can't be queued, the route answers `503`, and Plaid retries the webhook later.

The first import after connecting a bank still waits up to about 25 seconds for the full
history (Phase 6). If the bank needs longer, the "history ready" webhook now fetches the rest
automatically. Before, you had to click Refresh.

## 5. Running it locally

You need two terminals:

```bash
npm run dev
```

```bash
npm run inngest:dev
```

The second starts the **Inngest Dev Server**, a local copy of Inngest. Open
<http://localhost:8288>:

- **Apps** should list *bytewollf* with two functions.
- **Functions → Scheduled bank sync → Invoke** runs the 6-hourly sync now. Under **Runs**
  you'll see it queue one *Sync a bank connection* run per bank, then each run's result
  (`synced`, and how many transactions were added).

`INNGEST_DEV=1` in your `.env` is what makes the app talk to the Dev Server. It's in
`.env.example`; add it to your `.env` if you copied that file before this phase.

Without the Dev Server running, the app still works: Refresh, Reports and everything else
are unaffected. Only the automatic syncs don't happen.

### Webhooks locally (optional)

Plaid can't reach `localhost`. To receive real Sandbox webhooks you need a public HTTPS
address that forwards to your PC, such as a free Cloudflare Tunnel (`cloudflared tunnel --url
http://localhost:3000`) or ngrok. Then:

1. Put `PLAID_WEBHOOK_URL="https://<your-tunnel>/api/plaid/webhook"` in `.env` and restart
   `npm run dev`.
2. Run `npm run sandbox:fire-webhook` and watch the terminal print
   `[plaid] webhook TRANSACTIONS/SYNC_UPDATES_AVAILABLE ... sync queued`. A run appears in
   the Inngest dashboard.
3. Run `npm run sandbox:fire-webhook -- ERROR`, then reload Accounts: *Sign-in required*.
   Run `npm run sandbox:fire-webhook -- LOGIN_REPAIRED` and it's *Active* again.

This step is optional: the unit tests and `npm run test:plaid` cover the same logic without
a tunnel. In production (Phase 10) the app has a public address, so webhooks just work.

## 6. Costs

- **Plaid:** webhooks are free. The background sync uses `/accounts/get` and
  `/transactions/sync`, the same calls as the Refresh button. Plaid bills Transactions per
  connected bank per month, not per call, but check your plan in the Plaid dashboard.
- **Inngest:** ByteWollf uses very little: 4 scheduled runs a day plus about one run per bank
  per sync. Inngest has a free tier; I couldn't check its current limits from here, so look
  at inngest.com/pricing before deploying.

## 7. Testing it

```bash
npm run test:unit
```

This should end with **All webhook tests passed.** The webhook tests sign fake webhooks with
their own key pair and check:

- a correctly signed webhook is accepted
- a missing header, garbage, a changed body, a swapped item id, the wrong key, an unknown
  key, an expired key, a replay older than 5 minutes, `alg: none` and HMAC tokens are all
  rejected
- what each webhook code does

```bash
npm run test:plaid
```

Section **9c** checks, against a real Sandbox bank:

- a webhook queues a sync of the right connection
- an expired-login webhook marks it, and the schedule then skips it
- `LOGIN_REPAIRED` restores it
- webhooks for unknown items do nothing
- the background sync works without a signed-in user
- Plaid refuses made-up key ids

About 111 PASS lines, no FAIL.

### In the browser

1. Look at the new **wolf logo** in the sidebar, on the sign-in page and in the browser tab.
   You may need a hard refresh (Ctrl+F5) for the tab icon.
2. Start `npm run inngest:dev`, open <http://localhost:8288>, and invoke **Scheduled bank
   sync**.
3. Open **Accounts**: each bank's "updated …" time is now "just now".
