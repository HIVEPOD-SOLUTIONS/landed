import { randomBytes } from "node:crypto";
import { Account, Address, Keypair, Networks, Operation, StrKey, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, decodePaymentSignatureHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequirements, SettleResponse, VerifyResponse } from "@x402/core/types";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme as StellarClientScheme } from "@x402/stellar/exact/client";
import { ExactStellarScheme as StellarServerScheme } from "@x402/stellar/exact/server";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { UsageError, buildPayingClient, parseArgs } from "../../../scripts/agent.js";
import { LIMITS } from "../src/logic.js";
import {
  CONSENT_MESSAGE,
  MAX_TIMEOUT_SECONDS,
  X402Refusal,
  X402_ROUTE,
  authIdentity,
  buildPaymentRequired,
  buildRequirement,
  DEFAULT_MAX_TRANSACTION_FEE_STROOPS,
  createLandedFacilitator,
  createLandedScheme,
  decodePaymentSignature,
  encodePaymentRequired,
  encodePaymentResponse,
  parseAgentCheckBody,
  readBodyCapped,
  registerX402,
  requirementMatches,
  type X402Deps,
  type X402FacilitatorLike,
  type X402Limits,
} from "../src/x402.js";
import { ONE } from "./helpers.js";

// Everything here is fake. The payments are shaped like real x402 payments (a Soroban transfer with the
// payer's authorisation entry and nonce) but are not signed and never touch a network. The facilitator
// is a stand-in, except in the last test, which only builds the real one and lists what it supports.

const PASSPHRASE = Networks.TESTNET;
const BASE = "http://localhost:4000";
const URL_ = `${BASE}${X402_ROUTE}`;
const GATEWAY = Keypair.random().publicKey();
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 0x22));
const CHECK_ID = "ab".repeat(32);
const CREATE_TX = "c".repeat(64);
const PAY_TX = "d".repeat(64);
const EXPLORER = `https://stellar.expert/explorer/testnet/tx/${CREATE_TX}`;
const NULL_ACCOUNT = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));
const SECRET_LOOKING = /\bS[A-Z2-7]{55}\b/;

const GOOD = { question: "Is the roof on at plot 14?", place: "Plot 14, Lekki", zone: 1, consent: true };

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}
const deferred = <T = void,>(): Deferred<T> => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A payment shaped like the real thing: a transfer(payer, gateway, amount) with the payer's auth entry. */
function payment(requirement: PaymentRequirements, o: { payer?: string; nonce?: string; envelopeFee?: string; accepted?: PaymentRequirements } = {}) {
  const payer = o.payer ?? Keypair.random().publicKey();
  const nonce = o.nonce ?? BigInt.asIntN(64, BigInt(`0x${randomBytes(8).toString("hex")}`)).toString();
  const args = [nativeToScVal(payer, { type: "address" }), nativeToScVal(requirement.payTo, { type: "address" }), nativeToScVal(requirement.amount, { type: "i128" })];
  const invoke = new xdr.InvokeContractArgs({ contractAddress: Address.fromString(requirement.asset).toScAddress(), functionName: "transfer", args });
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: Address.fromString(payer).toScAddress(), nonce: xdr.Int64.fromString(nonce), signatureExpirationLedger: 5000, signature: xdr.ScVal.scvVoid() }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invoke), subInvocations: [] }),
  });
  const op = Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), auth: [entry] });
  const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), { fee: o.envelopeFee ?? "100", networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(60).build();
  const body: PaymentPayload = { x402Version: 2, resource: { url: URL_ }, accepted: o.accepted ?? requirement, payload: { transaction: tx.toXDR() } };
  return { payer, nonce, body, header: encodePaymentSignatureHeader(body) };
}

class FakeFacilitator implements X402FacilitatorLike {
  verified: Array<{ payload: PaymentPayload; requirements: PaymentRequirements }> = [];
  settled: Array<{ payload: PaymentPayload; requirements: PaymentRequirements }> = [];
  constructor(private order: string[]) {}
  onVerify: (p: PaymentPayload, r: PaymentRequirements) => Promise<VerifyResponse> = async (p) => ({ isValid: true, payer: authIdentity(p, PASSPHRASE).payer ?? undefined });
  onSettle: (p: PaymentPayload, r: PaymentRequirements) => Promise<SettleResponse> = async (p, r) => ({ success: true, transaction: PAY_TX, network: r.network, payer: authIdentity(p, PASSPHRASE).payer ?? undefined });
  async verify(payload: PaymentPayload, requirements: PaymentRequirements) {
    this.order.push("verify");
    this.verified.push({ payload, requirements });
    return this.onVerify(payload, requirements);
  }
  async settle(payload: PaymentPayload, requirements: PaymentRequirements) {
    this.order.push("settle");
    this.settled.push({ payload, requirements });
    return this.onSettle(payload, requirements);
  }
}

