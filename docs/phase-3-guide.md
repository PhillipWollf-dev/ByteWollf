# Phase 3 guide: connecting banks with Plaid

This phase lets you connect a bank through Plaid, store the connection securely, and
see your accounts and balances on the **Accounts** page. Transactions are not imported
yet: that is Phase 5. The dashboard still shows sample data until then.

![Accounts page with a connected Sandbox bank](screenshots/accounts-connected.png)

---

## 1. The big picture: how Plaid connections work

Plaid uses three different tokens. Telling them apart is the key to this whole phase.

| Token            | Who creates it        | Lifetime            | Where it may live          |
| ---------------- | --------------------- | ------------------- | -------------------------- |
| `link_token`     | Our server asks Plaid | 4 hours, single use | Browser (safe)             |
| `public_token`   | Plaid Link (browser)  | 30 minutes, single use | Browser → our server once |
| `access_token`   | Plaid, in exchange    | **Forever**         | **Server only, encrypted** |

The flow, step by step:

```
Browser                          Our server                         Plaid
───────                          ──────────                         ─────
click "Connect a bank" ───────▶  createLinkTokenAction
                                  requireUser()  ───────────────▶  /link/token/create
                      ◀───────   link_token     ◀───────────────
open Plaid Link (iframe)
user signs in AT PLAID  ───────────────────────────────────────▶  (bank login)
onSuccess(public_token)
                      ───────▶  exchangePublicTokenAction
                                  requireUser(), validate
                                  exchange       ───────────────▶  /item/public_token/exchange
                                                 ◀───────────────  access_token
                                  accounts.get, institutions.get
                                  encrypt access_token, save to DB
                      ◀───────   { institutionName, accountCount }
toast + page refresh
```

Two things to notice:

1. **The user's bank password never touches our app.** They type it into Plaid's
   window. We only ever see tokens.
2. **The `access_token` never goes to the browser.** It's the key that reads a user's
   bank data indefinitely, so it's created on the server, encrypted, and saved. Nothing
   sends it back out.

---

## 2. Files added or changed

```
prisma/schema.prisma                         + institutionLogo, institutionColor on PlaidItem
prisma/migrations/*_plaid_institution_branding/
src/lib/app-config.ts                        APP_NAME in one place (currently "ByteWollf")
src/lib/env.ts                               + PLAID_CLIENT_ID, PLAID_SECRET, PLAID_ENV, TOKEN_ENCRYPTION_KEY
src/lib/crypto.ts                            AES-256-GCM encrypt/decrypt
src/lib/plaid/client.ts                      The configured Plaid SDK client
src/lib/plaid/errors.ts                      Plaid error codes → friendly messages
src/lib/plaid/items.ts                       createLinkToken, connectItem, disconnectItem, getConnections
src/app/(app)/accounts/actions.ts            Server Actions the browser calls
src/app/(app)/accounts/page.tsx              The real Accounts page
src/components/accounts/connect-bank-button.tsx   Opens Plaid Link
src/components/accounts/institution-card.tsx      One bank + its accounts
src/components/accounts/disconnect-button.tsx     Confirmation dialog
src/components/ui/alert-dialog.tsx           (shadcn)
scripts/test-plaid-flow.ts                   npm run test:plaid
```

Every file under `src/lib/plaid/` and `src/lib/crypto.ts` starts with
`import "server-only"`. If any client component ever imports them, even by accident,
**the build fails**. That's our guard against leaking secrets into browser JavaScript.

---

## 3. Configuration (`src/lib/env.ts`)

```env
PLAID_CLIENT_ID="..."        # dashboard.plaid.com → Developers → Keys
PLAID_SECRET="..."           # the SANDBOX secret while PLAID_ENV is sandbox
PLAID_ENV="sandbox"          # "sandbox" or "production" (Trial uses production)
TOKEN_ENCRYPTION_KEY="..."   # 32 random bytes, base64
```

All four are **optional** in the schema, so the app still starts without them. If any
are missing, the Accounts page shows a notice listing exactly which ones, instead of
crashing. `TOKEN_ENCRYPTION_KEY` is checked strictly: it must decode to exactly 32
bytes, or the server refuses to start with a clear error.

