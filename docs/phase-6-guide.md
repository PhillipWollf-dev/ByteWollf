# Phase 6 guide: recurring bills, subscriptions and income

![Recurring page](screenshots/recurring.png)

Phase 6 finds the payments that repeat (subscriptions, bills, paychecks) and builds the
**Recurring** page around them. The dashboard's *Upcoming payments* card now uses this
real data too, so no sample data is left once a bank is connected.

What's new:

- **Automatic detection** of weekly, bi-weekly, twice-a-month, monthly, quarterly and
  yearly payments, both bills and income.
- **The Recurring page:**
  - monthly bills, monthly income, what's left over, and the yearly cost of your bills
  - bills and income lists with the next expected date
  - a "Coming up" list
  - items that have stopped, shown separately
- **You stay in control.** Edit an item (name, amount, frequency, category), mark it
  *Not recurring*, or undo your changes. Your choices survive every refresh.
- **Add your own** bills or income that your bank doesn't show (rent paid in cash, a
  side job), with a next date and an optional account.
- A better first import: ByteWollf now waits for Plaid's *full* history, not just the
  last 30 days.

---

## 1. Files added or changed

```
prisma/schema.prisma                     RecurringStream: detectionKey, isDismissed, source DETECTED|MANUAL
prisma/migrations/…_recurring_detection  the migration for those changes
src/lib/finance/recurring-detection.ts   NEW  the detector: pure functions, no database
src/lib/finance/recurring.ts             NEW  saving detections, user edits, reading for pages
src/lib/finance/calculations.ts          "Coming up" = through the same day next month
src/lib/finance/dashboard.ts             real recurring items instead of sample ones
src/lib/plaid/sync.ts                    Refresh re-scans for recurring items
src/lib/plaid/transactions.ts            first import waits for the full history
src/app/(app)/recurring/page.tsx         the Recurring page (was a placeholder)
src/app/(app)/recurring/actions.ts       NEW  save / dismiss / delete / undo actions
src/components/recurring/                NEW  list, add/edit dialog, ⋯ menu
src/components/ui/dialog.tsx             NEW  shadcn dialog (npx shadcn add dialog)
scripts/test-recurring.ts                NEW  unit tests: npm run test:recurring
scripts/test-plaid-flow.ts               + Phase 6 checks
```

---

## 2. Why not Plaid's recurring endpoint?

Plaid has `/transactions/recurring/get`, which does this for you. But it's a **paid
add-on** on top of Transactions, and the plan is to avoid paid Plaid features while
developing. Doing it ourselves also has real advantages:

- It's **free** on every Plaid plan, Trial included.
- It works on **any** transactions, so a future CSV import or another bank provider
  gets it for free.
- It's **explainable and testable**: you can read exactly why something was or wasn't
  detected, and the unit tests prove it.

---

## 3. How detection works (`recurring-detection.ts`)

The detector is a set of **pure functions**: transactions in, recurring items out. It
uses no database and no Plaid, which is why it can be tested with made-up data in
milliseconds.

### Step 1: group by account, direction and merchant

```
checking : out : spotify          ← every Spotify charge on checking
credit   : out : netflix
checking : in  : sweetgreen       ← paychecks
```

`merchantKey()` makes the merchant name comparable: lowercase, digits and punctuation
removed, and noise words ("ppd", "pos", "inc", …) dropped. So
`NETFLIX.COM 866-579-7172` and `Netflix.com` end up in the same group.

**A real-world catch, found while testing:** Plaid's older transactions often have no
merchant name. The same `OPENAI *CHATGPT SUBSCR` charge arrived as merchant *OpenAI* in
the last two months but with no merchant before that, which split it into two half-items.
The detector now learns which bank descriptions belong to which merchant, so both halves
join up.

Transfers (card payments, moving money between your own accounts) and pending
transactions are skipped.

### Step 2: is there a rhythm?

For each group we measure the gaps between payments:

```
Spotify:  Jun 13 → Jul 13 → Aug 13 → Sep 13 …     gaps: 30, 31, 31, 30 …
```

and compare them with each **cadence**, in order:

| Frequency     | Gap (days) | Payments needed |
| ------------- | ---------- | --------------- |
| Weekly        | 6–8        | 4               |
| Every 2 weeks | 13–15      | 3               |
| Twice a month | 12–19      | 4               |
| Monthly       | 26–35      | 3               |
| Quarterly     | 84–98      | 3               |
| Yearly        | 350–380    | 2               |

The ranges are wide because banks move dates around weekends and short months. At
least **75%** of the gaps must fit, so one late payment doesn't break the pattern.

### Step 3: are the amounts similar?

At least 75% of payments must be within **±35%** of the typical amount. That allows a
utility bill that changes with the season, but rules out random shopping at the same
store. Two subscriptions from the same merchant on the same day (say two Apple
subscriptions) are split by amount and checked separately.

### Step 4: predict and judge

- **Next date** is the last payment plus one period. Month-based dates always count
  from the original day, so a bill on the 31st goes Jan 31 → Feb 28 → **Mar 31** and
  doesn't drift to the 28th.
- **Amount** is the average of the last 6 payments, so a price increase shows up quickly.
- **Stopped:** no payment for one period plus some slack (14 days for weekly, about
  45 for monthly). Stopped items move to their own section and don't count in totals.
- **Late:** the expected date has passed, but it's not long enough to call it stopped.

---

## 4. Saving results without losing your edits (`recurring.ts`)