function setup(o: { deps?: Partial<X402Deps>; limits?: Partial<X402Limits>; now?: () => number } = {}) {
  const order: string[] = [];
  const created: Array<{ body: Record<string, unknown>; payer: string; fee: bigint }> = [];
  const logs: string[] = [];
  const facilitator = new FakeFacilitator(order);
  const deps: X402Deps = {
    network: "stellar:testnet",
    asset: TOKEN,
    tokenCode: "tUSDC",
    gateway: GATEWAY,
    facilitatorSecret: Keypair.random().secret(),
    rpcUrl: "https://rpc.invalid",
    publicBaseUrl: () => BASE,
    feeRange: async () => ({ min: 1n * ONE, max: 100n * ONE, default: 2n * ONE }),
    validate: async (body) => ({ ok: true, fee: BigInt(String(body.fee)) }),
    createCheck: async (body, payer, fee) => {
      order.push("create");
      created.push({ body, payer, fee });
      return { checkId: CHECK_ID, txHash: CREATE_TX, ledger: 777, explorerUrl: EXPLORER };
    },
    gatewayBalance: async () => 1000n * ONE,
    log: (line) => logs.push(line),
    ...o.deps,
  };
  const app = new Hono();
  registerX402(app, deps, { facilitator, limits: o.limits, now: o.now });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    Promise.resolve(app.request(URL_, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
  // What the server asks for the default fee: what a well-behaved client pays.
  const requirement = (fee = 2n * ONE) => buildRequirement(deps, fee);
  return { app, deps, order, created, logs, facilitator, post, requirement };
}

const REQ = buildRequirement({ network: "stellar:testnet", asset: TOKEN, gateway: GATEWAY }, 2n * ONE);

// ---------------------------------------------------------------- pure helpers

describe("headers", () => {
  it("round-trips the 402 challenge, and the stock x402 decoder reads it", () => {
    const pr = buildPaymentRequired({ url: URL_, description: "d", mimeType: "application/json" }, REQ, "Payment required");
    const header = encodePaymentRequired(pr);
    expect(header).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(JSON.parse(Buffer.from(header, "base64").toString("utf8"))).toEqual(pr);
    expect(decodePaymentRequiredHeader(header)).toEqual(pr);
  });

  it("reads a payment header made by the stock client, and refuses junk", () => {
    const p = payment(REQ);
    expect(decodePaymentSignature(p.header)).toEqual(p.body);
    expect(decodePaymentSignatureHeader(p.header)).toEqual(p.body);
    for (const junk of ["", "not base64!!", Buffer.from("[1,2]").toString("base64"), Buffer.from("nope").toString("base64")]) expect(decodePaymentSignature(junk)).toBeNull();
  });

  it("round-trips the settlement result", () => {
    const settled: SettleResponse = { success: true, transaction: PAY_TX, network: "stellar:testnet", payer: "GABC" };
    expect(decodePaymentResponseHeader(encodePaymentResponse(settled))).toEqual(settled);
  });
});

describe("the requirement", () => {
  it("asks for an exact token transfer to the gateway, with the network fee sponsored", () => {
    expect(REQ).toEqual({ scheme: "exact", network: "stellar:testnet", asset: TOKEN, amount: "20000000", payTo: GATEWAY, maxTimeoutSeconds: MAX_TIMEOUT_SECONDS, extra: { areFeesSponsored: true } });
    expect(MAX_TIMEOUT_SECONDS).toBe(120);
  });

  it("matches what the client echoes, even with fields added to extra, and nothing else", () => {
    expect(requirementMatches(REQ, { ...REQ })).toBe(true);
    expect(requirementMatches(REQ, { ...REQ, extra: { areFeesSponsored: true, note: "mine" } })).toBe(true);
    expect(requirementMatches(REQ, { ...REQ, amount: "10000000" })).toBe(false);
    expect(requirementMatches(REQ, { ...REQ, payTo: Keypair.random().publicKey() })).toBe(false);
    expect(requirementMatches(REQ, { ...REQ, asset: StrKey.encodeContract(Buffer.alloc(32, 1)) })).toBe(false);
    expect(requirementMatches(REQ, { ...REQ, network: "stellar:pubnet" })).toBe(false);
    expect(requirementMatches(REQ, { ...REQ, maxTimeoutSeconds: 600 })).toBe(false);
    expect(requirementMatches(REQ, { ...REQ, extra: { areFeesSponsored: false } })).toBe(false);
    expect(requirementMatches(REQ, { ...REQ, extra: {} })).toBe(false);
    expect(requirementMatches(REQ, null)).toBe(false);
    expect(requirementMatches(REQ, "nope")).toBe(false);
  });
});

describe("parseAgentCheckBody", () => {
  it("tidies text and keeps what was asked for", () => {
    const r = parseAgentCheckBody({ question: "  Is   the roof\non?  ", place: " Plot 14,\tLekki ", zone: "1", consent: true, fee: "30000000", private: true, location: { lat: 6.44, lon: 3.47, radius_m: 80 }, place_id: "plot-14" });
    expect(r).toEqual({
      ok: true,
      fee: 30000000n,
      body: { question: "Is the roof on?", place: "Plot 14, Lekki", zone: 1, consent: true, fee: "30000000", private: true, location: { lat: 6.44, lon: 3.47, radius_m: 80 }, place_id: "plot-14" },
    });
  });

  it("treats null optional fields as not given, and leaves the fee for the server to default", () => {
    const r = parseAgentCheckBody({ ...GOOD, fee: null, private: null, location: null, place_id: null });
    expect(r).toEqual({ ok: true, fee: null, body: { ...GOOD, question: GOOD.question, place: GOOD.place } });
  });

  const bad: Array<[string, unknown, string, string]> = [
    ["null", null, "bad_request", "JSON object"],
    ["an array", [GOOD], "bad_request", "JSON object"],
    ["a string", "hello", "bad_request", "JSON object"],
    ["no question", { ...GOOD, question: undefined }, "bad_request", "yes/no question"],
    ["a question that is not text", { ...GOOD, question: 42 }, "bad_request", "yes/no question"],
    ["a blank question", { ...GOOD, question: " \n\t " }, "bad_request", "yes/no question"],
    ["a question that is too long", { ...GOOD, question: "x".repeat(LIMITS.question + 1) }, "bad_request", "yes/no question"],
    ["no place", { ...GOOD, place: undefined }, "bad_request", "where to go"],
    ["a place that is too long", { ...GOOD, place: "p".repeat(LIMITS.place + 1) }, "bad_request", "where to go"],
    ["no zone", { ...GOOD, zone: undefined }, "bad_request", "zone"],
    ["a zone that is not a number", { ...GOOD, zone: "north" }, "bad_request", "zone"],
    ["a fractional zone", { ...GOOD, zone: 1.5 }, "bad_request", "zone"],
    ["a negative zone", { ...GOOD, zone: -1 }, "bad_request", "zone"],
    ["no consent", { ...GOOD, consent: undefined }, "consent_required", CONSENT_MESSAGE],
    ["consent false", { ...GOOD, consent: false }, "consent_required", CONSENT_MESSAGE],
    ['consent as the text "true"', { ...GOOD, consent: "true" }, "consent_required", CONSENT_MESSAGE],
    ["a field we do not know", { ...GOOD, requester: Keypair.random().publicKey() }, "bad_request", "Unknown field: requester"],
    ["two fields we do not know", { ...GOOD, a: 1, b: 2 }, "bad_request", "Unknown fields: a, b"],
    ["a fee that is a number", { ...GOOD, fee: 20000000 }, "bad_request", "integer string"],
    ["a fee with decimals", { ...GOOD, fee: "2.5" }, "bad_request", "integer string"],
    ["a negative fee", { ...GOOD, fee: "-5" }, "bad_request", "integer string"],
    ["a zero fee", { ...GOOD, fee: "0" }, "bad_request", "integer string"],
    ["a fee with a leading zero", { ...GOOD, fee: "0100" }, "bad_request", "integer string"],
    ["a fee with 31 digits", { ...GOOD, fee: "1".repeat(31) }, "bad_request", "integer string"],
    ["private as text", { ...GOOD, private: "yes" }, "bad_request", "private"],
    ["a location that is not an object", { ...GOOD, location: "6.4,3.4" }, "bad_request", "location must be"],
    ["a location with no radius", { ...GOOD, location: { lat: 6.4, lon: 3.4 } }, "bad_request", "location must be"],
    ["a location with an extra key", { ...GOOD, location: { lat: 6.4, lon: 3.4, radius_m: 50, alt: 3 } }, "bad_request", "location must be"],
    ["a latitude over 90", { ...GOOD, location: { lat: 91, lon: 3.4, radius_m: 50 } }, "bad_request", "location.lat"],
    ["a longitude under -180", { ...GOOD, location: { lat: 6.4, lon: -181, radius_m: 50 } }, "bad_request", "location.lon"],
    ["a latitude that is text", { ...GOOD, location: { lat: "6.4", lon: 3.4, radius_m: 50 } }, "bad_request", "location.lat"],
    ["a radius of zero", { ...GOOD, location: { lat: 6.4, lon: 3.4, radius_m: 0 } }, "bad_request", "location.radius_m"],
    ["a radius over 100 km", { ...GOOD, location: { lat: 6.4, lon: 3.4, radius_m: 100_001 } }, "bad_request", "location.radius_m"],
    ["a place_id with a path in it", { ...GOOD, place_id: "../etc" }, "bad_request", "place_id"],
  ];
  it.each(bad)("refuses %s", (_name, body, error, includes) => {
    const r = parseAgentCheckBody(body);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.status).toBe(400);
    expect(r.error).toBe(error);
    expect(r.message).toContain(includes);
  });

  it("does not echo a hostile field name in full", () => {
    const r = parseAgentCheckBody({ ...GOOD, ["x\u0000".repeat(100)]: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeLessThan(300);
  });
});

describe("authIdentity", () => {
  it("reads the payer and the nonce from the authorisation entry", () => {
    const p = payment(REQ, { nonce: "-1234567890123456789" });
    expect(authIdentity(p.body, PASSPHRASE)).toEqual({ payer: p.payer, nonces: [`${p.payer}:-1234567890123456789`] });
  });

  it("gives the same nonce in a different transaction, which is why replay protection keys on it", () => {
    const a = payment(REQ, { payer: Keypair.random().publicKey(), nonce: "99" });
    const b = payment(REQ, { payer: a.payer, nonce: "99", envelopeFee: "777" });
    expect(a.header).not.toBe(b.header);
    expect(authIdentity(a.body, PASSPHRASE)).toEqual(authIdentity(b.body, PASSPHRASE));
  });

  it("reads the newer CAP-71 credential shape the same way", () => {
    const payer = Keypair.random().publicKey();
    const v1 = payment(REQ, { payer, nonce: "7" });
    const tx = TransactionBuilder.fromXDR(v1.body.payload.transaction as string, PASSPHRASE);
    const op = (tx as unknown as { operations: Array<{ func: xdr.HostFunction; auth: xdr.SorobanAuthorizationEntry[] }> }).operations[0]!;
    const entry = op.auth[0]!;
    const asV2 = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
        new xdr.SorobanAddressCredentials({ address: Address.fromString(payer).toScAddress(), nonce: xdr.Int64.fromString("7"), signatureExpirationLedger: 5000, signature: xdr.ScVal.scvVoid() }),
      ),
      rootInvocation: entry.rootInvocation,
    });
    const rebuilt = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), { fee: "100", networkPassphrase: PASSPHRASE }).addOperation(Operation.invokeHostFunction({ func: op.func, auth: [asV2] })).setTimeout(60).build();
    expect(authIdentity({ payload: { transaction: rebuilt.toXDR() } }, PASSPHRASE)).toEqual({ payer, nonces: [`${payer}:7`] });
  });

  it("says nothing about payloads it cannot read", () => {
    for (const junk of [null, undefined, {}, { payload: {} }, { payload: { transaction: 5 } }, { payload: { transaction: "AAAA" } }]) {
      expect(authIdentity(junk, PASSPHRASE)).toEqual({ payer: null, nonces: [] });
    }
  });
});

