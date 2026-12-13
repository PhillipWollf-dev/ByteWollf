# Phase 5 guide: transactions

![Transactions page](screenshots/transactions.png)

Phase 5 imports your transaction history from Plaid, keeps it in sync, and builds the
**Transactions** page on top of it. The dashboard's income, spending, categories and
recent activity now use your real data. Only *Upcoming payments* is still sample data;
Phase 6 detects real recurring payments.

What's new:

- **Import and sync** via Plaid's `/transactions/sync`: new, changed and removed
  transactions, including pending charges that later post.
- **Categorization:** every transaction is income, spending or a transfer, so card
  payments aren't counted twice.
- **Transactions page:**
  - search, and filters for date, account, category and type
  - income/spending/net totals for whatever you're viewing
  - monthly totals and largest expenses
  - pagination
- **Re-categorize** any transaction. Your choice survives every future sync.
- **Real dashboard:** income vs. spending, spending by category, largest expenses
  and recent transactions.
- The app is now called **ByteWollf** (`src/lib/app-config.ts`).

---

## 1. Files added or changed

```
src/lib/app-config.ts                         APP_NAME = "ByteWollf"
src/lib/plaid/transactions.ts        NEW      /transactions/sync, applyTransactionChanges, first import
src/lib/plaid/sync.ts                         Refresh now syncs transactions too
src/lib/finance/categories.ts                 CATEGORY_OPTIONS, classifyFlow()
src/lib/finance/transactions.ts      NEW      queries for the page and dashboard, re-categorize
src/lib/finance/dashboard.ts                  real transactions once a bank is connected
src/app/(app)/transactions/page.tsx           the Transactions page (was a placeholder)
src/app/(app)/transactions/actions.ts NEW     setTransactionCategoryAction
src/app/(app)/accounts/actions.ts             + importTransactionsAction
src/components/transactions/         NEW      filters, list, category picker, merchant logo
src/components/accounts/connect-bank-button.tsx   imports history after connecting
src/components/dashboard/recent-transactions.tsx  account labels, muted transfers
scripts/test-plaid-flow.ts                    + Phase 5 checks
```

No database migration this time. The `Transaction` table and the `transactionsCursor`
column were designed in Phase 1 for exactly this.

---

## 2. How `/transactions/sync` works

Plaid gives each connection a **cursor**: a bookmark of what we've already received.

```
first sync:   cursor = (none)   →  Plaid: "here's everything"      + cursor A
next sync:    cursor = A        →  Plaid: "here's what changed"    + cursor B
next sync:    cursor = B        →  Plaid: "nothing new"            + cursor B
```

Each answer has three lists:

| List       | Meaning                                         | What we do                         |
| ---------- | ----------------------------------------------- | ---------------------------------- |
| `added`    | New transactions                                | Insert                             |
| `modified` | Something changed (amount, name, category…)     | Update, **keeping your category**  |
| `removed`  | Gone, usually a pending charge that just posted | Delete                             |

### Doing it safely (`syncItemTransactions`)

1. **Collect every page first.** Plaid may split a sync into pages (`has_more`). We fetch
   them all before writing anything.
2. **Write everything plus the new cursor in one database transaction.** If anything
   fails, nothing is saved and the next sync starts again from the old cursor. We can
   never skip changes or apply them twice.
3. **If Plaid's data changes while we're paging** (error
   `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION`), start over from the original cursor,
   as Plaid's docs instruct.

### No duplicates, ever

`plaidTransactionId` is `@unique` in the schema, and new rows go in with
`createMany({ skipDuplicates: true })`. Even if the same sync somehow ran twice, the
database itself refuses a second copy. The test script checks this after several syncs.

### Pending → posted

A card swipe shows up as **pending**. A day or two later the bank **posts** it, often for a
slightly different amount (tips!). Plaid then reports:

```
removed: [ pending_123 ]
added:   [ posted_456  (pending_transaction_id: "pending_123") ]
```

If you had re-categorized the pending one, `applyTransactionChanges` copies your
category to the posted one before the pending row is deleted.

### The first import

When you first connect a bank, Plaid needs a few seconds to prepare the history; the
first sync answers `NOT_READY`. So right after connecting, the browser calls
`importTransactionsAction`, which retries a few times over about 15 seconds while a
toast says *"Importing transactions…"*. If it's still not ready, the bank card says so,
and the next **Refresh** picks it up.

### Signs

Plaid uses *positive = money out*. We use *positive = money in*, so income is green
and spending is negative. The flip happens in exactly one place: the `money()` helper
in `transactions.ts`.

---

## 3. Income, spending or transfer? (`classifyFlow`)

This is the most important rule in the app for getting honest numbers.

> You buy $900 of stuff on a credit card, then pay the card from checking.
> If both count as spending, you "spent" $1,800.

So every transaction gets a **flow**:

