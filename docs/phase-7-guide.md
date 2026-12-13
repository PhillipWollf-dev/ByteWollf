# Phase 7 guide: loans & debt

![Loans & Debt page](screenshots/loans.png)

Phase 7 builds the **Loans & Debt** page:
- every credit card, line of credit and loan, with its interest rate, payment, due date
  and estimated payoff date
- a **payoff planner** that shows what extra payments would do

Details come from **Plaid Liabilities** where the bank provides them. Where it doesn't,
you fill them in yourself.

What's new:

- **Plaid Liabilities sync** on every Refresh and right after connecting a bank. It covers:
  - credit cards: APR, minimum payment, statement balance
  - student loans and mortgages
  - auto and personal loans, and home equity lines, where the bank reports them
- **Debt cards** showing:
  - credit used, with a warning above 30%
  - how much of a loan is paid off
  - rate, payment, next due date, and when it's paid off at the current payment
- **Fill in the gaps:** "Add details" on any debt missing its rate or payment. Your
  values are kept when your bank refreshes; *Undo my changes* returns to the bank's.
- **Add your own debts** (a family loan, a lender you haven't connected). They count in
  the dashboard's debt and net worth.
- **Payoff planner:** choose an extra amount and *avalanche* or *snowball*, and see your
  debt-free date, the interest you'd save and the payoff order.

---

## 1. Files added or changed

```
prisma/schema.prisma                       Loan: + creditLimit, statementBalance, isOverdue,
                                           hasBankDetails, userModified; LoanType + CREDIT_CARD, LINE_OF_CREDIT
prisma/migrations/…_debts                  the migration (only adds columns and enum values)
src/lib/plaid/liabilities.ts         NEW   /liabilities/get → Loan rows
src/lib/plaid/sync.ts                      Refresh also syncs liabilities
src/lib/plaid/items.ts                     disconnect deletes the bank's debts
src/lib/finance/payoff.ts            NEW   payoff math (pure, unit tested)
src/lib/finance/debts.ts             NEW   reading debts for pages, user edits
src/lib/finance/loan-types.ts        NEW   display names for debt types
src/lib/finance/dashboard.ts               real loans; manual debts count in net worth
src/app/(app)/loans/page.tsx               the Loans & Debt page (was a placeholder)
src/app/(app)/loans/actions.ts       NEW   add / edit / delete / undo
src/components/loans/                NEW   debt list, add/edit dialog, ⋯ menu, payoff planner
scripts/test-payoff.ts               NEW   npm run test:payoff
scripts/test-plaid-flow.ts                 + Phase 7 checks
```

---

## 2. Plaid Liabilities

`/liabilities/get` returns the debt details banks share, in five shapes: `credit`,
`student`, `mortgage`, `loan` (auto/personal) and `line_of_credit`. Each shape names its
fields differently. A mortgage has `next_monthly_payment` and a 30-year `loan_term`, while
a card has `minimum_payment_amount` and a list of APRs.

`liabilityDetails()` turns all five into **one shape**: rate, payment, due date,
original amount, term, last payment, overdue. The rest of the app never has to know
which kind a debt came from. Some of the conversions:
- cards list several APRs (purchase, cash advance, balance transfer), and we use the
  **purchase APR**
- a mortgage `loan_term` of `"30 year"` becomes `360` months
- `past_due_amount > 0` counts as overdue

### One row per debt account, details or not

`syncLiabilities()` creates a `Loan` row for **every** credit card and loan account,
even when Plaid has no details for it. That's important: in Sandbox the
`user_transactions_dynamic` user's auto loan, mortgage and line of credit come with no
details at all. With one row per account, they still show up and you can fill them in.

### When Liabilities isn't available

Some banks don't support it, and it's a separate Plaid product. The Link token has asked
for it as an *optional* product since Phase 3, so connecting never fails because of it.
If the call answers `PRODUCTS_NOT_SUPPORTED`, `ADDITIONAL_CONSENT_REQUIRED` or similar,
ByteWollf still creates the rows (with no details) and you can add them yourself.

`syncLiabilitiesSafely()` never throws. Debt details are a bonus, so a problem there
mustn't make a Refresh or a new connection look failed.

> **Cost:** Liabilities is free in Sandbox. On a live Plaid plan it may be billed
> separately; check your plan in the Plaid dashboard before going live. Everything on
> this page also works with details you enter yourself.

### Your edits win, the same rule as Recurring

| Field                                                     | On sync                                           |
| --------------------------------------------------------- | ------------------------------------------------- |
| Balance                                                   | always the bank's (from the account)              |
| Last payment, statement balance, overdue                  | always the bank's                                 |
| Rate, payment, due date, original amount, term            | the bank's, **unless you edited the debt**: then yours, with the bank filling only what you left empty |
| Name, type                                                | the bank's, unless you edited the debt            |

**Undo my changes** clears your values and syncs again, so the bank's come back.

### Stale due dates

Sandbox's `user_good` reports due dates from 2019. A due date in the past is moved
forward a month at a time to the next upcoming date and marked **est.** That's the same
`nextOccurrence()` helper the Recurring page uses.

---

## 3. The payoff math (`payoff.ts`)

Pure functions, the same idea as the recurring detector. Each month:

```
interest  = balance × APR ÷ 12
balance   = balance + interest − payment
```

`payoffEstimate()` runs that until the balance reaches zero (or 50 years pass). It powers
each debt's **"Paid off by"**. If the payment doesn't even cover the monthly interest,
the balance would grow forever, so the page says *"Payment doesn't cover interest"*.
(Sandbox's student loan does exactly this: a $25 payment on $25,000 at 5.25%.)

The unit tests check it against a textbook example: $10,000 at 6% with a $193.33
payment takes **60 months** with **$1,599.68** of interest.

### The planner: avalanche vs snowball

`planPayoff()` pays several debts together. Each month:

1. every debt gets its **minimum payment**
2. the **rest of the budget** goes to one target debt:
   - **Avalanche:** highest interest rate first. Mathematically the cheapest.
   - **Snowball:** smallest balance first. Faster first wins, which keeps many people going.
3. once a debt is paid off, its payment **rolls over** to the next one

The budget is your current payments plus the extra amount. The planner compares that
with **"Without extra"** (the same plan with $0 extra) to show the months and interest
you'd save. The tests check, for example:
- extra payments always finish sooner and cost less
- avalanche never costs more interest than snowball
- snowball really does pay the smallest balance first
- extra payments can rescue a debt whose minimum doesn't cover its interest

### Why the planner runs in the browser

The planner is a **Client Component**: moving the slider re-runs `planPayoff()`
instantly, with no request to the server. That works because the math is a pure function
on numbers already on the page. The same file is used on the server for each debt's
"Paid off by", so the two can never disagree.

### Estimated card minimums

If the bank doesn't report a card's minimum payment, ByteWollf estimates it the way many
card issuers do: interest + 1% of the balance, at least $25. The value is marked
**est.** and is never saved as if you'd entered it.

---

## 4. Security

Same rules as every phase:
- **Session:** every action calls `requireUser()`.
- **Validation (Zod):**
  - amounts are non-negative and rounded to cents
  - the APR is between 0 and 100
  - dates are real
  - the type comes from our list
- **Ownership:** every database function filters by `userId`. The test checks that
  another user can't sync, read, edit, undo or delete anyone else's debts.
- **Bank debts can't be deleted.** They belong to the bank account: hide the account
  (Accounts page) or disconnect the bank instead. Disconnecting deletes them; your own
  manual debts stay.

---

## 5. Testing it

### Unit tests

```bash
npm run test:unit
```

This runs both unit test files: recurring detection and the payoff math.

### Integration test (Plaid Sandbox)

```bash
npm run test:plaid
```

The new checks:
- one debt per card/loan account, with no duplicates on re-sync
- the card APR, the student loan details, and an estimated card minimum
- the auto loan with missing details asking for them
- filled-in details kept after a sync, then *undo* restoring the bank's
- manual debts, and bank debts being undeletable
- disconnect cleanup
- a second connection as `user_good` with full mortgage, auto loan and home equity
  details, and old due dates rolled forward
- other users being refused everywhere

### In the browser

1. Open **Loans & Debt** before connecting anything. You'll see the empty state. Click
   **Add debt** and add *Loan from Mom*: personal loan, $2,400 balance, 0%, $200/month.
   It shows *Paid off by* about a year from now.
2. On **Accounts**, connect First Platypus Bank as **`user_good` / `pass_good`**. This
   Sandbox user has full loan details. If your current First Platypus connection uses
   another username, disconnect it first.
3. Back on **Loans & Debt** you'll see the home equity line, two credit cards, the
   mortgage (marked *Overdue* by Sandbox), the student loan and the auto loan, with
   rates, payments and payoff dates.
4. The business card has no APR from the bank: click **Add details**, enter 19.99% and a
   $150 minimum. The *Edited* badge appears, and the payoff date shows. Try
   **⋯ → Undo my changes**.
5. In the **Payoff planner**, drag the slider and switch between Avalanche and Snowball.
   With $500 extra you're debt-free about six months sooner and save around $2,400 in
   interest.
6. The **Dashboard's** *Loan debt* card now shows your real monthly loan payments, and
   your own debts count in net worth.