describe("readBodyCapped", () => {
  it("stops reading at the limit even with no content-length", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(600));
        c.enqueue(new Uint8Array(600));
        c.close();
      },
    });
    const req = new Request(URL_, { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await readBodyCapped(req, 1000)).toEqual({ ok: false, reason: "too_large" });
    expect(await readBodyCapped(new Request(URL_, { method: "POST", body: "hello" }), 1000)).toEqual({ ok: true, text: "hello" });
  });
});

// ---------------------------------------------------------------- asking: the 402

describe("asking for a price", () => {
  it("answers 402 with the price in PAYMENT-REQUIRED and the same JSON in the body", async () => {
    const t = setup();
    const res = await t.post(GOOD);
    expect(res.status).toBe(402);
    const header = res.headers.get("PAYMENT-REQUIRED")!;
    expect(header).toBeTruthy();
    const decoded = decodePaymentRequiredHeader(header);
    expect(decoded.x402Version).toBe(2);
    expect(decoded.error).toBe("Payment required");
    expect(decoded.resource).toMatchObject({ url: URL_, mimeType: "application/json" });
    expect(decoded.resource.description).toContain("2.00 tUSDC");
    expect(decoded.resource.description).toMatch(/testnet/i);
    expect(decoded.accepts).toEqual([{ scheme: "exact", network: "stellar:testnet", asset: TOKEN, amount: "20000000", payTo: GATEWAY, maxTimeoutSeconds: 120, extra: { areFeesSponsored: true } }]);
    // The body is the same JSON as the header.
    expect(await res.json()).toEqual(decoded);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-expose-headers")).toMatch(/PAYMENT-REQUIRED.*PAYMENT-RESPONSE/i);
    // Asking for a price spends nothing and checks no payment.
    expect(t.order).toEqual([]);
  });

  it("prices the check at the fee asked for, or at the default", async () => {
    const t = setup();
    const asked = decodePaymentRequiredHeader((await t.post({ ...GOOD, fee: "30000000" })).headers.get("PAYMENT-REQUIRED")!);
    expect(asked.accepts[0]!.amount).toBe("30000000");
    const dflt = decodePaymentRequiredHeader((await t.post(GOOD)).headers.get("PAYMENT-REQUIRED")!);
    expect(dflt.accepts[0]!.amount).toBe("20000000");
  });

  it("refuses a fee outside the contract's limits before asking for payment", async () => {
    const t = setup();
    for (const fee of ["9999999", "1000000001"]) {
      const res = await t.post({ ...GOOD, fee });
      expect(res.status).toBe(400);
      expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
      expect(await res.json()).toMatchObject({ error: "fee_out_of_range", message: "The fee must be between 1.00 and 100.00 tUSDC." });
    }
  });

  it("passes the product's own refusal through (for example, no checkers free) and asks for no payment", async () => {
    const t = setup({ deps: { validate: async () => ({ ok: false, status: 409, error: "not_enough_checkers", message: "Lagos · Yaba has no checker free for a check with this fee right now." }) } });
    const res = await t.post(GOOD);
    expect(res.status).toBe(409);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
    expect(await res.json()).toEqual({ error: "not_enough_checkers", message: "Lagos · Yaba has no checker free for a check with this fee right now." });
  });

  it("gives the product the whole body, tidied, with the fee filled in", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const t = setup({
      deps: {
        validate: async (body) => {
          seen.push(body);
          return { ok: true, fee: BigInt(String(body.fee)) };
        },
      },
    });
    await t.post({ ...GOOD, question: "  Is the roof on?  ", private: true, location: { lat: 6.4, lon: 3.4, radius_m: 60 } });
    expect(seen).toEqual([{ question: "Is the roof on?", place: GOOD.place, zone: 1, consent: true, fee: "20000000", private: true, location: { lat: 6.4, lon: 3.4, radius_m: 60 } }]);
  });

  it("says so, and issues no price, when the gateway cannot front the fee", async () => {
    const t = setup({ deps: { gatewayBalance: async () => 1n * ONE } });
    const res = await t.post(GOOD);
    expect(res.status).toBe(503);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(await res.json()).toMatchObject({ error: "gateway_float_low" });
  });

  it("is 503, not a crash, when the product cannot answer", async () => {
    expect((await setup({ deps: { feeRange: async () => { throw new Error("rpc down"); } } }).post(GOOD)).status).toBe(503);
    expect((await setup({ deps: { validate: async () => { throw new Error("rpc down"); } } }).post(GOOD)).status).toBe(503);
    expect((await setup({ deps: { gatewayBalance: async () => { throw new Error("rpc down"); } } }).post(GOOD)).status).toBe(503);
  });
});

// ---------------------------------------------------------------- a bad request is never charged

