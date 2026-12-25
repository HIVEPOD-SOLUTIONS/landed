// x402: let an AI agent or an app BUY A CHECK WITH ONE WEB REQUEST and pay in the same call.
//
// A check is a yes/no question about a place. Two staked checkers go and look, and the answer is
// saved on Stellar. A person asks through the web app with a passkey. This is the path for a
// program: POST /v1/agent/checks, answered with HTTP 402 and a price, then the same request again
// with a signed payment in the PAYMENT-SIGNATURE header.
//
// How the money moves (docs/X402.md has the long version):
//   1. The agent pays the check's fee to the GATEWAY, a classic Stellar account of ours, with a
//      plain x402 "exact" token transfer.
//   2. The gateway fronts that fee from its own float and creates the check on chain, naming the
//      agent as the BENEFICIARY, so a refund goes straight to the agent and Landed never holds it.
//   3. Only then is the agent's payment settled. If the check cannot be created, nothing is settled
//      and the agent pays nothing.
//
// The one risk: an agent that empties its account between verify and settle costs the gateway one
// fee. The limits below keep that small (3 unsettled requests per payer, a few in flight at all).
//
// Landed runs its OWN facilitator, in this process, from the official x402 packages. No third party
// sees the payment. Testnet only. This file holds no secrets and logs none.

import { createHash } from "node:crypto";
import type { Hono } from "hono";
import { Address, StrKey, Transaction } from "@stellar/stellar-sdk";
import { x402Facilitator } from "@x402/core/facilitator";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { Network, PaymentPayload, PaymentRequired, PaymentRequirements, ResourceInfo, SettleResponse, VerifyResponse } from "@x402/core/types";
import { deepEqual } from "@x402/core/utils";
import { createEd25519Signer, getAddressCredentials, getNetworkPassphrase } from "@x402/stellar";
import { ExactStellarScheme as StellarFacilitatorScheme } from "@x402/stellar/exact/facilitator";
import { EXPLORER_TX, errorText, formatUnits } from "@landed/shared";
import { LIMITS, cleanText } from "./logic.js";

// ---------------------------------------------------------------- what the real app must supply

export interface X402Deps {
  network: "stellar:testnet";
  /** The token's contract id (C...): the Stellar Asset Contract of the test token. */
  asset: string;
  /** For human text only, for example "tUSDC". */
  tokenCode: string;
  /** G... address that is paid, and the on-chain requester of every agent check. */
  gateway: string;
  /** The sponsor account's secret. It signs and pays the network fee of each settlement. Never logged. */
  facilitatorSecret: string;
  rpcUrl: string;
  /** The public origin of this API, for the resource URL and the links in answers. No path. */
  publicBaseUrl(req: Request): string;
  /** The contract's fee limits, and the fee used when the agent names none. Base units. */
  feeRange(): Promise<{ min: bigint; max: bigint; default: bigint }>;
  /** The product's real rules for a question (zone, text, consent, fee, free checkers). No side effects. */
  validate(body: Record<string, unknown>): Promise<{ ok: true; fee: bigint } | { ok: false; status: 400 | 409; error: string; message: string }>;
  /**
   * Fronts the fee from the gateway's float and creates the check on chain, naming `payer` as the
   * beneficiary. Throw X402Refusal for a problem the agent can fix or wait out. Anything else thrown
   * is treated as "unknown whether the check exists".
   */
  createCheck(body: Record<string, unknown>, payer: string, fee: bigint): Promise<{ checkId: string; txHash: string; ledger: number; explorerUrl: string }>;
  /** What the gateway holds of the token, in base units. */
  gatewayBalance(): Promise<bigint>;
  log?(line: string): void;

  // Optional. All of these have a safe default.
  /**
   * Runs a job that sends from the SPONSOR account. Pass the API's own `oneAtATime`, so a settlement
   * and a sponsored passkey call never race for the sponsor's sequence number (AGENTS.md).
   */
  serialize?<T>(job: () => Promise<T>): Promise<T>;
  /**
   * The facilitator refuses a settlement whose network fee is above this, in stroops. Default
   * DEFAULT_MAX_TRANSACTION_FEE_STROOPS (400,000 = 0.04 XLM). The stock default of 50,000 is too low for our token.
   */
  maxTransactionFeeStroops?: number;
  /** The stock facilitator reads recent ledger times from Horizon. Default: the public testnet Horizon. */
  horizonUrl?: string;
}