| Rule                                                                | Flow     |
| ------------------------------------------------------------------- | -------- |
| Anything on a **loan account** (payments received, interest posted) | TRANSFER |
| Category `INCOME`                                                   | INCOME   |
| `TRANSFER_IN`, `TRANSFER_OUT`, `LOAN_DISBURSEMENTS`                 | TRANSFER |
| `LOAN_PAYMENTS_CREDIT_CARD_PAYMENT` (paying your card)              | TRANSFER |
| Everything else, including car/mortgage payments **from checking**  | EXPENSE  |

Transfers appear in the list (muted, with a ⇄ icon) but never count as income or
spending. A *positive* expense is a refund and reduces spending.

### Correcting Plaid's mistakes

Plaid's categories are good but not perfect. During testing, every Sandbox paycheck
("Sweetgreen inc **payroll** ppd") came labelled as *restaurant* spending, so each $810
paycheck counted as a giant restaurant refund. Spending went negative and income was
nearly zero.

`correctedCategory()` fixes the clear cases: money **into** a bank account whose
description says *payroll*, *direct deposit*, *salary* or *paycheck* is income. For
anything else you disagree with, re-categorize it yourself.

---

## 4. Re-categorizing

Click the category on any transaction and pick another. Behind the scenes:

- **`userCategory`** stores your choice. Plaid's own category stays untouched in
  `categoryPrimary`, so **"Use the bank's category"** can undo it.
- The flow is recomputed with your category: changing something to *Income* makes it
  count as income.
- Syncing never overwrites `userCategory`, not even when Plaid modifies the
  transaction or it posts.
- The picker uses React's **`useOptimistic`**: the new category shows instantly, and
  if saving fails it rolls back on its own.
- A small dot on the picker means *you* changed it.

---

## 5. The Transactions page

### The URL is the state

Every filter lives in the URL:

```
/transactions?q=amazon&from=2026-11-01&to=2026-11-30&category=GENERAL_MERCHANDISE&page=2
```

- The page is a **Server Component**: it reads the URL, queries Postgres, and renders.
- The filter bar is a small **Client Component** that just rewrites the URL
  (`router.replace`). Search waits until you pause typing (300 ms) so it doesn't query
  on every keystroke.
- Free benefits: filtered views can be bookmarked, and Back/Forward work.

### Never trust the URL

Anyone can type anything into a URL, so `paramsSchema` (Zod) validates every parameter:
- `account` must be a valid id
- `category` must be one of ours
- dates must be real dates
- `page` must be a number from 1 to 10,000

Anything invalid is **ignored**, not an error. Try
`/transactions?type=HACK&page=-4`: you get the normal page. And every query is scoped
by `userId`, so even a valid id from someone else's account matches nothing.

### Search and totals

- Search uses `contains` + `mode: "insensitive"` on both the merchant name and the raw
  bank description.
- The totals, monthly table and largest expenses cover **everything that matches your
  filters**, not just the 50 rows on screen. Filter to *Food & drink, last month* and
  the totals answer "how much did I spend on food last month?"
- **Stable order:** a first import inserts hundreds of rows in one statement, so many
  share the same `createdAt`. Sorting by `date`, then `createdAt`, then `id` keeps the
  order identical on every load, so pages never skip or repeat a row. Without the `id`
  tie-breaker, testing showed the list reshuffling between reloads.

### Hidden accounts

"All accounts" means the accounts that count toward your totals (the same rule as
Phase 4). Pick a hidden account from the account filter to see its transactions anyway.

---

## 6. The dashboard

`getDashboardData` loads 12 months of counted transactions and passes them through the
**same pure functions** that handled sample data since Phase 1: `summarizeCashFlow`,
`cashFlowSeries`, `spendingByCategory` and `largestExpenses`. That's the payoff of
keeping calculations separate from data loading: no chart component changed.

Without a bank connected, the dashboard still shows sample data.

---

## 7. Testing it

### Automated

```bash
npm run test:plaid
```

The new checks cover:
- the first import, a saved cursor, and no duplicates after repeated syncs
- card payments and loan-account activity counted as transfers
- income being positive, and mislabelled paychecks counted as income
- re-categorizing, resetting, and another user being refused
- pending → posted keeping your category, and bank updates not overwriting it
- search only seeing your own transactions
- Plaid generating new activity (`/transactions/refresh`), then re-syncing without duplicates
- transactions deleted on disconnect

### In the browser

1. **Accounts:** disconnect First Platypus Bank if it's connected (Phase 4's test
   user has few transactions). Then connect it again with username
   **`user_transactions_dynamic`** and any password. You'll see *"Imported N transactions"*.
2. **Transactions:** search, filter by type/category/date, page through, re-categorize.
3. **Dashboard:** real income, spending and categories. Only *Upcoming payments* says
   "Sample".