describe("a bad request", () => {
  const bodies: Array<[string, unknown]> = [
    ["is not JSON", "{nope"],
    ["is an empty body", ""],
    ["is a JSON array", [GOOD]],
    ["has no question", { ...GOOD, question: undefined }],
    ["has no consent", { ...GOOD, consent: undefined }],
    ["says consent is false", { ...GOOD, consent: false }],
    ["has a field we do not know", { ...GOOD, requester: Keypair.random().publicKey() }],
    ["has a fee that is a number", { ...GOOD, fee: 20000000 }],
    ["has a location outside the world", { ...GOOD, location: { lat: 123, lon: 3, radius_m: 50 } }],
  ];

  it.each(bodies)("gets 400 and no 402 when it %s", async (_name, body) => {
    const t = setup();
    const res = await t.post(body);
    expect(res.status).toBe(400);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
    expect(await res.json()).toMatchObject({ error: expect.any(String), message: expect.any(String) });
    expect(t.order).toEqual([]);
  });

  it.each(bodies)("is refused with a payment attached too, and the payment is not even looked at, when it %s", async (_name, body) => {
    const t = setup();
    const res = await t.post(body, { "payment-signature": payment(t.requirement()).header });
    expect(res.status).toBe(400);
    expect(t.order).toEqual([]);
  });

  it("gets 413 when the body is over 16 KB", async () => {
    const t = setup();
    const res = await t.post(JSON.stringify({ ...GOOD, question: "q".repeat(17 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
    expect(await res.json()).toMatchObject({ error: "body_too_large" });
    // Even when the length is not announced up front.
    const chunked = await Promise.resolve(
      t.app.request(URL_, {
        method: "POST",
        body: new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(`{"question":"${"q".repeat(10 * 1024)}`));
            c.enqueue(new TextEncoder().encode("q".repeat(10 * 1024)));
            c.close();
          },
        }),
        duplex: "half",
      } as RequestInit),
    );
    expect(chunked.status).toBe(413);
  });
});

// ---------------------------------------------------------------- paying

describe("a payment that is not for this request", () => {
  it("is answered 402 when what it accepts differs from what this request costs", async () => {
    const t = setup();
    const cases: Array<[string, PaymentRequirements]> = [
      ["the wrong amount", { ...t.requirement(), amount: "10000000" }],
      ["the wrong recipient", { ...t.requirement(), payTo: Keypair.random().publicKey() }],
      ["the wrong token", { ...t.requirement(), asset: StrKey.encodeContract(Buffer.alloc(32, 5)) }],
      ["the wrong network", { ...t.requirement(), network: "stellar:pubnet" }],
      ["a longer timeout", { ...t.requirement(), maxTimeoutSeconds: 3600 }],
    ];
    for (const [, accepted] of cases) {
      const res = await t.post(GOOD, { "payment-signature": payment(t.requirement(), { accepted }).header });
      expect(res.status).toBe(402);
      const required = decodePaymentRequiredHeader(res.headers.get("PAYMENT-REQUIRED")!);
      expect(required.error).toBe("No matching payment requirements");
      expect(required.accepts[0]).toEqual(t.requirement());
      expect(await res.json()).toMatchObject({ error: "No matching payment requirements", message: expect.stringContaining("2.00 tUSDC") });
    }
    expect(t.order).toEqual([]);
  });

  it("is answered 402 when the amount differs from the fee in THIS request's body", async () => {
    const t = setup();
    // Paid for the default 2.00 but asked for 3.00.
    const res = await t.post({ ...GOOD, fee: "30000000" }, { "payment-signature": payment(t.requirement(2n * ONE)).header });
    expect(res.status).toBe(402);
    expect(decodePaymentRequiredHeader(res.headers.get("PAYMENT-REQUIRED")!).accepts[0]!.amount).toBe("30000000");
    expect(t.order).toEqual([]);
  });

  it("is answered 402 when the header is not a payment at all", async () => {
    const t = setup();
    const junk = [
      "!!!",
      Buffer.from("not json").toString("base64"),
      Buffer.from(JSON.stringify({ x402Version: 1 })).toString("base64"),
      Buffer.from(JSON.stringify({ x402Version: 2, accepted: REQ, payload: {} })).toString("base64"),
      "A".repeat(20_000),
    ];
    for (const header of junk) {
      const res = await t.post(GOOD, { "payment-signature": header });
      expect(res.status).toBe(402);
      expect(decodePaymentRequiredHeader(res.headers.get("PAYMENT-REQUIRED")!).error).toMatch(/invalid_payment|unsupported_x402_version/);
    }
    expect(t.order).toEqual([]);
  });

  it("cannot be paid for by a smart account (C...): only a plain Stellar account can", async () => {
    const t = setup();
    const contractPayer = StrKey.encodeContract(Buffer.alloc(32, 9));
    const res = await t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer: contractPayer }).header });
    expect(res.status).toBe(402);
    expect(decodePaymentRequiredHeader(res.headers.get("PAYMENT-REQUIRED")!).error).toBe("unsupported_payer");
    expect(t.order).toEqual([]);
    // The same, if only the facilitator says who the payer is.
    t.facilitator.onVerify = async () => ({ isValid: true, payer: contractPayer });
    const again = await t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer: Keypair.random().publicKey() }).header });
    expect(again.status).toBe(402);
    expect(t.order).toEqual(["verify"]);
  });
});

describe("a payment that does not verify", () => {
  it("is answered 402 with the reason, and no check is created", async () => {
    const t = setup();
    t.facilitator.onVerify = async () => ({ isValid: false, invalidReason: "invalid_exact_stellar_payload_simulation_failed", payer: Keypair.random().publicKey() });
    const res = await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    expect(res.status).toBe(402);
    const required = decodePaymentRequiredHeader(res.headers.get("PAYMENT-REQUIRED")!);
    expect(required.error).toBe("invalid_exact_stellar_payload_simulation_failed");
    expect(required.accepts[0]).toEqual(t.requirement());
    expect((await res.json()).message).toMatch(/trustline/);
    expect(t.order).toEqual(["verify"]);
    expect(t.created).toEqual([]);
  });

  it("is 503 when the facilitator could not check, not a verdict on the payment", async () => {
    for (const onVerify of [async (): Promise<VerifyResponse> => ({ isValid: false, invalidReason: "unexpected_verify_error" }), async (): Promise<VerifyResponse> => { throw new Error("rpc down"); }]) {
      const t = setup();
      t.facilitator.onVerify = onVerify;
      const res = await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ error: "payment_check_unavailable" });
      expect(t.order).toEqual(["verify"]);
    }
  });

  it("can be tried again: a failed check leaves nothing remembered", async () => {
    const t = setup();
    const p = payment(t.requirement());
    t.facilitator.onVerify = async () => ({ isValid: false, invalidReason: "invalid_exact_stellar_payload_simulation_failed" });
    expect((await t.post(GOOD, { "payment-signature": p.header })).status).toBe(402);
    t.facilitator.onVerify = async (payload) => ({ isValid: true, payer: authIdentity(payload, PASSPHRASE).payer! });
    expect((await t.post(GOOD, { "payment-signature": p.header })).status).toBe(200);
  });
});

