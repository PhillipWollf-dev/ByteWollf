/**
 * Unit tests for Plaid webhook verification and handling plans.
 * No Plaid, no database: the tests sign webhooks with their own key pair.
 *
 * Run:  npm run test:webhooks
 */
import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { planWebhook } from "@/lib/plaid/webhook-plan";
import { verifyPlaidWebhook, type PlaidJWK } from "@/lib/plaid/webhook-verify";

let failures = 0;
const check = (ok: boolean, label: string, detail?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail !== undefined ? `  → ${JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};

async function rejects(promise: Promise<unknown>, label: string, expected?: string) {
  try {
    await promise;
    check(false, label, "was accepted");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    check(expected === undefined || message.includes(expected), label, message);
  }
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

async function main() {
  // A stand-in for Plaid's signing key, served by a fake key fetcher.
  const plaid = await generateKeyPair("ES256", { extractable: true });
  const impostor = await generateKeyPair("ES256", { extractable: true });
  const publicJwk = { ...(await exportJWK(plaid.publicKey)), kid: "plaid-key-1", alg: "ES256", expired_at: null } as PlaidJWK;
  const keys = new Map<string, PlaidJWK>([
    ["plaid-key-1", publicJwk],
    ["old-key", { ...publicJwk, kid: "old-key", expired_at: 1_700_000_000 }],
  ]);
  const fetchKey = async (kid: string) => keys.get(kid) ?? null;

  const body = JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "item-123" });
  const now = new Date();
  const sign = (opts: { key?: CryptoKey; kid?: string; bodyHash?: string; iat?: number } = {}) =>
    new SignJWT({ request_body_sha256: opts.bodyHash ?? sha256(body) })
      .setProtectedHeader({ alg: "ES256", kid: opts.kid ?? "plaid-key-1", typ: "JWT" })
      .setIssuedAt(opts.iat ?? Math.floor(now.getTime() / 1000))
      .sign(opts.key ?? plaid.privateKey);

  // ── Verification ──────────────────────────────────────────────────
  try {
    await verifyPlaidWebhook(body, await sign(), fetchKey, now);
    check(true, "a correctly signed webhook is accepted");
  } catch (error) {
    check(false, "a correctly signed webhook is accepted", String(error));
  }

  await rejects(verifyPlaidWebhook(body, null, fetchKey, now), "no signature header → rejected", "missing");
  await rejects(verifyPlaidWebhook(body, "not-a-jwt", fetchKey, now), "garbage header → rejected", "malformed");
  await rejects(verifyPlaidWebhook(body + " ", await sign(), fetchKey, now), "body changed after signing → rejected", "hash mismatch");
  await rejects(
    verifyPlaidWebhook(body.replace("item-123", "item-999"), await sign(), fetchKey, now),
    "item id swapped in the body → rejected",
    "hash mismatch",
  );
  await rejects(verifyPlaidWebhook(body, await sign({ key: impostor.privateKey }), fetchKey, now), "signed with someone else's key → rejected", "bad signature");
  await rejects(verifyPlaidWebhook(body, await sign({ kid: "nope" }), fetchKey, now), "unknown key id → rejected", "unknown key");
  await rejects(verifyPlaidWebhook(body, await sign({ kid: "old-key" }), fetchKey, now), "expired Plaid key → rejected", "expired");
  await rejects(
    verifyPlaidWebhook(body, await sign({ iat: Math.floor(now.getTime() / 1000) - 6 * 60 }), fetchKey, now),
    "webhook older than 5 minutes (replay) → rejected",
    "too old",
  );

  // "alg: none" and HMAC tokens must never be accepted, whatever they claim.
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "none", kid: "plaid-key-1" })}.${b64({ request_body_sha256: sha256(body), iat: Math.floor(now.getTime() / 1000) })}.`;
  await rejects(verifyPlaidWebhook(body, unsigned, fetchKey, now), "unsigned token (alg: none) → rejected", "algorithm");
  const hmac = `${b64({ alg: "HS256", kid: "plaid-key-1" })}.${b64({ request_body_sha256: sha256(body) })}.c2ln`;
  await rejects(verifyPlaidWebhook(body, hmac, fetchKey, now), "HMAC token → rejected", "algorithm");

  // ── Plans ─────────────────────────────────────────────────────────
  const plan = (type: string, code: string, extra: object = {}) => planWebhook({ webhook_type: type, webhook_code: code, item_id: "i", ...extra });

  const sync = plan("TRANSACTIONS", "SYNC_UPDATES_AVAILABLE");
  check(sync.kind === "act" && sync.sync && !sync.status, "new transactions → queue a sync");
  check(plan("TRANSACTIONS", "HISTORICAL_UPDATE").kind === "act", "older transaction webhooks → sync too");
  check(plan("TRANSACTIONS", "RECURRING_TRANSACTIONS_UPDATE").kind === "ignore", "Plaid recurring updates are ignored (we detect our own)");
  check(plan("LIABILITIES", "DEFAULT_UPDATE").kind === "act", "liabilities update → sync");

  const login = plan("ITEM", "ERROR", { error: { error_code: "ITEM_LOGIN_REQUIRED" } });
  check(login.kind === "act" && login.status === "LOGIN_REQUIRED" && !login.sync, "expired login → LOGIN_REQUIRED, no sync");
  check(plan("ITEM", "ERROR", { error: { error_code: "INSTITUTION_DOWN" } }).kind === "ignore", "bank temporarily down → no status change");

  const repaired = plan("ITEM", "LOGIN_REPAIRED");
  check(repaired.kind === "act" && repaired.status === "ACTIVE" && repaired.errorCode === null && repaired.sync, "login repaired → ACTIVE and sync");

  const expiring = plan("ITEM", "PENDING_EXPIRATION", { consent_expiration_time: "2027-01-01T00:00:00Z" });
  check(
    expiring.kind === "act" && expiring.status === "PENDING_EXPIRATION" && expiring.consentExpiresAt?.toISOString() === "2027-01-01T00:00:00.000Z",
    "consent expiring → PENDING_EXPIRATION with the date",
  );
  const revoked = plan("ITEM", "USER_PERMISSION_REVOKED");
  check(revoked.kind === "act" && revoked.status === "REVOKED" && !revoked.sync, "user revoked access → REVOKED");
  check(plan("ITEM", "WEBHOOK_UPDATE_ACKNOWLEDGED").kind === "ignore", "webhook URL change acknowledgement is ignored");
  check(plan("AUTH", "AUTOMATICALLY_VERIFIED").kind === "ignore", "products we don't use are ignored");

  console.log(failures === 0 ? "\nAll webhook tests passed." : `\n${failures} webhook test(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
