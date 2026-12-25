// The Landed API. It keeps the public text of each question, builds UNSIGNED
// transactions, relays signed ones, pays fees for passkey accounts, stores the
// photos checkers reveal, and indexes contract events into a timeline.
// It cannot move anyone's money: every fee, stake and answer needs the requester's
// or the checker's own signature, or is a public time-based call.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import {
  Address,
  Asset,
  Contract,
  Keypair,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  BASE_FEE,
  authorizeEntry,
  buildAuthorizationEntryPreimage,
  inspectAuthEntry,
  hash,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import {
  CONTRACT_ERROR_TEXT,
  ChainError,
  DEMO_PLACES,
  DatabaseSync,
  EXPLORER_CONTRACT,
  EXPLORER_TX,
  LandedChain,
  ONE,
  addr,
  bool,
  bpsOf,
  bytes,
  demoPlace,
  deployWasm,
  friendbot,
  i128,
  isLive,
  oneTimeCode,
  parseIntString,
  passkeyAccountAddress,
  passkeySalt,
  questionHash,
  prepareWithHeadroom,
  submitClassic,
  submitSoroban,
  toBase64Url,
  u32,
  unhex,
  verifyLoginAssertion,
  type CheckView,
  type CheckerView,
  type LandedState,
  type QuestionRecord,
} from "@landed/shared";
import {
  BEHAVIOURS,
  LIMITS,
  SCENARIOS,
  cleanText,
  deadlineLabel,
  derivedStatus,
  describeEvent,
  headline,
  planFor,
  reliability,
  sniffImage,
  transactionAllowed,
  type Behaviour,
  type IndexedEvent,
  type Scenario,
} from "./logic.js";

export interface ApiDeps {
  state: LandedState;
  chain: LandedChain;
  dbPath: string;
  demoMode: boolean;
  webDist?: string;
  fetchTimeoutMs?: number;
}

const HEX64 = /^[0-9a-f]{64}$/;
const ZERO32 = "0".repeat(64);
const isAccount = (v: unknown): v is string => typeof v === "string" && (StrKey.isValidEd25519PublicKey(v) || StrKey.isValidContract(v));

