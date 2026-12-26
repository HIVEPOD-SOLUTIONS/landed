// Account recovery: the parts the browser and the server must agree on. Safe to bundle for the browser.
//
// A passkey account made from `contracts/passkey-account-v2` can hold up to five passkeys and one RECOVERY KEY, an
// ed25519 key whose secret the owner keeps offline as a printed CODE. The code can start a recovery, and nothing
// else; a passkey of the account can cancel that during the delay. docs/RECOVERY.md has the whole design.
//
// This file holds: how a signature is written for the v2 account, the arguments of its calls, the recovery
// code (a line of text a person saves and later pastes back), and the WebAuthn "user handle" that lets a
// passkey say which account it belongs to.

import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import { bytes, option, structScVal, sym, u64 } from "./encoding.js";
import type { PasskeyAssertion } from "./passkey.js";

/** Most passkeys one account holds (`MAX_SIGNERS` in the contract). */
export const MAX_PASSKEYS = 5;
/** The shortest recovery delay the contract accepts, in seconds (`MIN_DELAY` in the contract). */
export const MIN_RECOVERY_DELAY_S = 60;

// ---------------------------------------------------------------- what the contract is given

/** The v2 account's `Signature::Passkey`: which of its passkeys signed (SHA-256 of the credential id), and what it signed. */
export function passkeySignatureV2ScVal(keyId: Uint8Array, a: PasskeyAssertion): xdr.ScVal {
  return xdr.ScVal.scvVec([
    sym("Passkey"),
    structScVal({ key_id: bytes(keyId), authenticator_data: bytes(a.authenticatorData), client_data_json: bytes(a.clientDataJson), signature: bytes(a.signature) }),
  ]);
}

/** The v2 account's `Signature::Recovery`: the recovery key's ed25519 signature over the 32-byte authorisation payload. */
export function recoverySignatureScVal(signature: Uint8Array): xdr.ScVal {
  if (signature.length !== 64) throw new Error("an ed25519 signature is 64 bytes");
  return xdr.ScVal.scvVec([sym("Recovery"), bytes(signature)]);
}

/** One passkey as the account stores it: `id` is SHA-256 of the credential id, `key` the 65-byte uncompressed P-256 point. */
export function signerScVal(id: Uint8Array, key: Uint8Array): xdr.ScVal {
  if (id.length !== 32) throw new Error("a passkey id is 32 bytes");
  if (key.length !== 65 || key[0] !== 4) throw new Error("a passkey key is a 65-byte uncompressed P-256 point");
  return structScVal({ id: bytes(id), key: bytes(key) });
}

/** The recovery key (32 raw bytes) and how many seconds a started recovery waits. */
export function recoveryScVal(key: Uint8Array, delaySeconds: number): xdr.ScVal {
  if (key.length !== 32) throw new Error("a recovery key is 32 bytes");
  if (!Number.isInteger(delaySeconds) || delaySeconds < MIN_RECOVERY_DELAY_S) throw new Error(`a recovery delay is at least ${MIN_RECOVERY_DELAY_S} seconds`);
  return structScVal({ key: bytes(key), delay: u64(BigInt(delaySeconds)) });
}

/** `Option<Recovery>` for a call or a constructor. */
export const optionalRecoveryScVal = (key: Uint8Array | null, delaySeconds: number): xdr.ScVal => option(key ? recoveryScVal(key, delaySeconds) : null);

// ---------------------------------------------------------------- the recovery code

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(b: Uint8Array): string {
  let out = "";
  let bits = 0;
  let acc = 0;
  for (const x of b) {
    acc = (acc << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

/** Null when `s` has a character outside the base32 alphabet. */
export function base32Decode(s: string): Uint8Array | null {
  const out: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const ch of s) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((acc >>> (bits - 8)) & 255);
      bits -= 8;
    }
    acc &= (1 << bits) - 1;
  }
  return Uint8Array.from(out);
}