describe("a check that cannot be created", () => {
  it("is 409 when the product refuses it, and the payment is never settled", async () => {
    const t = setup({
      deps: {
        createCheck: async () => {
          throw new X402Refusal(409, "not_enough_checkers", "Lagos · Lekki has only one checker free for a check with this fee right now. A check needs two.");
        },
      },
    });
    const res = await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "not_enough_checkers", message: "Lagos · Lekki has only one checker free for a check with this fee right now. A check needs two." });
    expect(res.headers.get("PAYMENT-RESPONSE")).toBeNull();
    expect(t.order).toEqual(["verify"]);
    expect(t.facilitator.settled).toEqual([]);
  });

  it("carries a 503 refusal's Retry-After, and a 400 one's words", async () => {
    const busy = setup({ deps: { createCheck: async () => { throw new X402Refusal(503, "busy", "Try later."); } } });
    const res = await busy.post(GOOD, { "payment-signature": payment(busy.requirement()).header });
    expect([res.status, res.headers.get("retry-after")]).toEqual([503, "15"]);
    const wrong = setup({ deps: { createCheck: async () => { throw new X402Refusal(400, "zone_closed", "That zone is closed."); } } });
    expect((await wrong.post(GOOD, { "payment-signature": payment(wrong.requirement()).header })).status).toBe(400);
  });

  it("lets the very same payment try again after a refusal, because no check exists", async () => {
    let refuse = true;
    const t = setup({
      deps: {
        createCheck: async () => {
          if (refuse) throw new X402Refusal(409, "not_enough_checkers", "No checkers free.");
          return { checkId: CHECK_ID, txHash: CREATE_TX, ledger: 1, explorerUrl: EXPLORER };
        },
      },
    });
    const p = payment(t.requirement());
    expect((await t.post(GOOD, { "payment-signature": p.header })).status).toBe(409);
    refuse = false;
    expect((await t.post(GOOD, { "payment-signature": p.header })).status).toBe(200);
    expect(t.facilitator.settled).toHaveLength(1);
  });

  it("is 503 when it is unknown whether the check exists, never settles, and never lets the same payment try again", async () => {
    let calls = 0;
    const t = setup({
      deps: {
        createCheck: async () => {
          calls++;
          throw new Error("RPC timed out waiting for the transaction");
        },
      },
    });
    const p = payment(t.requirement());
    const first = await t.post(GOOD, { "payment-signature": p.header });
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({ error: "check_creation_failed" });
    expect(t.facilitator.settled).toEqual([]);
    const again = await t.post(GOOD, { "payment-signature": p.header });
    expect(again.status).toBe(503);
    expect(calls).toBe(1);
    expect(t.logs.some((l) => l.includes("ALERT"))).toBe(true);
  });

  it("gives up on a createCheck that never answers, and settles nothing", async () => {
    const t = setup({ limits: { createCheckTimeoutMs: 40 }, deps: { createCheck: () => new Promise(() => undefined) } });
    const res = await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "check_creation_failed" });
    expect(t.facilitator.settled).toEqual([]);
  });

  it("does not create a check when the gateway's float drops below the fee after the price was given", async () => {
    let held = 1000n * ONE;
    const t = setup({ deps: { gatewayBalance: async () => held } });
    expect((await t.post(GOOD)).status).toBe(402);
    held = 1n * ONE;
    const res = await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "gateway_float_low" });
    expect(t.order).toEqual(["verify"]);
    expect(t.created).toEqual([]);
    expect(t.facilitator.settled).toEqual([]);
  });

  it("says 503 when the balance cannot be read at the moment of paying", async () => {
    let fail = false;
    const t = setup({
      deps: {
        gatewayBalance: async () => {
          if (fail) throw new Error("rpc down");
          return 1000n * ONE;
        },
      },
    });
    expect((await t.post(GOOD)).status).toBe(402);
    fail = true;
    const res = await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "gateway_float_unknown" });
    expect(t.created).toEqual([]);
  });
});

describe("a payment that cannot be settled", () => {
  it("is 402 with PAYMENT-RESPONSE carrying the error, after the check exists, and is logged loudly", async () => {
    const t = setup();
    const p = payment(t.requirement());
    t.facilitator.onSettle = async (_p, r) => ({ success: false, errorReason: "settle_exact_stellar_transaction_failed", transaction: "", network: r.network, payer: p.payer });
    const res = await t.post(GOOD, { "payment-signature": p.header });
    expect(res.status).toBe(402);
    const settled = decodePaymentResponseHeader(res.headers.get("PAYMENT-RESPONSE")!);
    expect(settled).toMatchObject({ success: false, errorReason: "settle_exact_stellar_transaction_failed", network: "stellar:testnet", payer: p.payer });
    // Not a new price: the client must not be told to pay again.
    expect(res.headers.get("PAYMENT-REQUIRED")).toBeNull();
    const body = await res.json();
    expect(body).toMatchObject({ error: "settlement_failed", check_id: CHECK_ID, status_url: `${BASE}/v1/checks/${CHECK_ID}`, payer: p.payer, fee: "20000000" });
    expect(t.order).toEqual(["verify", "create", "settle"]);
    const alert = t.logs.find((l) => l.includes("ALERT") && l.includes("settlement FAILED"));
    expect(alert).toContain(CHECK_ID);
    expect(alert).toContain("fronted");
    // Repeating it does not buy a second check.
    const again = await t.post(GOOD, { "payment-signature": p.header });
    expect(again.status).toBe(402);
    expect(t.created).toHaveLength(1);
  });

  it("is the same when settling throws or hangs", async () => {
    const threw = setup();
    threw.facilitator.onSettle = async () => {
      throw new Error("boom");
    };
    const a = await threw.post(GOOD, { "payment-signature": payment(threw.requirement()).header });
    expect(a.status).toBe(402);
    expect(decodePaymentResponseHeader(a.headers.get("PAYMENT-RESPONSE")!)).toMatchObject({ success: false, errorReason: "unexpected_settle_error" });

    const hung = setup({ limits: { settleTimeoutMs: 40 } });
    hung.facilitator.onSettle = () => new Promise(() => undefined);
    const b = await hung.post(GOOD, { "payment-signature": payment(hung.requirement()).header });
    expect(b.status).toBe(402);
    expect(decodePaymentResponseHeader(b.headers.get("PAYMENT-RESPONSE")!)).toMatchObject({ success: false, errorReason: "settle_timeout" });
  });
});

