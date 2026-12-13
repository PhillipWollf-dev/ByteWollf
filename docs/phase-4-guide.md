# Phase 4 guide: keeping accounts and balances in sync

![Accounts page showing totals, a connection that needs sign-in, and a hidden account](screenshots/accounts-sync.png)

Phase 3 connected banks and saved their accounts once. Phase 4 keeps that data
**up to date and healthy**:

- **Refresh** a bank, or all of them, to pull the latest balances.
- Accounts **opened or closed** at the bank show up or get marked closed automatically.
- One **balance snapshot per account per day** is saved. That's the raw material for
  the "net worth over time" charts in Phase 8.
- **Expired bank logins** are detected and fixed with a **Reconnect** button (Plaid
  Link *update mode*).
- **Hide** an account to leave it out of your totals.
- The **dashboard shows your real balances** once a bank is connected. Transactions
  stay sample data until Phase 5.

---

## 1. Files added or changed

```
prisma/schema.prisma                              + closedAt on FinancialAccount
prisma/migrations/*_account_closed_at/
src/lib/plaid/account-data.ts          NEW        Plaid account → database row, applyAccounts()
src/lib/plaid/sync.ts                  NEW        refreshItem(), refreshAllItems()
src/lib/plaid/items.ts                            connect uses applyAccounts; + createUpdateLinkToken()
src/lib/plaid/errors.ts                           + itemStatusForErrorCode(), more friendly messages
src/lib/finance/accounts.ts            NEW        getUserAccounts(), setAccountHidden()
src/lib/finance/dashboard.ts                      real balances when a bank is connected
src/app/(app)/accounts/actions.ts                 + refresh, refresh all, reconnect, hide actions
src/app/(app)/accounts/page.tsx                   totals row, Refresh all, attention banner
src/app/(app)/dashboard/page.tsx                  "balances are live" banner, "Sample" badges
src/components/accounts/institution-card.tsx      status notices, "updated 5 minutes ago", hide buttons
src/components/accounts/refresh-buttons.tsx   NEW
src/components/accounts/reconnect-button.tsx  NEW
src/components/accounts/hide-account-button.tsx NEW
scripts/test-plaid-flow.ts                        + 15 Phase 4 checks
```

---

## 2. How a refresh works (`src/lib/plaid/sync.ts`)

```
Refresh button ─▶ refreshItemAction(itemId)          (Server Action)
                    requireUser(), validate itemId
                  ─▶ refreshItem(userId, itemId)
                       1. find the Item by id AND userId (someone else's → "not found")
                       2. synced < 1 minute ago and healthy? → skip (no Plaid call)
                       3. Plaid /accounts/get with the decrypted access token
                       4. one database transaction:
                            applyAccounts()  → update / add / mark closed + snapshots
                            update Item      → status, errorCode, lastSyncedAt
                  ◀─ revalidatePath("/accounts", "/dashboard") → page re-renders
```

### Which Plaid endpoint, and why

Plaid has two ways to get balances:

| Endpoint                | Freshness                                  | Cost in Production |
| ----------------------- | ------------------------------------------ | ------------------ |
| `/accounts/get`         | Plaid's cached copy, updated ~daily or more | Free               |
| `/accounts/balance/get` | Live call to the bank, right now           | Billed per call    |

We use **`/accounts/get`**. For a personal tracker, balances from today are plenty, and
it keeps you on the free tier. If you ever want real-time balances, it's a one-line
change in `refreshItem`. Phase 9 adds webhooks, so Plaid tells *us* when new data is
ready instead of us asking.

### The 1-minute cooldown

Clicking Refresh ten times shouldn't make ten Plaid calls, especially since
`/accounts/get` returns the same cached data each time. If a healthy connection synced
less than a minute ago, `refreshItem` returns `skipped` and the toast says "already up
to date". Unhealthy connections are never skipped, so a fix shows up immediately.

---

## 3. Applying Plaid's accounts (`src/lib/plaid/account-data.ts`)

`applyAccounts()` is shared by **connect** and **refresh**, so both save data the same
way. For every account Plaid returns:

