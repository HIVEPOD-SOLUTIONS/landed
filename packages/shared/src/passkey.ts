// Passkey (WebAuthn, ES256 / P-256) helpers. Browser-safe: no node:crypto.
//
// A browser gives us: a public key as SPKI DER, and per signature an
// authenticatorData, a clientDataJSON and a DER-encoded ECDSA signature. The
// passkey-account contract wants the public key as an uncompressed SEC1 point
// and the signature as raw r || s with a low s. These functions convert.

import { bytes, structScVal } from "./encoding.js";
import type { xdr } from "@stellar/stellar-sdk";

/** The P-256 group order and half of it (for the low-s rule). */
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const HALF_N = N >> 1n;

const toBig = (b: Uint8Array): bigint => b.reduce((a, x) => (a << 8n) | BigInt(x), 0n);
function toBytes32(v: bigint): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** SPKI DER of a P-256 key ends with the 65-byte uncompressed point 0x04 || x || y. */
export function spkiToUncompressed(spki: Uint8Array): Uint8Array {
  if (spki.length < 65) throw new Error("not a P-256 SPKI key");
  const point = spki.slice(spki.length - 65);
  if (point[0] !== 0x04) throw new Error("expected an uncompressed P-256 point");
  return point;
}

/** DER SEQUENCE { INTEGER r, INTEGER s } -> 64 raw bytes. */
export function derToRaw(der: Uint8Array): Uint8Array {
  let i = 0;
  if (der[i++] !== 0x30) throw new Error("bad DER signature");
  let len = der[i++]!;
  if (len & 0x80) i += len & 0x7f; // long-form length
  const int = (): Uint8Array => {
    if (der[i++] !== 0x02) throw new Error("bad DER integer");
    const l = der[i++]!;
    let v = der.slice(i, i + l);
    i += l;
    while (v.length > 32 && v[0] === 0) v = v.slice(1); // drop the sign padding
    if (v.length > 32) throw new Error("integer too large");
    const out = new Uint8Array(32);
    out.set(v, 32 - v.length);
    return out;
  };
  const r = int();
  const s = int();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

/** Soroban requires a normalised signature: replace s with n - s when s > n/2. */
export function lowS(raw: Uint8Array): Uint8Array {
  const s = toBig(raw.slice(32));
  if (s <= HALF_N) return raw;
  const out = new Uint8Array(64);
  out.set(raw.slice(0, 32), 0);
  out.set(toBytes32(N - s), 32);
  return out;
}

export interface PasskeyAssertion {
  authenticatorData: Uint8Array;
  clientDataJson: Uint8Array;
  /** raw r || s, low s */
  signature: Uint8Array;
}

/** The ScVal the passkey-account contract's __check_auth expects. */
export function passkeySignatureScVal(a: PasskeyAssertion): xdr.ScVal {
  return structScVal({
    authenticator_data: bytes(a.authenticatorData),
    client_data_json: bytes(a.clientDataJson),
    signature: bytes(a.signature),
  });
}

export function toBase64Url(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s: string): Uint8Array {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Turn a browser `AuthenticatorAssertionResponse` into what the contract wants. */
export function assertionFromWebAuthn(r: { authenticatorData: ArrayBuffer; clientDataJSON: ArrayBuffer; signature: ArrayBuffer }): PasskeyAssertion {
  return {
    authenticatorData: new Uint8Array(r.authenticatorData),
    clientDataJson: new Uint8Array(r.clientDataJSON),
    signature: lowS(derToRaw(new Uint8Array(r.signature))),
  };
}