None of these use the `NEXT_PUBLIC_` prefix. That prefix is what tells Next.js to
copy a variable into browser JavaScript, so leaving it off keeps them server-only.

---

## 4. Encrypting access tokens (`src/lib/crypto.ts`)

```ts
encryptSecret("access-sandbox-abc...")
// → "v1.Xk3...iv.Pq9...tag.Zm0...ciphertext"
```

- **AES-256-GCM** is "authenticated encryption". It hides the value and also adds a
  tag, so if anyone edits the stored text, decryption throws instead of returning
  garbage.
- **A fresh random IV for every value.** Encrypting the same token twice gives two
  different outputs. Reusing an IV with GCM is a serious mistake; generating one per
  call makes that impossible.
- **The `v1.` prefix** means that if we ever change the key or algorithm, we can tell
  old values from new ones.

What this protects against: if someone gets a copy of the database (a leaked backup,
for example), the tokens are useless without `TOKEN_ENCRYPTION_KEY`. That key lives
only in the server's environment.

> ⚠️ **Never change `TOKEN_ENCRYPTION_KEY` while banks are connected.** The stored
> tokens can't be decrypted with a different key, so you'd have to reconnect every
> bank. Back it up the way you back up a password.

---

## 5. The Plaid logic (`src/lib/plaid/items.ts`)

In Plaid terms, one **Item** is one login at one bank. A single Item can hold several
accounts (checking, savings, credit card...).

### `createLinkToken(userId)`

- `products: ["transactions"]`: required, because it's the core of the app. Plaid
  only shows banks that support it.
- `optional_products: ["liabilities"]`: loan and credit-card details where the bank
  supports them. Because it's optional, it never hides a bank.
- We deliberately do **not** request `auth` (account and routing numbers). This app
  never moves money, so it shouldn't hold that data. Collect the least data you need.
- `client_user_id` is our internal user id, never an email or name, so Plaid gets no
  personal details from us.

### `connectItem(userId, publicToken)`

1. Exchange the public token for an access token.
2. Fetch the accounts and the institution (name, logo, brand color) **from Plaid,
   server-side**. We don't trust the account list the browser's `onSuccess` received,
   because a malicious user could edit it.
3. **Duplicate check:** if this user already has an account at the same institution
   with the same mask, name and type, reject the connection. Connecting the same bank
   twice would double-count every balance.
4. Save the Item (with the **encrypted** token) and its accounts in one write.
5. **If any step after the exchange fails, call `item.remove`.** Otherwise we'd leave
   a live connection at Plaid that we can't use. In Production that's an Item you're
   billed for.

### `disconnectItem(userId, itemId)`

- Looks up the Item **by id AND userId**. A user can't disconnect someone else's bank
  by guessing an id: the lookup finds nothing and we say "not found".
- Calls `item.remove` at Plaid first, so the access token is revoked for good, and
  only then deletes our rows. `onDelete: Cascade` removes the accounts too.
- If Plaid says the Item is already gone (`ITEM_NOT_FOUND`), we still delete our copy.

### `getConnections(userId)`

Reads what the Accounts page shows. Its `select` lists every field explicitly, and
`encryptedAccessToken` isn't among them, so the token never leaves the database for
page rendering. Prisma `Decimal`s are converted to plain numbers here, because React
can't pass `Decimal` objects to the browser.

---

## 6. Server Actions (`src/app/(app)/accounts/actions.ts`)

`"use server"` turns each exported function into an HTTP endpoint that the browser
calls like a normal async function. **Anyone can call an endpoint**, including with
hand-crafted requests, so every action follows the same pattern:

```ts
export async function disconnectItemAction(itemId: string) {
  const user = await requireUser();          // 1. who is asking? (from the session cookie)
  const parsed = z.cuid().safeParse(itemId); // 2. is the input even plausible?
  if (!parsed.success) return { ok: false, error: "Connection not found." };
  ...disconnectItem(user.id, parsed.data)    // 3. do the work, scoped to that user
}
```