- **Already known** (matched by Plaid's `account_id`): update its balances and names.
  If it was marked closed, it's re-opened.
- **New**: create it. For example, you opened a new credit card at the same bank.

Then any account **Plaid no longer returns** gets `closedAt` set. Plaid only returns
open accounts, so a missing account means it was closed at the bank. We **don't delete
it**: its transactions (Phase 5) are still your history. Closed accounts are left out
of totals and shown dimmed with a "Closed" badge.

### Balance snapshots

```
balance_snapshot
accountId | date       | currentBalance
----------+------------+---------------
acc_1     | 2026-12-12 | 110.00
acc_1     | 2026-12-13 | 125.40     ← refreshing again today just updates this row
```

The `@@unique([accountId, date])` constraint plus `upsert` means there's **at most one
row per account per day**, no matter how often you refresh. A year of daily rows for
a few accounts is tiny, and it's exactly what a net-worth-over-time chart needs.

### Why a transaction?

Updating 14 accounts, 14 snapshots and the Item is ~30 writes. `prisma.$transaction`
makes them all-or-nothing. If the database hiccups halfway, you don't end up with half
the balances from today and half from yesterday.

---

## 4. Connection health and Reconnect

Plaid errors say what's wrong with a connection. `itemStatusForErrorCode()` in
`errors.ts` sorts them into what the user can do about it:

| Status               | Typical cause                                  | What the user sees                 |
| -------------------- | ---------------------------------------------- | ---------------------------------- |
| `ACTIVE`             | All good                                       | Nothing                            |
| `LOGIN_REQUIRED`     | Password changed, new MFA, bank wants re-login | "Sign-in required" + **Reconnect** |
| `PENDING_EXPIRATION` | Permission ends within 7 days                  | "Access expiring" + **Reconnect**  |
| `REVOKED`            | Item deleted at Plaid / token invalid          | "Disconnect and connect again"     |
| `ERROR`              | Something unexpected                           | "Sync problem" + Reconnect         |
| *(unchanged)*        | Bank down, rate limit, timeout                 | A toast; try again later           |

Temporary errors **don't** change the status. A bank being down for an hour isn't your
problem to fix.

The status is saved **before** the error is passed back up, so even though the refresh
"failed", the page re-renders with the badge and Reconnect button.

### Update mode (`ReconnectButton`)

Reconnecting reuses Plaid Link, with one difference: the link token is created with
the Item's **access token** (`createUpdateLinkToken`). That puts Link in *update mode*:
it skips the bank picker and asks the user to sign in to that bank again.

- The access token is used **on the server** to create the link token. The browser only
  gets the link token, as before.
- When Link finishes, there's **nothing to exchange**: the existing access token
  simply works again. `completeReconnectAction` refreshes the Item right away, so the
  status flips back to `ACTIVE`.

---

## 5. Hiding accounts

Some accounts shouldn't count toward *your* numbers: a joint account, a business card,
a kid's savings account. The eye button sets `isHidden`:

- Hidden accounts still sync and still appear on the Accounts page (dimmed, "Hidden").
- They're excluded from totals, net worth and the dashboard.
- Refreshing never un-hides them, because `applyAccounts` doesn't touch `isHidden`.

`setAccountHidden` uses `updateMany({ where: { id, userId } })`. If the id belongs to
someone else, nothing matches, and the action answers "Account not found". It doesn't
reveal whether the account exists.

---

## 6. The dashboard (`src/lib/finance/dashboard.ts`)

`getUserAccounts(userId)` returns your open, visible accounts in the same `Account`
shape the sample data uses, so the dashboard components didn't need to change:

- **No banks connected** → sample accounts (so a new user sees a working dashboard).
- **Banks connected** → your real balances, net worth, cards and loans. The
  income/spending, upcoming payments, transactions and categories cards are still
  sample data and carry a **"Sample"** badge until Phase 5.

---

## 7. Testing it

### Automated

```bash
npm run test:plaid
```

This adds 15 Phase 4 checks:
- cooldown
- forced refresh
- no duplicate snapshots
- closed-account detection
- hiding
- other users can't refresh, hide or reconnect your bank
- expired login → `LOGIN_REQUIRED` → reconnect token

### In the browser

1. Connect First Platypus Bank as in Phase 3 (`user_good` / `pass_good`).
2. **Totals:** the top row shows net worth, cash, card debt and loans.
3. **Hide:** click the 👁 next to *Plaid Money Market*. It dims, says "Hidden", and
   net worth drops by $43,200. Click again to include it.
4. **Refresh:** click Refresh on the bank card. It says "already up to date" (cooldown).
   Wait a minute and try again: "Refreshed First Platypus Bank".
5. **Dashboard:** the banner says "Your balances are live". The account cards are
   your Sandbox accounts, and the activity cards are marked "Sample".
6. **Expired login:** Sandbox can simulate it. Run this script, which logs out the most
   recently connected bank:

   ```bash
   npm run sandbox:reset-login
   ```

   Then, **more than a minute** after your last refresh, click **Refresh all**. You get
   "sign in again", the card shows **Sign-in required**, and a **Reconnect** button
   appears.
7. **Reconnect:** click it. Plaid opens straight on *Enter your password* for First
   Platypus Bank. Enter `pass_good`, then click Finish. You'll see "First Platypus Bank is
   reconnected", and the badge disappears.

---

## 8. What's next

Phase 5 imports **transactions** with `/transactions/sync`. That's where the
`transactionsCursor` on `PlaidItem` comes in, and the dashboard's "Sample" badges go
away.