function crc32(b: Uint8Array): number {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

export const RECOVERY_CODE_PREFIX = "LANDED-RECOVERY-1";
const SEED_CHARS = 52; // 32 bytes in base32, no padding

/** Four characters that catch a mistyped or misread code. Not a secret and not security: only a typo guard. */
function checkOf(account: string, seed: Uint8Array): string {
  const c = crc32(Uint8Array.from([...new TextEncoder().encode(`${RECOVERY_CODE_PREFIX}:${account}:`), ...seed]));
  return base32Encode(Uint8Array.from([(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255])).slice(0, 4);
}

/** 32 random bytes: the recovery key's secret. Never leaves the browser that made it, except as the code a person saves. */
export function newRecoverySeed(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

export function recoveryKeypair(seed: Uint8Array): Keypair {
  if (seed.length !== 32) throw new Error("a recovery seed is 32 bytes");
  return Keypair.fromRawEd25519Seed(Buffer.from(seed));
}

/** The 32-byte public half: what the account stores. */
export const recoveryPublicKey = (seed: Uint8Array): Uint8Array => new Uint8Array(recoveryKeypair(seed).rawPublicKey());

/** The line a person saves: `LANDED-RECOVERY-1:<account>:<secret in groups of four>:<check>`. */
export function formatRecoveryCode(account: string, seed: Uint8Array): string {
  if (!StrKey.isValidContract(account)) throw new Error("a recovery code names a contract account (C…)");
  if (seed.length !== 32) throw new Error("a recovery seed is 32 bytes");
  const secret = (base32Encode(seed).match(/.{1,4}/g) ?? []).join("-");
  return `${RECOVERY_CODE_PREFIX}:${account}:${secret}:${checkOf(account, seed)}`;
}

export type ParsedRecoveryCode = { ok: true; account: string; seed: Uint8Array } | { ok: false; reason: string };

/**
 * Read a recovery code back from whatever a person pasted: the one line, or the whole saved file. Case, spaces,
 * line breaks and the dashes between groups do not matter. A typo is caught by the check, not guessed at.
 */
export function parseRecoveryCode(text: string): ParsedRecoveryCode {
  // Dashes (and the look-alikes a messaging app or a word processor swaps in) only group the characters: drop them all.
  const flat = text.normalize("NFKC").replace(/[\s​-‍﻿"'`\-‐-―−﹘﹣－]/g, "").toUpperCase();
  const at = flat.indexOf(RECOVERY_CODE_PREFIX.replace(/-/g, ""));
  if (at < 0) return { ok: false, reason: `That is not a Landed recovery code. Paste the whole line that starts with ${RECOVERY_CODE_PREFIX}.` };
  const parts = flat.slice(at).split(":");
  if (parts.length < 4) return { ok: false, reason: "The recovery code is cut short. Paste the whole line, with its four parts." };
  const [, account, secret, check] = parts as [string, string, string, string];
  if (!StrKey.isValidContract(account)) return { ok: false, reason: "The account address in the recovery code is not valid. Look at it again." };
  if (secret.length !== SEED_CHARS) return { ok: false, reason: "The secret part of the recovery code is the wrong length. Look at it again." };
  const seed = base32Decode(secret);
  if (!seed || seed.length !== 32) return { ok: false, reason: "The secret part of the recovery code has a character it cannot have. Look at it again." };
  if (check.slice(0, 4) !== checkOf(account, seed)) return { ok: false, reason: "The recovery code has a typo: its check does not match. Look at each character again." };
  return { ok: true, account, seed };
}

// ---------------------------------------------------------------- the passkey's user handle

/**
 * WebAuthn lets a passkey carry a "user handle" and returns it at sign-in. A passkey made to be an extra signer of an
 * existing account carries that account's address, so signing in finds the account without the server keeping a list.
 * The handle is 56 characters of address, a colon and seven random bytes, so two passkeys on one device never replace each other
 * (an authenticator replaces a passkey that has the same site and the same user handle).
 */
export function accountUserHandle(account: string, random: Uint8Array = crypto.getRandomValues(new Uint8Array(7))): Uint8Array {
  if (!StrKey.isValidContract(account)) throw new Error("a user handle names a contract account (C…)");
  if (random.length !== 7) throw new Error("seven random bytes");
  return Uint8Array.from([...new TextEncoder().encode(account), 0x3a, ...random]);
}

/** The account a user handle names, or null when it is anything else (a passkey made before this existed has random bytes). */
export function accountFromUserHandle(handle: Uint8Array | null | undefined): string | null {
  if (!handle || handle.length < 56) return null;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(handle.slice(0, 56));
  return StrKey.isValidContract(text) ? text : null;
}