/** A problem the agent can fix or wait out. `createCheck` throws it; the agent is told, and pays nothing. */
export class X402Refusal extends Error {
  constructor(
    public status: 400 | 409 | 503,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "X402Refusal";
  }
}

/** What the facilitator must do. The real one is the in-process x402Facilitator; tests pass a fake. */
export interface X402FacilitatorLike {
  verify(payload: PaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse>;
  settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse>;
}

export interface X402Limits {
  /** Largest request body. */
  maxBodyBytes: number;
  /** Largest PAYMENT-SIGNATURE header, in characters. */
  maxHeaderChars: number;
  /** How long an answer is remembered, so a repeated payment returns it instead of buying a second check. */
  replayWindowMs: number;
  maxReplayEntries: number;
  /** Requests from one payer that passed verify and are not settled yet. */
  maxUnsettledPerPayer: number;
  /** Paid requests being worked on at once, across all payers. */
  maxInFlight: number;
  /** A paid request that waited longer than this for its turn is refused before anything is sent. */
  maxWaitBeforeCreateMs: number;
  verifyTimeoutMs: number;
  createCheckTimeoutMs: number;
  settleTimeoutMs: number;
  /** How long the answer "does the gateway hold enough?" may be reused when only a price is asked for. */
  floatCacheMs: number;
}

export const DEFAULT_LIMITS: X402Limits = {
  maxBodyBytes: 16 * 1024,
  maxHeaderChars: 16 * 1024,
  replayWindowMs: 10 * 60_000,
  maxReplayEntries: 2000,
  maxUnsettledPerPayer: 3,
  maxInFlight: 5,
  maxWaitBeforeCreateMs: 45_000,
  verifyTimeoutMs: 30_000,
  createCheckTimeoutMs: 120_000,
  settleTimeoutMs: 150_000,
  floatCacheMs: 5_000,
};

export interface X402Options {
  /** Replaces the in-process facilitator. Tests use this; the real app leaves it out. */
  facilitator?: X402FacilitatorLike;
  limits?: Partial<X402Limits>;
  /** The clock in milliseconds. Tests use this to move past the replay window. */
  now?: () => number;
}

export const X402_ROUTE = "/v1/agent/checks";
export const X402_VERSION = 2;
/**
 * How long a payment stays valid, in seconds. The signed authorisation runs out about this long
 * after the agent signs it, and the check must be created and the payment settled before then.
 */
export const MAX_TIMEOUT_SECONDS = 120;

// ---------------------------------------------------------------- small pure helpers

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");
const trimSlash = (s: string): string => s.replace(/\/+$/, "");
const shortAddr = (a: string): string => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
/** The first characters of a hash, for a log line. Never throws, so a log line can never stop a payment. */
const head = (v: unknown): string => String(v ?? "").slice(0, 10);
const isClassicAccount = (a: unknown): a is string => typeof a === "string" && StrKey.isValidEd25519PublicKey(a);

/** Same words as POST /v1/checks. A check is only about a place the requester may ask about. */
export const CONSENT_MESSAGE = "Confirm that this place is your own property, a business, a delivery or a public project, and not a private person's home without their signed consent.";

/** The 402 challenge as the PAYMENT-REQUIRED header carries it: base64 of the JSON. */
export const encodePaymentRequired = (pr: PaymentRequired): string => encodePaymentRequiredHeader(pr);

/** The PAYMENT-SIGNATURE header, or null if it is not a base64 JSON object. */
export function decodePaymentSignature(header: string): PaymentPayload | null {
  try {
    return decodePaymentSignatureHeader(header);
  } catch {
    return null;
  }
}

/** The PAYMENT-RESPONSE header: base64 of the settlement result. */
export const encodePaymentResponse = (r: SettleResponse): string => encodePaymentResponseHeader(r);

/** What one check costs, as an x402 "exact" requirement. `areFeesSponsored` is true: the sponsor pays the network fee. */
export function buildRequirement(deps: Pick<X402Deps, "network" | "asset" | "gateway">, fee: bigint): PaymentRequirements {
  return {
    scheme: "exact",
    network: deps.network,
    asset: deps.asset,
    amount: fee.toString(),
    payTo: deps.gateway,
    maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
    extra: { areFeesSponsored: true },
  };
}

/** The whole 402 answer for one request. */
export function buildPaymentRequired(resource: ResourceInfo, requirement: PaymentRequirements, error?: string): PaymentRequired {
  return { x402Version: X402_VERSION, ...(error ? { error } : {}), resource, accepts: [requirement] };
}

/**
 * Is what the client says it will pay (`accepted`) what we would ask for this request? Every field we
 * set must come back unchanged. A client may add its own fields to `extra`. The stock x402 server
 * matches the same way.
 */
export function requirementMatches(required: PaymentRequirements, accepted: unknown): boolean {
  if (!isRecord(accepted)) return false;
  for (const k of ["scheme", "network", "asset", "amount", "payTo", "maxTimeoutSeconds"] as const) {
    if (accepted[k] !== required[k]) return false;
  }
  const extra = isRecord(accepted.extra) ? accepted.extra : {};
  return Object.entries(required.extra).every(([k, v]) => deepEqual(extra[k], v));
}

// --- The request body ------------------------------------------------------------

export interface AgentCheckBody {
  question: string;
  place: string;
  zone: number;
  consent: true;
  /** Integer string, base units. */
  fee?: string;
  /** A private draw: the two checkers are not announced on chain before they answer. */
  private?: boolean;
  /** A geofence: the checker's photo must have been taken inside this circle. */
  location?: { lat: number; lon: number; radius_m: number };
  place_id?: string;
}

export type BodyProblem = { ok: false; status: 400; error: string; message: string };
export type ParsedBody = { ok: true; body: AgentCheckBody; fee: bigint | null } | BodyProblem;

const BODY_KEYS = ["question", "place", "zone", "consent", "fee", "private", "location", "place_id"];
const LOCATION_KEYS = ["lat", "lon", "radius_m"];

const printable = (s: string): string => s.replace(/[^\x20-\x7e]/g, "?").slice(0, 40);
const absent = (v: unknown): boolean => v === undefined || v === null;

/**
 * Checks the shape of a request body and tidies its text. Pure: no I/O. Whether the zone exists,
 * whether the fee is in range and whether enough checkers are free are the real app's rules; they
 * are reached through `deps.validate`. The consent rule is here too, because it is the same for
 * every way of asking.
 */
export function parseAgentCheckBody(raw: unknown): ParsedBody {
  const bad = (message: string, error = "bad_request"): BodyProblem => ({ ok: false, status: 400, error, message });
  if (!isRecord(raw)) return bad("Send a JSON object.");
  const unknown = Object.keys(raw).filter((k) => !BODY_KEYS.includes(k));
  if (unknown.length > 0) return bad(`Unknown field${unknown.length === 1 ? "" : "s"}: ${unknown.slice(0, 5).map(printable).join(", ")}. Allowed: ${BODY_KEYS.join(", ")}.`);

  const zone = typeof raw.zone === "number" ? raw.zone : typeof raw.zone === "string" && /^\d{1,9}$/.test(raw.zone) ? Number(raw.zone) : Number.NaN;
  if (!Number.isInteger(zone) || zone < 0 || zone > 0xffffffff) return bad("zone must be a whole number: the id of one of the zones this deployment covers.");
  const place = cleanText(raw.place);
  if (!place || place.length > LIMITS.place) return bad(`Say where to go, in at most ${LIMITS.place} characters.`);
  const question = cleanText(raw.question);
  if (!question || question.length > LIMITS.question) return bad(`Ask one yes/no question, in at most ${LIMITS.question} characters.`);
  if (raw.consent !== true) return bad(CONSENT_MESSAGE, "consent_required");

  let fee: bigint | null = null;
  if (!absent(raw.fee)) {
    if (typeof raw.fee !== "string" || !/^[1-9]\d{0,29}$/.test(raw.fee)) return bad('fee must be an integer string in base units (7 decimals), for example "20000000" for 2 tokens.');
    fee = BigInt(raw.fee);
  }
  if (!absent(raw.private) && typeof raw.private !== "boolean") return bad("private must be true or false.");

  let location: AgentCheckBody["location"];
  if (!absent(raw.location)) {
    const l = raw.location;
    if (!isRecord(l) || Object.keys(l).some((k) => !LOCATION_KEYS.includes(k)) || LOCATION_KEYS.some((k) => !(k in l))) return bad("location must be { lat, lon, radius_m } and nothing else.");
    const { lat, lon, radius_m } = l as Record<string, unknown>;
    const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
    if (!num(lat) || lat < -90 || lat > 90) return bad("location.lat must be a number of degrees between -90 and 90.");
    if (!num(lon) || lon < -180 || lon > 180) return bad("location.lon must be a number of degrees between -180 and 180.");
    if (!num(radius_m) || radius_m < 1 || radius_m > 100_000) return bad("location.radius_m must be a number of metres between 1 and 100000.");
    location = { lat, lon, radius_m };
  }
  if (!absent(raw.place_id) && !(typeof raw.place_id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.place_id))) return bad("place_id must be letters, digits, - or _ (at most 64).");

