// JSON wire format between services. Money and times are integer strings,
// byte fields are hex. Never floating-point numbers.

import { hex, unhex } from "./encoding.js";
import { parseIntString } from "./money.js";
import type { Attestation, Funding, Quote, Stray } from "./types.js";

export interface QuoteJson {
  kind: "quote_v1";
  network_id: string;
  contract: string;
  payout_id: string;
  provider: string;
  attempt: number;
  sender: string;
  amount: string;
  fee: string;
  fiat_minor: string;
  currency: "NGN";
  terms_hash: string;
  expires_at: string;
}

export interface AttestationJson {
  kind: "paid_v1" | "bad_dest_v1";
  network_id: string;
  contract: string;
  payout_id: string;
  provider: string;
  attempt: number;
  fiat_minor: string;
  currency: "NGN";
  terms_hash: string;
  receipt_hash: string;
  paid_at: string;
  expires_at: string;
}

export const quoteToJson = (q: Quote): QuoteJson => ({
  kind: q.kind,
  network_id: hex(q.networkId),
  contract: q.contract,
  payout_id: hex(q.payoutId),
  provider: q.provider,
  attempt: q.attempt,
  sender: q.sender,
  amount: q.amount.toString(),
  fee: q.fee.toString(),
  fiat_minor: q.fiatMinor.toString(),
  currency: q.currency,
  terms_hash: hex(q.termsHash),
  expires_at: q.expiresAt.toString(),
});

function bytes32(s: unknown, what: string): Buffer {
  if (typeof s !== "string") throw new Error(`${what} must be hex`);
  const b = unhex(s);
  if (b.length !== 32) throw new Error(`${what} must be 32 bytes`);
  return b;
}

export function quoteFromJson(j: QuoteJson): Quote {
  if (j.kind !== "quote_v1") throw new Error("bad quote kind");
  if (j.currency !== "NGN") throw new Error("unsupported currency");
  return {
    kind: j.kind,
    networkId: bytes32(j.network_id, "network_id"),
    contract: j.contract,
    payoutId: bytes32(j.payout_id, "payout_id"),
    provider: j.provider,
    attempt: Number(j.attempt),
    sender: j.sender,
    amount: parseIntString(j.amount, "amount"),
    fee: parseIntString(j.fee, "fee"),
    fiatMinor: parseIntString(j.fiat_minor, "fiat_minor"),
    currency: j.currency,
    termsHash: bytes32(j.terms_hash, "terms_hash"),
    expiresAt: parseIntString(j.expires_at, "expires_at"),
  };
}

export const attestationToJson = (a: Attestation): AttestationJson => ({
  kind: a.kind,
  network_id: hex(a.networkId),
  contract: a.contract,
  payout_id: hex(a.payoutId),
  provider: a.provider,
  attempt: a.attempt,
  fiat_minor: a.fiatMinor.toString(),
  currency: a.currency,
  terms_hash: hex(a.termsHash),
  receipt_hash: hex(a.receiptHash),
  paid_at: a.paidAt.toString(),
  expires_at: a.expiresAt.toString(),
});

export function attestationFromJson(j: AttestationJson): Attestation {
  if (j.kind !== "paid_v1" && j.kind !== "bad_dest_v1") throw new Error("bad attestation kind");
  if (j.currency !== "NGN") throw new Error("unsupported currency");
  return {
    kind: j.kind,
    networkId: bytes32(j.network_id, "network_id"),
    contract: j.contract,
    payoutId: bytes32(j.payout_id, "payout_id"),
    provider: j.provider,
    attempt: Number(j.attempt),
    fiatMinor: parseIntString(j.fiat_minor, "fiat_minor"),
    currency: j.currency,
    termsHash: bytes32(j.terms_hash, "terms_hash"),
    receiptHash: bytes32(j.receipt_hash, "receipt_hash"),
    paidAt: parseIntString(j.paid_at, "paid_at"),
    expiresAt: parseIntString(j.expires_at, "expires_at"),
  };
}

/** Reference a provider uses as the bank idempotency key. */
export const transferReference = (payoutIdHex: string, attempt: number): string => `${payoutIdHex}:${attempt}`;

export interface FundingJson {
  kind: "funded_v1";
  network_id: string;
  contract: string;
  payout_id: string;
  deposit_id: string;
  amount: string;
  tx_hash: string;
  expires_at: string;
}

export interface StrayJson {
  kind: "stray_v1";
  network_id: string;
  contract: string;
  tx_hash: string;
  to: string;
  amount: string;
  expires_at: string;
}

export const fundingToJson = (f: Funding): FundingJson => ({
  kind: f.kind,
  network_id: hex(f.networkId),
  contract: f.contract,
  payout_id: hex(f.payoutId),
  deposit_id: f.depositId.toString(),
  amount: f.amount.toString(),
  tx_hash: hex(f.txHash),
  expires_at: f.expiresAt.toString(),
});

export const fundingFromJson = (j: FundingJson): Funding => ({
  kind: "funded_v1",
  networkId: bytes32(j.network_id, "network_id"),
  contract: j.contract,
  payoutId: bytes32(j.payout_id, "payout_id"),
  depositId: parseIntString(j.deposit_id, "deposit_id"),
  amount: parseIntString(j.amount, "amount"),
  txHash: bytes32(j.tx_hash, "tx_hash"),
  expiresAt: parseIntString(j.expires_at, "expires_at"),
});

export const strayToJson = (s: Stray): StrayJson => ({
  kind: s.kind,
  network_id: hex(s.networkId),
  contract: s.contract,
  tx_hash: hex(s.txHash),
  to: s.to,
  amount: s.amount.toString(),
  expires_at: s.expiresAt.toString(),
});

export const strayFromJson = (j: StrayJson): Stray => ({
  kind: "stray_v1",
  networkId: bytes32(j.network_id, "network_id"),
  contract: j.contract,
  txHash: bytes32(j.tx_hash, "tx_hash"),
  to: j.to,
  amount: parseIntString(j.amount, "amount"),
  expiresAt: parseIntString(j.expires_at, "expires_at"),
});
