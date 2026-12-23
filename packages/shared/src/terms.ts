// terms_hash = SHA-256(random 32-byte salt + canonical JSON of the details).
// The salt matters: a plain hash of an account number can be guessed. Only the
// hash goes on chain. The details and salt stay off chain, encrypted at rest.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Currency, Recipient } from "./types.js";

export interface TermsDetails {
  recipient: Recipient;
  fiat_minor: string;
  currency: Currency;
}

/** Canonical JSON: keys sorted at every level, no whitespace. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

export function newSalt(): Buffer {
  return randomBytes(32);
}

export function termsHash(salt: Uint8Array, details: TermsDetails): Buffer {
  return createHash("sha256")
    .update(Buffer.from(salt))
    .update(Buffer.from(canonicalJson(details), "utf8"))
    .digest();
}

// --- Encryption at rest for stored recipient details (AES-256-GCM) ---------

export function encryptJson(key: Buffer, value: unknown): string {
  if (key.length !== 32) throw new Error("encryption key must be 32 bytes");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(canonicalJson(value), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}

export function decryptJson<T>(key: Buffer, blob: string): T {
  const raw = Buffer.from(blob, "base64");
  const d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8")) as T;
}