- The user id **always** comes from `requireUser()`, never from an argument.
- Actions return `{ ok: false, error }` instead of throwing. In production, Next.js
  hides thrown error messages, so returning them is how the UI gets a readable message.
- `revalidatePath("/accounts")` tells Next.js to re-render the page with fresh data
  after a change.

---

## 7. Error handling (`src/lib/plaid/errors.ts`)

Plaid errors carry an `error_code`. `toPlaidFailure()` turns it into something a person
can act on:

| Plaid code                        | What the user sees                                         |
| --------------------------------- | ---------------------------------------------------------- |
| `ITEM_LOGIN_REQUIRED`             | The bank needs you to sign in again                        |
| `INSTITUTION_DOWN` / `_NOT_RESPONDING` | The bank is having issues, try later                  |
| `PRODUCTS_NOT_SUPPORTED` / `INSTITUTION_NO_LONGER_SUPPORTED` / `NO_ACCOUNTS` | This bank or account type isn't supported |
| `INVALID_CREDENTIALS`             | Wrong bank username or password                            |
| `RATE_LIMIT_EXCEEDED`             | Too many attempts, wait a moment                           |
| `INVALID_API_KEYS`                | Server misconfiguration (check `.env`)                     |
| timeouts / anything else          | A generic "try again" message (or Plaid's own `display_message`) |

The server log records only `error_type`, `error_code`, HTTP status and Plaid's
`request_id`, **never the full error object**, because that can include request
details. The `request_id` is what Plaid support asks for if you ever need help.

Expired logins (`ITEM_LOGIN_REQUIRED`) need a "reconnect" flow, called *update mode*
in Plaid. It needs syncing to detect the problem, so it arrives in Phase 5. The
`status` column on `PlaidItem` already exists for it.

---

## 8. The browser side

### `connect-bank-button.tsx`

```
click → createLinkTokenAction() → setLinkToken(token)
      → usePlaidLink({ token }) loads Plaid's script → ready
      → useEffect: open() → user goes through Link
      → onSuccess(publicToken) → exchangePublicTokenAction(publicToken) → toast
```

We only fetch a link token when the button is clicked, not on page load. Link tokens
are single-use and expire, and most visits to the page won't connect anything.

### `institution-card.tsx`

Shows each bank's logo (Plaid sends it as base64 PNG data, so it's an `<img>` with a
`data:` URL, which `next/image` can't optimize), the account list and balances.
Credit cards and loans show what's **owed**, with a red-tinted icon. Bank accounts
show **available** money when Plaid provides it.

### `disconnect-button.tsx`

Uses an AlertDialog to confirm, because disconnecting deletes data and can't be undone.

---

## 9. Testing it

### In the browser (Sandbox)

1. `npm run dev`, sign in, open **Accounts**, click **Connect a bank**.
2. Choose **Continue without phone number** if asked, search **First Platypus Bank**,
   and pick the plain *First Platypus Bank* entry (not the OAuth ones).
3. Sign in with `user_good` / `pass_good`. If asked for a code, enter `1234`.
4. Finish the Link screens. You should see a toast and 14 test accounts.
5. Try **Connect a bank** again with the same bank. You should get "already connected".
6. Click **Disconnect** and confirm. The bank disappears.

Other Sandbox usernames simulate failures. For example, `user_bad` fails the login,
which lets you see Plaid's own error screens.

### From the terminal

```bash
npm run test:plaid
```

This runs the whole server flow against Sandbox without a browser. It connects First
Platypus Bank for a throwaway user, checks that the token is stored encrypted, checks
that duplicates are rejected and that another user can't disconnect it, then
disconnects and confirms Plaid has revoked the token. It refuses to run unless
`PLAID_ENV` is `sandbox`.

---

## 10. Sandbox → Trial → Production

- **Sandbox** (now): fake banks, unlimited, free.
- **Trial**: Plaid's free tier for real banks, a limited number of Items. Uses
  `PLAID_ENV="production"` with your production secret. Plan to switch after Phase 5,
  once transactions import, so your limited real connections are worth making.
- Only `.env` changes between them. The code is identical.
