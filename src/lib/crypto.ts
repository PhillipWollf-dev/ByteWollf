import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Encryption for secrets we must store, such as Plaid access tokens.
 *
 * Algorithm: AES-256-GCM ("authenticated encryption"). Besides hiding the
 * value, GCM produces an auth tag, so any tampering with the stored text
 * makes decryption fail instead of silently returning garbage.
 *
 * Stored format:  v1.<iv>.<authTag>.<ciphertext>   (each part base64url)
 *  - v1   lets us rotate to a new key/algorithm later without guessing
 *         how old values were written.
 *  - iv   a fresh random 12-byte nonce for every encryption. Never reuse
 *         an IV with the same key — that breaks GCM's security.
 *
 * If the database leaks, the tokens are useless without
 * TOKEN_ENCRYPTION_KEY, which lives only in the server environment.
 */

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";

export class EncryptionNotConfiguredError extends Error {
  constructor() {
    super(
      "TOKEN_ENCRYPTION_KEY is not set. Generate one with " +
        `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" and add it to .env.`,
    );
    this.name = "EncryptionNotConfiguredError";
  }
}

function getKey(): Buffer {
  if (!env.TOKEN_ENCRYPTION_KEY) throw new EncryptionNotConfiguredError();
  return Buffer.from(env.TOKEN_ENCRYPTION_KEY, "base64");
}

export function isEncryptionConfigured() {
  return Boolean(env.TOKEN_ENCRYPTION_KEY);
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ciphertext].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, ciphertext] = stored.split(".");
  if (version !== VERSION || !iv || !tag || !ciphertext) {
    throw new Error("Unrecognized encrypted value format");
  }
  const decipher = createDecipheriv(ALGORITHM, getKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}