`refreshRecurringStreams(userId)` runs the detector over two years of your counted
transactions and saves the results. Each item has a stable **`detectionKey`** (account +
direction + merchant), so a re-scan **updates** the same row instead of creating
duplicates. There is also a database `@@unique([userId, detectionKey])` as a safety net.

The rules that keep you in control:

| The item is…                  | On re-scan                                                         |
| ----------------------------- | ------------------------------------------------------------------ |
| untouched                     | everything updated from the bank data                              |
| **edited by you**             | only bank facts update (last payment, dates); your name, amount, frequency and category stay |
| **dismissed** ("Not recurring") | stays dismissed, even though it's still detected                 |
| no longer detected            | deleted, *unless* you edited or dismissed it (then kept, inactive) |
| **added by you** (manual)     | never touched                                                      |

### When re-scans happen

- after every **Refresh** (inside `refreshItem`, after the transaction sync)
- after the **first import**
- after **re-categorizing** a transaction (it can become a transfer)
- after **hiding** an account (its bills shouldn't count) or **disconnecting** a bank

The re-scan is wrapped in `rescanRecurring()`, which logs errors instead of throwing.
A detection problem should never make a bank refresh look like it failed.

### Status is worked out for *today*

The database stores the last scan's results, but "late" and "stopped" depend on
today's date. `toRow()` recalculates them every time the page loads, so an item
correctly becomes "late" even if nothing has synced for a few days. Manual items have
no bank evidence, so their date simply moves forward (a rent due "Dec 1" shows as
"Jan 1" once December 1st has passed).

---

## 5. Server actions and security

`src/app/(app)/recurring/actions.ts` follows the same pattern as every action so far:

1. `requireUser()`: never trust the page.
2. **Zod** validates everything:
   - the name is 1–80 characters
   - the amount is positive and rounded to cents
   - frequency and category must be from our lists
   - the date must be real
   - ids must be cuids
3. Every database function filters by `userId`. Another user's id simply isn't found,
   and a manual item can't point at another user's account (`assertOwnAccount`).

Detected items can be edited or dismissed but not *deleted*; manual items can be deleted.
The tests check both.

---

## 6. The first import, improved

Plaid prepares a new connection's history in two steps:

```
NOT_READY  →  INITIAL_UPDATE_COMPLETE (last ~30 days)  →  HISTORICAL_UPDATE_COMPLETE (up to 2 years)
```

Phase 5 stopped as soon as *any* transactions arrived, which was sometimes only the last
30 days (316 transactions instead of 392 in Sandbox). That's fine for a transaction
list, but a monthly bill needs three payments to be detected. The import now keeps
syncing until `HISTORICAL_UPDATE_COMPLETE` (up to ~25 seconds). If the history isn't
ready by then, the toast says so, and the next **Refresh** brings the rest. In Phase 9,
Plaid's webhooks will deliver it automatically.

---

## 7. Small UI notes

- **"Coming up" means through the same day next month**, not "30 days". Sandbox
  subscriptions renew on the 13th, and Dec 13 → Jan 13 is 31 days, so a 30-day window
  showed nothing at all.
- **Opening a dialog from a menu:** the ⋯ menu uses `DropdownMenu modal={false}` so the
  edit dialog can take focus. The dialog is re-mounted (`key`) each time it opens, so it
  starts from the item's current values.
- **Undo:** "Not recurring" shows a toast with an **Undo** button.
- **Layout fix found by testing:** on phones a grid needs an explicit `grid-cols-1`
  (and `min-w-0` on its columns). Otherwise long names make the column wider than the
  screen.

---

## 8. Testing it

### Unit tests (fast, no database)

```bash
npm run test:recurring
```

These cover:
- monthly with a price increase, bi-weekly pay, 1st-and-15th, seasonal utilities
- yearly renewals, and a weekly item that stopped
- irregular shopping, and same-amount-random-days (both *not* recurring)
- two subscriptions from one merchant, and transfers ignored
- month-end dates
- named and unnamed merchants merging
- the "coming up" window

### Integration test (Plaid Sandbox)

```bash
npm run test:plaid
```

The new checks cover:
- Spotify and Netflix detected as monthly, and the weekly paycheck as income
- no duplicates on re-scan
- edits kept and undo working
- dismissed items staying dismissed
- manual items: dates, account ownership, deleting
- hidden accounts dropping out and coming back
- clean-up after disconnecting
- other users being unable to edit, dismiss or delete anything

### In the browser

1. Open **Recurring** before connecting a bank. You'll see the empty state. Click
   **Add recurring** and add *Rent*, $1,450, monthly, next date the 1st. It appears with
   an "Added by you" badge, and the dashboard's *Upcoming payments* shows it.
2. Connect First Platypus Bank as **`user_transactions_dynamic`** (any password). The toast
   says *"Imported 392 transactions — Recurring bills and paychecks were detected too."*
3. **Recurring** now lists OpenAI, Netflix and Spotify (monthly) and Sweetgreen (weekly
   paycheck) plus a small monthly interest payment.
4. Try the **⋯** menu:
   - **Edit** Netflix (the "Edited" badge appears)
   - **Undo my changes**
   - **Not recurring** on the interest payment (it moves to the hidden list; *Restore*
     brings it back)
   - **View transactions** (opens the filtered Transactions page)
5. Hide an account on **Accounts**. Its items disappear from Recurring until you show it
   again.
