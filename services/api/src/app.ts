// The Landed API. It collects signed quotes, builds UNSIGNED transactions, relays
// signed ones, and indexes contract events. It cannot move funds: every money
// movement is signed by the sender, a provider, or is a public time-based call.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { Address, Asset, Contract, Keypair, Operation, StrKey, Transaction, TransactionBuilder, BASE_FEE, authorizeEntry, buildAuthorizationEntryPreimage, inspectAuthEntry, hash, rpc, xdr } from "@stellar/stellar-sdk";
import {
  ChainError,
  DatabaseSync,
  EXPLORER_CONTRACT,
  EXPLORER_TX,
  LandedChain,
  ONE,
  addr,
  bytes,
  bpsOf,
  depositAddress,
  newDepositId,
  i128,
  decryptJson,
  deployWasm,
  encryptJson,
  friendbot,
  newSalt,
  parseIntString,
  quoteFromJson,
  rpcServer,
  submitClassic,
  submitSoroban,
  passkeyAccountAddress,
  passkeySalt,
  verifyLoginAssertion,
  toBase64Url,
  termsHash,
  transferReference,
  unhex,
  type BankTransfer,
  type LandedState,
  CCTP,
  cctpPlan,
  isForwardRecipient,
  pollAttestation,
  type PayoutView,
  type QuoteJson,
  type Recipient,
  type TermsDetails,
} from "@landed/shared";
import { type Relayer, RelayerError } from "./relayer.js";
import { SMART_ACCOUNT_TESTNET, type SmartAccountConfig } from "./smart-account.js";
import { derivedStatus, describeEvent, feeBpsFor, feeFor, headline, isActiveStatus, reliability, transactionAllowed, type IndexedEvent } from "./logic.js";

export interface ApiDeps {
  state: LandedState;
  chain: LandedChain;
  dbPath: string;
  demoMode: boolean;
  webDist?: string;
  fetchTimeoutMs?: number;
  /** Optional fee relayer (OpenZeppelin Channels or a relayer proxy). Without one the API pays fees from its own sponsor account. */
  relayer?: Relayer | null;
  /** Smart Account Kit settings the browser needs (testnet defaults live in smart-account.ts). */
  smartAccount?: SmartAccountConfig;
}

type Offer = { id: "A" | "B"; name: string; address: string; fiat_minor: bigint; url: string; score: number; label: "New" | "Good" | "Fair" | "Poor" };

