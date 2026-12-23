// M0 exit check: TypeScript must produce the same XDR, hash and signature
// as the Rust contract for the same inputs. The expected values were
// computed by contracts/landed/src/test.rs and live in golden/vectors.json.

import { readFileSync } from "node:fs";
import { StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  attestationHash,
  fundingHash,
  fundingScVal,
  signFunding,
  signStray,
  strayHash,
  strayScVal,
  attestationScVal,
  hex,
  quoteHash,
  quoteScVal,
  rawPublicKey,
  signAttestation,
  signQuote,
  toXdrBytes,
  verifyDigest,
  type Attestation,
  type Funding,
  type Stray,
  type Quote,
} from "../src/index.js";

const golden = JSON.parse(readFileSync(new URL("../golden/vectors.json", import.meta.url), "utf8")) as Record<
  string,
  string
>;

const seed = Buffer.from(golden.seed!, "hex");
const secret = StrKey.encodeEd25519SecretSeed(seed);

// Same inputs as golden_messages() in the Rust tests.
const contract = StrKey.encodeContract(Buffer.alloc(32, 0x66));
const provider = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 0x01));
const sender = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 0x02));

const quote: Quote = {
  kind: "quote_v1",
  networkId: Buffer.alloc(32, 0x11),
  contract,
  payoutId: Buffer.alloc(32, 0x22),
  provider,
  attempt: 1,
  sender,
  amount: 1_000_000_000n,
  fee: 10_000_000n,
  fiatMinor: 16_000_000n,
  currency: "NGN",
  termsHash: Buffer.alloc(32, 0x33),
  expiresAt: 1_800_000_000n,
};

const attestation: Attestation = {
  kind: "paid_v1",
  networkId: Buffer.alloc(32, 0x11),
  contract,
  payoutId: Buffer.alloc(32, 0x22),
  provider,
  attempt: 1,
  fiatMinor: 16_000_000n,
  currency: "NGN",
  termsHash: Buffer.alloc(32, 0x33),
  receiptHash: Buffer.alloc(32, 0x44),
  paidAt: 1_799_999_000n,
  expiresAt: 1_800_000_000n,
};

const funding: Funding = {
  kind: "funded_v1",
  networkId: Buffer.alloc(32, 0x11),
  contract,
  payoutId: Buffer.alloc(32, 0x22),
  depositId: 0x0102_0304_0506_0708n,
  amount: 1_010_000_000n,
  txHash: Buffer.alloc(32, 0x55),
  expiresAt: 1_800_000_000n,
};

const stray: Stray = {
  kind: "stray_v1",
  networkId: Buffer.alloc(32, 0x11),
  contract,
  txHash: Buffer.alloc(32, 0x66),
  to: sender,
  amount: 500_000_000n,
  expiresAt: 1_800_000_000n,
};

describe("golden vectors (Rust == TypeScript)", () => {
  it("encodes, hashes and signs a Funding identically (deposit-address payouts)", () => {
    expect(hex(toXdrBytes(fundingScVal(funding)))).toBe(golden.funding_xdr);
    expect(hex(fundingHash(funding))).toBe(golden.funding_hash);
    expect(hex(signFunding(secret, funding))).toBe(golden.funding_sig);
  });

  it("encodes, hashes and signs a Stray identically", () => {
    expect(hex(toXdrBytes(strayScVal(stray)))).toBe(golden.stray_xdr);
    expect(hex(strayHash(stray))).toBe(golden.stray_hash);
    expect(hex(signStray(secret, stray))).toBe(golden.stray_sig);
  });

  it("derives the same public key from the seed", () => {
    expect(hex(rawPublicKey(secret))).toBe(golden.public_key);
  });

  it("encodes a Quote to identical XDR", () => {
    expect(hex(toXdrBytes(quoteScVal(quote)))).toBe(golden.quote_xdr);
  });

  it("hashes and signs a Quote identically", () => {
    expect(hex(quoteHash(quote))).toBe(golden.quote_hash);
    expect(hex(signQuote(secret, quote))).toBe(golden.quote_sig);
  });

  it("encodes an Attestation to identical XDR", () => {
    expect(hex(toXdrBytes(attestationScVal(attestation)))).toBe(golden.att_xdr);
  });

  it("hashes and signs an Attestation identically", () => {
    expect(hex(attestationHash(attestation))).toBe(golden.att_hash);
    expect(hex(signAttestation(secret, attestation))).toBe(golden.att_sig);
  });

  it("verifies the Rust-made signatures", () => {
    const pub = Buffer.from(golden.public_key!, "hex");
    expect(verifyDigest(pub, Buffer.from(golden.quote_hash!, "hex"), Buffer.from(golden.quote_sig!, "hex"))).toBe(true);
    expect(verifyDigest(pub, Buffer.from(golden.att_hash!, "hex"), Buffer.from(golden.att_sig!, "hex"))).toBe(true);
    expect(verifyDigest(pub, Buffer.from(golden.att_hash!, "hex"), Buffer.from(golden.quote_sig!, "hex"))).toBe(false);
  });

  it("a changed field changes the hash", () => {
    expect(hex(quoteHash({ ...quote, fee: quote.fee + 1n }))).not.toBe(golden.quote_hash);
  });
});
