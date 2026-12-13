# Phase 8 guide: reports

![Reports page](screenshots/reports.png)

Phase 8 replaces the Reports placeholder with a real page. It answers "how am I doing over
time?" where the dashboard answers "where do I stand today?".

What's on the page:

- **Reporting period:** 3, 6, 12 or 24 months, year to date, last year, or a custom range of
  months. The period lives in the URL (`/reports?range=6m`, `/reports?from=2026-01&to=2026-06`),
  so you can bookmark it.
- **Headline numbers:** income, spending, saved (or overspent) and the net-worth change, each
  with a monthly average and a "vs before" arrow comparing with the period right before.
- **Monthly cash flow:** income and spending bars per month, with what you saved as a line.
  A month-by-month table sits under it.
- **Spending trends:** stacked bars for your top 5 categories plus "Everything else". Pick one
  category to see it alone, with a dashed line at its monthly average.
- **Spending by category:** every category with its total, share, monthly average and change.
- **Net worth over time:** net worth, assets and debt on one chart.
- **Account balances:** pick any account to see its balance over the period. A table lists
  every account's start balance, balance now and change.
- **Recurring expenses:** your bills as a monthly amount, the share of your income and
  spending they take, a breakdown by category and your five biggest bills.

Without a connected bank, the page shows the same sample data as the dashboard.

## 1. Files added or changed

| File | What it does |
| --- | --- |
| `src/lib/finance/reports.ts` | **New, pure.** Every report calculation: periods, monthly cash flow, categories, trends, balance history, recurring. No database, so it's unit-tested. |
| `src/lib/finance/report-data.ts` | **New, server-only.** Loads one user's accounts, transactions, balance snapshots, recurring bills and manual debts, then calls `reports.ts`. |
| `src/app/(app)/reports/page.tsx` | The page (a Server Component). Reads the period from the URL and lays out the cards. |
| `src/components/reports/range-picker.tsx` | Preset links and the custom-range form. |
| `src/components/reports/cash-flow-report-chart.tsx` | Income/spending bars + saved line (Recharts, client). |
| `src/components/reports/spending-trend-chart.tsx` | Stacked category bars, or a single category (client). |
| `src/components/reports/balance-charts.tsx` | Net-worth chart and single-account chart (client). |
| `src/components/reports/chart-tooltip.tsx` | The hover card all report charts share. |
| `src/components/reports/report-tables.tsx` | Category, monthly, account and recurring tables (server, plain HTML). |
| `src/lib/format.ts` | Added `formatMonthShortYear` ("Jan ’26") and `formatLongDate` ("Nov 30, 2026"). |
| `scripts/test-reports.ts` | **New.** 40 unit tests (`npm run test:reports`). |
| `scripts/test-plaid-flow.ts` | Section 9b: report checks against real Sandbox data. |
| `src/components/coming-soon.tsx` | Removed. Every page is now real. |

**No database change this phase.** The `BalanceSnapshot` table has existed since Phase 1, and
ByteWollf has been saving one row per account per day on every sync since Phase 4. This phase
is the first to read it.

## 2. How the server and browser share the work

```
URL ?range=6m ─▶ page.tsx (server)
                  └─ getReportData(userId, range)     report-data.ts
                       ├─ Prisma queries (this user only)
                       └─ pure math                    reports.ts
                  ─▶ plain numbers ─▶ chart components (browser: draw + hover)
```

All the math runs on the server. The browser only receives the finished numbers, never raw
transactions or anything secret. The charts are Client Components only because Recharts needs
the browser to measure the page and handle hovering. The tables are Server Components and need
no JavaScript at all.

Switching the category in *Spending trends* or the account in *Account balances* is instant:
the server already sent every category's monthly totals and every account's balance points.
Only changing the **period** asks the server again.

## 3. The calculations

### Periods and "vs before"

`resolveReportRange` turns URL input into a range of whole months. Anything it doesn't
recognise (a typo, `range=lol`, `from=2026-13`) falls back to the last 12 months, so a
hand-edited URL can't break the page. Custom ranges are capped at 36 months and can't end in
the future.

The **previous period** is the same number of months right before. When the range ends
today, the comparison is like-for-like: *Oct 1 – Dec 13* is compared with *Jul 1 – Sep 13*,
not with three full months. Otherwise December would always look like a drop.

### Which months count

Every month gets a coverage label:

