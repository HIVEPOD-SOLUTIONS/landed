// A payout provider agent. One codebase, run as provider A and provider B.
//
// What it does:
//  - answers rate offers and signs quotes (its signature is what lets the
//    contract charge it a penalty, so it only signs terms it can honour);
//  - watches for payouts where it is the ACTIVE provider and, only then,
//    sends simulated naira, asks the attestor for a receipt and submits proof.
//
// Safety rules (PRD "Double payment rule"):
//  - before sending it re-reads the contract: it must still be the active
//    provider and at least MIN_SECONDS_LEFT_TO_SEND seconds must remain;
//  - it never sends to details whose hash does not match the on-chain terms_hash;
//  - the bank idempotency key is payout_id:attempt and the intent is written to
//    SQLite BEFORE the bank is called, so a restart cannot create a second transfer.

import { Hono } from "hono";
import {
  DatabaseSync,
  MIN_SECONDS_LEFT_TO_SEND,
  attestationFromJson,
  quoteToJson,
  signQuote,
  termsHash,
  transferReference,
  unhex,
  type AttestationJson,
  type BankTransfer,
  type PayoutView,
  type Quote,
  type TermsDetails,
} from "@fallbackpay/shared";

export interface ProviderDeps {
  id: "A" | "B";
  name: string;
  address: string; // Stellar account that is the on-chain provider
  quoteSecret: string; // ed25519 key whose public half is registered as quote_key
  rateKoboPerUsdc: bigint; // kobo delivered per 1 USDC (7-decimal unit)
  minFeeBps: number;
  networkId: Buffer;
  contractId: string;
  dbPath: string;
  getPayout: (idHex: string) => Promise<PayoutView | null>;
  listActive: () => Promise<string[]>; // payout ids where I look like the active provider
  getTerms: (idHex: string) => Promise<{ salt: string; details: TermsDetails } | null>;
  sendTransfer: (t: { reference: string; provider: string; amount_minor: string; currency: "NGN"; destination: { bank_code: string; account_number: string } }) => Promise<BankTransfer>;
  getTransfer: (reference: string) => Promise<BankTransfer | null>;
  requestAttestation: (idHex: string, attempt: number) => Promise<{ attestation: AttestationJson; signatures: string[] } | { refused: string; message: string }>;
  submitProof: (idHex: string, att: ReturnType<typeof attestationFromJson>, signatures: Buffer[]) => Promise<{ hash: string }>;
  reportBad: (idHex: string, att: ReturnType<typeof attestationFromJson>, signatures: Buffer[]) => Promise<{ hash: string }>;
  /** Seconds a provider spends preparing before it sends naira (real providers are not instant). */
  sendDelaySeconds?: number;
  now?: () => number;
  log?: (msg: string) => void;
}

type SendState = "sending" | "sent" | "proved" | "abandoned";