  const body: AgentCheckBody = { question, place, zone, consent: true };
  if (fee !== null) body.fee = fee.toString();
  if (typeof raw.private === "boolean") body.private = raw.private;
  if (location) body.location = location;
  if (typeof raw.place_id === "string") body.place_id = raw.place_id;
  return { ok: true, body, fee };
}

/** Reads a request body, giving up once it passes `max` bytes (a header can lie, and a body can have no length). */
export async function readBodyCapped(req: Request, max: number): Promise<{ ok: true; text: string } | { ok: false; reason: "too_large" | "unreadable" }> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > max) return { ok: false, reason: "too_large" };
  if (!req.body) return { ok: true, text: "" };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)) };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

// --- Who is paying, and the nonce of what they signed -----------------------------

/**
 * Reads the payer and the authorisation nonces out of a payment's transaction. This is NOT a check
 * that the payment is good (the facilitator does that). It is what replay protection keys on.
 *
 * A signature covers the transfer, a nonce and an expiry, but not the transaction around it. So the
 * same signed authorisation can be wrapped in a different transaction and make a different
 * PAYMENT-SIGNATURE header. Only one of them can ever settle, because the nonce can be used once on
 * chain. Keying on the nonce stops both of them buying a check before the first one settles.
 */
export function authIdentity(payload: unknown, passphrase: string): { payer: string | null; nonces: string[] } {
  const none = { payer: null, nonces: [] as string[] };
  try {
    const xdrText = isRecord(payload) && isRecord(payload.payload) ? payload.payload.transaction : undefined;
    if (typeof xdrText !== "string") return none;
    const tx = new Transaction(xdrText, passphrase);
    const op = tx.operations[0];
    if (!op || op.type !== "invokeHostFunction") return none;
    const payers = new Set<string>();
    const nonces: string[] = [];
    for (const entry of op.auth ?? []) {
      const creds = getAddressCredentials(entry.credentials);
      if (!creds) continue;
      const who = Address.fromScAddress(creds.address).toString();
      payers.add(who);
      nonces.push(`${who}:${creds.nonce}`);
    }
    return { payer: payers.size === 1 ? [...payers][0]! : null, nonces };
  } catch {
    return none;
  }
}