describe("buying a check", () => {
  it("creates the check, then settles, then answers 200 with the links and the settlement", async () => {
    const t = setup();
    const p = payment(t.requirement());
    const res = await t.post({ ...GOOD, private: true, location: { lat: 6.44, lon: 3.47, radius_m: 80 } }, { "payment-signature": p.header });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      check_id: CHECK_ID,
      status_url: `${BASE}/v1/checks/${CHECK_ID}`,
      result_url: `${BASE}/v1/results/${CHECK_ID}`,
      web_url: `${BASE}/#/check/${CHECK_ID}`,
      explorer_url: EXPLORER,
      create_tx: CREATE_TX,
      ledger: 777,
      payer: p.payer,
      beneficiary: p.payer,
      fee: "20000000",
      fee_display: "2.00 tUSDC",
      token: { id: TOKEN, code: "tUSDC" },
      network: "stellar:testnet",
      payment: { transaction: PAY_TX, explorer_url: `https://stellar.expert/explorer/testnet/tx/${PAY_TX}`, network: "stellar:testnet" },
    });
    expect(body.labels).toEqual(["Testnet", "Test token"]);
    expect(body.note).toMatch(/Not real money/);
    const settled = decodePaymentResponseHeader(res.headers.get("PAYMENT-RESPONSE")!);
    expect(settled).toEqual({ success: true, transaction: PAY_TX, network: "stellar:testnet", payer: p.payer });
    expect(res.headers.get("access-control-expose-headers")).toMatch(/PAYMENT-RESPONSE/);

    // The gateway fronts the fee BEFORE the payment is settled, naming the payer.
    expect(t.order).toEqual(["verify", "create", "settle"]);
    expect(t.created).toEqual([{ body: { question: GOOD.question, place: GOOD.place, zone: 1, consent: true, fee: "20000000", private: true, location: { lat: 6.44, lon: 3.47, radius_m: 80 } }, payer: p.payer, fee: 20000000n }]);
  });

  it("verifies and settles against OUR requirement, not the client's copy of it", async () => {
    const t = setup();
    const accepted = { ...t.requirement(), extra: { areFeesSponsored: true, note: "added by the client" } };
    const res = await t.post(GOOD, { "payment-signature": payment(t.requirement(), { accepted }).header });
    expect(res.status).toBe(200);
    expect(t.facilitator.verified[0]!.requirements).toEqual(t.requirement());
    expect(t.facilitator.settled[0]!.requirements).toEqual(t.requirement());
  });

  it("charges the fee that was asked for", async () => {
    const t = setup();
    const res = await t.post({ ...GOOD, fee: "50000000" }, { "payment-signature": payment(t.requirement(5n * ONE)).header });
    expect(res.status).toBe(200);
    expect(t.created[0]).toMatchObject({ fee: 50000000n, body: { fee: "50000000" } });
    expect(t.facilitator.verified[0]!.requirements.amount).toBe("50000000");
  });

  it("uses the fee the product settles on if it differs, but never one outside the limits", async () => {
    const t = setup({ deps: { validate: async () => ({ ok: true, fee: 400n * ONE }) } });
    const res = await t.post(GOOD);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "fee_out_of_range" });
  });

  it("works with the real facilitator wiring when no price has been paid yet (nothing here uses the network)", async () => {
    const app = new Hono();
    const { deps } = setup();
    registerX402(app, deps); // builds the real in-process facilitator from deps.facilitatorSecret
    const res = await Promise.resolve(app.request(URL_, { method: "POST", body: JSON.stringify(GOOD) }));
    expect(res.status).toBe(402);
  });

  it("fails at start-up, not at the first payment, if the facilitator's key is not a Stellar secret", () => {
    const { deps } = setup();
    expect(() => registerX402(new Hono(), { ...deps, facilitatorSecret: "not a secret" })).toThrow();
  });

  it("keeps working if the logger throws", async () => {
    const t = setup({
      deps: {
        log: () => {
          throw new Error("disk full");
        },
      },
    });
    expect((await t.post(GOOD, { "payment-signature": payment(t.requirement()).header })).status).toBe(200);
  });

  it("logs no secret, no payment header and no transaction", async () => {
    const t = setup();
    const p = payment(t.requirement());
    await t.post(GOOD, { "payment-signature": p.header });
    t.facilitator.onSettle = async (_x, r) => ({ success: false, errorReason: "settle_exact_stellar_transaction_failed", transaction: "", network: r.network });
    await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    const all = t.logs.join("\n");
    expect(t.logs.length).toBeGreaterThan(2);
    expect(all).not.toContain(t.deps.facilitatorSecret);
    expect(all).not.toContain(p.header);
    expect(all).not.toContain(p.body.payload.transaction as string);
    expect(all).not.toMatch(SECRET_LOOKING);
    expect(all).toContain(CHECK_ID);
  });
});

// ---------------------------------------------------------------- abuse

describe("a repeated payment", () => {
  it("returns the first answer and buys no second check (same header)", async () => {
    const t = setup();
    const p = payment(t.requirement());
    const first = await t.post(GOOD, { "payment-signature": p.header });
    const second = await t.post(GOOD, { "payment-signature": p.header });
    expect(second.status).toBe(200);
    expect(await second.text()).toBe(await first.text());
    expect(second.headers.get("PAYMENT-RESPONSE")).toBe(first.headers.get("PAYMENT-RESPONSE"));
    expect(t.created).toHaveLength(1);
    expect(t.facilitator.settled).toHaveLength(1);
    expect(t.facilitator.verified).toHaveLength(1);
  });

  it("returns the first answer for the same signed authorisation in another transaction (same nonce)", async () => {
    const t = setup();
    const a = payment(t.requirement(), { nonce: "424242" });
    const b = payment(t.requirement(), { payer: a.payer, nonce: "424242", envelopeFee: "5000" });
    expect(a.header).not.toBe(b.header);
    const first = await t.post(GOOD, { "payment-signature": a.header });
    const second = await t.post(GOOD, { "payment-signature": b.header });
    expect(second.status).toBe(200);
    expect(await second.text()).toBe(await first.text());
    expect(t.created).toHaveLength(1);
    expect(t.facilitator.settled).toHaveLength(1);
  });

  it("does not mistake two different payments from the same payer for one", async () => {
    const t = setup();
    const payer = Keypair.random().publicKey();
    expect((await t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer, nonce: "1" }).header })).status).toBe(200);
    expect((await t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer, nonce: "2" }).header })).status).toBe(200);
    expect(t.created).toHaveLength(2);
  });

  it("gives two requests with the same payment, sent at once, the same single answer", async () => {
    const gate = deferred();
    const t = setup({
      deps: {
        createCheck: async (body, payer, fee) => {
          await gate.promise;
          t.created.push({ body, payer, fee });
          return { checkId: CHECK_ID, txHash: CREATE_TX, ledger: 1, explorerUrl: EXPLORER };
        },
      },
    });
    const p = payment(t.requirement());
    const one = t.post(GOOD, { "payment-signature": p.header });
    const two = t.post(GOOD, { "payment-signature": p.header });
    await vi.waitFor(() => expect(t.facilitator.verified).toHaveLength(1));
    await sleep(30);
    gate.resolve();
    const [a, b] = await Promise.all([one, two]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await b.text()).toBe(await a.text());
    expect(t.created).toHaveLength(1);
    expect(t.facilitator.verified).toHaveLength(1);
  }, 8000);

  it("is forgotten after ten minutes (the signature has expired by then, and the chain refuses a used nonce anyway)", async () => {
    let clock = 1_000_000;
    const t = setup({ now: () => clock });
    const p = payment(t.requirement());
    await t.post(GOOD, { "payment-signature": p.header });
    clock += 9 * 60_000;
    await t.post(GOOD, { "payment-signature": p.header });
    expect(t.created).toHaveLength(1);
    clock += 2 * 60_000;
    await t.post(GOOD, { "payment-signature": p.header });
    expect(t.created).toHaveLength(2);
  });

  it("keeps a bounded memory", async () => {
    let clock = 1_000_000;
    const t = setup({ now: () => clock, limits: { maxReplayEntries: 4 } });
    const first = payment(t.requirement());
    await t.post(GOOD, { "payment-signature": first.header });
    for (let i = 0; i < 6; i++) await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    // The oldest was pushed out to make room.
    await t.post(GOOD, { "payment-signature": first.header });
    expect(t.created.length).toBe(8);
  });
});

