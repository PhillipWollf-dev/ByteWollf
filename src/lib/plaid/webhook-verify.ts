import { createHash, timingSafeEqual } from "node:crypto";
import { decodeProtectedHeader, importJWK, jwtVerify, type JWK } from "jose";

/**
 * Proves a webhook really came from Plaid and wasn't changed on the way.
 *
 * Anyone on the internet can POST to /api/plaid/webhook, so we never act
 * on a request until this passes. Plaid signs every webhook:
 *
 *  1. The `Plaid-Verification` header holds a JWT signed with ES256.
 *  2. Its header names the signing key (`kid`); we fetch that public key
 *     from Plaid (with our API keys) and check the signature.
 *  3. The JWT was issued in the last 5 minutes (`iat`), so an old,
 *     captured webhook can't be replayed later.
 *  4. Its `request_body_sha256` claim matches a SHA-256 of the body we
 *     received, so the body wasn't changed.
 *
 * https://plaid.com/docs/api/webhooks/webhook-verification/
 *
 * Pure apart from the injected `fetchKey`, which is what lets the unit
 * tests run with their own keys.
 */

export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

export type PlaidJWK = JWK & { expired_at?: number | null };
export type KeyFetcher = (kid: string) => Promise<PlaidJWK | null>;

const MAX_AGE = "5m";

export async function verifyPlaidWebhook(
  rawBody: string,
  token: string | null,
  fetchKey: KeyFetcher,
  now: Date = new Date(),
): Promise<void> {
  if (!token) throw new WebhookVerificationError("missing Plaid-Verification header");

  let header;
  try {
    header = decodeProtectedHeader(token);
  } catch {
    throw new WebhookVerificationError("malformed token");
  }
  // Only ES256. Accepting whatever `alg` the token claims is a classic JWT hole.
  if (header.alg !== "ES256") throw new WebhookVerificationError("unexpected algorithm");
  if (!header.kid) throw new WebhookVerificationError("missing key id");

  const jwk = await fetchKey(header.kid);
  if (!jwk) throw new WebhookVerificationError("unknown key");
  if (jwk.expired_at) throw new WebhookVerificationError("key has expired");

  let payload;
  try {
    const key = await importJWK({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, "ES256");
    ({ payload } = await jwtVerify(token, key, { algorithms: ["ES256"], maxTokenAge: MAX_AGE, currentDate: now }));
  } catch {
    throw new WebhookVerificationError("bad signature or token too old");
  }

  const claimed = payload.request_body_sha256;
  if (typeof claimed !== "string") throw new WebhookVerificationError("missing body hash");
  const actual = createHash("sha256").update(rawBody, "utf8").digest("hex");
  // Constant-time comparison: don't leak how many characters matched.
  const a = Buffer.from(actual, "utf8");
  const b = Buffer.from(claimed, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new WebhookVerificationError("body hash mismatch");
}