// ---------------------------------------------------------------- Landed's own facilitator

/**
 * The most the sponsor will pay in network fees to settle one payment, in stroops.
 *
 * The stock facilitator's own default is 50,000. A simulated transfer of Landed's test token on
 * testnet reported a resource fee of 125,488 stroops (125,588 with the 100 inclusion fee) when it was
 * measured on 25 December 2026, so with the stock default EVERY payment would be refused as
 * "invalid_exact_stellar_payload_fee_exceeds_maximum". This leaves room for the fee to move.
 * It is a ceiling, not a price: what is not needed is not spent. It is testnet XLM from the sponsor.
 */
export const DEFAULT_MAX_TRANSACTION_FEE_STROOPS = 400_000;

/** The stock Stellar "exact" facilitator scheme, signing with the sponsor account. */
export function createLandedScheme(cfg: Pick<X402Deps, "network" | "facilitatorSecret" | "rpcUrl" | "maxTransactionFeeStroops" | "horizonUrl">): StellarFacilitatorScheme {
  const signer = createEd25519Signer(cfg.facilitatorSecret, cfg.network);
  return new StellarFacilitatorScheme([signer], {
    rpcConfig: { url: cfg.rpcUrl, ...(cfg.horizonUrl ? { horizonUrl: cfg.horizonUrl } : {}) },
    maxTransactionFeeStroops: cfg.maxTransactionFeeStroops ?? DEFAULT_MAX_TRANSACTION_FEE_STROOPS,
  });
}

/**
 * The facilitator, in this process: the official x402 core with the official Stellar "exact"
 * scheme. It verifies a payment by trying the transfer out on the network (a simulation), and
 * settles it by sending the transaction, signed and paid for by the sponsor account. No third party
 * is involved.
 */
export function createLandedFacilitator(cfg: Pick<X402Deps, "network" | "facilitatorSecret" | "rpcUrl" | "maxTransactionFeeStroops" | "horizonUrl">): x402Facilitator {
  return new x402Facilitator().register(cfg.network, createLandedScheme(cfg));
}

// ---------------------------------------------------------------- the route