| Coverage | Meaning | Used in averages? |
| --- | --- | --- |
| `full` | A finished month inside your transaction history | yes |
| `partial` | The current month, or the month your history starts in | only if no month is full |
| `none` | Before your history starts | no, and drawn empty |

Without this, a 24-month report for a bank connected with 13 months of history would average
in 11 empty months and halve your "average spending". Partial months are drawn lighter in the
cash-flow chart.

Income and spending use the same rule as the dashboard: **transfers don't count** (moving
money to savings or paying your card isn't spending), and refunds reduce spending in their
category.

### Balance history and net worth (the interesting part)

Banks only report **today's** balance. To draw the past, `balanceHistory` combines two things:

1. **Snapshots:** each sync saves one balance per account per day (`BalanceSnapshot`).
2. **Transactions:** before the first snapshot, the balance is worked out backwards.

Example: checking has **$5,000** today. Since Nov 30 you received $3,000 and paid $1,200 rent,
so on Nov 30 it held 5,000 − 3,000 + 1,200 = **$3,200**.

For each date the code starts from the *closest known balance* (a snapshot, or today) and adds
or subtracts the transactions in between. Cards and loans work the other way round, because
their balance is what you **owe**: a −$50 purchase raises it by $50. Pending transactions are
skipped since they may still change.

Net worth on each date is cash + investments − cards − loans, exactly like the dashboard. The
test checks that today's point matches the dashboard to the cent. Debts you added by hand have
no history, so they count at today's balance on every date (the card says so).

**Limits worth knowing:**

- Before your transaction history begins, balances are shown flat. A notice says so.
- Accounts without transactions (most loans, investments) stay flat until snapshots build up.
  Phase 9's background sync will save a snapshot every day, so their real history fills in
  from then on.
- If a bank leaves transactions out, the worked-out history drifts. Plaid's `user_good`
  Sandbox login shows this: its credit card has two years of purchases and no payments, so
  the card appears to have been deeply in credit a year ago. Real banks include payments.

### Spending trends: why only 5 colors

More than about six colors in a stacked chart become impossible to tell apart, especially for
color-blind readers. The top five categories each get a color from the theme's chart palette
(I ran it through a color-blindness checker for both light and dark mode), and everything
else is grouped as gray "Everything else". To look at any single category, pick it from the
menu. Every chart also has a table with the same numbers, so nothing depends on color alone.

## 4. Security

- `getReportData` takes the signed-in user's id from `requireUser()`, never from the URL.
  Every query filters by that `userId`: accounts, transactions, snapshots, recurring items and
  debts. Section 9b of the test confirms another user id gets sample data, not yours.
- URL input is parsed with strict patterns (`YYYY-MM`, known preset names) and never reaches
  a query as raw text.
- The page sends the browser totals and balances only, no transaction lists, no Plaid ids and
  no tokens. The client bundle check is unchanged (no secrets).
- Hidden accounts are left out, the same as everywhere else.

## 5. Testing it

### Unit tests

```bash
npm run test:unit
```

This runs all three unit test files and should end with **All report tests passed.** The
report tests cover periods, coverage, transfers and refunds, categories, the backwards balance
math (with and without snapshots), manual debt, and recurring totals.

### Integration test (Plaid Sandbox)

```bash
npm run test:plaid
```

Section **9b** builds a 24-month report from the Sandbox data and checks:

- today's net worth equals the dashboard's
- report income equals a direct database total
- every account's history ends at today's balance
- other users and bad URL input are handled safely

You should see about 102 PASS lines and no FAIL.

### In the browser

1. **Before connecting a bank**, open **Reports**: sample data with a notice.
   - Hover the cash-flow chart: a card shows income, spending and saved for that month.
   - Click **3M**, **YTD**, **Last year**, **24M**: the dates under the title change.
   - Open **Custom range**, pick March → June and click Apply.
   - Change the URL to `/reports?range=nonsense`: it falls back to the last 12 months.
   - In *Spending trends*, pick **Food & drink**: single bars and a dashed average line.
   - In *Account balances*, switch accounts.
2. **Connect a bank** with **`user_transactions_dynamic`** (any password). It's the Sandbox
   login with realistic paychecks and spending. (`user_good` works too but has no income at
   all, so everything shows as "Overspent".)
3. Open **Reports** again: your Sandbox data. The net worth on the last day of the chart
   should equal the Net worth card on the Dashboard.
4. Hide an account on Accounts: it disappears from the report as well.
5. Try it on your phone or a narrow window: cards stack and charts shrink to fit.