describe("limits", () => {
  /** Ask `n` payments from one payer, each held in createCheck until released. */
  async function holdPayments(t: ReturnType<typeof setup>, gates: Array<Deferred>, payer: string, n: number) {
    const sent = Array.from({ length: n }, () => t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer }).header }));
    await vi.waitFor(() => expect(t.facilitator.verified).toHaveLength(n));
    return sent;
  }
  const releaseAll = async (gates: Array<Deferred>, n: number) => {
    for (let i = 0; i < n; i++) {
      await vi.waitFor(() => expect(gates.length).toBeGreaterThan(i));
      gates[i]!.resolve();
    }
  };
  const gated = (gates: Array<Deferred>, t: { created: unknown[] }): Partial<X402Deps> => ({
    createCheck: async () => {
      const g = deferred();
      gates.push(g);
      await g.promise;
      t.created.push(1);
      return { checkId: CHECK_ID, txHash: CREATE_TX, ledger: 1, explorerUrl: EXPLORER };
    },
  });

  it("lets one payer have three requests unsettled at once, and refuses the fourth with 429", async () => {
    const gates: Array<Deferred> = [];
    const stub = { created: [] as unknown[] };
    const t = setup({ deps: gated(gates, stub) });
    const payer = Keypair.random().publicKey();
    const sent = await holdPayments(t, gates, payer, 3);
    const fourth = await t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer }).header });
    expect(fourth.status).toBe(429);
    expect(fourth.headers.get("retry-after")).toBeTruthy();
    expect(await fourth.json()).toMatchObject({ error: "too_many_requests" });
    // The three that were allowed all finish.
    await releaseAll(gates, 3);
    expect((await Promise.all(sent)).map((r) => r.status)).toEqual([200, 200, 200]);
    // And a slot is free again once they have.
    const later = t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer }).header });
    await releaseAll(gates, 4);
    expect((await later).status).toBe(200);
  }, 8000);

  it("does not count one payer's requests against another", async () => {
    const gates: Array<Deferred> = [];
    const t = setup({ deps: gated(gates, { created: [] }) });
    const a = await holdPayments(t, gates, Keypair.random().publicKey(), 3);
    const b = t.post(GOOD, { "payment-signature": payment(t.requirement(), { payer: Keypair.random().publicKey() }).header });
    await vi.waitFor(() => expect(t.facilitator.verified).toHaveLength(4));
    await releaseAll(gates, 4);
    expect((await Promise.all([...a, b])).map((r) => r.status)).toEqual([200, 200, 200, 200]);
  }, 8000);

  it("refuses new paid requests with 503 when too many are already being worked on", async () => {
    const gates: Array<Deferred> = [];
    const t = setup({ limits: { maxInFlight: 2 }, deps: gated(gates, { created: [] }) });
    const sent = [t.post(GOOD, { "payment-signature": payment(t.requirement()).header }), t.post(GOOD, { "payment-signature": payment(t.requirement()).header })];
    await vi.waitFor(() => expect(t.facilitator.verified).toHaveLength(2));
    const third = await t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    expect(third.status).toBe(503);
    expect(await third.json()).toMatchObject({ error: "busy" });
    // Refused before the payment was even looked at.
    expect(t.facilitator.verified).toHaveLength(2);
    await releaseAll(gates, 2);
    expect((await Promise.all(sent)).map((r) => r.status)).toEqual([200, 200]);
  }, 8000);

  it("sends from the gateway, and from the sponsor, one transaction at a time", async () => {
    let creating = 0;
    let settling = 0;
    let mostCreating = 0;
    let mostSettling = 0;
    const t = setup({
      deps: {
        createCheck: async () => {
          mostCreating = Math.max(mostCreating, ++creating);
          await sleep(15);
          creating--;
          return { checkId: CHECK_ID, txHash: CREATE_TX, ledger: 1, explorerUrl: EXPLORER };
        },
      },
    });
    t.facilitator.onSettle = async (p, r) => {
      mostSettling = Math.max(mostSettling, ++settling);
      await sleep(15);
      settling--;
      return { success: true, transaction: PAY_TX, network: r.network, payer: authIdentity(p, PASSPHRASE).payer ?? undefined };
    };
    const all = await Promise.all([1, 2, 3, 4].map(() => t.post(GOOD, { "payment-signature": payment(t.requirement()).header })));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect([mostCreating, mostSettling]).toEqual([1, 1]);
  });

  it("runs a settlement inside the app's own sponsor queue when it gives one", async () => {
    const inside: string[] = [];
    const t = setup({
      deps: {
        serialize: async <T,>(job: () => Promise<T>) => {
          inside.push("enter");
          try {
            return await job();
          } finally {
            inside.push("leave");
          }
        },
      },
    });
    t.facilitator.onSettle = async (p, r) => {
      inside.push("settle");
      return { success: true, transaction: PAY_TX, network: r.network, payer: authIdentity(p, PASSPHRASE).payer ?? undefined };
    };
    expect((await t.post(GOOD, { "payment-signature": payment(t.requirement()).header })).status).toBe(200);
    expect(inside).toEqual(["enter", "settle", "leave"]);
  });

  it("refuses, before sending anything, a payment that waited too long for its turn, because its signature may run out", async () => {
    let clock = 5_000_000;
    const gates: Array<Deferred> = [];
    const t = setup({ now: () => clock, deps: gated(gates, { created: [] }) });
    const first = t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    const second = t.post(GOOD, { "payment-signature": payment(t.requirement()).header });
    await vi.waitFor(() => expect(t.facilitator.verified).toHaveLength(2));
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    clock += 50_000;
    gates[0]!.resolve();
    expect((await first).status).toBe(200);
    const late = await second;
    expect(late.status).toBe(503);
    expect(await late.json()).toMatchObject({ error: "busy" });
    // The late one never reached createCheck, so no fee was fronted for it.
    expect(gates).toHaveLength(1);
    expect(t.facilitator.settled).toHaveLength(1);
  }, 8000);
});

// ---------------------------------------------------------------- the real facilitator object