type Status = 200 | 400 | 402 | 409 | 413 | 429 | 500 | 503;
/** A finished answer, as text, so a repeated payment can be given exactly the same one. */
interface Reply {
  status: Status;
  headers: Record<string, string>;
  body: string;
}
interface Outcome {
  reply: Reply;
  /** True once a check may exist: the answer is then remembered, so the same payment can never buy a second one. */
  keep: boolean;
}
type CheckRecord = Awaited<ReturnType<X402Deps["createCheck"]>>;
interface Claim {
  keys: string[];
  done: boolean;
  at: number;
  reply: Promise<Reply>;
}

class TimeoutError extends Error {}

function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${what} took longer than ${Math.round(ms / 1000)} s`)), ms);
    timer.unref?.();
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** One job at a time. Two transactions from one Stellar account at once fight for its sequence number. */
function oneAtATime(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job, job);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

/** Plain words for the reasons the stock facilitator gives. Anything else is shown with its code. */
const VERIFY_WORDS: Record<string, string> = {
  invalid_exact_stellar_payload_wrong_amount: "The transfer is not for the price of this check.",
  invalid_exact_stellar_payload_wrong_recipient: "The transfer does not go to the gateway account.",
  invalid_exact_stellar_payload_wrong_asset: "The transfer is not in the test token this check costs.",
  invalid_exact_stellar_payload_simulation_failed: "Stellar would not accept the transfer when it was tried out. The payer may lack the test token or its trustline, or the signature may have run out.",
  invalid_exact_stellar_payload_fee_exceeds_maximum: "The network fee for this transfer is above this server's limit.",
  invalid_exact_stellar_signature_expiration_too_far: "The signature stays valid for too long. Sign again.",
  invalid_exact_stellar_payload_missing_payer_signature: "The payer's signature is missing.",
  invalid_exact_stellar_payload_facilitator_is_payer: "The gateway's fee account cannot be the payer.",
  invalid_exact_stellar_payload_unsupported_credential_type: "Only a plain Stellar account (G...) can pay here.",
  invalid_exact_stellar_payload_malformed: "The payment could not be read.",
  invalid_x402_version: "Only x402 version 2 is supported.",
};

export function registerX402(app: Hono, deps: X402Deps, options: X402Options = {}): void {
  const limits: X402Limits = { ...DEFAULT_LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const facilitator: X402FacilitatorLike = options.facilitator ?? createLandedFacilitator(deps);
  const passphrase = getNetworkPassphrase(deps.network);
  const log = (line: string): void => {
    try {
      deps.log?.(`[x402] ${line}`);
    } catch {
      /* a broken logger must not break a payment */
    }
  };
  const money = (v: bigint): string => `${formatUnits(v)} ${deps.tokenCode}`;

  const claims = new Map<string, Claim>();
  const unsettled = new Map<string, number>();
  let inFlight = 0;
  const createQueue = oneAtATime();
  const settleQueue = oneAtATime();
  let floatSeen: { at: number; v: bigint } | null = null;

  // --- replies -----------------------------------------------------------------

  const reply = (status: Status, body: unknown, extra: Record<string, string> = {}): Reply => ({
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      // A browser-based agent can only read these two headers if they are exposed.
      "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
      ...extra,
    },
    body: JSON.stringify(body),
  });
  const problem = (status: Status, error: string, message: string, retryAfter?: number): Reply => reply(status, { error, message }, retryAfter ? { "retry-after": String(retryAfter) } : {});
  /** A 402. The header carries the price. The body is the same JSON, plus a plain sentence when something went wrong. */
  const challenge = (required: PaymentRequired, message?: string): Reply => reply(402, message ? { ...required, message } : required, { "PAYMENT-REQUIRED": encodePaymentRequired(required) });
  const send = (r: Reply): Response => new Response(r.body, { status: r.status, headers: r.headers });

  // --- the gateway's float ---------------------------------------------------------

  async function gatewayHolds(maxAgeMs: number): Promise<bigint> {
    if (maxAgeMs > 0 && floatSeen && now() - floatSeen.at < maxAgeMs) return floatSeen.v;
    const v = await deps.gatewayBalance();
    floatSeen = { at: now(), v };
    return v;
  }
  const floatLow = (fee: bigint): Reply => problem(503, "gateway_float_low", `Landed's gateway does not hold enough ${deps.tokenCode} to front a ${money(fee)} fee right now. You were not charged. Try again later.`, 60);

  // --- replay protection ---------------------------------------------------------

  function purge(): void {
    const t = now();
    for (const [key, claim] of claims) if (claim.done && t - claim.at > limits.replayWindowMs) claims.delete(key);
    for (const claim of claims.values()) {
      if (claims.size <= limits.maxReplayEntries) break;
      if (claim.done) for (const k of claim.keys) claims.delete(k);
    }
  }

  // --- the paid half of the request ---------------------------------------------

  interface Paid {
    base: string;
    payload: PaymentPayload;
    requirement: PaymentRequirements;
    required: PaymentRequired;
    body: Record<string, unknown>;
    fee: bigint;
    authPayer: string | null;
  }

  async function processPaid(p: Paid, state: { created: boolean }): Promise<Outcome> {
    const { requirement, required } = p;
    const stop = (reply: Reply): Outcome => ({ reply, keep: false });
    const notAClassicAccount = (): Outcome => stop(challenge({ ...required, error: "unsupported_payer" }, "Only a plain Stellar account (G...) can pay here. Passkey and smart accounts (C...) are not supported on this path."));

    if (p.authPayer && !isClassicAccount(p.authPayer)) return notAClassicAccount();

    // 1. Is the payment good? The facilitator tries the transfer out on the network.
    let verdict: VerifyResponse;
    try {
      verdict = await withTimeout(facilitator.verify(p.payload, requirement), limits.verifyTimeoutMs, "checking the payment");
    } catch (e) {
      log(`could not check a payment: ${errorText(e).slice(0, 200)}`);
      return stop(problem(503, "payment_check_unavailable", "Could not check the payment just now. You were not charged. Try again in a moment.", 10));
    }
    if (!verdict.isValid) {
      const reason = verdict.invalidReason ?? "payment_invalid";
      // The facilitator uses this reason when something went wrong on our side (the network, for example).
      if (reason === "unexpected_verify_error") return stop(problem(503, "payment_check_unavailable", "Could not check the payment just now. You were not charged. Try again in a moment.", 10));
      log(`payment refused: ${reason}`);
      return stop(challenge({ ...required, error: reason }, VERIFY_WORDS[reason] ?? `The payment was not accepted (${reason}).`));
    }
    const payer = verdict.payer;
    if (!payer) return stop(challenge({ ...required, error: "payer_unknown" }, "The payment did not say who is paying."));
    if (!isClassicAccount(payer)) return notAClassicAccount();

    // 2. Cap what one payer can have unsettled: this is the most a payer who empties their account can cost.
    const open = unsettled.get(payer) ?? 0;
    if (open >= limits.maxUnsettledPerPayer) {
      log(`too many unsettled requests from ${shortAddr(payer)} (${open})`);
      return stop(problem(429, "too_many_requests", `This account already has ${open} requests waiting. Wait for one to finish.`, 30));
    }
    unsettled.set(payer, open + 1);
    const verifiedAt = now();
    try {
      // 3. The gateway fronts the fee and creates the check. If that cannot be done, nothing is settled.
      //    One at a time: the gateway is one Stellar account, and two transactions from it at once collide.
      type Created = { record: CheckRecord } | { refusal: Reply; unknown?: boolean };
      const created = await createQueue<Created>(async () => {
        if (now() - verifiedAt > limits.maxWaitBeforeCreateMs) {
          return { refusal: problem(503, "busy", "Too many checks are being bought at once. You were not charged. Try again in a moment.", 15) };
        }
        let held: bigint;
        try {
          held = await gatewayHolds(0);
        } catch (e) {
          log(`could not read the gateway's balance: ${errorText(e).slice(0, 200)}`);
          return { refusal: problem(503, "gateway_float_unknown", "Could not read the gateway's balance. You were not charged. Try again in a moment.", 15) };
        }
        if (held < p.fee) {
          log(`gateway float is low: holds ${held}, needs ${p.fee}`);
          return { refusal: floatLow(p.fee) };
        }
        state.created = true;
        try {
          return { record: await withTimeout(deps.createCheck(p.body, payer, p.fee), limits.createCheckTimeoutMs, "creating the check") };
        } catch (e) {
          if (e instanceof X402Refusal) {
            // The app refused before sending anything: the check does not exist, so the payment can be tried again.
            state.created = false;
            return { refusal: problem(e.status, e.code, e.message, e.status === 503 ? 15 : undefined) };
          }
          // Unknown: the transaction may or may not have landed. Do not settle, and do not allow a second try with this payment.
          log(`ALERT could not tell whether a check was created for ${shortAddr(payer)} (fee ${money(p.fee)}): ${errorText(e).slice(0, 300)}`);
          return { refusal: problem(503, "check_creation_failed", "The check could not be created on Stellar just now. You were not charged. Try again in a moment.", 15), unknown: true };
        }
      });
      if ("refusal" in created) return { reply: created.refusal, keep: created.unknown === true };
      const record = created.record;
      log(`check ${record.checkId} created for ${shortAddr(payer)}, fee ${money(p.fee)} fronted (tx ${head(record.txHash)}…)`);

      // 4. Only now move the agent's payment to the gateway.
      let settled: SettleResponse;
      try {
        const run = () => facilitator.settle(p.payload, requirement);
        settled = await withTimeout(
          settleQueue(() => (deps.serialize ? deps.serialize(run) : run())),
          limits.settleTimeoutMs,
          "settling the payment",
        );
      } catch (e) {
        settled = { success: false, errorReason: e instanceof TimeoutError ? "settle_timeout" : "unexpected_settle_error", errorMessage: errorText(e).slice(0, 200), transaction: "", network: requirement.network, payer };
      }

      const links = {
        check_id: record.checkId,
        status_url: `${p.base}/v1/checks/${record.checkId}`,
        result_url: `${p.base}/v1/results/${record.checkId}`,
        web_url: `${p.base}/#/check/${record.checkId}`,
        explorer_url: record.explorerUrl,
        create_tx: record.txHash,
        ledger: record.ledger,
        payer,
        beneficiary: payer,
        fee: p.fee.toString(),
        fee_display: money(p.fee),
        token: { id: deps.asset, code: deps.tokenCode },
        network: deps.network,
        labels: ["Testnet", "Test token"],
      };
      if (!settled.success) {
        log(`ALERT settlement FAILED after check ${record.checkId} was created: Landed fronted ${money(p.fee)} for ${shortAddr(payer)} (${settled.errorReason ?? "no reason given"})`);
        return {
          reply: reply(
            402,
            {
              error: "settlement_failed",
              message: `The check was created, but the payment of ${money(p.fee)} was not confirmed (${settled.errorReason ?? "no reason given"}). The check will still be answered. If your payment lands later you do not need to pay again.`,
              ...links,
              settlement: { success: false, error_reason: settled.errorReason ?? null, transaction: settled.transaction || null },
            },
            { "PAYMENT-RESPONSE": encodePaymentResponse(settled) },
          ),
          keep: true,
        };
      }
      log(`payment settled for check ${record.checkId} (tx ${head(settled.transaction)}…)`);
      return {
        reply: reply(
          200,
          { ...links, payment: { transaction: settled.transaction, explorer_url: `${EXPLORER_TX}${settled.transaction}`, network: settled.network }, note: "Simulated: Stellar testnet and a test token. Not real money." },
          { "PAYMENT-RESPONSE": encodePaymentResponse(settled) },
        ),
        keep: true,
      };
    } finally {
      const left = (unsettled.get(payer) ?? 1) - 1;
      if (left <= 0) unsettled.delete(payer);
      else unsettled.set(payer, left);
    }
  }

  // --- POST /v1/agent/checks -----------------------------------------------------

  app.post(X402_ROUTE, async (c) => {
    try {
      const req = c.req.raw;
      const base = trimSlash(deps.publicBaseUrl(req));

      // The whole request is checked BEFORE anyone is asked to pay, so nobody pays for a bad one.
      const read = await readBodyCapped(req, limits.maxBodyBytes);
      if (!read.ok) {
        return send(read.reason === "too_large" ? problem(413, "body_too_large", `The request body may be at most ${limits.maxBodyBytes} bytes.`) : problem(400, "bad_request", "The request body could not be read as text."));
      }
      let json: unknown;
      try {
        json = JSON.parse(read.text);
      } catch {
        return send(problem(400, "bad_request", "Send a JSON body."));
      }
      const parsed = parseAgentCheckBody(json);
      if (!parsed.ok) return send(problem(parsed.status, parsed.error, parsed.message));

      let range: Awaited<ReturnType<X402Deps["feeRange"]>>;
      try {
        range = await deps.feeRange();
      } catch (e) {
        log(`could not read the fee limits: ${errorText(e).slice(0, 200)}`);
        return send(problem(503, "unavailable", "Could not read the fee limits just now. Try again in a moment.", 10));
      }
      const wanted = parsed.fee ?? range.default;
      if (wanted < range.min || wanted > range.max) {
        return send(problem(400, "fee_out_of_range", `The fee must be between ${formatUnits(range.min)} and ${formatUnits(range.max)} ${deps.tokenCode}.`));
      }
      const body: Record<string, unknown> = { ...parsed.body, fee: wanted.toString() };
      let verdict: Awaited<ReturnType<X402Deps["validate"]>>;
      try {
        verdict = await deps.validate(body);
      } catch (e) {
        log(`could not validate a request: ${errorText(e).slice(0, 200)}`);
        return send(problem(503, "unavailable", "Could not check the request just now. Try again in a moment.", 10));
      }
      if (!verdict.ok) return send(problem(verdict.status, verdict.error, verdict.message));
      const fee = verdict.fee;
      if (fee < range.min || fee > range.max) return send(problem(400, "fee_out_of_range", `The fee must be between ${formatUnits(range.min)} and ${formatUnits(range.max)} ${deps.tokenCode}.`));
      body.fee = fee.toString();

      const requirement = buildRequirement(deps, fee);
      const resource: ResourceInfo = {
        url: `${base}${X402_ROUTE}`,
        description: `One Landed check on Stellar testnet, paid in a test token: two staked checkers go to the place and answer your yes/no question. Fee ${money(fee)}.`,
        mimeType: "application/json",
      };
      const required = buildPaymentRequired(resource, requirement);

      // No payment yet: say what it costs.
      const header = c.req.header("payment-signature");
      if (!header) {
        let held: bigint;
        try {
          held = await gatewayHolds(limits.floatCacheMs);
        } catch (e) {
          log(`could not read the gateway's balance: ${errorText(e).slice(0, 200)}`);
          return send(problem(503, "gateway_float_unknown", "Could not read the gateway's balance. Try again in a moment.", 15));
        }
        if (held < fee) return send(floatLow(fee));
        return send(challenge({ ...required, error: "Payment required" }));
      }

      // A payment came with the request.
      if (header.length > limits.maxHeaderChars) return send(challenge({ ...required, error: "invalid_payment_header" }, "The PAYMENT-SIGNATURE header is too large."));
      const payload = decodePaymentSignature(header);
      if (!payload) return send(challenge({ ...required, error: "invalid_payment_header" }, "The PAYMENT-SIGNATURE header is not base64 JSON."));
      if (payload.x402Version !== X402_VERSION) return send(challenge({ ...required, error: "unsupported_x402_version" }, "Only x402 version 2 is supported."));
      if (!isRecord(payload.payload) || typeof payload.payload.transaction !== "string") return send(challenge({ ...required, error: "invalid_payment_payload" }, "The payment has no transaction in it."));
      if (!requirementMatches(requirement, payload.accepted)) {
        return send(challenge({ ...required, error: "No matching payment requirements" }, `The payment is not for what this request costs now (${money(fee)} to the gateway). Ask without a payment to get the current price.`));
      }

      // The same payment must never buy a second check: not the same header, and not the same signed
      // authorisation in another transaction. A repeat gets the first answer.
      const ident = authIdentity(payload, passphrase);
      const keys = [`sig:${sha256Hex(header)}`, ...ident.nonces.map((n) => `nonce:${n}`)];
      purge();
      for (const k of keys) {
        const seen = claims.get(k);
        if (seen) return send(await seen.reply);
      }
      if (inFlight >= limits.maxInFlight) return send(problem(503, "busy", "Too many checks are being bought at once. You were not charged. Try again in a moment.", 10));

      let settleReply!: (r: Reply) => void;
      const claim: Claim = { keys, done: false, at: now(), reply: new Promise<Reply>((resolve) => (settleReply = resolve)) };
      for (const k of keys) claims.set(k, claim);

      inFlight++;
      const state = { created: false };
      let outcome: Outcome;
      try {
        outcome = await processPaid({ base, payload, requirement, required, body, fee, authPayer: ident.payer }, state);
      } catch (e) {
        log(`${state.created ? "ALERT " : ""}unexpected error while buying a check: ${errorText(e).slice(0, 300)}`);
        outcome = { reply: problem(500, "internal", state.created ? "Something went wrong after the check was created. Look up your check before you pay again." : "Something went wrong. You were not charged."), keep: state.created };
      } finally {
        inFlight--;
      }
      claim.done = true;
      claim.at = now();
      if (!outcome.keep) for (const k of keys) if (claims.get(k) === claim) claims.delete(k);
      settleReply(outcome.reply);
      return send(outcome.reply);
    } catch (e) {
      log(`unexpected error: ${errorText(e).slice(0, 300)}`);
      return send(problem(500, "internal", "Something went wrong. You were not charged."));
    }
  });
}