export function createApi(deps: ApiDeps) {
  const s = deps.state;
  const chain = deps.chain;
  const db = new DatabaseSync(deps.dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS checks (
      check_id TEXT PRIMARY KEY, requester TEXT NOT NULL, zone INTEGER NOT NULL, question_json TEXT NOT NULL,
      question_hash TEXT NOT NULL, fee TEXT NOT NULL, seal TEXT NOT NULL, scenario TEXT, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS checks_requester ON checks (requester, created_at);
    CREATE TABLE IF NOT EXISTS events (
      n INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT UNIQUE NOT NULL, check_id TEXT, subject TEXT, name TEXT NOT NULL,
      data TEXT NOT NULL, ledger INTEGER NOT NULL, tx_hash TEXT NOT NULL, closed_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_check ON events (check_id, n);
    CREATE INDEX IF NOT EXISTS events_subject ON events (subject, name, n);
    CREATE TABLE IF NOT EXISTS plans (check_id TEXT NOT NULL, checker TEXT NOT NULL, behave TEXT NOT NULL, PRIMARY KEY (check_id, checker));
    CREATE TABLE IF NOT EXISTS evidence (
      hash TEXT PRIMARY KEY, check_id TEXT NOT NULL, checker TEXT NOT NULL, content_type TEXT NOT NULL, bytes BLOB NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  const getMeta = (k: string) => (db.prepare("SELECT v FROM meta WHERE k = ?").get(k) as { v: string } | undefined)?.v;
  const setMeta = (k: string, v: string) => db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v);

  const simulated = s.checkers.map((c) => ({ id: c.id, name: c.name, address: c.account.public, zone: c.zone, url: `http://127.0.0.1:${c.port}` }));
  const simulatedBy = new Map(simulated.map((c) => [c.address, c]));
  const short = (a: string): string => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "unknown");
  const nameOf = (a: string): string => simulatedBy.get(a)?.name ?? `Checker ${short(a)}`;
  const zoneName = (z: number): string => s.zones.find((x) => x.id === z)?.name ?? `Zone ${z}`;
  const asset = new Asset(s.tokenCode, s.tokenIssuer);
  const timeoutMs = deps.fetchTimeoutMs ?? 4000;
  const examinerUrl = process.env.EXAMINER_URL ?? `http://127.0.0.1:${s.ports.examiner}`;
  const sponsor = s.sponsor;

  async function fetchJson<T>(url: string, init?: RequestInit, ms = timeoutMs): Promise<{ ok: boolean; status: number; body: T }> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { ...init, signal: ctl.signal });
      const body = (await r.json().catch(() => ({}))) as T;
      return { ok: r.ok, status: r.status, body };
    } finally {
      clearTimeout(t);
    }
  }
  const internal = (init: RequestInit = {}): RequestInit => ({ ...init, headers: { "content-type": "application/json", authorization: `Bearer ${s.internalToken}`, ...(init.headers ?? {}) } });

  const app = new Hono();
  app.use("*", cors());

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
    const ins = db.prepare("INSERT OR IGNORE INTO events (dedupe, check_id, subject, name, data, ledger, tx_hash, closed_at) VALUES (?,?,?,?,?,?,?,?)");
    let added = 0;
    for (const e of events) {
      const data = safe(e.data) as Record<string, unknown>;
      const json = JSON.stringify(data);
      // For a check's event, remember who it is about, so "which checks is this checker on?" is one lookup.
      const subject = e.subject ?? (typeof data.checker === "string" ? data.checker : typeof data.requester === "string" ? data.requester : null);
      const r = ins.run(`${e.txHash}|${e.name}|${e.checkId ?? e.subject}|${json}`, e.checkId, subject, e.name, json, e.ledger, e.txHash, e.closedAt);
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

  const rowToEvent = (r: any): IndexedEvent => ({ name: r.name, checkId: r.check_id, subject: r.subject, data: JSON.parse(r.data), ledger: r.ledger, txHash: r.tx_hash, closedAt: r.closed_at });
  const eventsFor = (id: string): IndexedEvent[] => (db.prepare("SELECT * FROM events WHERE check_id = ? ORDER BY n").all(id) as any[]).map(rowToEvent);

  // ---------------------------------------------------------------- chain reads (briefly cached)

  const checkCache = new Map<string, { at: number; v: CheckView | null }>();
  async function checkCached(id: string, maxAgeMs = 800): Promise<CheckView | null> {
    const c = checkCache.get(id);
    if (c && Date.now() - c.at < maxAgeMs) return c.v;
    const v = await chain.getCheck(id);
    checkCache.set(id, { at: Date.now(), v });
    if (checkCache.size > 500) for (const k of [...checkCache.keys()].slice(0, 100)) checkCache.delete(k);
    return v;
  }

  let rulesCache: { at: number; v: Awaited<ReturnType<LandedChain["getRules"]>> } | null = null;
  async function rules() {
    if (rulesCache && Date.now() - rulesCache.at < 30_000) return rulesCache.v;
    rulesCache = { at: Date.now(), v: await chain.getRules() };
    return rulesCache.v;
  }

  type Member = { address: string; zone: number; profile: CheckerView };
  let membersCache: { at: number; v: Member[] } | null = null;
  /** Most checkers the network page lists. */
  const MEMBERS_MAX = 80;
  /**
   * The checkers in the zones this deployment knows, each with its on-chain record.
   *
   * The contract lists only who is ON DUTY in a zone. Those come first and are always complete.
   * Checkers who are off duty are added from what this API knows: the simulated ones, and anyone
   * it has seen register (its own index of the contract's events), newest first.
   */
  async function members(maxAgeMs = 3000): Promise<Member[]> {
    if (membersCache && Date.now() - membersCache.at < maxAgeMs) return membersCache.v;
    const zoneIds = new Set(s.zones.map((z) => z.id));
    const addrs: string[] = [];
    const add = (a: string) => void (!addrs.includes(a) && addrs.push(a));
    for (const z of s.zones) (await chain.getZone(z.id)).forEach(add);
    simulated.forEach((x) => add(x.address));
    const seen = db.prepare("SELECT subject FROM events WHERE name = 'checker_registered' AND subject IS NOT NULL ORDER BY n DESC LIMIT ?").all(MEMBERS_MAX) as { subject: string }[];
    seen.forEach((r) => add(r.subject));
    const list = addrs.slice(0, MEMBERS_MAX);
    const profiles = await Promise.all(list.map((a) => chain.getChecker(a).catch(() => null)));
    const out: Member[] = [];
    list.forEach((a, i) => {
      const p = profiles[i];
      if (p && zoneIds.has(p.zone)) out.push({ address: a, zone: p.zone, profile: p });
    });
    membersCache = { at: Date.now(), v: out };
    return out;
  }

  const balanceOf = async (who: string): Promise<bigint> => {
    try {
      return await chain.tokenBalance(s.tokenId, who);
    } catch {
      return 0n;
    }
  };

  // ---------------------------------------------------------------- snapshots

  const checkRow = (id: string) => db.prepare("SELECT * FROM checks WHERE check_id = ?").get(id) as any;
  const hasEvidence = (hashHex: string): boolean => Boolean(db.prepare("SELECT 1 FROM evidence WHERE hash = ?").get(hashHex));

  /** The public question text, but only if it really is what the chain's hash commits to. */
  function questionOf(row: any, onchainHash: string | null): QuestionRecord | null {
    if (!row) return null;
    try {
      const q = JSON.parse(row.question_json) as QuestionRecord;
      if (onchainHash && questionHash(q).toString("hex") !== onchainHash) return null;
      return q;
    } catch {
      return null;
    }
  }

  async function snapshot(id: string): Promise<Record<string, unknown> | null> {
    const row = checkRow(id);
    const c = await checkCached(id);
    if (!c && !row) return null;
    const now = Math.floor(Date.now() / 1000);
    if (!c) {
      // Asked for but not on chain yet (the requester has not signed, or the transaction is still in flight).
      const q = questionOf(row, null);
      return safe({ id, status: "Draft", headline: "Waiting for the requester to sign and lock the fee.", question: q, zone: row.zone, zone_name: zoneName(row.zone), requester: row.requester, fee: row.fee, slots: [], timeline: [], answer: null, server_time: now, contract_url: `${EXPLORER_CONTRACT}${s.contractId}`, simulated_place: Boolean(q?.place_id) });
    }
    // If the chain is ahead of what we have indexed, catch the index up first so the timeline never lags the status.
    if (derivedStatus(eventsFor(id)) !== c.status) await indexThrottled();
    const evs = eventsFor(id);
    // The contract announces the two picks before "created", all in one transaction. Tell it in the order a person expects.
    const story = [...evs];
    const made = story.findIndex((e) => e.name === "created");
    if (made > 0) {
      const [created] = story.splice(made, 1);
      story.splice(Math.max(0, story.findIndex((e) => e.txHash === created!.txHash)), 0, created!);
    }
    const timeline = story
      .map((e) => describeEvent(e, nameOf, s.tokenCode))
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .map((t) => ({ ...t, explorerUrl: `${EXPLORER_TX}${t.txHash}` }));
    const q = questionOf(row, c.questionHash);
    const test = evs.find((e) => e.name === "test_revealed");
    const paid = new Map<string, bigint>();
    for (const e of evs) if (e.name === "paid") paid.set(String(e.data.checker), BigInt(String(e.data.amount)));
    const slots = c.slots.map((sl) => ({
      checker: sl.checker,
      name: nameOf(sl.checker),
      simulated: simulatedBy.has(sl.checker),
      state: sl.state,
      // A no-show who had sealed an answer chose not to open it.
      hid: sl.state === "NoShow" && sl.commitment !== ZERO32,
      // The contract took it off duty in the same step (it had been on duty until then).
      off_duty: evs.some((e) => e.name === "no_show" && e.data.checker === sl.checker && e.data.off_duty === true),
      sealed_round: sl.sealedRound,
      answer: sl.answer,
      evidence_hash: sl.evidence === ZERO32 ? null : sl.evidence,
      evidence_url: sl.evidence !== ZERO32 && hasEvidence(sl.evidence) ? `/v1/evidence/${sl.evidence}` : null,
      // The code this checker's photo must show. Anyone can recompute it from the check id and the address.
      code: oneTimeCode(id, sl.checker),
      lost: sl.lost,
      paid: paid.get(sl.checker) ?? 0n,
      stake_held: sl.stakeHeld,
    }));
    return safe({
      id,
      status: c.status,
      headline: headline(c),
      question: q,
      // True when the place is one of the demo's made-up places, which simulated checkers "know".
      simulated_place: Boolean(q?.place_id && demoPlace(q.place_id)),
      zone: c.zone,
      zone_name: zoneName(c.zone),
      requester: c.requester,
      fee: c.fee,
      stake: c.stake,
      held: c.held,
      answer: c.answer,
      deadline: isLive(c.status) ? c.deadline : null,
      deadline_label: deadlineLabel(c.status),
      window_seconds: c.status === "Sealing" ? c.rules.sealWindow : c.status === "Revealing" ? c.rules.revealWindow : c.rules.decideWindow,
      seconds_left: isLive(c.status) ? Number(c.deadline) - now : null,
      server_time: now,
      created_at: c.createdAt,
      decided_at: c.decidedAt,
      release_after: c.releaseAfter,
      stakes_released: c.stakesReleased,
      // Nothing marks a hidden test until the examiner opens it.
      test: test ? { known: test.data.yes ? "yes" : "no", failed: Number(test.data.failed), to_insurance: String(test.data.to_insurance) } : null,
      scenario: deps.demoMode ? row?.scenario ?? null : null,
      slots,
      timeline,
      contract_url: `${EXPLORER_CONTRACT}${s.contractId}`,
    });
  }

  // ---------------------------------------------------------------- routes

  app.get("/health", (c) => c.json({ ok: true, demoMode: deps.demoMode, product: "checks" }));

  const info = async (c: Context) => {
    const r = await rules();
    const all = await members().catch(() => [] as Member[]);
    return c.json(
      safe({
        demo_mode: deps.demoMode,
        product: "checks",
        network: "Stellar testnet",
        contract_id: s.contractId,
        contract_url: `${EXPLORER_CONTRACT}${s.contractId}`,
        token: { id: s.tokenId, code: s.tokenCode, issuer: s.tokenIssuer, mode: s.tokenMode },
        passphrase: s.network.passphrase,
        rpc: s.network.rpc,
        fee_payer: sponsor.public,
        zones: s.zones.map((z) => ({ ...z, checkers: all.filter((m) => m.zone === z.id).length, on_duty: all.filter((m) => m.zone === z.id && m.profile.available && !m.profile.suspended).length })),
        rules: r,
        places: deps.demoMode ? DEMO_PLACES.map(({ truth: _truth, sceneYes: _y, sceneNo: _n, ...p }) => p) : [],
        scenarios: deps.demoMode ? Object.entries(SCENARIOS).map(([id, v]) => ({ id, label: v.label, note: v.note })) : [],
        simulated_checkers: simulated.map(({ url: _url, ...x }) => x),
        labels: ["Testnet", "Simulated checkers", "Test token"],
      }),
    );
  };
  app.get("/v1/info", info);
  app.get("/demo/info", info);

  // --- Ask: a draft, then the requester signs ---------------------------------

  app.post("/v1/checks", async (c) => {
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b) return c.json({ error: "bad_request", message: "JSON body required" }, 400);
    if (!isAccount(b.requester)) return c.json({ error: "bad_request", message: "requester must be a Stellar account (G…) or a passkey account (C…)" }, 400);
    const zone = Number(b.zone);
    if (!Number.isInteger(zone) || !s.zones.some((z) => z.id === zone)) return c.json({ error: "bad_request", message: "Pick one of the zones this deployment covers." }, 400);
    const place = cleanText(b.place);
    const question = cleanText(b.question);
    if (!place || place.length > LIMITS.place) return c.json({ error: "bad_request", message: `Say where to go, in at most ${LIMITS.place} characters.` }, 400);
    if (!question || question.length > LIMITS.question) return c.json({ error: "bad_request", message: `Ask one yes/no question, in at most ${LIMITS.question} characters.` }, 400);
    // The safety rule: a check is about a place the requester may ask about.
    if (b.consent !== true) {
      return c.json({ error: "consent_required", message: "Confirm that this place is your own property, a business, a delivery or a public project, and not a private person's home without their signed consent." }, 400);
    }
    let fee: bigint;
    try {
      fee = parseIntString(b.fee, "fee");
    } catch {
      return c.json({ error: "bad_request", message: "fee must be an integer string in base units" }, 400);
    }
    const r = await rules();
    if (fee < r.minFee || fee > r.maxFee) return c.json({ error: "fee_out_of_range", message: `The fee must be between ${r.minFee / ONE} and ${r.maxFee / ONE} ${s.tokenCode}.` }, 400);
    if (b.check_id !== undefined && !(typeof b.check_id === "string" && HEX64.test(b.check_id))) return c.json({ error: "bad_request", message: "check_id must be 32 bytes of hex" }, 400);
    if (b.seal !== undefined && !(typeof b.seal === "string" && HEX64.test(b.seal))) return c.json({ error: "bad_request", message: "seal must be 32 bytes of hex" }, 400);
    const scenario = deps.demoMode && typeof b.scenario === "string" && b.scenario in SCENARIOS ? (b.scenario as Scenario) : null;
    // A made-up place id is kept only if the rest of the question really is that made-up place.
    const preset = typeof b.place_id === "string" ? demoPlace(b.place_id) : undefined;
    const record: QuestionRecord = { v: 1, zone, place, question, ...(preset && preset.zone === zone && preset.place === place && preset.question === question ? { place_id: preset.id } : {}) };

    const stake = fee * BigInt(r.stakeMultiple);
    const eligible = (await members()).filter((m) => m.zone === zone && m.address !== b.requester && m.profile.available && !m.profile.suspended && m.profile.deposit - m.profile.reserved >= stake).length;
    if (eligible < 2) {
      return c.json({ error: "not_enough_checkers", message: `${zoneName(zone)} has ${eligible === 0 ? "no checker" : "only one checker"} free for a check with this fee right now. A check needs two.`, eligible }, 409);
    }

    const id = (b.check_id as string | undefined) ?? randomBytes(32).toString("hex");
    if (checkRow(id)) return c.json({ error: "conflict", message: "That check id is already used." }, 409);
    // A real check's seal is random. A hidden test's seal commits to its known answer. They look the same.
    const seal = (b.seal as string | undefined) ?? randomBytes(32).toString("hex");
    const qHash = questionHash(record).toString("hex");
    db.prepare("INSERT INTO checks (check_id, requester, zone, question_json, question_hash, fee, seal, scenario, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(id, b.requester, zone, JSON.stringify(record), qHash, fee.toString(), seal, scenario, Math.floor(Date.now() / 1000));
    const cut = bpsOf(fee, r.protocolFeeBps);
    return c.json(
      safe({
        check_id: id,
        question: record,
        question_hash: qHash,
        zone,
        zone_name: zoneName(zone),
        fee,
        stake,
        cut,
        each_if_match: (fee - cut) / 2n,
        wrong_penalty: bpsOf(stake, r.wrongBps),
        no_show_penalty: bpsOf(stake, r.noShowBps),
        eligible_checkers: eligible,
        seal_window_seconds: r.sealWindow,
        reveal_window_seconds: r.revealWindow,
        decide_window_seconds: r.decideWindow,
        simulated_place: Boolean(record.place_id),
        scenario,
        what_happens: "Two checkers are picked at random and each sends a sealed answer. If they match, that is your answer. If they differ, a third checker decides and the one who was wrong pays the two who were right. If no answer can be reached, you get the fee back plus any penalties.",
      }),
      201,
    );
  });

  // --- The one contract call each action stands for ----------------------------

  type ActionBody = { action?: string; caller?: string; check_id?: string; zone?: number; amount?: string; available?: boolean; commitment?: string; yes?: boolean; evidence_hash?: string };
  type Call = { fn: string; args: xdr.ScVal[] };
  type CallError = { error: string; status: 400 | 404 | 409 };

  /** Builds the contract call for an action. Every action is the caller's own: nothing here acts for anyone else. */
  function callFor(b: ActionBody): Call | CallError {
    const caller = b.caller!;
    const needCheck = (): string | CallError => (typeof b.check_id === "string" && HEX64.test(b.check_id) ? b.check_id : { error: "check_id required", status: 400 });
    const amount = (): bigint | CallError => {
      try {
        const v = parseIntString(b.amount, "amount");
        return v > 0n ? v : { error: "amount must be more than zero", status: 400 };
      } catch {
        return { error: "amount must be an integer string in base units", status: 400 };
      }
    };
    switch (b.action) {
      case "create_check": {
        const id = needCheck();
        if (typeof id !== "string") return id;
        const row = checkRow(id);
        if (!row) return { error: "Ask the question first (POST /v1/checks).", status: 404 };
        if (row.requester !== caller) return { error: "This check was asked by another account.", status: 400 };
        return { fn: "create_check", args: chain.createCheckArgs(caller, unhex(id), row.zone, unhex(row.question_hash), unhex(row.seal), BigInt(row.fee)) };
      }
      case "register_checker": {
        const zone = Number(b.zone);
        if (!Number.isInteger(zone) || !s.zones.some((z) => z.id === zone)) return { error: "Pick one of the zones this deployment covers.", status: 400 };
        return { fn: "register_checker", args: [addr(caller), u32(zone)] };
      }
      case "deposit":
      case "withdraw": {
        const v = amount();
        if (typeof v !== "bigint") return v;
        return { fn: b.action, args: [addr(caller), i128(v)] };
      }
      case "set_available":
        if (typeof b.available !== "boolean") return { error: "available must be true or false", status: 400 };
        return { fn: "set_available", args: [addr(caller), bool(b.available)] };
      case "seal": {
        const id = needCheck();
        if (typeof id !== "string") return id;
        if (typeof b.commitment !== "string" || !HEX64.test(b.commitment)) return { error: "commitment must be 32 bytes of hex", status: 400 };
        return { fn: "seal_answer", args: chain.sealAnswerArgs(unhex(id), caller, unhex(b.commitment)) };
      }
      case "decide": {
        const id = needCheck();
        if (typeof id !== "string") return id;
        if (typeof b.yes !== "boolean") return { error: "yes must be true or false", status: 400 };
        if (typeof b.evidence_hash !== "string" || !HEX64.test(b.evidence_hash)) return { error: "evidence_hash must be 32 bytes of hex", status: 400 };
        return { fn: "decide", args: chain.decideArgs(unhex(id), caller, b.yes, unhex(b.evidence_hash)) };
      }
      case "claim":
        return { fn: "claim", args: [addr(caller)] };
      default:
        return { error: "action must be create_check, register_checker, deposit, withdraw, set_available, seal, decide or claim", status: 400 };
    }
  }

  const chainFail = (c: Context, e: unknown) => {
    // A failed simulation arrives as a plain Error; wrap it so its contract error code is still read.
    const ce = e instanceof ChainError ? e : new ChainError("call", e instanceof Error ? e.message : String(e));
    return c.json({ error: "chain_error", message: friendlyChainError(ce), code: ce.contractCode ?? null }, 409);
  };

  /** An unsigned transaction for a classic account (G…) that pays its own fee. Passkey accounts use /v1/sponsored instead. */
  app.post("/v1/actions/tx", async (c) => {
    const b = (await c.req.json().catch(() => null)) as ActionBody | null;
    if (!b || typeof b.caller !== "string" || !StrKey.isValidEd25519PublicKey(b.caller)) return c.json({ error: "bad_request", message: "caller must be a Stellar account (G…). A passkey account uses /v1/sponsored/prepare." }, 400);
    const call = callFor(b);
    if ("error" in call) return c.json({ error: "bad_request", message: call.error }, call.status);
    try {
      return c.json({ xdr: await chain.buildUnsigned(b.caller, call.fn, ...call.args), network_passphrase: s.network.passphrase, signer: b.caller });
    } catch (e) {
      return chainFail(c, e);
    }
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
      return chainFail(c, e);
    }
  });

  // --- Reads --------------------------------------------------------------------

  app.get("/v1/checks/:id", async (c) => {
    const id = c.req.param("id");
    if (!HEX64.test(id)) return c.json({ error: "bad_request" }, 400);
    const snap = await snapshot(id).catch((e) => {
      throw new ApiError(502, e instanceof Error ? e.message : String(e));
    });
    return snap ? c.json(snap) : c.json({ error: "not_found" }, 404);
  });

  app.get("/v1/checks/:id/events", (c) => {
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
          const snap = HEX64.test(id) ? await snapshot(id) : null;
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

  /** A requester's recent checks. */
  app.get("/v1/checks", async (c) => {
    const requester = c.req.query("requester");
    if (!isAccount(requester)) return c.json({ error: "bad_request", message: "requester is required" }, 400);
    const rows = db.prepare("SELECT check_id, zone, question_json, fee, created_at FROM checks WHERE requester = ? ORDER BY created_at DESC LIMIT 20").all(requester) as any[];
    const out = [];
    for (const r of rows) {
      const ck = await checkCached(r.check_id, 5000).catch(() => null);
      if (!ck) continue; // never signed
      const q = JSON.parse(r.question_json) as QuestionRecord;
      out.push({ id: r.check_id, zone: r.zone, zone_name: zoneName(r.zone), place: q.place, question: q.question, fee: r.fee, created_at: r.created_at, status: ck.status, answer: ck.answer });
    }
    return c.json({ checks: out });
  });

  /**
   * The short answer for an app: is there a result, and what is it? The same fact is on chain
   * (`get_result` / `is_yes`), which is what another contract reads.
   */
  app.get("/v1/results/:id", async (c) => {
    const id = c.req.param("id");
    if (!HEX64.test(id)) return c.json({ error: "bad_request" }, 400);
    const ck = await checkCached(id).catch(() => null);
    if (!ck) return c.json({ error: "not_found" }, 404);
    const final = eventsFor(id).find((e) => e.name === "final");
    return c.json(
      safe({
        check_id: id,
        status: ck.status === "Final" ? "final" : ck.status === "Refunded" ? "refunded" : "pending",
        answer: ck.answer,
        decided_at: ck.status === "Final" || ck.status === "Refunded" ? ck.decidedAt : null,
        checkers_who_answered: ck.slots.filter((x) => x.state === "Revealed").length,
        contract_id: s.contractId,
        proof: final ? { tx: final.txHash, explorer_url: `${EXPLORER_TX}${final.txHash}` } : null,
        check_url: `/#/check/${id}`,
      }),
    );
  });

  // --- Checkers -----------------------------------------------------------------

  /**
   * The check this checker missed, if that is why it is off duty: its newest on/off-duty event
   * came from the contract, in the same transaction as its penalty. Null if it left by itself.
   */
  function missedCheck(checker: string): string | null {
    const last = db.prepare("SELECT tx_hash, data FROM events WHERE name = 'availability' AND subject = ? ORDER BY n DESC LIMIT 1").get(checker) as { tx_hash: string; data: string } | undefined;
    if (!last || (JSON.parse(last.data) as { available?: boolean }).available !== false) return null;
    const missed = db.prepare("SELECT check_id FROM events WHERE name = 'no_show' AND tx_hash = ? AND subject = ? LIMIT 1").get(last.tx_hash, checker) as { check_id: string } | undefined;
    return missed?.check_id ?? null;
  }

  const checkerOut = (m: Member, online: Map<string, boolean>) => ({
    address: m.address,
    name: nameOf(m.address),
    simulated: simulatedBy.has(m.address),
    simulated_id: simulatedBy.get(m.address)?.id ?? null,
    online: simulatedBy.has(m.address) ? online.get(m.address) ?? false : null,
    ...m.profile,
    zone: m.zone,
    zone_name: zoneName(m.zone),
    free: m.profile.deposit - m.profile.reserved,
    reliability: reliability(m.profile.right, m.profile.wrong, m.profile.noShows, m.profile.testsFailed),
    // Set when the contract took this checker off duty for missing that check, and it has not come back yet.
    off_duty_after_missing: m.profile.available || m.profile.suspended ? null : missedCheck(m.address),
  });

  let onlineCache: { at: number; v: Map<string, boolean> } | null = null;
  async function simulatedOnline(): Promise<Map<string, boolean>> {
    if (onlineCache && Date.now() - onlineCache.at < 4000) return onlineCache.v;
    const v = new Map<string, boolean>();
    await Promise.all(simulated.map(async (x) => v.set(x.address, await fetchJson(`${x.url}/health`, undefined, 1500).then((r) => r.ok, () => false))));
    onlineCache = { at: Date.now(), v };
    return v;
  }

  app.get("/v1/checkers", async (c) => {
    const [all, online, totals, r] = await Promise.all([members(), simulatedOnline(), chain.getTotals().catch(() => null), rules()]);
    // A steady order (the contract's own list moves as checkers go on and off duty): simulated first, then by address.
    const rows = all.map((m) => checkerOut(m, online)).sort((x, y) => Number(y.simulated) - Number(x.simulated) || (x.simulated_id ?? x.address).localeCompare(y.simulated_id ?? y.address));
    return c.json(safe({ checkers: rows, totals, rules: r, zones: s.zones, contract_id: s.contractId, contract_url: `${EXPLORER_CONTRACT}${s.contractId}` }));
  });

  app.get("/v1/checkers/:addr", async (c) => {
    const a = c.req.param("addr");
    if (!isAccount(a)) return c.json({ error: "bad_request" }, 400);
    const profile = await chain.getChecker(a);
    if (!profile) return c.json({ error: "not_found", message: "That account is not registered as a checker." }, 404);
    if (!profile.available) await indexThrottled();
    return c.json(safe({ ...checkerOut({ address: a, zone: profile.zone, profile }, await simulatedOnline()), balance: await balanceOf(a), claimable: await chain.view<bigint>("get_claimable", addr(a)).catch(() => 0n) }));
  });

  /** The checks this checker has a part in: what to do now, and what happened on the recent ones. */
  async function jobsFor(checker: string): Promise<Record<string, unknown>[]> {
    await indexThrottled();
    const ids = (db.prepare("SELECT DISTINCT check_id FROM events WHERE subject = ? AND name = 'assigned' ORDER BY n DESC LIMIT 25").all(checker) as { check_id: string }[]).map((x) => x.check_id);
    const out: Record<string, unknown>[] = [];
    for (const id of ids) {
      const ck = await checkCached(id, 1500).catch(() => null);
      const mine = ck?.slots.find((x) => x.checker === checker);
      if (!ck || !mine) continue;
      const q = questionOf(checkRow(id), ck.questionHash);
      const todo = ck.status === "Sealing" && mine.sealedRound && mine.state === "Assigned" ? "seal" : ck.status === "Revealing" && mine.state === "Sealed" ? "reveal" : ck.status === "Deciding" && !mine.sealedRound && mine.state === "Assigned" ? "decide" : null;
      const paid = eventsFor(id).find((e) => e.name === "paid" && e.data.checker === checker);
      out.push({
        check_id: id,
        status: ck.status,
        todo,
        question: q,
        zone_name: zoneName(ck.zone),
        fee: ck.fee,
        stake: ck.stake,
        deadline: isLive(ck.status) ? ck.deadline : null,
        code: oneTimeCode(id, checker),
        my: {
          state: mine.state,
          sealed_round: mine.sealedRound,
          answer: mine.answer,
          lost: mine.lost,
          stake_held: mine.stakeHeld,
          paid: paid ? String(paid.data.amount) : "0",
          evidence_stored: mine.evidence !== ZERO32 && hasEvidence(mine.evidence),
          // The contract took this checker off duty when it missed this check.
          off_duty: eventsFor(id).some((e) => e.name === "no_show" && e.data.checker === checker && e.data.off_duty === true),
        },
        answer: ck.answer,
        // An extra checker answers in the open, so it may see what the others said and showed.
        others: !mine.sealedRound
          ? ck.slots.filter((x) => x.checker !== checker && x.state === "Revealed").map((x) => ({ name: nameOf(x.checker), answer: x.answer, code: oneTimeCode(id, x.checker), evidence_url: hasEvidence(x.evidence) ? `/v1/evidence/${x.evidence}` : null }))
          : [],
      });
    }
    return safe(out) as Record<string, unknown>[];
  }

  app.get("/v1/checkers/:addr/jobs", async (c) => {
    const a = c.req.param("addr");
    if (!isAccount(a)) return c.json({ error: "bad_request" }, 400);
    return c.json({ jobs: await jobsFor(a), server_time: Math.floor(Date.now() / 1000) });
  });

  // --- Evidence -----------------------------------------------------------------
  //
  // A photo is stored only if its SHA-256 is the evidence hash that checker revealed on chain for
  // that check. So nothing can be stored before the answer is public, and nothing that is not the
  // committed photo. People may upload JPEG, PNG or WebP; only the simulated checkers (which hold
  // the internal token) may store their generated drawings.

  async function storeEvidence(checkId: string, checker: string, data: Buffer, allowSvg: boolean): Promise<{ ok: true; hash: string } | { ok: false; message: string; status: 400 | 409 | 413 }> {
    if (data.length === 0 || data.length > LIMITS.evidenceBytes) return { ok: false, message: `The photo must be at most ${Math.round(LIMITS.evidenceBytes / 100_000) / 10} MB.`, status: 413 };
    const type = sniffImage(data) ?? (allowSvg && data.subarray(0, 200).toString("utf8").trimStart().startsWith("<svg") ? "image/svg+xml" : null);
    if (!type) return { ok: false, message: "The photo must be a JPEG, PNG or WebP image.", status: 400 };
    const digest = createHash("sha256").update(data).digest("hex");
    const ck = await chain.getCheck(checkId);
    const slot = ck?.slots.find((x) => x.checker === checker);
    if (!slot || slot.state !== "Revealed" || slot.evidence !== digest) return { ok: false, message: "That is not the photo this checker's answer committed to on chain.", status: 409 };
    db.prepare("INSERT OR IGNORE INTO evidence (hash, check_id, checker, content_type, bytes, created_at) VALUES (?,?,?,?,?,?)").run(digest, checkId, checker, type, data, Math.floor(Date.now() / 1000));
    checkCache.delete(checkId);
    return { ok: true, hash: digest };
  }

  const decodeData = (v: unknown): Buffer | null => {
    if (typeof v !== "string" || v.length > LIMITS.evidenceBytes * 1.4) return null;
    try {
      return Buffer.from(v.replace(/^data:[^,]*,/, ""), "base64");
    } catch {
      return null;
    }
  };

  app.post("/v1/evidence", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { check_id?: string; checker?: string; data?: string } | null;
    const data = decodeData(b?.data);
    if (!b || typeof b.check_id !== "string" || !HEX64.test(b.check_id) || !isAccount(b.checker) || !data) return c.json({ error: "bad_request", message: "check_id, checker and data (base64) are required" }, 400);
    const allowSvg = c.req.header("authorization") === `Bearer ${s.internalToken}`;
    const r = await storeEvidence(b.check_id, b.checker, data, allowSvg);
    return r.ok ? c.json({ hash: r.hash, url: `/v1/evidence/${r.hash}` }, 201) : c.json({ error: "rejected", message: r.message }, r.status);
  });

  app.get("/v1/evidence/:hash", (c) => {
    const h = c.req.param("hash");
    const row = HEX64.test(h) ? (db.prepare("SELECT content_type, bytes FROM evidence WHERE hash = ?").get(h) as { content_type: string; bytes: Uint8Array } | undefined) : undefined;
    if (!row) return c.json({ error: "not_found" }, 404);
    // Shown with <img>. The sandbox policy means that even opened directly, an image file can run nothing.
    return new Response(Buffer.from(row.bytes), {
      headers: { "content-type": row.content_type, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "x-content-type-options": "nosniff", "cache-control": "public, max-age=31536000, immutable" },
    });
  });

  // --- Sponsored transactions ---------------------------------------------------
  //
  // A passkey account holds no XLM. The SPONSOR account is the transaction source and pays the fee;
  // the passkey only signs the Soroban authorisation, which the account's own contract checks.
  // The sponsor signs and pays only for calls this API built itself in /prepare: each prepared call
  // is remembered by the hash of its host function for 10 minutes, and /submit refuses anything else.

  let sponsorBusy: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T,>(fn: () => Promise<T>): Promise<T> => {
    const run = sponsorBusy.then(fn, fn);
    sponsorBusy = run.catch(() => undefined);
    return run;
  };

  const prepared = new Map<string, number>();
  const remember = (fn: xdr.HostFunction) => {
    const now = Date.now();
    for (const [k, until] of prepared) if (until < now) prepared.delete(k);
    prepared.set(Buffer.from(hash(fn.toXDR())).toString("hex"), now + 10 * 60_000);
  };
  const wasPrepared = (fn: xdr.HostFunction) => (prepared.get(Buffer.from(hash(fn.toXDR())).toString("hex")) ?? 0) >= Date.now();

  /**
   * The sponsor sends one host function, simulated again now that any signature is attached.
   *
   * It is tried twice. A transaction can fail on chain even though its simulation passed, when
   * someone else changed the same check in the same ledger (for example the other checker's answer
   * arrived first, so this one now triggers the payout). Simulating again against the new state and
   * resending fixes that. The signed authorisation is still valid: a failed transaction uses no nonce.
   */
  async function sponsorSend(fn: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]) {
    const once = () =>
      oneAtATime(async () => {
        const account = await chain.server.getAccount(sponsor.public);
        const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase }).addOperation(Operation.invokeHostFunction({ func: fn, auth })).setTimeout(120).build();
        let ready;
        try {
          ready = await prepareWithHeadroom(chain.server, tx);
        } catch (e) {
          throw new ChainError("sponsored call", e instanceof Error ? e.message : String(e));
        }
        ready.sign(Keypair.fromSecret(sponsor.secret));
        return chain.submitSigned(ready.toXDR());
      });
    try {
      return await once();
    } catch (e) {
      // A contract error from the simulation is final. Only a transaction that reached the chain and failed is worth another try.
      if (!(e instanceof ChainError) || e.contractCode !== null || !/FAILED/.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 1200));
      return once();
    }
  }

  app.post("/v1/sponsored/prepare", async (c) => {
    const b = (await c.req.json().catch(() => null)) as ActionBody | null;
    if (!b || !isAccount(b.caller)) return c.json({ error: "bad_request", message: "caller is required" }, 400);
    const call = callFor(b);
    if ("error" in call) return c.json({ error: "bad_request", message: call.error }, call.status);
    const account = await chain.server.getAccount(sponsor.public);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase })
      .addOperation(new Contract(s.contractId).call(call.fn, ...call.args))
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
    return c.json({ xdr: assembled.toXDR(), valid_until: validUntil, signers, sponsor: sponsor.public, network_passphrase: s.network.passphrase, action: b.action });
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
    const fn = op?.func;
    const ok = inner.operations.length === 1 && op.type === "invokeHostFunction" && fn !== undefined && wasPrepared(fn) && inner.source === sponsor.public;
    if (!ok) return c.json({ error: "not_allowed", message: "Only a call prepared by this API can be sponsored. Prepare it again." }, 403);
    const auth = [...(op.auth ?? [])];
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
      const r = await sponsorSend(fn!, auth);
      indexTick().catch(() => undefined);
      membersCache = null;
      return c.json({ hash: r.hash, ledger: r.ledger, explorer_url: `${EXPLORER_TX}${r.hash}`, fee_paid_by: sponsor.public });
    } catch (e) {
      return chainFail(c, e);
    }
  });

  /**
   * Open a sealed answer. This needs no signature from the checker: only someone who knows the salt
   * can make a reveal that matches the seal, and the contract checks it. So the sponsor can send it
   * for anyone. The photo may come with it; it is stored once the reveal is on chain.
   */
  app.post("/v1/checks/:id/reveal", async (c) => {
    const id = c.req.param("id");
    const b = (await c.req.json().catch(() => null)) as { checker?: string; yes?: boolean; salt?: string; evidence_hash?: string; data?: string } | null;
    if (!HEX64.test(id) || !b || !isAccount(b.checker) || typeof b.yes !== "boolean" || typeof b.salt !== "string" || !HEX64.test(b.salt) || typeof b.evidence_hash !== "string" || !HEX64.test(b.evidence_hash)) {
      return c.json({ error: "bad_request", message: "checker, yes, salt and evidence_hash are required" }, 400);
    }
    const photo = b.data === undefined ? null : decodeData(b.data);
    if (b.data !== undefined && (!photo || createHash("sha256").update(photo).digest("hex") !== b.evidence_hash)) return c.json({ error: "bad_request", message: "The photo does not match evidence_hash." }, 400);
    try {
      const fn = xdr.HostFunction.hostFunctionTypeInvokeContract(
        new xdr.InvokeContractArgs({ contractAddress: Address.fromString(s.contractId).toScAddress(), functionName: "reveal_answer", args: chain.revealAnswerArgs(unhex(id), b.checker, b.yes, unhex(b.salt), unhex(b.evidence_hash)) }),
      );
      const r = await sponsorSend(fn, []);
      checkCache.delete(id);
      indexTick().catch(() => undefined);
      const stored = photo ? await storeEvidence(id, b.checker, photo, c.req.header("authorization") === `Bearer ${s.internalToken}`) : null;
      return c.json({ hash: r.hash, explorer_url: `${EXPLORER_TX}${r.hash}`, fee_paid_by: sponsor.public, evidence_stored: stored?.ok ?? false, evidence_note: stored && !stored.ok ? stored.message : null });
    } catch (e) {
      return chainFail(c, e);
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

  const validCredential = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{16,1400}$/.test(v);
  const validPoint = (v: unknown): v is string => typeof v === "string" && /^04[0-9a-f]{128}$/i.test(v);

  /** Create a passkey account. The browser just made the passkey, so it holds the private key. */
  app.post("/v1/passkeys/register", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { credential_id?: unknown; public_key?: unknown } | null;
    if (!b || !validCredential(b.credential_id) || !validPoint(b.public_key)) return c.json({ error: "bad_request", message: "credential_id (base64url) and public_key (130 hex characters) are required" }, 400);
    const account = passkeyAccountAddress(sponsor.public, b.credential_id, s.network.passphrase);
    const existing = await readPublicKey(account);
    if (existing) {
      if (Buffer.from(existing).toString("hex") !== b.public_key.toLowerCase()) return c.json({ error: "conflict", message: "This passkey id already belongs to another key." }, 409);
      return c.json({ account, created: false, explorer_url: `${EXPLORER_CONTRACT}${account}` });
    }
    const credentialId = b.credential_id;
    const point = b.public_key;
    const id = await oneAtATime(() => deployWasm(chain.server, sponsor, "passkey_account", [bytes(unhex(point))], passkeySalt(credentialId)));
    if (id !== account) throw new Error(`passkey account deployed at ${id}, expected ${account}`);
    return c.json({ account, created: true, explorer_url: `${EXPLORER_CONTRACT}${account}` }, 201);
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

  // --- Demo-only endpoints ------------------------------------------------------

  const demoOnly = async (c: Context, next: () => Promise<void>) => {
    if (!deps.demoMode) return c.json({ error: "demo_disabled", message: "Demo endpoints are disabled unless DEMO_MODE=true." }, 404);
    await next();
  };

  const hasTrustline = async (pub: string): Promise<boolean> => {
    const key = xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({ accountId: Keypair.fromPublicKey(pub).xdrAccountId(), asset: asset.toTrustLineXDRObject() }));
    const res = await chain.server.getLedgerEntries(key);
    return res.entries.length > 0;
  };

  /** DEMO: a classic demo key needs test XLM and a trustline before it can hold the test token. */
  app.post("/demo/wallet/prepare", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { public?: string } | null;
    if (!b || typeof b.public !== "string" || !StrKey.isValidEd25519PublicKey(b.public)) return c.json({ error: "bad_request" }, 400);
    await friendbot(b.public, chain.server);
    if (await hasTrustline(b.public)) return c.json({ needs_trustline: false });
    const account = await chain.server.getAccount(b.public);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase }).addOperation(Operation.changeTrust({ asset })).setTimeout(300).build();
    return c.json({ needs_trustline: true, xdr: tx.toXDR(), network_passphrase: s.network.passphrase });
  });

  /** DEMO: the test token's issuer hands out 1,000 test tokens. */
  app.post("/demo/wallet/fund", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { public?: string } | null;
    if (!b || !isAccount(b.public)) return c.json({ error: "bad_request" }, 400);
    const holder = b.public;
    const bal = await balanceOf(holder);
    if (bal >= 500n * ONE) return c.json({ funded: false, balance: bal.toString(), message: "This account already has enough test tokens." });
    if (StrKey.isValidContract(holder)) {
      // A passkey account (C…) needs no trustline: the token contract holds its balance.
      const r = await oneAtATime(() => submitSoroban(chain.server, s.issuer.secret, new Contract(s.tokenId).call("transfer", addr(s.issuer.public), addr(holder), i128(1000n * ONE)), "demo faucet (passkey account)"));
      return c.json({ funded: true, hash: r.hash, balance: (bal + 1000n * ONE).toString() });
    }
    if (!(await hasTrustline(holder))) return c.json({ error: "no_trustline", message: "Add the test token first." }, 409);
    const r = await oneAtATime(() => submitClassic(chain.server, s.issuer.secret, [Operation.payment({ destination: holder, asset, amount: "1000" })], "demo faucet"));
    return c.json({ funded: true, hash: r.hash, balance: (bal + 1000n * ONE).toString() });
  });

  app.get("/demo/balance/:public", async (c) => {
    const p = c.req.param("public");
    if (!isAccount(p)) return c.json({ error: "bad_request" }, 400);
    return c.json({ balance: (await balanceOf(p)).toString() });
  });

  /** DEMO: tell one simulated checker how to behave on one check. */
  app.post("/demo/checks/:id/plan", demoOnly, async (c) => {
    const id = c.req.param("id");
    const b = (await c.req.json().catch(() => null)) as { checker?: string; behave?: string } | null;
    if (!HEX64.test(id) || !b || typeof b.checker !== "string" || !simulatedBy.has(b.checker) || !BEHAVIOURS.includes(b.behave as Behaviour)) {
      return c.json({ error: "bad_request", message: "checker must be a simulated checker and behave one of honest, lie, absent, hide" }, 400);
    }
    db.prepare("INSERT INTO plans (check_id, checker, behave) VALUES (?,?,?) ON CONFLICT(check_id, checker) DO UPDATE SET behave = excluded.behave").run(id, b.checker, b.behave!);
    return c.json({ ok: true, checker: b.checker, name: nameOf(b.checker), behave: b.behave });
  });

  /** DEMO: ask the examiner to run a hidden test now. Its answer is only shown after the check ends. */
  app.post("/demo/hidden-test", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { place_id?: string; scenario?: string };
    const r = await fetchJson<{ check_id?: string; message?: string }>(`${examinerUrl}/run`, internal({ method: "POST", body: JSON.stringify({ place_id: b.place_id, scenario: b.scenario }) }), 60_000).catch(() => null);
    if (!r || !r.ok || !r.body.check_id) return c.json({ error: "examiner_unavailable", message: r?.body.message ?? "The examiner is not reachable right now." }, 502);
    return c.json({ check_id: r.body.check_id });
  });

  /**
   * DEMO: send simulated checkers in a zone off duty, keeping the first `keep` on (1 by default), so
   * a person who has registered there is sure to be picked. They come back by themselves when the
   * next check starts, unless `hold` is true: then they stay away until /demo/reset or mode "all".
   */
  app.post("/demo/duty", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { zone?: number; mode?: string; keep?: number; hold?: boolean } | null;
    const zone = Number(b?.zone ?? s.zones[0]?.id ?? 1);
    const inZone = simulated.filter((x) => x.zone === zone);
    const keep = b?.mode === "all" ? inZone.length : Math.max(0, Math.min(inZone.length, Number.isInteger(b?.keep) ? Number(b!.keep) : 1));
    const results = await Promise.all(
      inZone.map((x, i) => fetchJson(`${x.url}/control/duty`, internal({ method: "POST", body: JSON.stringify({ on: i < keep, until_next_check: i >= keep && !b?.hold }) }), 60_000).then((r) => r.ok, () => false)),
    );
    membersCache = null;
    return c.json({ ok: results.every(Boolean), zone, on_duty: inZone.slice(0, keep).map((x) => x.name), off_duty: inZone.slice(keep).map((x) => x.name), they_return: keep === inZone.length ? null : b?.hold ? "when you reset" : "when the next check starts" });
  });

  /**
   * DEMO: let one person try being a checker without a second person to ask. The simulated checkers
   * in their zone go off duty except one, and the demo's own requester account asks a made-up
   * question there. So the two picked are that person and one simulated checker. The requester's
   * key is a throwaway testnet key that this demo holds; a real requester signs for themselves.
   */
  app.post("/demo/practice", demoOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { checker?: string } | null;
    if (!b || !isAccount(b.checker)) return c.json({ error: "bad_request", message: "checker is required" }, 400);
    const me = await chain.getChecker(b.checker);
    if (!me) return c.json({ error: "not_a_checker", message: "Register as a checker first." }, 409);
    const r = await rules();
    const fee = r.minFee * 2n <= r.maxFee ? r.minFee * 2n : r.minFee;
    const stake = fee * BigInt(r.stakeMultiple);
    if (!me.available || me.suspended || me.deposit - me.reserved < stake) {
      return c.json({ error: "not_ready", message: `To be picked you must be on duty with at least ${stake / ONE} ${s.tokenCode} of free deposit.` }, 409);
    }
    const inZone = simulated.filter((x) => x.zone === me.zone);
    if (inZone.length === 0) return c.json({ error: "no_partner", message: "This zone has no simulated checker to pair you with. Ask a friend to register here and ask a question from another account." }, 409);
    // Keep one simulated checker on duty; the others come back by themselves once the check has started.
    await Promise.all(inZone.map((x, i) => fetchJson(`${x.url}/control/duty`, internal({ method: "POST", body: JSON.stringify({ on: i === 0, until_next_check: i !== 0 }) }), 60_000).catch(() => null)));
    membersCache = null;
    const place = DEMO_PLACES.find((p) => p.zone === me.zone) ?? DEMO_PLACES[0]!;
    const record: QuestionRecord = { v: 1, zone: me.zone, place: place.place, place_id: place.id, question: place.question };
    const id = randomBytes(32);
    const seal = randomBytes(32);
    const qHash = questionHash(record);
    db.prepare("INSERT INTO checks (check_id, requester, zone, question_json, question_hash, fee, seal, scenario, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(id.toString("hex"), s.requester.public, me.zone, JSON.stringify(record), qHash.toString("hex"), fee.toString(), seal.toString("hex"), "honest", Math.floor(Date.now() / 1000));
    try {
      if ((await balanceOf(s.requester.public)) < fee) await submitClassic(chain.server, s.issuer.secret, [Operation.payment({ destination: s.requester.public, asset, amount: "1000" })], "demo faucet");
      await chain.createCheck(s.requester.secret, id, me.zone, qHash, seal, fee);
    } catch (e) {
      return chainFail(c, e);
    }
    indexTick().catch(() => undefined);
    // `hint` is the made-up truth the simulated partner will answer. Demo only: a real check has no such hint.
    return c.json({ check_id: id.toString("hex"), partner: inZone[0]!.name, place: place.place, question: place.question, hint: place.truth ? "yes" : "no" });
  });

  app.post("/demo/reset", demoOnly, async (c) => {
    db.exec("DELETE FROM plans");
    const results = await Promise.all(simulated.map((x) => fetchJson(`${x.url}/control/duty`, internal({ method: "POST", body: JSON.stringify({ on: true }) }), 60_000).then((r) => r.ok, () => false)));
    membersCache = null;
    return c.json({ ok: results.every(Boolean), message: "Every simulated checker is on duty and honest again." });
  });

  // --- Internal (simulated checkers, keeper, examiner) -----------------------------

  const internalOnly = async (c: Context, next: () => Promise<void>) => {
    if (c.req.header("authorization") !== `Bearer ${s.internalToken}`) return c.json({ error: "forbidden" }, 403);
    await next();
  };

  /** The checks where this simulated checker still has something to do. */
  app.get("/internal/jobs", internalOnly, async (c) => {
    const checker = c.req.query("checker") ?? "";
    const jobs = (await jobsFor(checker)).filter((j) => j.todo !== null || ((j.my as { state: string; evidence_stored: boolean }).state === "Revealed" && !(j.my as { evidence_stored: boolean }).evidence_stored));
    return c.json({ jobs: jobs.map((j) => ({ check_id: j.check_id, todo: j.todo })) });
  });

  /**
   * DEMO: lift a SIMULATED checker's suspension. The demo's hidden tests suspend simulated
   * checkers after a few failures, and a demo that runs for days would run out of them. The
   * contract's owner signs it (this demo holds that throwaway key); a real owner would look
   * at what happened first. Never available for a person's account.
   */
  app.post("/internal/reinstate", internalOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { checker?: string } | null;
    if (!deps.demoMode || !b || typeof b.checker !== "string" || !simulatedBy.has(b.checker)) return c.json({ error: "forbidden", message: "Only a simulated checker, and only in the demo." }, 403);
    const me = await chain.getChecker(b.checker);
    if (!me?.suspended) return c.json({ ok: true, reinstated: false });
    try {
      const r = await oneAtATime(() => chain.invoke(s.admin.secret, "reinstate_checker", addr(b.checker!)));
      membersCache = null;
      console.log(`[api] DEMO: the owner lifted the suspension of ${nameOf(b.checker)} (${r.hash.slice(0, 10)}…)`);
      return c.json({ ok: true, reinstated: true, hash: r.hash });
    } catch (e) {
      return chainFail(c, e);
    }
  });

  /** How many checks have ever been created: a simulated checker uses it to notice that the next check has started. */
  app.get("/internal/created-count", internalOnly, async (c) => {
    await indexThrottled();
    return c.json({ count: (db.prepare("SELECT COUNT(*) AS n FROM events WHERE name = 'created'").get() as { n: number }).n });
  });

  /** DEMO: how should this simulated checker behave on this check? Honest unless a plan says otherwise. */
  app.get("/internal/plan", internalOnly, async (c) => {
    const id = c.req.query("check_id") ?? "";
    const checker = c.req.query("checker") ?? "";
    if (!deps.demoMode) return c.json({ behave: "honest" });
    const explicit = (db.prepare("SELECT behave FROM plans WHERE check_id = ? AND checker = ?").get(id, checker) as { behave: Behaviour } | undefined)?.behave ?? null;
    const scenario = (checkRow(id)?.scenario as Scenario | null | undefined) ?? null;
    const ck = await checkCached(id, 1500).catch(() => null);
    const sealedOrder = ck ? ck.slots.filter((x) => x.sealedRound).findIndex((x) => x.checker === checker) : -1;
    return c.json({ behave: planFor(scenario, explicit, sealedOrder) });
  });

  // --- Web app (built files) -----------------------------------------------------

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

export function friendlyChainError(e: ChainError): string {
  const code = e.contractCode;
  if (code !== null && CONTRACT_ERROR_TEXT[code]) return CONTRACT_ERROR_TEXT[code]!;
  if (/op_underfunded|insufficient|balance is not sufficient/i.test(e.message)) return "Not enough test tokens in the account.";
  return e.message.slice(0, 300);
}
