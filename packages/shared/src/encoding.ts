// ScVal helpers and the hashes the contract and every client must agree on.
//
// The sealed answer and the hidden-test seal are plain SHA-256 over fixed byte
// layouts (see `seal_of` and `test_seal_of` in contracts/landed/src/lib.rs). The
// same five vectors are asserted by the Rust tests and by test/golden.test.ts,
// so the two cannot drift. Safe to bundle for the browser.

import { Address, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { QuestionRecord } from "./types.js";

export const sym = (s: string): xdr.ScVal => xdr.ScVal.scvSymbol(s);
export const u32 = (n: number): xdr.ScVal => xdr.ScVal.scvU32(n);
export const i32 = (n: number): xdr.ScVal => xdr.ScVal.scvI32(n);
/** `Option<T>`: void for none, the value itself for some. */
export const option = (v: xdr.ScVal | null | undefined): xdr.ScVal => v ?? xdr.ScVal.scvVoid();
export const u64 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "u64" });
export const i128 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "i128" });
export const bool = (b: boolean): xdr.ScVal => xdr.ScVal.scvBool(b);
export const bytes = (b: Uint8Array): xdr.ScVal => xdr.ScVal.scvBytes(Buffer.from(b));
export const addr = (a: string): xdr.ScVal => new Address(a).toScVal();

export function hex(b: Uint8Array): string {
  return Buffer.from(b).toString("hex");
}

export function unhex(s: string): Buffer {
  const clean = s.startsWith("0x") ? s.slice(2) : s;
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2 !== 0) throw new Error("bad hex");
  return Buffer.from(clean, "hex");
}

/** A contracttype struct: a map sorted by field name. */
export function structScVal(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  const keys = Object.keys(fields).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  return xdr.ScVal.scvMap(keys.map((k) => new xdr.ScMapEntry({ key: sym(k), val: fields[k]! })));
}

const sha256 = (...parts: Uint8Array[]): Buffer => Buffer.from(hash(Buffer.concat(parts.map((p) => Buffer.from(p)))));
const bytes32 = (b: Uint8Array, what: string): Buffer => {
  if (b.length !== 32) throw new Error(`${what} must be 32 bytes`);
  return Buffer.from(b);
};

/** 1 = yes, 2 = no: the byte the contract hashes. */
const answerByte = (yes: boolean): Buffer => Buffer.from([yes ? 1 : 2]);

/** Where a checker was when it took the photo. `accuracyM` 0 means no reading was given. */
export interface Reading {
  latE6: number;
  lonE6: number;
  accuracyM: number;
}

export const NO_READING: Reading = { latE6: 0, lonE6: 0, accuracyM: 0 };

const be32 = (n: number, signed: boolean): Buffer => {
  const b = Buffer.alloc(4);
  if (signed) b.writeInt32BE(n);
  else b.writeUInt32BE(n);
  return b;
};

/**
 * The sealed answer a checker sends: SHA-256 of a tag, the check, the checker (as the XDR of its
 * address value), the answer, a secret salt, the photo hash and the location reading. It names the
 * checker, so a seal copied from someone else cannot be opened, and it holds the reading, so the
 * reading cannot be swapped after sealing.
 */
export function sealHash(
  checkId: Uint8Array,
  checker: string,
  yes: boolean,
  salt: Uint8Array,
  evidence: Uint8Array,
  reading: Reading = NO_READING,
): Buffer {
  return sha256(
    Buffer.from("landed.seal.v2"),
    bytes32(checkId, "check id"),
    new Address(checker).toScVal().toXDR(),
    answerByte(yes),
    bytes32(salt, "salt"),
    bytes32(evidence, "evidence hash"),
    be32(reading.latE6, true),
    be32(reading.lonE6, true),
    be32(reading.accuracyM, false),
  );
}

/** The `seal` a hidden test carries: SHA-256 of a tag, the check, the known answer and a secret salt. */
export function testSealHash(checkId: Uint8Array, yes: boolean, salt: Uint8Array): Buffer {
  return sha256(Buffer.from("landed.test.v1"), bytes32(checkId, "check id"), answerByte(yes), bytes32(salt, "salt"));
}

/** No I, O, 0 or 1, so a handwritten code is easy to read back. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * The one-time code a checker shows in its photo. It depends on the check (whose id is random and
 * new) and the checker, so a photo taken before the check existed cannot contain it.
 */
export function oneTimeCode(checkIdHex: string, checker: string): string {
  const h = sha256(Buffer.from("landed.code.v1"), unhex(checkIdHex), Buffer.from(checker));
  let out = "";
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[h[i]! % CODE_ALPHABET.length];
  return out;
}

/** JSON with keys sorted and no spaces, so the same record always gives the same bytes. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(",")}}`;
}

/** What goes on chain for a question: SHA-256 of its canonical JSON. */
export function questionHash(q: QuestionRecord): Buffer {
  return sha256(Buffer.from(canonicalJson(q), "utf8"));
}
