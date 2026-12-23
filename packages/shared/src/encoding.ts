// Encoding of the two signed messages (Quote, Attestation).
//
// The contract hashes `msg.to_xdr(env)`. A #[contracttype] struct is an
// ScVal::Map whose entries are sorted by Symbol key, so this file builds the
// same map by hand. The golden vectors in ../golden/vectors.json are checked
// by both the Rust tests and the TypeScript tests, so the two cannot drift.

import { Address, Keypair, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { Attestation, Funding, Quote, Stray } from "./types.js";

export const sym = (s: string): xdr.ScVal => xdr.ScVal.scvSymbol(s);
export const u32 = (n: number): xdr.ScVal => xdr.ScVal.scvU32(n);
export const u64 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "u64" });
export const i128 = (n: bigint): xdr.ScVal => nativeToScVal(n, { type: "i128" });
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

export function quoteScVal(q: Quote): xdr.ScVal {
  return structScVal({
    kind: sym(q.kind),
    network_id: bytes(q.networkId),
    contract: addr(q.contract),
    payout_id: bytes(q.payoutId),
    provider: addr(q.provider),
    attempt: u32(q.attempt),
    sender: addr(q.sender),
    amount: i128(q.amount),
    fee: i128(q.fee),
    fiat_minor: i128(q.fiatMinor),
    currency: sym(q.currency),
    terms_hash: bytes(q.termsHash),
    expires_at: u64(q.expiresAt),
  });
}

export function attestationScVal(a: Attestation): xdr.ScVal {
  return structScVal({
    kind: sym(a.kind),
    network_id: bytes(a.networkId),
    contract: addr(a.contract),
    payout_id: bytes(a.payoutId),
    provider: addr(a.provider),
    attempt: u32(a.attempt),
    fiat_minor: i128(a.fiatMinor),
    currency: sym(a.currency),
    terms_hash: bytes(a.termsHash),
    receipt_hash: bytes(a.receiptHash),
    paid_at: u64(a.paidAt),
    expires_at: u64(a.expiresAt),
  });
}

export function fundingScVal(f: Funding): xdr.ScVal {
  return structScVal({
    kind: sym(f.kind),
    network_id: bytes(f.networkId),
    contract: addr(f.contract),
    payout_id: bytes(f.payoutId),
    deposit_id: u64(f.depositId),
    amount: i128(f.amount),
    tx_hash: bytes(f.txHash),
    expires_at: u64(f.expiresAt),
  });
}

export function strayScVal(s: Stray): xdr.ScVal {
  return structScVal({
    kind: sym(s.kind),
    network_id: bytes(s.networkId),
    contract: addr(s.contract),
    tx_hash: bytes(s.txHash),
    to: addr(s.to),
    amount: i128(s.amount),
    expires_at: u64(s.expiresAt),
  });
}

/** XDR of the value, exactly as `ToXdr::to_xdr` produces it in the contract. */
export function toXdrBytes(v: xdr.ScVal): Buffer {
  return Buffer.from(v.toXDR());
}

/** SHA-256 of the XDR. This 32-byte digest is what gets signed. */
export function messageHash(v: xdr.ScVal): Buffer {
  return Buffer.from(hash(toXdrBytes(v)));
}

export const quoteHash = (q: Quote): Buffer => messageHash(quoteScVal(q));
export const attestationHash = (a: Attestation): Buffer => messageHash(attestationScVal(a));

/** ed25519 signature over the 32-byte digest. `secret` is an S... seed. */
export function signDigest(secret: string, digest: Uint8Array): Buffer {
  return Buffer.from(Keypair.fromSecret(secret).sign(Buffer.from(digest)));
}

export function verifyDigest(publicKeyRaw: Uint8Array, digest: Uint8Array, sig: Uint8Array): boolean {
  return Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(publicKeyRaw))).verify(
    Buffer.from(digest),
    Buffer.from(sig),
  );
}

export const fundingHash = (f: Funding): Buffer => messageHash(fundingScVal(f));
export const strayHash = (s: Stray): Buffer => messageHash(strayScVal(s));
export const signFunding = (secret: string, f: Funding): Buffer => signDigest(secret, fundingHash(f));
export const signStray = (secret: string, s: Stray): Buffer => signDigest(secret, strayHash(s));

export const signQuote = (secret: string, q: Quote): Buffer => signDigest(secret, quoteHash(q));
export const signAttestation = (secret: string, a: Attestation): Buffer =>
  signDigest(secret, attestationHash(a));

/** Raw 32-byte ed25519 public key for an S... secret (what the contract stores). */
export function rawPublicKey(secret: string): Buffer {
  return Buffer.from(Keypair.fromSecret(secret).rawPublicKey());
}