export function createProvider(deps: ProviderDeps) {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const log = deps.log ?? ((m: string) => console.log(`[provider ${deps.id}] ${m}`));
  const db = new DatabaseSync(deps.dbPath);
  db.exec(`CREATE TABLE IF NOT EXISTS sends (
    reference TEXT PRIMARY KEY, payout_id TEXT NOT NULL, attempt INTEGER NOT NULL,
    state TEXT NOT NULL, note TEXT, tx_hash TEXT, created_at INTEGER NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)`);

  const getKv = (k: string): string | undefined => (db.prepare("SELECT v FROM kv WHERE k = ?").get(k) as { v: string } | undefined)?.v;
  const setKv = (k: string, v: string) => db.prepare("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v);

  /** "Kill provider A" simulates an outage: the agent stops quoting, sending and proving. */
  let killed = getKv("killed") === "1";
  const setKilled = (v: boolean) => {
    killed = v;
    setKv("killed", v ? "1" : "0");
    log(v ? "KILLED (demo: simulating an outage)" : "revived");
  };

  const row = (ref: string) =>
    db.prepare("SELECT * FROM sends WHERE reference = ?").get(ref) as { reference: string; state: SendState; note: string | null; tx_hash: string | null } | undefined;
  const setState = (ref: string, state: SendState, note?: string, tx?: string) =>
    db.prepare("UPDATE sends SET state = ?, note = COALESCE(?, note), tx_hash = COALESCE(?, tx_hash) WHERE reference = ?").run(state, note ?? null, tx ?? null, ref);

  // ----- quoting ------------------------------------------------------------

  /** kobo this provider would deliver for `amount` (7-decimal units). */
  const offerFiat = (amount: bigint): bigint => (amount * deps.rateKoboPerUsdc) / 10_000_000n;

  function signQuoteFor(req: {
    payout_id: string; attempt: number; sender: string; amount: string; fee: string; fiat_minor: string; currency: string; terms_hash: string;
  }): { quote: ReturnType<typeof quoteToJson>; signature: string } {
    if (req.currency !== "NGN") throw new Error("unsupported currency");
    if (req.attempt !== 0 && req.attempt !== 1) throw new Error("attempt must be 0 or 1");
    const amount = BigInt(req.amount);
    const fee = BigInt(req.fee);
    const fiat = BigInt(req.fiat_minor);
    // Only sign terms this provider can honour: it must be able to deliver the
    // naira at its own rate and earn at least its minimum fee.
    if (fiat > offerFiat(amount)) throw new Error("fiat_minor is more than this provider's rate delivers");
    if (fee < (amount * BigInt(deps.minFeeBps)) / 10_000n) throw new Error("fee is below this provider's minimum");
    const q: Quote = {
      kind: "quote_v1",
      networkId: deps.networkId,
      contract: deps.contractId,
      payoutId: unhex(req.payout_id),
      provider: deps.address,
      attempt: req.attempt,
      sender: req.sender,
      amount,
      fee,
      fiatMinor: fiat,
      currency: "NGN",
      termsHash: unhex(req.terms_hash),
      expiresAt: BigInt(now() + 600),
    };
    return { quote: quoteToJson(q), signature: signQuote(deps.quoteSecret, q).toString("hex") };
  }

  // ----- delivering ---------------------------------------------------------

  const inFlight = new Set<string>();
  const firstSeen = new Map<string, number>();
  const sendDelay = deps.sendDelaySeconds ?? 0;

  /** Process one payout. Safe to call repeatedly and after a restart. */
  async function handle(idHex: string): Promise<string> {
    if (killed) return "killed";
    const payout = await deps.getPayout(idHex);
    if (!payout) return "unknown";
    if (payout.status !== "ActivePrimary" && payout.status !== "ActiveBackup") return `not active (${payout.status})`;
    const active = payout.attempt === 0 ? payout.primary : payout.backup;
    if (active !== deps.address) return "not the active provider";

    const ref = transferReference(idHex, payout.attempt);
    const existing = row(ref);
    if (existing && (existing.state === "proved" || existing.state === "abandoned")) return existing.state;

    if (!existing && sendDelay > 0) {
      const seen = firstSeen.get(ref) ?? now();
      firstSeen.set(ref, seen);
      if (now() - seen < sendDelay) return "preparing the transfer";
    }

    const secondsLeft = Number(payout.currentDeadline) - now();
    if (!existing && secondsLeft < MIN_SECONDS_LEFT_TO_SEND) {
      log(`${idHex.slice(0, 8)}: only ${secondsLeft}s left, not sending (would risk a double payment)`);
      return "too little time left";
    }

    if (!existing || existing.state === "sending") {
      const terms = await deps.getTerms(idHex);
      if (!terms) return "terms unavailable";
      if (termsHash(unhex(terms.salt), terms.details).toString("hex") !== payout.termsHash) {
        log(`${idHex.slice(0, 8)}: terms do not hash to the on-chain terms_hash. Refusing to send.`);
        return "terms mismatch";
      }
      if (BigInt(terms.details.fiat_minor) !== payout.fiatMinor) return "fiat mismatch";
      // Write the intent first: a crash after this line re-sends with the same
      // idempotency key, which the bank dedupes.
      db.prepare("INSERT OR IGNORE INTO sends (reference, payout_id, attempt, state, created_at) VALUES (?, ?, ?, 'sending', ?)").run(ref, idHex, payout.attempt, now());
      // Re-read the contract right before the money moves.
      const fresh = await deps.getPayout(idHex);
      const stillMine = fresh && (fresh.status === "ActivePrimary" || fresh.status === "ActiveBackup") && fresh.attempt === payout.attempt;
      if (!stillMine) {
        setState(ref, "abandoned", "no longer the active attempt");
        return "abandoned";
      }
      if (!existing && Number(fresh.currentDeadline) - now() < MIN_SECONDS_LEFT_TO_SEND) {
        setState(ref, "abandoned", "too little time left");
        return "abandoned";
      }
      const t = await deps.sendTransfer({
        reference: ref,
        provider: deps.address,
        amount_minor: payout.fiatMinor.toString(),
        currency: "NGN",
        destination: { bank_code: terms.details.recipient.bank_code, account_number: terms.details.recipient.account_number },
      });
      setState(ref, "sent", `bank ${t.status}`);
      log(`${idHex.slice(0, 8)}: sent ${payout.fiatMinor} kobo (ref ${ref.slice(0, 12)}…, bank says ${t.status})`);
    }

    // Wait for a final bank outcome, then ask the attestor for a receipt.
    const t = await deps.getTransfer(ref);
    if (!t || t.status === "pending") return "waiting for bank";
    if (t.status === "failed") {
      setState(ref, "abandoned", "bank failed the transfer");
      return "bank failed";
    }
    const res = await deps.requestAttestation(idHex, payout.attempt);
    if ("refused" in res) {
      log(`${idHex.slice(0, 8)}: attestor refused (${res.refused})`);
      return `attestor refused: ${res.refused}`;
    }
    const att = attestationFromJson(res.attestation);
    const sigs = res.signatures.map((h) => Buffer.from(h, "hex"));
    try {
      const sent = att.kind === "paid_v1" ? await deps.submitProof(idHex, att, sigs) : await deps.reportBad(idHex, att, sigs);
      setState(ref, "proved", att.kind, sent.hash);
      log(`${idHex.slice(0, 8)}: ${att.kind === "paid_v1" ? "proof" : "bad destination report"} on chain (${sent.hash.slice(0, 10)}…)`);
      return "proved";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/#15|#16|WrongStatus|TooLate/.test(msg)) {
        setState(ref, "abandoned", "lost the race: deadline passed");
        return "abandoned";
      }
      throw e;
    }
  }

  async function tick(): Promise<void> {
    if (killed) return;
    let ids: string[] = [];
    try {
      ids = await deps.listActive();
    } catch (e) {
      log(`cannot list active payouts: ${e instanceof Error ? e.message : e}`);
      return;
    }
    for (const id of ids) {
      if (inFlight.has(id)) continue;
      inFlight.add(id);
      handle(id)
        .catch((e) => log(`${id.slice(0, 8)}: ${e instanceof Error ? e.message : e}`))
        .finally(() => inFlight.delete(id));
    }
  }

  // ----- HTTP ---------------------------------------------------------------

  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, id: deps.id, killed }));
  app.get("/status", (c) =>
    c.json({
      id: deps.id,
      name: deps.name,
      address: deps.address,
      killed,
      rate_kobo_per_usdc: deps.rateKoboPerUsdc.toString(),
      sends: db.prepare("SELECT reference, state, note, tx_hash FROM sends ORDER BY created_at DESC LIMIT 50").all(),
    }),
  );
  app.post("/offer", async (c) => {
    if (killed) return c.json({ error: "offline" }, 503);
    const b = (await c.req.json().catch(() => null)) as { amount?: string } | null;
    if (!b || typeof b.amount !== "string" || !/^\d+$/.test(b.amount)) return c.json({ error: "bad_request" }, 400);
    return c.json({ provider: deps.address, id: deps.id, name: deps.name, fiat_minor: offerFiat(BigInt(b.amount)).toString(), rate_kobo_per_usdc: deps.rateKoboPerUsdc.toString() });
  });
  app.post("/quote", async (c) => {
    if (killed) return c.json({ error: "offline" }, 503);
    const b = (await c.req.json().catch(() => null)) as Parameters<typeof signQuoteFor>[0] | null;
    if (!b) return c.json({ error: "bad_request" }, 400);
    try {
      return c.json(signQuoteFor(b));
    } catch (e) {
      return c.json({ error: "declined", message: e instanceof Error ? e.message : String(e) }, 422);
    }
  });
  app.post("/control/kill", (c) => (setKilled(true), c.json({ killed: true })));
  app.post("/control/revive", (c) => (setKilled(false), c.json({ killed: false })));

  return { app, tick, handle, signQuoteFor, offerFiat, isKilled: () => killed, setKilled, db };
}