describe("Landed's own facilitator", () => {
  it("is built from the official packages with a throwaway Ed25519 key and lists stellar:testnet exact (no network)", () => {
    const sponsor = Keypair.random();
    const facilitator = createLandedFacilitator({ network: "stellar:testnet", facilitatorSecret: sponsor.secret(), rpcUrl: "https://soroban-testnet.stellar.org" });
    const supported = facilitator.getSupported();
    expect(supported.kinds).toEqual([{ x402Version: 2, scheme: "exact", network: "stellar:testnet", extra: { areFeesSponsored: true } }]);
    expect(supported.signers).toEqual({ "stellar:*": [sponsor.publicKey()] });
    expect(supported.extensions).toEqual([]);
  });

  it("asks for exactly what the stock Stellar server scheme would build from that facilitator", async () => {
    const facilitator = createLandedFacilitator({ network: "stellar:testnet", facilitatorSecret: Keypair.random().secret(), rpcUrl: "https://soroban-testnet.stellar.org" });
    const kind = { ...facilitator.getSupported().kinds[0]!, network: "stellar:testnet" as const };
    const stock = await new StellarServerScheme().enhancePaymentRequirements({ scheme: "exact", network: "stellar:testnet", asset: TOKEN, amount: "20000000", payTo: GATEWAY, maxTimeoutSeconds: 120, extra: {} }, kind, []);
    expect(REQ).toEqual(stock);
  });

  it("allows a network fee above what a transfer of our token costs, where the stock default would refuse every payment", () => {
    // 125,588 stroops (125,488 resource fee + 100 inclusion) is what a read-only simulation of a transfer of our
    // real testnet token reported on 25 December 2026. This test does not measure it again; it records it.
    const MEASURED = 125_588;
    const STOCK_DEFAULT = 50_000;
    expect(STOCK_DEFAULT).toBeLessThan(MEASURED);
    expect(DEFAULT_MAX_TRANSACTION_FEE_STROOPS).toBeGreaterThan(MEASURED * 2);
    const cfg = { network: "stellar:testnet" as const, facilitatorSecret: Keypair.random().secret(), rpcUrl: "https://soroban-testnet.stellar.org" };
    expect(createLandedScheme(cfg).maxTransactionFeeStroops).toBe(DEFAULT_MAX_TRANSACTION_FEE_STROOPS);
    expect(createLandedScheme({ ...cfg, maxTransactionFeeStroops: 200_000 }).maxTransactionFeeStroops).toBe(200_000);
  });

  it("takes an RPC address and the optional limits without touching the network", () => {
    const f = createLandedFacilitator({ network: "stellar:testnet", facilitatorSecret: Keypair.random().secret(), rpcUrl: "http://127.0.0.1:1", maxTransactionFeeStroops: 200_000, horizonUrl: "http://127.0.0.1:2" });
    expect(f.getSupported().kinds).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- the example agent (scripts/agent.ts)
//
// These run the agent's argument parser and its x402 client set-up. They never reach a network: the stock
// client chooses a requirement, then runs its hooks, and only then talks to Stellar, so a hook that stops
// the payment proves what was chosen without any call being made.

describe("the example agent's command line", () => {
  const ok = ["--question", "Is the roof on?", "--place", "Plot 14, Lekki", "--zone", "1"];

  it("reads the example from the task, with its defaults", () => {
    const a = parseArgs([...ok, "--fee", "2", "--private", "--api", "http://localhost:4000"], {});
    expect(a).toMatchObject({ question: "Is the roof on?", place: "Plot 14, Lekki", zone: 1, fee: "20000000", private: true, api: "http://localhost:4000", wait: true, help: false });
    expect(a.cap).toBe(100000000n);
  });

  it("leaves the fee to the service when none is given, and reads --flag=value, decimals and $API_URL", () => {
    expect(parseArgs(ok, {}).fee).toBeUndefined();
    expect(parseArgs([...ok, "--fee=2.5", "--no-wait", "--api=http://x:9/"], {})).toMatchObject({ fee: "25000000", wait: false, api: "http://x:9" });
    expect(parseArgs(ok, { API_URL: "http://h:7/" }).api).toBe("http://h:7");
  });

  it("takes a geofence only as a whole", () => {
    expect(parseArgs([...ok, "--lat", "6.44", "--lon", "3.47", "--radius", "80"], {})).toMatchObject({ lat: 6.44, lon: 3.47, radius: 80 });
    expect(() => parseArgs([...ok, "--lat", "6.44"], {})).toThrow(/all three/);
  });

  it("shows help without needing anything else", () => {
    expect(parseArgs(["--help"], {}).help).toBe(true);
    expect(parseArgs(["-h"], {}).help).toBe(true);
  });

  it.each<[string, string[], RegExp]>([
    ["no question", ["--place", "p", "--zone", "1"], /--question is required/],
    ["no place", ["--question", "q", "--zone", "1"], /--place is required/],
    ["no zone", ["--question", "q", "--place", "p"], /--zone is required/],
    ["a value-less option", [...ok, "--fee"], /--fee needs a value/],
    ["an unknown option", [...ok, "--requester", "G"], /Unknown option --requester/],
    ["a stray word", [...ok, "extra"], /Unexpected "extra"/],
    ["a fractional zone", ["--question", "q", "--place", "p", "--zone", "1.5"], /--zone must be a whole number/],
    ["a fee that is not an amount", [...ok, "--fee", "two"], /--fee must be an amount/],
    ["a zero fee", [...ok, "--fee", "0"], /more than zero/],
    ["a fee above the cap", [...ok, "--fee", "50"], /above the cap of 10\.00/],
    ["a flag given a value", [...ok, "--private=yes"], /takes no value/],
  ])("refuses %s", (_name, argv, message) => {
    expect(() => parseArgs(argv, {})).toThrow(message);
    expect(() => parseArgs(argv, {})).toThrow(UsageError);
  });

  it("lets a bigger cap through", () => {
    expect(parseArgs([...ok, "--fee", "50", "--cap", "100"], {}).fee).toBe("500000000");
  });
});

describe("the example agent's payer and the stock spend controls", () => {
  const required = buildPaymentRequired({ url: URL_ }, REQ);
  const secret = () => Keypair.random().secret();
  const stopBeforeAnyNetworkCall = async () => ({ abort: true as const, reason: "stopped by the test" });

  it("THE GOTCHA: the stock client refuses our token, because it only pays USDC up to $1 by default", async () => {
    const stock = new x402Client().register("stellar:*", new StellarClientScheme(createEd25519Signer(secret(), "stellar:testnet")));
    await expect(stock.createPaymentPayload(required)).rejects.toThrow(/rejected by spendControls: only default assets or entries in spendControls\.allowedAssets are allowed/);
  });

  it("the agent's client accepts exactly this token, on testnet, for this price", async () => {
    const client = buildPayingClient({ secret: secret(), tokenId: TOKEN, cap: 10n * ONE });
    client.onBeforePaymentCreation(stopBeforeAnyNetworkCall);
    // Reaching the hook means the requirement was chosen. The hook stops it before the client calls Stellar.
    await expect(client.createPaymentPayload(required)).rejects.toThrow("Payment creation aborted: stopped by the test");
  });

  it("the agent's client refuses a price above its cap", async () => {
    const client = buildPayingClient({ secret: secret(), tokenId: TOKEN, cap: 1n * ONE });
    client.onBeforePaymentCreation(stopBeforeAnyNetworkCall);
    await expect(client.createPaymentPayload(required)).rejects.toThrow(/allowedAssets maxAmountPerPayment/);
  });

  it("the agent's client pays up to the cap, exactly", async () => {
    const client = buildPayingClient({ secret: secret(), tokenId: TOKEN, cap: 2n * ONE });
    client.onBeforePaymentCreation(stopBeforeAnyNetworkCall);
    await expect(client.createPaymentPayload(required)).rejects.toThrow("Payment creation aborted");
  });

  it("the agent's client refuses any other token", async () => {
    const other = StrKey.encodeContract(Buffer.alloc(32, 0x77));
    const client = buildPayingClient({ secret: secret(), tokenId: other, cap: 10n * ONE });
    client.onBeforePaymentCreation(stopBeforeAnyNetworkCall);
    await expect(client.createPaymentPayload(required)).rejects.toThrow(/only default assets or entries in spendControls\.allowedAssets/);
  });

  it("the agent's client will not pay on mainnet at all", async () => {
    const client = buildPayingClient({ secret: secret(), tokenId: TOKEN, cap: 10n * ONE });
    client.onBeforePaymentCreation(stopBeforeAnyNetworkCall);
    await expect(client.createPaymentPayload(buildPaymentRequired({ url: URL_ }, { ...REQ, network: "stellar:pubnet" }))).rejects.toThrow(/No network\/scheme registered/);
  });
});