export function createApi(deps: ApiDeps) {
  const s = deps.state;
  const chain = deps.chain;
  const encKey = Buffer.from(s.encryptionKey, "hex");
  const db = new DatabaseSync(deps.dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS quotes (
      payout_id TEXT PRIMARY KEY, sender TEXT NOT NULL, amount TEXT NOT NULL, fee TEXT NOT NULL, fiat_minor TEXT NOT NULL,
      currency TEXT NOT NULL, primary_addr TEXT NOT NULL, backup_addr TEXT NOT NULL, quotes_json TEXT NOT NULL,
      terms_enc TEXT NOT NULL, terms_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, deposit_id TEXT, confirmer TEXT);
    CREATE TABLE IF NOT EXISTS events (
      n INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT UNIQUE NOT NULL, payout_id TEXT, name TEXT NOT NULL,
      data TEXT NOT NULL, ledger INTEGER NOT NULL, tx_hash TEXT NOT NULL, closed_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_payout ON events (payout_id, n);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  try {
    db.exec("ALTER TABLE quotes ADD COLUMN deposit_id TEXT"); // databases made before deposit addresses existed
  } catch {
    /* column already there */
  }
  try {
    db.exec("ALTER TABLE quotes ADD COLUMN confirmer TEXT");
  } catch {
    /* column already there */
  }
  const getMeta = (k: string) => (db.prepare("SELECT v FROM meta WHERE k = ?").get(k) as { v: string } | undefined)?.v;
  const setMeta = (k: string, v: string) => db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v);

  /** Can this provider's free T-bill collateral cover `reserve` at the current oracle price and haircut? */
  async function tbillCovers(onchain: { tbillDeposit: bigint; tbillReserved: bigint }, reserve: bigint): Promise<boolean> {
    const cfg = s.tbill;
    if (!cfg) return false;
    try {
      const { price, updated } = await chain.oraclePrice(cfg.oracleId);
      if (BigInt(Math.floor(Date.now() / 1000)) > updated + BigInt(cfg.maxAge)) return false;
      const free = onchain.tbillDeposit - onchain.tbillReserved;
      return (free * price * BigInt(cfg.haircutBps)) / (ONE * 10_000n) >= reserve;
    } catch {
      return false;
    }
  }

  const providers = (["A", "B"] as const).map((id) => ({
    id,
    name: s.providers[id].name,
    address: s.providers[id].account.public,
    url: `http://127.0.0.1:${s.providers[id].port}`,
    rate: s.providers[id].rateKoboPerUsdc,
  }));
  const nameOf = (a: string): string => providers.find((p) => p.address === a)?.name ?? (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "unknown");
  const asset = new Asset(s.tokenCode, s.tokenIssuer);
  const timeoutMs = deps.fetchTimeoutMs ?? 3000;
  const bankUrl = process.env.BANK_URL ?? `http://127.0.0.1:${s.ports.bank}`;

  async function fetchJson<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T }> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { ...init, signal: ctl.signal });
      const body = (await r.json().catch(() => ({}))) as T;
      return { ok: r.ok, status: r.status, body };
    } finally {
      clearTimeout(t);
    }
  }

  const safe = (v: unknown) =>
    JSON.parse(
      JSON.stringify(v, (_k, x) => {
        if (typeof x === "bigint") return x.toString();
        if (x && typeof x === "object" && x.type === "Buffer" && Array.isArray(x.data)) return Buffer.from(x.data).toString("hex");
        return x;
      }),
    );

  // ---------------------------------------------------------------- indexer

  async function indexTick(): Promise<number> {
    const cursor = Number(getMeta("cursor") ?? s.deployedLedger);
    const { events, latest } = await chain.events(cursor);
    const ins = db.prepare("INSERT OR IGNORE INTO events (dedupe, payout_id, name, data, ledger, tx_hash, closed_at) VALUES (?,?,?,?,?,?,?)");
    let added = 0;
    for (const e of events) {
      const data = JSON.stringify(safe(e.data));
      const r = ins.run(`${e.txHash}|${e.name}|${e.payoutId}|${data}`, e.payoutId, e.name, data, e.ledger, e.txHash, e.closedAt);
      added += Number(r.changes);
    }
    setMeta("cursor", String(Math.max(cursor, latest - 1)));
    return added;
  }

  let lastCatchUp = 0;
  async function indexThrottled(): Promise<void> {
    if (Date.now() - lastCatchUp < 700) return;
    lastCatchUp = Date.now();
    await indexTick().catch(() => undefined);
  }

  const eventsFor = (id: string): IndexedEvent[] =>
    (db.prepare("SELECT payout_id, name, data, ledger, tx_hash, closed_at FROM events WHERE payout_id = ? ORDER BY n").all(id) as any[]).map((r) => ({
      name: r.name,
      payoutId: r.payout_id,
      data: JSON.parse(r.data),
      ledger: r.ledger,
      txHash: r.tx_hash,
      closedAt: r.closed_at,
    }));

  // ---------------------------------------------------------------- snapshots

  const cache = new Map<string, { at: number; v: PayoutView | null }>();
  async function payoutCached(id: string): Promise<PayoutView | null> {
    const c = cache.get(id);
    if (c && Date.now() - c.at < 800) return c.v;
    const v = await chain.getPayout(id);
    cache.set(id, { at: Date.now(), v });
    return v;
  }

  async function snapshot(id: string): Promise<Record<string, unknown> | null> {
    const q = db.prepare("SELECT * FROM quotes WHERE payout_id = ?").get(id) as any;
    const p = await payoutCached(id);
    if (!p && !q) return null;
    // If the chain is ahead of what we have indexed, catch the index up first so
    // the timeline never lags the status.
    if (p && derivedStatus(eventsFor(id)) !== p.status) await indexThrottled();
    const evs = eventsFor(id);
    const timeline = evs.map((e) => describeEvent(e, nameOf)).filter(Boolean);
    const serverTime = Math.floor(Date.now() / 1000);
    const transfers: BankTransfer[] = [];
    for (const attempt of [0, 1]) {
      try {
        const r = await fetchJson<{ transfer: BankTransfer }>(`${bankUrl}/transfers/${encodeURIComponent(transferReference(id, attempt))}`);
        if (r.ok) transfers.push(r.body.transfer);
      } catch {
        /* bank offline: show what we have */
      }
    }
    if (!p) {
      return safe({
        id,
        status: "Quoted",
        headline: "Quote ready. Waiting for the sender to sign and send the payout.",
        amount: q.amount,
        fee: q.fee,
        fiat_minor: q.fiat_minor,
        currency: q.currency,
        primary: { address: q.primary_addr, name: nameOf(q.primary_addr) },
        backup: { address: q.backup_addr, name: nameOf(q.backup_addr) },
        timeline,
        transfers,
        server_time: serverTime,
      });
    }
    const active = p.attempt === 0 ? p.primary : p.backup;
    const reserveBps = await chain.getPayoutReserveBps(id);
    // Who opened a dispute, and their record (an informational flag for the arbiter; it moves no money).
    const disputedBy = (evs.find((e) => e.name === "disputed")?.data as { by?: string } | undefined)?.by;
    const claimant = disputedBy ? await chain.getClaimant(disputedBy) : null;
    const live = p.status === "ActivePrimary" || p.status === "ActiveBackup";
    const awaiting = p.status === "AwaitingFunds";
    const deadline = awaiting ? (p.fundingDeadline < p.quotesValidUntil ? p.fundingDeadline : p.quotesValidUntil) : live ? p.currentDeadline : p.status === "ProofSubmitted" ? p.disputeDeadline : p.status === "Disputed" ? p.arbiterDeadline : 0n;
    return safe({
      id,
      status: p.status,
      headline: headline(p.status, p.attempt, nameOf, active),
      amount: p.amount,
      fee: p.fee,
      fiat_minor: p.fiatMinor,
      currency: p.currency,
      sender: p.sender,
      confirmer: p.confirmer,
      primary: { address: p.primary, name: nameOf(p.primary) },
      backup: { address: p.backup, name: nameOf(p.backup) },
      active_provider: { address: active, name: nameOf(active) },
      attempt: p.attempt,
      reserve_bps: reserveBps ? { primary: reserveBps[0], backup: reserveBps[1] } : null,
      dispute: disputedBy ? { by: disputedBy, record: claimant } : null,
      held_penalty: p.heldPenalty,
      held_penalty_tbill: p.heldPenaltyT,
      dispute_bond: bpsOf(p.amount, p.rules.disputeBondBps),
      bond_held: p.bond,
      collateral: { primary: p.primaryTbill ? s.tbill?.code ?? "mTBILL" : s.tokenCode, backup: p.backupTbill ? s.tbill?.code ?? "mTBILL" : s.tokenCode },
      deadline,
      deposit:
        p.depositId > 0n
          ? { id: p.depositId, address: depositAddress(s.contractId, p.depositId), total: p.amount + p.fee, funding_deadline: p.fundingDeadline }
          : null,
      deadline_label: awaiting ? "Deposit window ends" : live ? "Deadline for the active provider (plus a short proof grace)" : p.status === "ProofSubmitted" ? "Dispute window ends" : p.status === "Disputed" ? "Arbiter deadline" : "",
      proof_grace: p.rules.proofGrace,
      seconds_left: deadline > 0n ? Number(deadline) - serverTime : null,
      timeline,
      transfers,
      contract_url: `${EXPLORER_CONTRACT}${s.contractId}`,
      server_time: serverTime,
    });
  }

  // ---------------------------------------------------------------- routes

  const app = new Hono();
  app.use("*", cors());

  app.get("/health", (c) => c.json({ ok: true, demoMode: deps.demoMode }));

  const internalOnly = async (c: Context, next: () => Promise<void>) => {
    if (c.req.header("authorization") !== `Bearer ${s.internalToken}`) return c.json({ error: "forbidden" }, 403);
    await next();
  };

  // --- Quotes -------------------------------------------------------------

  app.post("/v1/quotes", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { amount?: unknown; currency?: unknown; recipient?: Recipient; sender?: unknown; mode?: unknown; confirmer?: unknown } | null;
    if (!b) return c.json({ error: "bad_request", message: "JSON body required" }, 400);
    let amount: bigint;
    try {
      amount = parseIntString(b.amount, "amount");
    } catch (e) {
      return c.json({ error: "bad_request", message: (e as Error).message }, 400);
    }
    if (b.currency !== "NGN") return c.json({ error: "bad_request", message: "only NGN is supported" }, 400);
    const r = b.recipient;
    if (!r || typeof r.name !== "string" || r.name.trim().length < 1 || r.name.length > 80) return c.json({ error: "bad_request", message: "recipient.name is required (max 80 characters)" }, 400);
    if (typeof r.bank_code !== "string" || !/^\d{3}$/.test(r.bank_code)) return c.json({ error: "bad_request", message: "recipient.bank_code must be 3 digits" }, 400);
    if (typeof r.account_number !== "string" || !/^\d{10}$/.test(r.account_number)) return c.json({ error: "bad_request", message: "recipient.account_number must be 10 digits" }, 400);
    if (typeof b.sender !== "string" || !(StrKey.isValidEd25519PublicKey(b.sender) || StrKey.isValidContract(b.sender))) return c.json({ error: "bad_request", message: "sender must be a Stellar account (G…) or a passkey account (C…)" }, 400);

    const rules = await chain.getRules();
    if (amount < rules.minAmount || amount > rules.maxAmount) {
      return c.json({ error: "amount_out_of_range", message: `Amount must be between ${rules.minAmount / ONE} and ${rules.maxAmount / ONE} ${s.tokenCode}.` }, 400);
    }

    // Offers from every provider that is online, active and has enough deposit.
    const excluded: { name: string; reason: string }[] = [];
    const offers: Offer[] = [];
    await Promise.all(
      providers.map(async (p) => {
        try {
          const onchain = await chain.getProvider(p.address);
          if (!onchain.active) return void excluded.push({ name: p.name, reason: "not active on chain" });
          // A Poor provider must reserve more (version 4): ask the contract what THIS provider needs.
          const reserve = bpsOf(amount, await chain.getReserveBps(p.address));
          if (onchain.deposit - onchain.reserved < reserve && !(await tbillCovers(onchain, reserve))) return void excluded.push({ name: p.name, reason: "not enough free deposit for this amount" });
          const o = await fetchJson<{ fiat_minor: string }>(`${p.url}/offer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount: amount.toString() }) });
          if (!o.ok) return void excluded.push({ name: p.name, reason: "offline" });
          offers.push({ id: p.id, name: p.name, address: p.address, fiat_minor: BigInt(o.body.fiat_minor), url: p.url, ...(({ score, label }) => ({ score, label }))(reliability(onchain.delivered, onchain.missed, onchain.disputesLost)) });
        } catch {
          excluded.push({ name: p.name, reason: "offline" });
        }
      }),
    );
    if (offers.length < 2) {
      return c.json({ error: "not_enough_providers", message: "Landed needs a main provider and a backup, both online. Not enough are available right now.", excluded }, 503);
    }

    // Best naira amount is primary, next is backup. Both quotes pay the recipient
    // the SAME naira amount: the lower offer. When two offers are equal the more
    // reliable provider goes first (an off-chain choice; it moves no money differently).
    offers.sort((x, y) => (x.fiat_minor === y.fiat_minor ? y.score - x.score || x.id.localeCompare(y.id) : x.fiat_minor > y.fiat_minor ? -1 : 1));
    const primary = offers[0]!;
    const backup = offers[1]!;
    const fiatMinor = backup.fiat_minor;
    // The sender fee follows the main provider's reliability (DECISIONS.md). Both quotes sign this same fee.
    const fee = feeFor(amount, primary.label);
    if (fiatMinor <= 0n) return c.json({ error: "bad_request", message: "amount is too small to deliver any naira" }, 400);

    // Optional: a separate confirmer (for example the recipient's passkey account, C...).
    if (b.confirmer !== undefined && !(typeof b.confirmer === "string" && (StrKey.isValidEd25519PublicKey(b.confirmer) || StrKey.isValidContract(b.confirmer)))) {
      return c.json({ error: "bad_request", message: "confirmer must be a Stellar account (G...) or contract (C...)" }, 400);
    }
    const confirmer = typeof b.confirmer === "string" ? b.confirmer : null;
    const depositMode = b.mode === "deposit";
    const depositId = depositMode ? newDepositId() : null;
    const payoutId = randomBytes(32).toString("hex");
    const salt = newSalt();
    const details: TermsDetails = { recipient: { name: r.name.trim(), bank_code: r.bank_code, account_number: r.account_number }, fiat_minor: fiatMinor.toString(), currency: "NGN" };
    const tHash = termsHash(salt, details).toString("hex");

    const signed: { attempt: number; quote: QuoteJson; signature: string }[] = [];
    for (const [attempt, o] of [primary, backup].entries()) {
      const res = await fetchJson<{ quote: QuoteJson; signature: string; message?: string }>(`${o.url}/quote`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payout_id: payoutId, attempt, sender: b.sender, amount: amount.toString(), fee: fee.toString(), fiat_minor: fiatMinor.toString(), currency: "NGN", terms_hash: tHash }),
      }).catch(() => null);
      if (!res || !res.ok) return c.json({ error: "quote_declined", message: `${o.name} did not sign a quote${res?.body?.message ? `: ${res.body.message}` : ""}` }, 502);
      signed.push({ attempt, quote: res.body.quote, signature: res.body.signature });
    }

    const expiresAt = Math.min(...signed.map((x) => Number(x.quote.expires_at)));
    db.prepare(
      "INSERT INTO quotes (payout_id, sender, amount, fee, fiat_minor, currency, primary_addr, backup_addr, quotes_json, terms_enc, terms_hash, expires_at, created_at, deposit_id, confirmer) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      payoutId, b.sender, amount.toString(), fee.toString(), fiatMinor.toString(), "NGN", primary.address, backup.address,
      JSON.stringify(signed), encryptJson(encKey, { salt: salt.toString("hex"), details }), tHash, expiresAt, Math.floor(Date.now() / 1000), depositId === null ? null : depositId.toString(), confirmer,
    );

    return c.json(
      safe({
        quote_id: payoutId,
        payout_id: payoutId,
        expires_at: expiresAt,
        amount,
        fee,
        fee_bps: feeBpsFor(primary.label),
        fee_reason: { provider: primary.name, label: primary.label, score: primary.score },
        total_to_lock: amount + fee,
        fiat_minor: fiatMinor,
        currency: "NGN",
        primary: { id: primary.id, name: primary.name, address: primary.address, offered_fiat_minor: primary.fiat_minor },
        backup: { id: backup.id, name: backup.name, address: backup.address, offered_fiat_minor: backup.fiat_minor },
        excluded,
        mode: depositMode ? "deposit" : "wallet",
        confirmer,
        ...(depositId === null ? {} : { deposit_id: depositId, deposit_address: depositAddress(s.contractId, depositId), funding_window_seconds: rules.fundingWindow }),
        primary_window_seconds: rules.primaryWindow,
        backup_window_seconds: rules.backupWindow,
        late_penalty_bps: rules.latePenaltyBps,
        on_failure: `If ${primary.name} has not paid by the deadline, ${backup.name} takes over automatically and ${primary.name} is charged a ${rules.latePenaltyBps / 100}% penalty that is paid to ${backup.name}. If both fail, you get everything back plus both penalties.`,
      }),
      201,
    );
  });

  // --- Unsigned transactions ---------------------------------------------

  app.post("/v1/payouts", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { quote_id?: string } | null;
    if (!b || typeof b.quote_id !== "string" || !/^[0-9a-f]{64}$/.test(b.quote_id)) return c.json({ error: "bad_request", message: "quote_id required" }, 400);
    const q = db.prepare("SELECT * FROM quotes WHERE payout_id = ?").get(b.quote_id) as any;
    if (!q) return c.json({ error: "not_found", message: "unknown quote" }, 404);
    if (q.expires_at - 30 < Math.floor(Date.now() / 1000)) return c.json({ error: "quote_expired", message: "This quote has expired. Ask for a new one." }, 410);
    const signed = JSON.parse(q.quotes_json) as { attempt: number; quote: QuoteJson; signature: string }[];
    const pq = quoteFromJson(signed[0]!.quote);
    const bq = quoteFromJson(signed[1]!.quote);
    const request = { id: unhex(q.payout_id), confirmer: (q.confirmer as string | null) ?? null, primary: q.primary_addr, backup: q.backup_addr, amount: BigInt(q.amount), fee: BigInt(q.fee), fiatMinor: BigInt(q.fiat_minor), currency: "NGN", termsHash: unhex(q.terms_hash) };
    const psig = Buffer.from(signed[0]!.signature, "hex");
    const bsig = Buffer.from(signed[1]!.signature, "hex");
    const build = q.deposit_id
      ? chain.buildUnsigned(q.sender, "create_deposit_payout", ...chain.createDepositPayoutArgs(q.sender, request, BigInt(q.deposit_id), pq, psig, bq, bsig))
      : chain.buildUnsigned(q.sender, "create_payout", ...chain.createPayoutArgs(q.sender, request, pq, psig, bq, bsig));
    const xdrB64 = await build.catch((e: unknown) => {
      throw new ApiError(e instanceof ChainError && e.contractCode ? 409 : 502, e instanceof Error ? e.message : String(e));
    });
    return c.json({ payout_id: q.payout_id, xdr: xdrB64, network_passphrase: s.network.passphrase, signer: q.sender });
  });

  app.post("/v1/payouts/:id/actions", async (c) => {
    const id = c.req.param("id");
    const b = (await c.req.json().catch(() => null)) as { action?: string; caller?: string } | null;
    if (!/^[0-9a-f]{64}$/.test(id) || !b || typeof b.caller !== "string" || !StrKey.isValidEd25519PublicKey(b.caller)) return c.json({ error: "bad_request" }, 400);
    let xdrB64: string;
    if (b.action === "confirm") xdrB64 = await chain.buildUnsigned(b.caller, "confirm_received", bytes(unhex(id)), addr(b.caller));
    else if (b.action === "dispute") xdrB64 = await chain.buildUnsigned(b.caller, "open_dispute", bytes(unhex(id)), addr(b.caller), bytes(randomBytes(32)));
    else return c.json({ error: "bad_request", message: "action must be confirm or dispute" }, 400);
    return c.json({ xdr: xdrB64, network_passphrase: s.network.passphrase, signer: b.caller });
  });

  app.post("/v1/transactions", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { xdr?: string } | null;
    if (!b || typeof b.xdr !== "string") return c.json({ error: "bad_request", message: "xdr required" }, 400);
    const ok = transactionAllowed(b.xdr, { passphrase: s.network.passphrase, contractId: s.contractId, tokenId: s.tokenId, tokenCode: s.tokenCode, tokenIssuer: s.tokenIssuer });
    if (!ok.ok) return c.json({ error: "not_allowed", message: ok.reason }, 403);
    try {
      const r = await chain.submitSigned(b.xdr);
      indexTick().catch(() => undefined);
      return c.json({ hash: r.hash, ledger: r.ledger, explorer_url: `${EXPLORER_TX}${r.hash}` });
    } catch (e) {
      const ce = e as ChainError;
      return c.json({ error: "chain_error", message: friendlyChainError(ce), code: ce.contractCode ?? null }, 409);
    }
  });

  // --- Reads --------------------------------------------------------------

  app.get("/v1/payouts/:id", async (c) => {
    const snap = await snapshot(c.req.param("id")).catch((e) => {
      throw new ApiError(502, e instanceof Error ? e.message : String(e));
    });
    return snap ? c.json(snap) : c.json({ error: "not_found" }, 404);
  });

  app.get("/v1/payouts/:id/events", (c) => {
    const id = c.req.param("id");
    return streamSSE(c, async (stream) => {
      let last = "";
      let beat = 0;
      let closed = false;
      stream.onAbort(() => {
        closed = true;
      });
      while (!closed) {
        try {
          const snap = await snapshot(id);
          const body = JSON.stringify(snap ?? { error: "not_found" });
          // seconds_left changes every second; only push when something else changed
          const key = body.replace(/"(seconds_left|server_time)":-?\d+,?/g, "");
          if (key !== last) {
            last = key;
            await stream.writeSSE({ event: "update", data: body });
          } else if (++beat % 15 === 0) {
            await stream.writeSSE({ event: "ping", data: "{}" });
          }
        } catch (e) {
          await stream.writeSSE({ event: "error", data: JSON.stringify({ message: e instanceof Error ? e.message : String(e) }) });
        }
        await stream.sleep(1000);
      }
    });
  });

  app.get("/v1/payouts", (c) => {
    const sender = c.req.query("sender");
    const rows = (sender
      ? db.prepare("SELECT payout_id, amount, fiat_minor, created_at FROM quotes WHERE sender = ? ORDER BY created_at DESC LIMIT 20").all(sender)
      : db.prepare("SELECT payout_id, amount, fiat_minor, created_at FROM quotes ORDER BY created_at DESC LIMIT 20").all()) as any[];
    return c.json(
      safe({
        payouts: rows.map((r) => ({ id: r.payout_id, amount: r.amount, fiat_minor: r.fiat_minor, created_at: r.created_at, status: derivedStatus(eventsFor(r.payout_id)) ?? "Quoted" })),
      }),
    );
  });

  /** Deposits that came in through a deposit address but did not fund a payout, and were sent back. */
  app.get("/v1/strays", (c) => {
    const rows = db.prepare("SELECT data, tx_hash, closed_at FROM events WHERE name = 'stray_refunded' ORDER BY n DESC LIMIT 50").all() as any[];
    return c.json({ refunds: rows.map((r) => ({ ...JSON.parse(r.data), tx_hash: r.tx_hash, at: r.closed_at, explorer_url: `${EXPLORER_TX}${r.tx_hash}` })) });
  });

  app.get("/v1/providers", async (c) => {
    const out = await Promise.all(
      providers.map(async (p) => {
        const [onchain, agent] = await Promise.all([
          chain.getProvider(p.address).catch(() => null),
          fetchJson<{ killed: boolean }>(`${p.url}/status`).catch(() => null),
        ]);
        return {
          id: p.id,
          name: p.name,
          address: p.address,
          rate_kobo_per_usdc: p.rate,
          reserve_bps: await chain.getReserveBps(p.address).catch(() => null),
          reliability: onchain ? reliability(onchain.delivered, onchain.missed, onchain.disputesLost) : null,
          online: Boolean(agent && agent.ok && !agent.body.killed),
          agent_state: !agent || !agent.ok ? "unreachable" : agent.body.killed ? "killed (demo)" : "running",
          onchain,
        };
      }),
    );
    const totals = await chain.getTotals().catch(() => null);
    return c.json(safe({ providers: out, totals, contract_id: s.contractId, contract_url: `${EXPLORER_CONTRACT}${s.contractId}` }));
  });

  /** How to fund a Stellar wallet from another chain with Circle CCTP. Pure information: nothing moves. */
  app.get("/v1/cctp/plan", (c) => {
    const recipient = c.req.query("recipient") ?? "";
    if (!isForwardRecipient(recipient)) return c.json({ error: "bad_request", message: "recipient must be a Stellar G..., C... or M... address" }, 400);
    return c.json({ ...cctpPlan(recipient), applies: s.tokenMode === "circle", note: s.tokenMode === "circle" ? null : "This instance uses a self-issued demo token, which Circle CCTP cannot mint. Use the Circle-USDC instance." });
  });

  // --- CCTP from the browser (Circle-USDC instance only) --------------------------------
  //
  // The person's own EVM wallet signs the burn on Arc in the browser. These two endpoints do the
  // rest: ask Circle's sandbox for the attestation (so the browser needs no cross-origin call), and
  // submit `mint_and_forward` on Stellar with the API's sponsor account paying the fee, so the
  // recipient needs no XLM. The mint is permissionless and pays whatever recipient the burn named,
  // so relaying it cannot redirect funds; only this one call on Circle's forwarder is relayed.

  const irisBase = process.env.CCTP_IRIS_URL ?? CCTP.irisSandbox;
  const isHex = (v: unknown, maxBytes: number): v is string => typeof v === "string" && /^(0x)?([0-9a-fA-F]{2})+$/.test(v) && v.replace(/^0x/, "").length / 2 <= maxBytes;

  app.get("/v1/cctp/attestation", async (c) => {
    const tx = c.req.query("tx") ?? "";
    if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) return c.json({ error: "bad_request", message: "tx must be the 0x... hash of the burn transaction on Arc" }, 400);
    try {
      const m = await pollAttestation(CCTP.arcTestnetDomain, tx, undefined, irisBase);
      return c.json(m ? { status: "complete", message: m.message, attestation: m.attestation } : { status: "pending" });
    } catch (e) {
      return c.json({ error: "attestation_unavailable", message: e instanceof Error ? e.message : "Circle's attestation service did not answer" }, 502);
    }
  });

  app.post("/v1/cctp/mint", async (c) => {
    if (s.tokenMode !== "circle") return c.json({ error: "not_applicable", message: "This instance uses a self-issued demo token. Circle CCTP only mints Circle's USDC." }, 409);
    const b = (await c.req.json().catch(() => null)) as { message?: unknown; attestation?: unknown } | null;
    if (!b || !isHex(b.message, 4096) || !isHex(b.attestation, 4096)) return c.json({ error: "bad_request", message: "message and attestation must be hex strings" }, 400);
    const raw = (h: string) => Buffer.from(h.replace(/^0x/, ""), "hex");
    try {
      const r = await oneAtATime(async () => {
        const account = await chain.server.getAccount(sponsor.public);
        const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase })
          .addOperation(new Contract(CCTP.stellar.forwarder).call("mint_and_forward", bytes(raw(b.message as string)), bytes(raw(b.attestation as string))))
          .setTimeout(120)
          .build();
        // Simulating first costs nothing: a message that is not valid, already used or not yet attested stops here.
        const prepared = await chain.server.prepareTransaction(tx);
        prepared.sign(Keypair.fromSecret(sponsor.secret));
        return chain.submitSigned(prepared.toXDR());
      });
      return c.json({ hash: r.hash, explorer_url: `${EXPLORER_TX}${r.hash}`, fee_paid_by: sponsor.public });
    } catch (e) {
      const raw0 = e instanceof Error ? e.message : String(e);
      return c.json({ error: "cctp_refused", message: `Circle's forwarder refused this message (it may be invalid, already used, or not yet attested): ${raw0.split("\n")[0]!.slice(0, 160)}` }, 409);
    }
  });

  // --- Internal (agents) ----------------------------------------------------

  app.get("/internal/terms/:id", internalOnly, (c) => {
    const id = c.req.param("id");
    const q = db.prepare("SELECT * FROM quotes WHERE payout_id = ?").get(id) as any;
    if (!q) return c.json({ error: "not_found" }, 404);
    const provider = c.req.query("provider");
    if (provider) {
      const st = derivedStatus(eventsFor(id));
      const failedOver = eventsFor(id).some((e) => e.name === "failed_over");
      const active = failedOver ? q.backup_addr : q.primary_addr;
      if (!isActiveStatus(st) || active !== provider) return c.json({ error: "forbidden", message: "not the active provider" }, 403);
    }
    return c.json(decryptJson<Record<string, unknown>>(encKey, q.terms_enc));
  });

  app.get("/internal/active", internalOnly, (c) => {
    const provider = c.req.query("provider");
    if (!provider) return c.json({ error: "bad_request" }, 400);
    const rows = db.prepare("SELECT payout_id, primary_addr, backup_addr FROM quotes ORDER BY created_at DESC LIMIT 200").all() as any[];
    const ids: string[] = [];
    for (const q of rows) {
      const evs = eventsFor(q.payout_id);
      if (!isActiveStatus(derivedStatus(evs))) continue;
      const active = evs.some((e) => e.name === "failed_over") ? q.backup_addr : q.primary_addr;
      if (active === provider) ids.push(q.payout_id);
    }
    return c.json({ ids });
  });

  // --- Demo (only when DEMO_MODE=true) -------------------------------------

  app.get("/demo/info", (c) =>
    c.json(
      safe({
        demo_mode: deps.demoMode,
        network: "Stellar testnet",
        contract_id: s.contractId,
        contract_url: `${EXPLORER_CONTRACT}${s.contractId}`,
        token: { id: s.tokenId, code: s.tokenCode, issuer: s.tokenIssuer, mode: s.tokenMode },
        tbill: s.tbill ?? null,
        attestors: { count: s.attestors.length, threshold: s.attestorThreshold },
        rpc: s.network.rpc,
        passphrase: s.network.passphrase,
        fee_payer: deps.relayer ? `relayer (${deps.relayer.name})` : "built-in sponsor account",
        smart_account: deps.smartAccount ?? SMART_ACCOUNT_TESTNET,
        providers: providers.map((p) => ({ id: p.id, name: p.name, address: p.address })),
        rules: s.rules,
        labels: ["Testnet", "Simulated bank", "Mock exchange rate"],
      }),
    ),
  );

  const demoOnly = async (c: Context, next: () => Promise<void>) => {
    if (!deps.demoMode) return c.json({ error: "demo_disabled", message: "Demo endpoints are disabled unless DEMO_MODE=true." }, 404);
    await next();
  };

  const providerById = (id: string) => providers.find((p) => p.id === id.toUpperCase());
  app.post("/demo/providers/:id/kill", demoOnly, async (c) => {
    const p = providerById(c.req.param("id"));
    if (!p) return c.json({ error: "not_found" }, 404);
    const r = await fetchJson(`${p.url}/control/kill`, { method: "POST" });
    return c.json({ id: p.id, killed: r.ok });
  });
  app.post("/demo/providers/:id/revive", demoOnly, async (c) => {
    const p = providerById(c.req.param("id"));
    if (!p) return c.json({ error: "not_found" }, 404);
    const r = await fetchJson(`${p.url}/control/revive`, { method: "POST" });
    return c.json({ id: p.id, killed: !r.ok });
  });
  app.post("/demo/reset", demoOnly, async (c) => {
    await Promise.all(providers.map((p) => fetchJson(`${p.url}/control/revive`, { method: "POST" }).catch(() => null)));
    return c.json({ ok: true, message: "Both providers revived." });
  });

  /** A wallet with no trustline yet simply holds 0 (the token contract errors instead of returning 0). */
  const balanceOf = async (pub: string): Promise<bigint> => {
    try {
      return await chain.tokenBalance(s.tokenId, pub);
    } catch {
      return 0n;
    }
  };

  const hasTrustline = async (pub: string): Promise<boolean> => {
    const key = xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId: Keypair.fromPublicKey(pub).xdrAccountId(), asset: asset.toTrustLineXDRObject() }));
    const res = await chain.server.getLedgerEntries(key);
    return res.entries.length > 0;
  };

  app.post("/demo/wallet/prepare", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { public?: string } | null;
    if (!b || typeof b.public !== "string" || !StrKey.isValidEd25519PublicKey(b.public)) return c.json({ error: "bad_request" }, 400);
    await friendbot(b.public, chain.server);
    if (await hasTrustline(b.public)) return c.json({ needs_trustline: false });
    const account = await chain.server.getAccount(b.public);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase }).addOperation(Operation.changeTrust({ asset })).setTimeout(300).build();
    return c.json({ needs_trustline: true, xdr: tx.toXDR(), network_passphrase: s.network.passphrase });
  });

  app.post("/demo/wallet/fund", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { public?: string } | null;
    if (b && typeof b.public === "string" && StrKey.isValidContract(b.public)) {
      // A passkey account (C...) needs no trustline: the token contract holds its balance.
      // The issuer sends test tokens with a token-contract transfer, which mints them.
      if (s.tokenMode === "circle") return c.json({ error: "not_applicable", message: "This instance uses Circle's USDC. Bring USDC with the Bridge from Arc card or Circle's faucet." }, 409);
      const holder = b.public;
      const bal = await balanceOf(holder);
      if (bal >= 500n * ONE) return c.json({ funded: false, balance: bal.toString(), message: "Wallet already has enough test tokens." });
      const r = await oneAtATime(() => submitSoroban(chain.server, s.issuer.secret, new Contract(s.tokenId).call("transfer", addr(s.issuer.public), addr(holder), i128(1000n * ONE)), "demo faucet (passkey account)"));
      return c.json({ funded: true, hash: r.hash, balance: (bal + 1000n * ONE).toString() });
    }
    if (!b || typeof b.public !== "string" || !StrKey.isValidEd25519PublicKey(b.public)) return c.json({ error: "bad_request" }, 400);
    if (!(await hasTrustline(b.public))) return c.json({ error: "no_trustline", message: "Add the test token first." }, 409);
    const bal = await balanceOf(b.public);
    if (bal >= 500n * ONE) return c.json({ funded: false, balance: bal.toString(), message: "Wallet already has enough test tokens." });
    const r = await submitClassic(chain.server, s.issuer.secret, [Operation.payment({ destination: b.public, asset, amount: "1000" })], "demo faucet");
    return c.json({ funded: true, hash: r.hash, balance: (bal + 1000n * ONE).toString() });
  });

  /** DEMO ONLY: build the demo wallet's token transfer to a payout's `W...` deposit address. */
  app.post("/demo/wallet/pay-deposit", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { public?: string; payout_id?: string; amount?: string } | null;
    if (!b || typeof b.public !== "string" || !StrKey.isValidEd25519PublicKey(b.public) || typeof b.payout_id !== "string" || !/^[0-9a-f]{64}$/.test(b.payout_id)) return c.json({ error: "bad_request" }, 400);
    const p = await chain.getPayout(b.payout_id);
    if (!p || p.depositId === 0n) return c.json({ error: "not_found", message: "that payout has no deposit address" }, 404);
    // Optional amount lets the demo show a wrong-amount deposit being refunded.
    const amount = b.amount !== undefined ? parseIntString(b.amount, "amount") : p.amount + p.fee;
    const to = Address.fromString(depositAddress(s.contractId, p.depositId)).toScVal();
    const xdrB64 = await chain.buildUnsignedFor(s.tokenId, b.public, "transfer", addr(b.public), to, i128(amount));
    return c.json({ xdr: xdrB64, network_passphrase: s.network.passphrase, signer: b.public });
  });

  app.get("/demo/balance/:public", async (c) => {
    const p = c.req.param("public");
    if (!StrKey.isValidEd25519PublicKey(p) && !StrKey.isValidContract(p)) return c.json({ error: "bad_request" }, 400);
    return c.json({ balance: (await balanceOf(p)).toString() });
  });

  // --- Sponsored transactions (P1-b) -------------------------------------------
  //
  // A recipient who holds no XLM can still confirm a payout. The SPONSOR account
  // is the transaction source and pays the fee; the recipient only signs the
  // Soroban authorisation (for a passkey account: with their fingerprint). This is
  // the same technique a relayer uses. Only `confirm_received` on the Landed
  // contract is sponsored, so the sponsor cannot be made to pay for anything else.

  const sponsor = s.sponsor ?? s.confirmer;
  let sponsorBusy: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T,>(fn: () => Promise<T>): Promise<T> => {
    const run = sponsorBusy.then(fn, fn);
    sponsorBusy = run.catch(() => undefined);
    return run;
  };

  // The sponsor signs and pays only for calls this API built itself in /prepare. Each
  // prepared call is remembered by the hash of its host function for 10 minutes; /submit
  // refuses anything else, so the sponsor cannot be made to pay for an arbitrary call.
  const prepared = new Map<string, number>();
  const remember = (fn: xdr.HostFunction) => {
    const now = Date.now();
    for (const [k, until] of prepared) if (until < now) prepared.delete(k);
    prepared.set(Buffer.from(hash(fn.toXDR())).toString("hex"), now + 10 * 60_000);
  };
  const wasPrepared = (fn: xdr.HostFunction) => (prepared.get(Buffer.from(hash(fn.toXDR())).toString("hex")) ?? 0) >= Date.now();

  type Sponsorable = { action?: string; payout_id?: string; quote_id?: string; caller?: string; amount?: string };

  /** The one contract call a sponsored action stands for. Every action is the sender's or a named confirmer's own. */
  async function sponsoredCall(b: Sponsorable): Promise<{ contract: string; fn: string; args: xdr.ScVal[] } | { error: string; status: 400 | 404 | 410 }> {
    const caller = b.caller!;
    const action = b.action ?? "confirm";
    if (action === "confirm" || action === "dispute") {
      if (typeof b.payout_id !== "string" || !/^[0-9a-f]{64}$/.test(b.payout_id)) return { error: "payout_id required", status: 400 };
      return action === "confirm"
        ? { contract: s.contractId, fn: "confirm_received", args: [bytes(unhex(b.payout_id)), addr(caller)] }
        : { contract: s.contractId, fn: "open_dispute", args: [bytes(unhex(b.payout_id)), addr(caller), bytes(randomBytes(32))] };
    }
    if (action === "create_payout") {
      if (typeof b.quote_id !== "string" || !/^[0-9a-f]{64}$/.test(b.quote_id)) return { error: "quote_id required", status: 400 };
      const q = db.prepare("SELECT * FROM quotes WHERE payout_id = ?").get(b.quote_id) as any;
      if (!q) return { error: "unknown quote", status: 404 };
      if (q.sender !== caller) return { error: "This quote was made for another sender.", status: 400 };
      if (q.expires_at - 30 < Math.floor(Date.now() / 1000)) return { error: "This quote has expired. Ask for a new one.", status: 410 };
      const signed = JSON.parse(q.quotes_json) as { attempt: number; quote: QuoteJson; signature: string }[];
      const pq = quoteFromJson(signed[0]!.quote);
      const bq = quoteFromJson(signed[1]!.quote);
      const request = { id: unhex(q.payout_id), confirmer: (q.confirmer as string | null) ?? null, primary: q.primary_addr, backup: q.backup_addr, amount: BigInt(q.amount), fee: BigInt(q.fee), fiatMinor: BigInt(q.fiat_minor), currency: "NGN", termsHash: unhex(q.terms_hash) };
      const psig = Buffer.from(signed[0]!.signature, "hex");
      const bsig = Buffer.from(signed[1]!.signature, "hex");
      return q.deposit_id
        ? { contract: s.contractId, fn: "create_deposit_payout", args: chain.createDepositPayoutArgs(q.sender, request, BigInt(q.deposit_id), pq, psig, bq, bsig) }
        : { contract: s.contractId, fn: "create_payout", args: chain.createPayoutArgs(q.sender, request, pq, psig, bq, bsig) };
    }
    if (action === "pay_deposit") {
      // DEMO: the sender pays a payout's W... deposit address from their own passkey account.
      if (typeof b.payout_id !== "string" || !/^[0-9a-f]{64}$/.test(b.payout_id)) return { error: "payout_id required", status: 400 };
      const p = await chain.getPayout(b.payout_id);
      if (!p || p.depositId === 0n) return { error: "that payout has no deposit address", status: 404 };
      const amount = b.amount !== undefined ? parseIntString(b.amount, "amount") : p.amount + p.fee;
      return { contract: s.tokenId, fn: "transfer", args: [addr(caller), Address.fromString(depositAddress(s.contractId, p.depositId)).toScVal(), i128(amount)] };
    }
    return { error: "action must be create_payout, confirm, dispute or pay_deposit", status: 400 };
  }

  app.post("/v1/sponsored/prepare", async (c) => {
    const b = (await c.req.json().catch(() => null)) as Sponsorable | null;
    if (!b || typeof b.caller !== "string" || !(StrKey.isValidEd25519PublicKey(b.caller) || StrKey.isValidContract(b.caller))) {
      return c.json({ error: "bad_request", message: "caller is required" }, 400);
    }
    const call = await sponsoredCall(b);
    if ("error" in call) return c.json({ error: "bad_request", message: call.error }, call.status);
    const account = await chain.server.getAccount(sponsor.public);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase })
      .addOperation(new Contract(call.contract).call(call.fn, ...call.args))
      .setTimeout(300)
      .build();
    const sim = await chain.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) return c.json({ error: "chain_error", message: friendlyChainError(new ChainError(call.fn, sim.error)) }, 409);
    const assembled = rpc.assembleTransaction(tx, sim).build();
    const op = assembled.operations[0] as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
    const validUntil = (await chain.server.getLatestLedger()).sequence + 300;
    const signers: { index: number; payload: string }[] = [];
    (op.auth ?? []).forEach((entry, index) => {
      if (inspectAuthEntry(entry).address !== b.caller) return;
      const preimage = buildAuthorizationEntryPreimage(entry, validUntil, s.network.passphrase);
      signers.push({ index, payload: Buffer.from(hash(preimage.toXDR())).toString("hex") });
    });
    if (signers.length === 0) return c.json({ error: "no_auth_needed", message: "That account does not need to sign this transaction." }, 409);
    remember(op.func);
    return c.json({ xdr: assembled.toXDR(), valid_until: validUntil, signers, sponsor: sponsor.public, network_passphrase: s.network.passphrase, action: b.action ?? "confirm" });
  });

  app.post("/v1/sponsored/submit", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { xdr?: string; valid_until?: number; signatures?: { index: number; signature_scval: string }[] } | null;
    if (!b || typeof b.xdr !== "string" || typeof b.valid_until !== "number" || !Array.isArray(b.signatures) || b.signatures.length === 0) return c.json({ error: "bad_request" }, 400);
    let inner: Transaction;
    try {
      inner = TransactionBuilder.fromXDR(b.xdr, s.network.passphrase) as Transaction;
    } catch {
      return c.json({ error: "bad_request", message: "not a transaction" }, 400);
    }
    const op = inner.operations[0] as { type?: string; func?: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
    // The sponsor only pays for a call /prepare built (see `remember`).
    const fn = op?.func;
    const ok = inner.operations.length === 1 && op.type === "invokeHostFunction" && fn !== undefined && wasPrepared(fn) && inner.source === sponsor.public;
    if (!ok) return c.json({ error: "not_allowed", message: "Only a call prepared by this API can be sponsored. Prepare it again." }, 403);
    let auth = [...(op.auth ?? [])];
    try {
      for (const sg of b.signatures) {
        const entry = auth[sg.index];
        if (!entry) return c.json({ error: "bad_request", message: "no such authorisation entry" }, 400);
        const value = xdr.ScVal.fromXDR(sg.signature_scval, "base64");
        auth[sg.index] = await authorizeEntry(entry, async () => ({ signatureScVal: value }), b.valid_until, s.network.passphrase);
      }
    } catch (e) {
      return c.json({ error: "bad_request", message: e instanceof Error ? e.message : String(e) }, 400);
    }
    try {
      const r = await oneAtATime(async () => {
        const account = await chain.server.getAccount(sponsor.public);
        const rebuilt = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase })
          .addOperation(Operation.invokeHostFunction({ func: fn!, auth }))
          .setTimeout(120)
          .build();
        // Re-simulate now that the signature is attached: the cost of verifying it is only counted this way.
        const ready = await chain.server.prepareTransaction(rebuilt);
        ready.sign(Keypair.fromSecret(sponsor.secret));
        return chain.submitSigned(ready.toXDR());
      });
      indexTick().catch(() => undefined);
      return c.json({ hash: r.hash, ledger: r.ledger, explorer_url: `${EXPLORER_TX}${r.hash}`, fee_paid_by: sponsor.public });
    } catch (e) {
      const ce = e as ChainError;
      return c.json({ error: "chain_error", message: friendlyChainError(ce), code: ce.contractCode ?? null }, 409);
    }
  });

  // --- Relayed confirmations (OpenZeppelin smart accounts / Channels) -------------
  //
  // Same one allowed call (confirm_received on this contract), but the caller signs
  // with any wallet that can sign an authorisation entry (for example a Smart Account
  // Kit wallet) and the fee is paid by a relayer when one is configured, else by the
  // built-in sponsor account.

  const isConfirmReceived = (fn: xdr.HostFunction | undefined): fn is xdr.HostFunction =>
    fn?.type === "hostFunctionTypeInvokeContract" &&
    Address.fromScAddress(fn.invokeContract.contractAddress).toString() === s.contractId &&
    String(fn.invokeContract.functionName) === "confirm_received";

  app.post("/v1/relayed/prepare", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { payout_id?: string; caller?: string } | null;
    if (!b || typeof b.payout_id !== "string" || !/^[0-9a-f]{64}$/.test(b.payout_id) || typeof b.caller !== "string" || !StrKey.isValidContract(b.caller)) {
      return c.json({ error: "bad_request", message: "payout_id and a contract caller (C...) are required" }, 400);
    }
    const account = await chain.server.getAccount(sponsor.public);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase })
      .addOperation(new Contract(s.contractId).call("confirm_received", bytes(unhex(b.payout_id)), addr(b.caller)))
      .setTimeout(300)
      .build();
    const sim = await chain.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) return c.json({ error: "chain_error", message: friendlyChainError(new ChainError("confirm_received", sim.error)) }, 409);
    const op = rpc.assembleTransaction(tx, sim).build().operations[0] as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
    const entries = op.auth ?? [];
    const mine = entries.map((e, i) => (inspectAuthEntry(e).address === b.caller ? i : -1)).filter((i) => i >= 0);
    if (mine.length === 0) return c.json({ error: "no_auth_needed", message: "That account does not need to sign this transaction." }, 409);
    const validUntil = (await chain.server.getLatestLedger()).sequence + 300;
    return c.json({ func: op.func.toXDR("base64"), auth: entries.map((e) => e.toXDR("base64")), sign_indexes: mine, valid_until: validUntil, fee_payer: deps.relayer ? `relayer (${deps.relayer.name})` : sponsor.public });
  });

  app.post("/v1/relayed/submit", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { func?: string; auth?: string[] } | null;
    if (!b || typeof b.func !== "string" || !Array.isArray(b.auth) || b.auth.some((a) => typeof a !== "string")) return c.json({ error: "bad_request" }, 400);
    let fn: xdr.HostFunction;
    try {
      fn = xdr.HostFunction.fromXDR(b.func, "base64");
      for (const a of b.auth) xdr.SorobanAuthorizationEntry.fromXDR(a, "base64");
    } catch {
      return c.json({ error: "bad_request", message: "func and auth must be base64 XDR" }, 400);
    }
    if (!isConfirmReceived(fn)) return c.json({ error: "not_allowed", message: "Only confirm_received on the Landed contract can be relayed." }, 403);
    try {
      if (deps.relayer) {
        const r = await deps.relayer.send(b.func, b.auth);
        indexTick().catch(() => undefined);
        return c.json({ hash: r.hash, status: r.status ?? null, explorer_url: `${EXPLORER_TX}${r.hash}`, fee_paid_by: `relayer (${deps.relayer.name})` });
      }
      const auth = b.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, "base64"));
      const r = await oneAtATime(async () => {
        const account = await chain.server.getAccount(sponsor.public);
        const rebuilt = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase }).addOperation(Operation.invokeHostFunction({ func: fn, auth })).setTimeout(120).build();
        const prepared = await chain.server.prepareTransaction(rebuilt);
        prepared.sign(Keypair.fromSecret(sponsor.secret));
        return chain.submitSigned(prepared.toXDR());
      });
      indexTick().catch(() => undefined);
      return c.json({ hash: r.hash, status: "confirmed", explorer_url: `${EXPLORER_TX}${r.hash}`, fee_paid_by: sponsor.public });
    } catch (e) {
      if (e instanceof RelayerError) return c.json({ error: "relayer_error", message: e.message, code: e.code ?? null }, 502);
      const ce = e as ChainError;
      return c.json({ error: "chain_error", message: friendlyChainError(ce), code: ce.contractCode ?? null }, 409);
    }
  });

  // --- Passkey accounts and sign-in ---------------------------------------------
  //
  // One passkey, one smart account, at an address fixed by the passkey's credential id
  // (passkeyAccountAddress). Signing in is a WebAuthn assertion over a one-time challenge,
  // checked against the public key the account holds on chain.

  const readPublicKey = async (account: string): Promise<Uint8Array | null> => {
    try {
      const v = await chain.viewOn<Uint8Array | Buffer>(account, "public_key");
      return v ? new Uint8Array(v) : null;
    } catch {
      return null; // not deployed (or not a passkey account)
    }
  };

  /** Deploy the passkey's account (the sponsor pays), or return it if it already exists with this key. */
  async function registerPasskey(credentialId: string, publicKeyHex: string): Promise<{ account: string; created: boolean } | { error: string }> {
    const account = passkeyAccountAddress(sponsor.public, credentialId, s.network.passphrase);
    const existing = await readPublicKey(account);
    if (existing) {
      return Buffer.from(existing).toString("hex") === publicKeyHex.toLowerCase() ? { account, created: false } : { error: "This passkey id already belongs to another key." };
    }
    const id = await oneAtATime(() => deployWasm(chain.server, sponsor, "passkey_account", [bytes(unhex(publicKeyHex))], passkeySalt(credentialId)));
    if (id !== account) throw new Error(`passkey account deployed at ${id}, expected ${account}`);
    return { account, created: true };
  }

  const validCredential = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{16,1400}$/.test(v);
  const validPoint = (v: unknown): v is string => typeof v === "string" && /^04[0-9a-f]{128}$/i.test(v);

  /** Create a passkey account. The browser just made the passkey, so it holds the private key. */
  app.post("/v1/passkeys/register", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { credential_id?: unknown; public_key?: unknown } | null;
    if (!b || !validCredential(b.credential_id) || !validPoint(b.public_key)) return c.json({ error: "bad_request", message: "credential_id (base64url) and public_key (130 hex characters) are required" }, 400);
    const r = await registerPasskey(b.credential_id, b.public_key);
    if ("error" in r) return c.json({ error: "conflict", message: r.error }, 409);
    return c.json({ account: r.account, created: r.created, explorer_url: `${EXPLORER_CONTRACT}${r.account}` }, r.created ? 201 : 200);
  });

  const challenges = new Map<string, number>();
  app.post("/v1/passkeys/challenge", (c) => {
    const now = Date.now();
    for (const [k, until] of challenges) if (until < now) challenges.delete(k);
    const challenge = toBase64Url(randomBytes(32));
    challenges.set(challenge, now + 5 * 60_000);
    return c.json({ challenge, expires_in_seconds: 300 });
  });

  /** Sign in: which account does this passkey control? Proven by a signature, never taken on trust. */
  app.post("/v1/passkeys/login", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { credential_id?: unknown; challenge?: unknown; authenticator_data?: unknown; client_data_json?: unknown; signature?: unknown } | null;
    if (!b || !validCredential(b.credential_id) || typeof b.challenge !== "string" || typeof b.authenticator_data !== "string" || typeof b.client_data_json !== "string" || typeof b.signature !== "string") {
      return c.json({ error: "bad_request", message: "credential_id, challenge, authenticator_data, client_data_json and signature are required" }, 400);
    }
    const until = challenges.get(b.challenge);
    challenges.delete(b.challenge); // one use only
    if (!until || until < Date.now()) return c.json({ error: "challenge_expired", message: "The sign-in request expired. Try again." }, 401);
    const account = passkeyAccountAddress(sponsor.public, b.credential_id, s.network.passphrase);
    const key = await readPublicKey(account);
    if (!key) return c.json({ error: "no_account", message: "This passkey has no Landed account yet. Create one first." }, 404);
    const v = verifyLoginAssertion(key, { authenticatorData: b.authenticator_data, clientDataJson: b.client_data_json, signature: b.signature }, b.challenge);
    if (!v.ok) return c.json({ error: "bad_signature", message: v.reason }, 401);
    return c.json({ account, explorer_url: `${EXPLORER_CONTRACT}${account}` });
  });

  /** DEMO ONLY: the recipient's passkey account (kept for older clients; same fixed address when credential_id is given). */
  app.post("/demo/passkey/account", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { public_key?: string; credential_id?: string } | null;
    if (!b || !validPoint(b.public_key)) return c.json({ error: "bad_request", message: "public_key must be an uncompressed P-256 point (130 hex characters)" }, 400);
    if (validCredential(b.credential_id)) {
      const r = await registerPasskey(b.credential_id, b.public_key);
      if ("error" in r) return c.json({ error: "conflict", message: r.error }, 409);
      return c.json({ account: r.account, explorer_url: `${EXPLORER_CONTRACT}${r.account}` });
    }
    const id = await oneAtATime(() => deployWasm(chain.server, sponsor, "passkey_account", [bytes(unhex(b.public_key!))]));
    return c.json({ account: id, explorer_url: `${EXPLORER_CONTRACT}${id}` });
  });

  // --- Web app (built files) ----------------------------------------------

  const dist = deps.webDist;
  if (dist && existsSync(join(dist, "index.html"))) {
    const mime: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
    app.get("*", (c) => {
      const url = new URL(c.req.url).pathname;
      if (url.startsWith("/v1/") || url.startsWith("/demo/") || url.startsWith("/internal/")) return c.json({ error: "not_found" }, 404);
      const safePath = url.replace(/\.\.+/g, "").replace(/^\/+/, "");
      const file = safePath && existsSync(join(dist, safePath)) && statSync(join(dist, safePath)).isFile() ? join(dist, safePath) : join(dist, "index.html");
      const ext = file.slice(file.lastIndexOf("."));
      return new Response(readFileSync(file), { headers: { "content-type": mime[ext] ?? "application/octet-stream", "cache-control": file.endsWith("index.html") ? "no-store" : "public, max-age=300" } });
    });
  }

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: "upstream", message: err.message }, err.status as 409 | 502);
    return c.json({ error: "internal", message: err instanceof Error ? err.message : String(err) }, 500);
  });

  return { app, indexTick, db, snapshot };
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const CHAIN_ERRORS: Record<number, string> = {
  1: "The contract is paused for new payouts.",
  2: "That payout ID was already used.",
  5: "A provider is not active.",
  9: "Amount is outside the allowed range.",
  12: "A quote did not match the payout terms.",
  13: "A provider quote expired. Ask for a new quote.",
  14: "A provider does not have enough free deposit.",
  15: "That is not possible in the payout's current state.",
  16: "Too late for that.",
  17: "Too early for that.",
  22: "Only the sender or confirmer can do that.",
};

export function friendlyChainError(e: ChainError): string {
  const code = e.contractCode;
  if (code !== null && CHAIN_ERRORS[code]) return CHAIN_ERRORS[code]!;
  if (/op_underfunded|insufficient/i.test(e.message)) return "Not enough test tokens in the wallet.";
  return e.message.slice(0, 300);
}
