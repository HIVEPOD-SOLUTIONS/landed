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
  DEFAULT_GEO_RADIUS_M,
  DEMO_FEE,
  DEMO_PLACES,
  DEMO_ZONES,
  DatabaseSync,
  EXPLORER_CONTRACT,
  EXPLORER_TX,
  LandedChain,
  MAX_GEO_RADIUS_M,
  MIN_GEO_RADIUS_M,
  ONE,
  addr,
  bool,
  bpsOf,
  bytes,
  demoPlace,
  deployWasm,
  distanceM,
  friendbot,
  fromE6,
  i128,
  isLive,
  locationVerdict,
  oneTimeCode,
  parseIntString,
  personIdentity,
  passkeyAccountAddress,
  passkeySalt,
  questionHash,
  errorText,
  getAccountSteady,
  prepareWithHeadroom,
  signRevocation,
  submitClassic,
  submitSoroban,
  toBase64Url,
  toE6,
  u32,
  unhex,
  verifyLoginAssertion,
  credentialKeyId,
  deskSignatureScVal,
  optionalRecoveryScVal,
  signerScVal,
  MAX_GUARDIANS,
  MAX_PASSKEYS,
  type AppealView,
  type CheckView,
  type CheckerView,
  type CreateOptions,
  isNetworkError,
  type GeoView,
  type LandedState,
  type QuestionRecord,
  type Reading,
} from "@landed/shared";
import {
  BEHAVIOURS,
  LIMITS,
  SCENARIOS,
  bytesHex,
  cleanText,
  deadlineLabel,
  derivedStatus,
  describeEvent,
  headline,
  planFor,
  readAgain,
  readProfiles,
  reliability,
  sniffImage,
  transactionAllowed,
  type Behaviour,
  type IndexedEvent,
  type Scenario,
} from "./logic.js";
import { X402Refusal, readBodyCapped, registerX402, X402_ROUTE } from "./x402.js";
import { createNotifier, type Message } from "./notify.js";
import { rolesOf } from "./roles.js";
import { attest as deskAttest, describeDesk, slidingLimiter, type IdentityProvider } from "./desk.js";
import { accountCall, accountErrorText, keysFor, loginCandidates, parseChange, readAccount, refuseApproval, refuseChange } from "./accounts.js";
import { createAssistant, parseAssistInput, type Assistant } from "./assist.js";
import { checkStart, verifyForRecovery } from "./deskRecovery.js";
import { backupFor } from "./sealedBackup.js";
import { parseTransfer, refuseDestination } from "./transfers.js";
import { generateVapidKeys, loadVapidKeys } from "./webpush.js";

export interface ApiDeps {
  state: LandedState;
  chain: LandedChain;
  dbPath: string;
  /** Where the push key is kept. Without it the key lasts only as long as the process, and every browser must subscribe again after a restart. */
  stateDir?: string;
  demoMode: boolean;
  /** A real ID provider for the ID desk. Without one the desk is simulated: it checks nothing. */
  idProvider?: IdentityProvider | null;
  /** Seconds a started account recovery waits before it can finish (RECOVERY_DELAY_S). Defaults to 120 on the demo and two days otherwise. */
  recoveryDelaySeconds?: number;
  /** The Ask assistant. Without one only its built-in rules run: no AI, nothing sent to anyone. */
  assistant?: Assistant;
  /** Recovery by ID check is on (ID_DESK_RECOVERY=on with a real provider; main.ts has refused the other combinations). */
  deskRecovery?: boolean;
  webDist?: string;
  fetchTimeoutMs?: number;
}

const HEX64 = /^[0-9a-f]{64}$/;
const ZERO32 = "0".repeat(64);
const isAccount = (v: unknown): v is string => typeof v === "string" && (StrKey.isValidEd25519PublicKey(v) || StrKey.isValidContract(v));

export function createApi(deps: ApiDeps) {
  const s = deps.state;
  const chain = deps.chain;
  const recoveryDelay = deps.recoveryDelaySeconds ?? (deps.demoMode ? 120 : 172_800);
  const assistant = deps.assistant ?? createAssistant({ create: null });
  const deskOffered = deps.deskRecovery === true && (deps.idProvider ?? null) !== null;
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
    CREATE TABLE IF NOT EXISTS claim_order (check_id TEXT NOT NULL, checker TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (check_id, checker));
    CREATE TABLE IF NOT EXISTS people (
      identity TEXT PRIMARY KEY, account TEXT NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sealed_backups (
      check_id TEXT NOT NULL, checker TEXT NOT NULL, blob TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (check_id, checker));
    CREATE TABLE IF NOT EXISTS recoveries (
      account TEXT PRIMARY KEY, signer TEXT NOT NULL, ready_at INTEGER NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, cancelled_at INTEGER);
  `);
  // Columns added after the first version of this table.
  for (const col of ["private INTEGER NOT NULL DEFAULT 0", "appeal_of TEXT", "beneficiary TEXT"]) {
    try {
      db.exec(`ALTER TABLE checks ADD COLUMN ${col}`);
    } catch {
      // already there
    }
  }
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
    const fresh: IndexedEvent[] = [];
    for (const e of events) {
      const data = safe(e.data) as Record<string, unknown>;
      const json = JSON.stringify(data);
      // For a check's event, remember who it is about, so "which checks is this checker on?" is one lookup.
      const subject = e.subject ?? (typeof data.checker === "string" ? data.checker : typeof data.requester === "string" ? data.requester : null);
      const r = ins.run(`${e.txHash}|${e.name}|${e.checkId ?? e.subject}|${json}`, e.checkId, subject, e.name, json, e.ledger, e.txHash, e.closedAt);
      added += Number(r.changes);
      // Only an event this API had not seen is news: a replayed one must not notify twice.
      if (Number(r.changes) > 0) fresh.push({ name: e.name, checkId: e.checkId ?? null, subject, data, ledger: e.ledger, txHash: e.txHash, closedAt: e.closedAt });
    }
    setMeta("cursor", String(Math.max(cursor, latest - 1)));
    // Pushes go out in the background: a slow push service must never hold up the indexer.
    if (fresh.length > 0) void notifier.onEvents(fresh).catch((err) => console.log(`[push] ${errorText(err)}`));
    void notifier.tick().catch((err) => console.log(`[push] ${errorText(err)}`));
    return added;
  }

  let lastCatchUp = 0;
  async function indexThrottled(): Promise<void> {
    if (Date.now() - lastCatchUp < 1200) return;
    lastCatchUp = Date.now();
    await indexTick().catch(() => undefined);
  }

  const rowToEvent = (r: any): IndexedEvent => ({ name: r.name, checkId: r.check_id, subject: r.subject, data: JSON.parse(r.data), ledger: r.ledger, txHash: r.tx_hash, closedAt: r.closed_at });
  const eventsFor = (id: string): IndexedEvent[] => (db.prepare("SELECT * FROM events WHERE check_id = ? ORDER BY n").all(id) as any[]).map(rowToEvent);

  // ---------------------------------------------------------------- push notifications (see notify.ts)

  const pushSubject = process.env.PUSH_SUBJECT ?? process.env.PUBLIC_URL ?? "mailto:landed-demo@example.com";
  // Accounts nobody reads a bell for: the simulated checkers and this server's own keys (hidden tests are asked from the testers).
  const ownAccounts = new Set([...s.checkers.map((c) => c.account.public), s.admin.public, s.examiner.public, s.keeper.public, s.keeper2.public, s.sponsor.public, s.issuer.public, s.gateway.public, s.requester.public, ...s.testers.map((t) => t.public)]);
  const notifier = createNotifier({
    db,
    vapid: deps.stateDir ? loadVapidKeys(deps.stateDir, pushSubject) : generateVapidKeys(pushSubject),
    ignore: (account) => ownAccounts.has(account),
    extraHosts: (process.env.PUSH_EXTRA_HOSTS ?? "").split(","),
    log: (line) => console.log(line),
    ctx: {
      code: s.tokenCode,
      zoneName: (z) => zoneName(z),
      windows: async () => {
        const r = await rules();
        return { sealWindow: Number(r.sealWindow), revealWindow: Number(r.revealWindow), decideWindow: Number(r.decideWindow), holdPeriod: Number(r.holdPeriod) };
      },
      onDuty: async (z) => (await members()).filter((m) => m.zone === z && m.profile.available && !m.profile.suspended).map((m) => m.address),
    },
  });
  notifier.register(app);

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

  const appealCache = new Map<string, { at: number; v: AppealView | null }>();
  /** The appeal of a check, if it has one. Only a final check can have been appealed. */
  async function appealCached(id: string, maxAgeMs = 800): Promise<AppealView | null> {
    const c = appealCache.get(id);
    if (c && Date.now() - c.at < maxAgeMs) return c.v;
    const v = await chain.getAppeal(id);
    appealCache.set(id, { at: Date.now(), v });
    if (appealCache.size > 500) for (const k of [...appealCache.keys()].slice(0, 100)) appealCache.delete(k);
    return v;
  }

  /** The place a check asks the photo to be taken, as the contract holds it. */
  const geoOf = (q: QuestionRecord | null): GeoView | null => (q?.geo ? { latE6: toE6(q.geo.lat), lonE6: toE6(q.geo.lon), radiusM: q.geo.radius_m } : null);

  let rulesCache: { at: number; v: Awaited<ReturnType<LandedChain["getRules"]>> } | null = null;
  async function rules() {
    if (rulesCache && Date.now() - rulesCache.at < 30_000) return rulesCache.v;
    try {
      rulesCache = { at: Date.now(), v: await readAgain(() => chain.getRules()) };
    } catch (e) {
      // The rules change rarely. If the network fails while an older copy is on hand, use it rather than fail the page,
      // and look again in 5 seconds (not on every request meanwhile).
      if (!rulesCache || !isNetworkError(e)) throw e;
      rulesCache = { at: Date.now() - 25_000, v: rulesCache.v };
    }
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
    try {
      const zoneIds = new Set(s.zones.map((z) => z.id));
      const addrs: string[] = [];
      const add = (a: string) => void (!addrs.includes(a) && addrs.push(a));
      for (const z of s.zones) (await readAgain(() => chain.getZone(z.id))).forEach(add);
      simulated.forEach((x) => add(x.address));
      const seen = db.prepare("SELECT subject FROM events WHERE name = 'checker_registered' AND subject IS NOT NULL ORDER BY n DESC LIMIT ?").all(MEMBERS_MAX) as { subject: string }[];
      seen.forEach((r) => add(r.subject));
      const list = addrs.slice(0, MEMBERS_MAX);
      // A read the network fails keeps the checker as it was last seen: dropping it made a zone look short of checkers.
      const last = new Map((membersCache?.v ?? []).map((m) => [m.address, m.profile] as const));
      const profiles = await readProfiles(list, (a) => chain.getChecker(a), last);
      const out: Member[] = [];
      list.forEach((a, i) => {
        const p = profiles[i];
        if (p && zoneIds.has(p.zone)) out.push({ address: a, zone: p.zone, profile: p });
      });
      membersCache = { at: Date.now(), v: out };
      return out;
    } catch (e) {
      // The network failed while the zones were read, and an older list is on hand: use it rather than fail the page,
      // and look again in a second (not on every request meanwhile).
      if (membersCache && isNetworkError(e)) {
        membersCache = { at: Date.now() - Math.max(0, maxAgeMs - 1000), v: membersCache.v };
        return membersCache.v;
      }
      throw e;
    }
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
    const appeal = c.status === "Final" ? await appealCached(id).catch(() => null) : null;
    const nowSec = BigInt(now);
    // The requester (or whoever was named) can still dispute a final answer while the winners' stakes are held.
    const canAppeal = c.status === "Final" && !appeal && c.appealOf === null && !c.stakesReleased && !c.testRevealed && nowSec < c.releaseAfter;
    // A panel's own answer cannot be appealed, so it is settled the moment it is final.
    const settled = c.status === "Final" && (c.appealOf !== null || (appeal?.state !== "Open" && (appeal !== null || nowSec >= c.releaseAfter)));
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
      // Where it said it was, sealed with its answer. A reading is shown as "near" or "far" from the place when there is one.
      reading:
        sl.accuracyM > 0
          ? {
              lat: fromE6(sl.latE6),
              lon: fromE6(sl.lonE6),
              accuracy_m: sl.accuracyM,
              verdict: locationVerdict(c.geo, { latE6: sl.latE6, lonE6: sl.lonE6, accuracyM: sl.accuracyM }),
              distance_m: c.geo ? distanceM(c.geo.latE6, c.geo.lonE6, sl.latE6, sl.lonE6) : null,
            }
          : null,
    }));
    return safe({
      id,
      status: c.status,
      headline: headline(c, appeal),
      // Nobody is picked at creation: checkers who hold a winning ticket take a seat. Who, is public once they have.
      private_draw: c.privateDraw,
      draw: c.privateDraw ? { round: c.round, epoch: c.epoch, pool: c.pool } : null,
      beneficiary: c.beneficiary,
      panel: c.panel,
      appeal_of: c.appealOf,
      geo: c.geo ? { lat: fromE6(c.geo.latE6), lon: fromE6(c.geo.lonE6), radius_m: c.geo.radiusM } : null,
      settled,
      can_appeal: canAppeal,
      appeal_bond: canAppeal ? c.fee * BigInt(c.rules.appealBondMultiple) : null,
      appeal_until: canAppeal ? c.releaseAfter : null,
      appeal: appeal
        ? { state: appeal.state, bond: appeal.bond, appeal_check: appeal.appealCheck, appellant: appeal.appellant, original_answer: appeal.originalAnswer, opened_at: appeal.openedAt }
        : null,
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
        zones: s.zones.map((z) => ({ ...z, note: DEMO_ZONES.find((d) => d.id === z.id)?.note ?? z.note, checkers: all.filter((m) => m.zone === z.id).length, on_duty: all.filter((m) => m.zone === z.id && m.profile.available && !m.profile.suspended).length })),
        rules: r,
        places: deps.demoMode ? DEMO_PLACES.map(({ truth: _truth, sceneYes: _y, sceneNo: _n, ...p }) => p) : [],
        scenarios: deps.demoMode ? Object.entries(SCENARIOS).map(([id, v]) => ({ id, label: v.label, note: v.note })) : [],
        simulated_checkers: simulated.map(({ url: _url, ...x }) => x),
        features: {
          x402: { route: X402_ROUTE, network: "stellar:testnet", scheme: "exact", asset: s.tokenId, pay_to: s.gateway.public },
          push: { public_key: notifier.publicKey },
          recovery: {
            delay_seconds: recoveryDelay,
            max_passkeys: MAX_PASSKEYS,
            guardians: { max: MAX_GUARDIANS },
            // Recovery by ID check: offered only with a real provider and ID_DESK_RECOVERY=on. `simulated`: the provider's data is made up.
            desk: { offered: deskOffered, label: deskInfo.label, simulated: deskInfo.simulated },
          },
          assistant: { ai: assistant.model, fake: assistant.fake, provider: assistant.provider },
          identity: (await chain.getAttester().catch(() => null)) !== null,
          identity_desk: { label: deskInfo.label, needs_selfie: deskInfo.needsSelfie, id_name: deskInfo.idName, simulated: deskInfo.simulated, checks: deskInfo.checks },
          private_draw: true,
          location: true,
          appeals: { bond_multiple: r.appealBondMultiple, window_seconds: r.holdPeriod, panel: 3 },
        },
        labels: ["Testnet", "Automated checkers", "ID desk (no real check)", "Test token"],
      }),
    );
  };
  app.get("/v1/info", info);
  app.get("/demo/info", info);

  // --- Ask: a draft, then the requester signs ---------------------------------

  type Draft = {
    id: string;
    record: QuestionRecord;
    qHash: string;
    seal: string;
    fee: bigint;
    zone: number;
    private: boolean;
    scenario: Scenario | null;
    stake: bigint;
    cut: bigint;
    eligible: number;
  };
  type Refusal = { ok: false; status: 400 | 409; body: Record<string, unknown> };
  const refuse = (status: 400 | 409, error: string, message: string, extra: Record<string, unknown> = {}): Refusal => ({ ok: false, status, body: { error, message, ...extra } });

  /** Everything that must be true of a question before it is asked. Changes nothing. */
  async function validateDraft(b: Record<string, unknown>, requester: string): Promise<{ ok: true; d: Draft } | Refusal> {
    const zone = Number(b.zone);
    if (!Number.isInteger(zone) || !s.zones.some((z) => z.id === zone)) return refuse(400, "bad_request", "Pick one of the zones this deployment covers.");
    const place = cleanText(b.place);
    const question = cleanText(b.question);
    if (!place || place.length > LIMITS.place) return refuse(400, "bad_request", `Say where to go, in at most ${LIMITS.place} characters.`);
    if (!question || question.length > LIMITS.question) return refuse(400, "bad_request", `Ask one yes/no question, in at most ${LIMITS.question} characters.`);
    // The safety rule: a check is about a place the requester may ask about.
    if (b.consent !== true) {
      return refuse(400, "consent_required", "Confirm that this place is your own property, a business, a delivery or a public project, and not a private person's home without their signed consent.");
    }
    let fee: bigint;
    try {
      fee = parseIntString(b.fee, "fee");
    } catch {
      return refuse(400, "bad_request", "fee must be an integer string in base units");
    }
    const r = await rules();
    if (fee < r.minFee || fee > r.maxFee) return refuse(400, "fee_out_of_range", `The fee must be between ${r.minFee / ONE} and ${r.maxFee / ONE} ${s.tokenCode}.`);
    if (b.check_id !== undefined && !(typeof b.check_id === "string" && HEX64.test(b.check_id))) return refuse(400, "bad_request", "check_id must be 32 bytes of hex");
    if (b.seal !== undefined && !(typeof b.seal === "string" && HEX64.test(b.seal))) return refuse(400, "bad_request", "seal must be 32 bytes of hex");
    // A place on the map. It becomes part of the question's hash, and the contract checks every photo against it.
    let geo: QuestionRecord["geo"];
    if (b.location !== undefined && b.location !== null) {
      const L = typeof b.location === "object" ? (b.location as Record<string, unknown>) : {};
      const lat = Number(L.lat);
      const lon = Number(L.lon);
      const radius = L.radius_m === undefined ? DEFAULT_GEO_RADIUS_M : Number(L.radius_m);
      if (![lat, lon, radius].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isInteger(radius) || radius < MIN_GEO_RADIUS_M || radius > MAX_GEO_RADIUS_M) {
        return refuse(400, "bad_request", `location needs a latitude, a longitude and a radius_m of ${MIN_GEO_RADIUS_M} to ${MAX_GEO_RADIUS_M} metres.`);
      }
      // Rounded to the millionths of a degree the contract stores, so the text and the chain agree exactly.
      geo = { lat: fromE6(toE6(lat)), lon: fromE6(toE6(lon)), radius_m: radius };
    }
    const isPrivate = b.private === true;
    const scenario = deps.demoMode && typeof b.scenario === "string" && b.scenario in SCENARIOS ? (b.scenario as Scenario) : null;
    // A made-up place id is kept only if the rest of the question really is that made-up place.
    const preset = typeof b.place_id === "string" ? demoPlace(b.place_id) : undefined;
    const record: QuestionRecord = { v: 1, zone, place, question, ...(preset && preset.zone === zone && preset.place === place && preset.question === question ? { place_id: preset.id } : {}), ...(geo ? { geo } : {}) };

    const stake = fee * BigInt(r.stakeMultiple);
    const eligible = (await members()).filter((m) => m.zone === zone && m.address !== requester && m.profile.available && !m.profile.suspended && m.profile.deposit - m.profile.reserved >= stake && (!isPrivate || m.profile.hasChain)).length;
    if (eligible < 2) {
      return refuse(409, "not_enough_checkers", `${zoneName(zone)} has ${eligible === 0 ? "no checker" : "only one checker"} free for a check with this fee right now. A check needs two.`, { eligible });
    }
    const id = (b.check_id as string | undefined) ?? randomBytes(32).toString("hex");
    if (checkRow(id)) return refuse(409, "conflict", "That check id is already used.");
    // A real check's seal is random. A hidden test's seal commits to its known answer. They look the same.
    const seal = (b.seal as string | undefined) ?? randomBytes(32).toString("hex");
    return { ok: true, d: { id, record, qHash: questionHash(record).toString("hex"), seal, fee, zone, private: isPrivate, scenario, stake, cut: bpsOf(fee, r.protocolFeeBps), eligible } };
  }

  /** Remember the public text of a question. `beneficiary` is who is repaid when it is not the requester. */
  function insertDraft(d: Draft, requester: string, beneficiary: string | null): void {
    db.prepare("INSERT INTO checks (check_id, requester, zone, question_json, question_hash, fee, seal, scenario, created_at, private, beneficiary) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(
      d.id,
      requester,
      d.zone,
      JSON.stringify(d.record),
      d.qHash,
      d.fee.toString(),
      d.seal,
      d.scenario,
      Math.floor(Date.now() / 1000),
      d.private ? 1 : 0,
      beneficiary,
    );
  }

  app.post("/v1/checks", async (c) => {
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b) return c.json({ error: "bad_request", message: "JSON body required" }, 400);
    if (!isAccount(b.requester)) return c.json({ error: "bad_request", message: "requester must be a Stellar account (G…) or a passkey account (C…)" }, 400);
    const v = await validateDraft(b, b.requester);
    if (!v.ok) return c.json(v.body, v.status);
    const d = v.d;
    insertDraft(d, b.requester, null);
    const r = await rules();
    return c.json(
      safe({
        check_id: d.id,
        question: d.record,
        question_hash: d.qHash,
        zone: d.zone,
        zone_name: zoneName(d.zone),
        fee: d.fee,
        stake: d.stake,
        cut: d.cut,
        each_if_match: (d.fee - d.cut) / 2n,
        wrong_penalty: bpsOf(d.stake, r.wrongBps),
        no_show_penalty: bpsOf(d.stake, r.noShowBps),
        eligible_checkers: d.eligible,
        seal_window_seconds: r.sealWindow,
        reveal_window_seconds: r.revealWindow,
        decide_window_seconds: r.decideWindow,
        hold_period_seconds: r.holdPeriod,
        appeal_bond: d.fee * BigInt(r.appealBondMultiple),
        simulated_place: Boolean(d.record.place_id),
        scenario: d.scenario,
        private: d.private,
        geo: d.record.geo ?? null,
        what_happens: d.private
          ? "Nobody is picked yet. Checkers who hold a winning ticket take a seat after they have been to the place, so nobody can know in advance who will answer. Two sealed answers that match are your answer. If they differ, a third checker decides and the one who was wrong pays the two who were right. If no answer can be reached, you get the fee back plus any penalties."
          : "Two checkers are picked at random and each sends a sealed answer. If they match, that is your answer. If they differ, a third checker decides and the one who was wrong pays the two who were right. If no answer can be reached, you get the fee back plus any penalties.",
      }),
      201,
    );
  });

  // --- The one contract call each action stands for ----------------------------

  type ActionBody = {
    action?: string;
    caller?: string;
    check_id?: string;
    zone?: number;
    amount?: string;
    available?: boolean;
    commitment?: string;
    yes?: boolean;
    evidence_hash?: string;
    /** register_checker / verify_identity: what the ID desk signed. */
    proof?: { identity?: string; expires_at?: string | number; attestation?: string };
    /** register_checker / set_chain: the end of the checker's draw chain (hex). */
    chain_end?: string;
    /** claim_seal / claim_decide: the next link of the checker's draw chain (hex). */
    secret?: string;
    /** seal-with-location actions: the reading sealed or given with the answer. */
    lat_e6?: number;
    lon_e6?: number;
    accuracy_m?: number;
    /** open_appeal: filled in by the API when it prepares the appeal. */
    appeal_id?: string;
  };
  type Call = { fn: string; args: xdr.ScVal[]; extra?: Record<string, unknown> };
  type CallError = { error: string; status: 400 | 404 | 409 };

  const parseJson = (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };

  /** The options a draft was asked with, as the contract takes them. */
  const optionsOf = (row: any): CreateOptions => ({ private: Boolean(row.private), geo: geoOf(parseJson(row.question_json) as QuestionRecord | null), beneficiary: row.beneficiary ?? null });

  /** A location reading from a request body: all three numbers, or none (accuracy 0). */
  function readingOf(b: ActionBody): Reading | CallError {
    const lat = b.lat_e6 ?? 0;
    const lon = b.lon_e6 ?? 0;
    const acc = b.accuracy_m ?? 0;
    const ok = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
    if (!ok(lat, -2_147_483_648, 2_147_483_647) || !ok(lon, -2_147_483_648, 2_147_483_647) || !ok(acc, 0, 4_294_967_295)) return { error: "lat_e6 and lon_e6 are whole numbers (millionths of a degree) and accuracy_m is metres", status: 400 };
    return { latE6: lat, lonE6: lon, accuracyM: acc };
  }

  const hex32 = (v: unknown): Buffer | null => (typeof v === "string" && HEX64.test(v) ? Buffer.from(v, "hex") : null);

  /** What the ID desk signed, from a request body. */
  function proofOf(p: ActionBody["proof"]): { identity: Buffer; expiresAt: bigint; attestation: Buffer } | CallError {
    const identity = hex32(p?.identity);
    const attestation = typeof p?.attestation === "string" && /^[0-9a-f]{128}$/.test(p.attestation) ? Buffer.from(p.attestation, "hex") : null;
    let expires: bigint | null = null;
    try {
      expires = p?.expires_at === undefined ? null : BigInt(p.expires_at);
    } catch {
      expires = null;
    }
    if (!identity || !attestation || expires === null) return { error: "proof needs identity (32 bytes of hex), expires_at and attestation (64 bytes of hex): get it from POST /v1/identity/attest", status: 400 };
    return { identity, expiresAt: expires, attestation };
  }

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
    const isErr = (v: unknown): v is CallError => typeof v === "object" && v !== null && "error" in v;
    switch (b.action) {
      case "create_check": {
        const id = needCheck();
        if (typeof id !== "string") return id;
        const row = checkRow(id);
        if (!row) return { error: "Ask the question first (POST /v1/checks).", status: 404 };
        if (row.requester !== caller) return { error: "This check was asked by another account.", status: 400 };
        return { fn: "create_check", args: chain.createCheckArgs(caller, unhex(id), row.zone, unhex(row.question_hash), unhex(row.seal), BigInt(row.fee), optionsOf(row)) };
      }
      case "register_checker": {
        const zone = Number(b.zone);
        if (!Number.isInteger(zone) || !s.zones.some((z) => z.id === zone)) return { error: "Pick one of the zones this deployment covers.", status: 400 };
        const proof = b.proof ? proofOf(b.proof) : null;
        if (proof && isErr(proof)) return proof;
        const end = b.chain_end === undefined ? null : hex32(b.chain_end);
        if (b.chain_end !== undefined && !end) return { error: "chain_end must be 32 bytes of hex", status: 400 };
        return { fn: "register_checker", args: chain.registerCheckerArgs(caller, zone, proof, end) };
      }
      case "verify_identity": {
        const proof = proofOf(b.proof);
        if (isErr(proof)) return proof;
        return { fn: "verify_identity", args: chain.verifyIdentityArgs(caller, proof) };
      }
      case "set_chain": {
        const end = hex32(b.chain_end);
        if (!end) return { error: "chain_end must be 32 bytes of hex", status: 400 };
        return { fn: "set_chain", args: [addr(caller), bytes(end)] };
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
      case "claim_seal": {
        const id = needCheck();
        if (typeof id !== "string") return id;
        const link = hex32(b.secret);
        if (!link) return { error: "secret must be 32 bytes of hex", status: 400 };
        if (typeof b.commitment !== "string" || !HEX64.test(b.commitment)) return { error: "commitment must be 32 bytes of hex", status: 400 };
        return { fn: "claim_seal", args: chain.claimSealArgs(unhex(id), caller, link, unhex(b.commitment)) };
      }
      case "decide":
      case "claim_decide": {
        const id = needCheck();
        if (typeof id !== "string") return id;
        if (typeof b.yes !== "boolean") return { error: "yes must be true or false", status: 400 };
        if (typeof b.evidence_hash !== "string" || !HEX64.test(b.evidence_hash)) return { error: "evidence_hash must be 32 bytes of hex", status: 400 };
        const reading = readingOf(b);
        if (isErr(reading)) return reading;
        if (b.action === "decide") return { fn: "decide", args: chain.decideArgs(unhex(id), caller, b.yes, unhex(b.evidence_hash), reading) };
        const link = hex32(b.secret);
        if (!link) return { error: "secret must be 32 bytes of hex", status: 400 };
        return { fn: "claim_decide", args: chain.claimDecideArgs(unhex(id), caller, link, b.yes, unhex(b.evidence_hash), reading) };
      }
      case "open_appeal": {
        const id = needCheck();
        if (typeof id !== "string") return id;
        const appealId = hex32(b.appeal_id);
        if (!appealId) return { error: "Prepare the appeal first.", status: 400 };
        return { fn: "open_appeal", args: chain.openAppealArgs(unhex(id), caller, appealId), extra: { appeal_id: appealId.toString("hex") } };
      }
      case "claim":
        return { fn: "claim", args: [addr(caller)] };
      default:
        return { error: "action must be create_check, register_checker, verify_identity, set_chain, deposit, withdraw, set_available, seal, claim_seal, decide, claim_decide, open_appeal or claim", status: 400 };
    }
  }

  /**
   * Anything an action needs done before its call can be built. An appeal is a new check on chain,
   * so it needs a draft of its own (the same question, asked again by a bigger panel): made here.
   */
  async function prepareAction(b: ActionBody): Promise<CallError | null> {
    if (b.action !== "open_appeal") return null;
    if (typeof b.check_id !== "string" || !HEX64.test(b.check_id)) return { error: "check_id required", status: 400 };
    const ck = await chain.getCheck(b.check_id);
    if (!ck) return { error: "That check does not exist.", status: 404 };
    if (ck.status !== "Final") return { error: "Only a final answer can be appealed.", status: 409 };
    if (ck.appealOf) return { error: "A panel's answer cannot itself be appealed.", status: 409 };
    if (ck.beneficiary !== b.caller) return { error: "Only the person who asked can appeal.", status: 409 };
    if (await chain.getAppeal(b.check_id)) return { error: "This answer was already appealed.", status: 409 };
    if (ck.stakesReleased || ck.testRevealed || BigInt(Math.floor(Date.now() / 1000)) >= ck.releaseAfter) return { error: "The time to appeal has passed: the winners' stakes are no longer held.", status: 409 };
    const row = checkRow(b.check_id);
    if (!row) return { error: "The text of this question is not known here, so it cannot be put to a panel.", status: 409 };
    const bond = ck.fee * BigInt((await rules()).appealBondMultiple);
    const appealId = randomBytes(32).toString("hex");
    db.prepare("INSERT INTO checks (check_id, requester, zone, question_json, question_hash, fee, seal, scenario, created_at, private, appeal_of, beneficiary) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(
      appealId,
      b.caller,
      ck.zone,
      row.question_json,
      ck.questionHash,
      bond.toString(),
      randomBytes(32).toString("hex"),
      null,
      Math.floor(Date.now() / 1000),
      ck.privateDraw ? 1 : 0,
      b.check_id,
      b.caller,
    );
    b.appeal_id = appealId;
    return null;
  }

  const chainFail = (c: Context, e: unknown) => {
    // A failed simulation arrives as a plain Error; wrap it so its contract error code is still read.
    const ce = e instanceof ChainError ? e : new ChainError("call", errorText(e));
    return c.json({ error: "chain_error", message: friendlyChainError(ce), code: ce.contractCode ?? null }, 409);
  };

  /** An unsigned transaction for a classic account (G…) that pays its own fee. Passkey accounts use /v1/sponsored instead. */
  app.post("/v1/actions/tx", async (c) => {
    const b = (await c.req.json().catch(() => null)) as ActionBody | null;
    if (!b || typeof b.caller !== "string" || !StrKey.isValidEd25519PublicKey(b.caller)) return c.json({ error: "bad_request", message: "caller must be a Stellar account (G…). A passkey account uses /v1/sponsored/prepare." }, 400);
    const pre = await prepareAction(b);
    if (pre) return c.json({ error: "bad_request", message: pre.error }, pre.status);
    const call = callFor(b);
    if ("error" in call) return c.json({ error: "bad_request", message: call.error }, call.status);
    try {
      return c.json({ xdr: await chain.buildUnsigned(b.caller, call.fn, ...call.args), network_passphrase: s.network.passphrase, signer: b.caller, ...(call.extra ?? {}) });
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
    const appeal = ck.status === "Final" ? await appealCached(id).catch(() => null) : null;
    return c.json(
      safe({
        check_id: id,
        status: ck.status === "Final" ? "final" : ck.status === "Refunded" ? "refunded" : "pending",
        answer: ck.answer,
        decided_at: ck.status === "Final" || ck.status === "Refunded" ? ck.decidedAt : null,
        checkers_who_answered: ck.slots.filter((x) => x.state === "Revealed").length,
        // An appeal can still replace a final answer until `settled`. Move money on `settled`, not on `final`.
        settled: ck.status === "Final" && (ck.appealOf !== null || (appeal?.state !== "Open" && (appeal !== null || BigInt(Math.floor(Date.now() / 1000)) >= ck.releaseAfter))),
        appeal: appeal ? { state: appeal.state, bond: appeal.bond, appeal_check: appeal.appealCheck } : null,
        private_draw: ck.privateDraw,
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
    return c.json(safe({ checkers: rows, totals, rules: r, zones: s.zones.map((z) => ({ ...z, note: DEMO_ZONES.find((d) => d.id === z.id)?.note ?? z.note })), contract_id: s.contractId, contract_url: `${EXPLORER_CONTRACT}${s.contractId}` }));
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
  async function jobsFor(checker: string, limit = 25, forProgram = false): Promise<Record<string, unknown>[]> {
    await indexThrottled();
    const ids = (db.prepare("SELECT DISTINCT check_id FROM events WHERE subject = ? AND name IN ('assigned', 'claimed') ORDER BY n DESC LIMIT ?").all(checker, limit) as { check_id: string }[]).map((x) => x.check_id);
    const out: Record<string, unknown>[] = [];
    for (const id of ids) {
      const over = ((): boolean => {
        const st = derivedStatus(eventsFor(id));
        return st === "Final" || st === "Refunded";
      })();
      if (forProgram && over) {
        // A program polling every few seconds needs nothing from a finished check, except to store the picture
        // of an answer it opened (the event says which picture). The events are enough to know; no chain call.
        const opened = eventsFor(id).find((e) => e.name === "revealed" && e.data.checker === checker);
        const picture = opened ? bytesHex(opened.data.evidence) : null;
        if (!picture || hasEvidence(picture)) continue;
      }
      // A finished check changes rarely (stakes released, an appeal), so it is read less often than a live one.
      const ck = await checkCached(id, over ? 20_000 : 1500).catch(() => null);
      const mine = ck?.slots.find((x) => x.checker === checker);
      if (!ck || !mine) continue;
      const q = questionOf(checkRow(id), ck.questionHash);
      const todo = ck.status === "Sealing" && mine.sealedRound && mine.state === "Assigned" ? "seal" : ck.status === "Revealing" && mine.state === "Sealed" ? "reveal" : ck.status === "Deciding" && !mine.sealedRound && mine.state === "Assigned" ? "decide" : null;
      const paid = eventsFor(id).find((e) => e.name === "paid" && e.data.checker === checker);
      out.push({
        check_id: id,
        status: ck.status,
        todo,
        private_draw: ck.privateDraw,
        geo: ck.geo ? { lat: fromE6(ck.geo.latE6), lon: fromE6(ck.geo.lonE6), radius_m: ck.geo.radiusM } : null,
        panel: ck.panel,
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

  /**
   * Private checks in this checker's zone with a seat still open, in what a checker needs to work out
   * whether it holds a winning ticket: the check's seed, phase, round and pool. The API cannot tell
   * who holds one (only the checker has its hash chain), and neither can anybody else.
   */
  async function claimableFor(checker: string): Promise<Record<string, unknown>[]> {
    await indexThrottled();
    const rows = db.prepare("SELECT check_id, data FROM events WHERE name IN ('created', 'claims_open') ORDER BY n DESC LIMIT 80").all() as { check_id: string; data: string }[];
    // Only a private check that the events say is still choosing its checkers can have a seat open: so most
    // of the time there is nothing to ask the chain about, and no call is made.
    const ids = [...new Set(rows.filter((r) => r.check_id && (JSON.parse(r.data) as { private_draw?: boolean }).private_draw !== false).map((r) => r.check_id))]
      .filter((id) => {
        const st = derivedStatus(eventsFor(id));
        return st === "Sealing" || st === "Deciding";
      })
      .slice(0, 25);
    if (ids.length === 0) return [];
    const me = await chain.getChecker(checker).catch(() => null);
    if (!me || !me.hasChain || !me.available || me.suspended) return [];
    const out: Record<string, unknown>[] = [];
    for (const id of ids) {
      const ck = await checkCached(id, 1500).catch(() => null);
      if (!ck || !ck.privateDraw || (ck.status !== "Sealing" && ck.status !== "Deciding") || ck.zone !== me.zone) continue;
      if (ck.slots.some((x) => x.checker === checker) || ck.requester === checker || ck.beneficiary === checker || ck.barred.includes(checker)) continue;
      if (me.deposit - me.reserved < ck.stake) continue;
      const sealing = ck.status === "Sealing";
      const taken = ck.slots.filter((x) => x.sealedRound === sealing && x.state !== "NoShow").length;
      const seats = sealing ? ck.panel : 1;
      if (taken >= seats || ck.slots.length >= ck.rules.maxCheckers) continue;
      out.push({
        check_id: id,
        status: ck.status,
        question: questionOf(checkRow(id), ck.questionHash),
        zone_name: zoneName(ck.zone),
        fee: ck.fee,
        stake: ck.stake,
        deadline: ck.deadline,
        seed: ck.seed,
        epoch: ck.epoch,
        round: ck.round,
        pool: ck.pool,
        seats_left: seats - taken,
        panel: ck.panel,
        appeal_of: ck.appealOf,
        geo: ck.geo ? { lat: fromE6(ck.geo.latE6), lon: fromE6(ck.geo.lonE6), radius_m: ck.geo.radiusM } : null,
        code: oneTimeCode(id, checker),
      });
    }
    return safe(out) as Record<string, unknown>[];
  }

  app.get("/v1/checkers/:addr/claimable", async (c) => {
    const a = c.req.param("addr");
    if (!isAccount(a)) return c.json({ error: "bad_request" }, 400);
    return c.json({ checks: await claimableFor(a), server_time: Math.floor(Date.now() / 1000) });
  });

  // --- The ID desk ---------------------------------------------------------------
  //
  // The contract trusts one key to say "this identity belongs to this account". Who decides to sign is services/api/src/desk.ts:
  // the SIMULATED desk (the default) checks nothing, and takes whatever ID number a person types; a provider desk (ID_DESK=dojah)
  // signs only after Dojah has confirmed the number and matched a live selfie to its photo. Either way the number is turned into a
  // salted hash (it is never stored or published) and the contract cannot tell the desks apart. What it does enforce: one identity
  // can hold one account, a statement runs out, and the desk can withdraw an identity for good.

  const IDENTITY_SECONDS = 30 * 86_400;
  const deskHex = Buffer.from(Keypair.fromSecret(s.desk.secret).rawPublicKey()).toString("hex");
  const idProvider = deps.idProvider ?? null;
  const deskInfo = describeDesk(idProvider);
  // The provider is asked at most this often: it can cost money, and a selfie is not a thing to guess at.
  const deskLimit = { perAccount: slidingLimiter(5, 3_600_000), perAddress: slidingLimiter(30, 3_600_000) };
  const simulatedAccounts = new Set(s.checkers.map((x) => x.account.public));
  const addressOf = (c: Context): string => c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress || "unknown";

  app.get("/v1/identity", async (c) => {
    const onchain = await chain.getAttester().catch(() => null);
    return c.json({
      required: onchain !== null,
      desk: {
        simulated: deskInfo.simulated,
        provider: deskInfo.provider,
        label: deskInfo.label,
        sandbox: deskInfo.sandbox,
        needs_selfie: deskInfo.needsSelfie,
        id_name: deskInfo.idName,
        public_key: onchain ?? deskHex,
        checks: deskInfo.checks,
      },
      valid_for_seconds: IDENTITY_SECONDS,
    });
  });

  // Who holds each role: public addresses only (see roles.ts). A few chain reads, so kept for half a minute.
  let rolesCache: { at: number; v: Record<string, unknown> } | null = null;
  app.get("/v1/roles", async (c) => {
    if (!rolesCache || Date.now() - rolesCache.at > 30_000) rolesCache = { at: Date.now(), v: safe(await rolesOf(chain, s, deskHex, { simulated: deskInfo.simulated, label: deskInfo.label, provider: deskInfo.provider, recovery: deskOffered })) };
    return c.json(rolesCache.v);
  });

  /** The desk signs that an ID number belongs to this account, unless it already belongs to another account or was withdrawn. */
  app.post("/v1/identity/attest", async (c) => {
    // A selfie rides along, so this one takes a larger body than the rest. Read capped: a header can lie.
    const raw = await readBodyCapped(c.req.raw, 1_000_000);
    if (!raw.ok) return c.json({ error: "bad_request", message: raw.reason === "too_large" ? "That request is too large. Take the selfie again." : "The request could not be read." }, raw.reason === "too_large" ? 413 : 400);
    const body = (() => {
      try {
        return JSON.parse(raw.text || "null");
      } catch {
        return null;
      }
    })();
    try {
      const r = await deskAttest(
        {
          provider: idProvider,
          deskSalt: s.deskSalt,
          desk: s.desk,
          deskHex,
          contractId: s.contractId,
          chain,
          identitySeconds: IDENTITY_SECONDS,
          simulatedAccounts,
          record: (x) => {
            db.prepare("INSERT INTO people (identity, account, issued_at, expires_at) VALUES (?,?,?,?) ON CONFLICT(identity) DO UPDATE SET account = excluded.account, issued_at = excluded.issued_at, expires_at = excluded.expires_at").run(x.identity, x.account, x.issuedAt, x.expiresAt);
          },
          limit: deskLimit,
          log: (line) => console.log(line),
        },
        body,
        { who: addressOf(c), internal: c.req.header("authorization") === `Bearer ${s.internalToken}` },
      );
      return c.json(safe(r.body), r.status as 200 | 400 | 403 | 409 | 413 | 422 | 429 | 502 | 503);
    } catch (e) {
      return chainFail(c, e);
    }
  });

  /** DEMO: the desk withdraws an identity for good (a banned person). Anyone could relay the signature; this does it. */
  app.post("/internal/identity/revoke", async (c) => {
    if (c.req.header("authorization") !== `Bearer ${s.internalToken}`) return c.json({ error: "forbidden" }, 403);
    const b = (await c.req.json().catch(() => null)) as { document?: unknown; identity?: unknown } | null;
    const identity = typeof b?.identity === "string" && HEX64.test(b.identity) ? Buffer.from(b.identity, "hex") : typeof b?.document === "string" ? personIdentity(s.deskSalt, b.document) : null;
    if (!deps.demoMode || !identity) return c.json({ error: "bad_request", message: "Only for testing. Needs a document or an identity." }, 400);
    try {
      const sig = signRevocation(s.desk, s.contractId, identity);
      const r = await oneAtATime(() => chain.invoke(sponsor.secret, "revoke_identity", bytes(identity), bytes(sig)));
      db.prepare("UPDATE people SET revoked = 1 WHERE identity = ?").run(identity.toString("hex"));
      membersCache = null;
      return c.json({ ok: true, identity: identity.toString("hex"), hash: r.hash, explorer_url: `${EXPLORER_TX}${r.hash}` });
    } catch (e) {
      return chainFail(c, e);
    }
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
        const account = await getAccountSteady(chain.server, sponsor.public);
        const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase }).addOperation(Operation.invokeHostFunction({ func: fn, auth })).setTimeout(120).build();
        let ready;
        try {
          ready = await prepareWithHeadroom(chain.server, tx);
        } catch (e) {
          throw new ChainError("sponsored call", errorText(e));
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

  // --- Agents: buy a check with one web request (x402) ---------------------------------
  //
  // An agent asks, is told the price (HTTP 402), signs a plain token transfer of that price to the
  // GATEWAY account, and asks again with the signature. This API's own facilitator checks it, the
  // gateway fronts the fee and creates the check with the agent named as BENEFICIARY (so a refund
  // goes straight to the agent on chain and Landed never holds it), and only then does the
  // payment settle. See docs/X402.md.

  const gatewayRefusal = (e: unknown): never => {
    // Anything the contract said before a transaction was sent is a plain refusal. Anything else
    // (a transaction that was sent and failed or never confirmed) leaves it unknown whether the check exists.
    if (e instanceof ChainError && e.contractCode !== null) throw new X402Refusal(409, "chain_refused", friendlyChainError(e));
    if (e instanceof ChainError && /op_underfunded|insufficient|balance is not sufficient/i.test(e.message)) throw new X402Refusal(503, "gateway_float_low", "The gateway cannot front this fee right now. Try again later.");
    throw e instanceof Error ? e : new Error(errorText(e));
  };

  registerX402(app, {
    network: "stellar:testnet",
    asset: s.tokenId,
    tokenCode: s.tokenCode,
    gateway: s.gateway.public,
    facilitatorSecret: sponsor.secret,
    rpcUrl: s.network.rpc,
    publicBaseUrl: (req) => {
      const u = new URL(req.url);
      const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
      return process.env.PUBLIC_URL ?? `${proto}://${req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? u.host}`;
    },
    feeRange: async () => {
      const r = await rules();
      return { min: r.minFee, max: r.maxFee, default: DEMO_FEE < r.minFee ? r.minFee : DEMO_FEE > r.maxFee ? r.maxFee : DEMO_FEE };
    },
    validate: async (body) => {
      const r = await rules();
      const v = await validateDraft({ ...body, fee: body.fee ?? (DEMO_FEE < r.minFee ? r.minFee : DEMO_FEE).toString() }, s.gateway.public);
      return v.ok ? { ok: true, fee: v.d.fee } : { ok: false, status: v.status, error: String(v.body.error), message: String(v.body.message) };
    },
    createCheck: async (body, payer, fee) => {
      // Checked again now, with the payer excluded from the checkers who count: the payer may be a checker too.
      const v = await validateDraft({ ...body, fee: fee.toString() }, payer);
      if (!v.ok) throw new X402Refusal(v.status, String(v.body.error), String(v.body.message));
      insertDraft(v.d, payer, payer);
      try {
        const r = await chain.createCheck(s.gateway.secret, unhex(v.d.id), v.d.zone, unhex(v.d.qHash), unhex(v.d.seal), fee, { private: v.d.private, geo: geoOf(v.d.record), beneficiary: payer });
        membersCache = null;
        indexTick().catch(() => undefined);
        return { checkId: v.d.id, txHash: r.hash, ledger: r.ledger ?? 0, explorerUrl: `${EXPLORER_TX}${r.hash}` };
      } catch (e) {
        return gatewayRefusal(e);
      }
    },
    gatewayBalance: () => chain.tokenBalance(s.tokenId, s.gateway.public),
    log: (line) => console.log(line),
    serialize: oneAtATime,
  });

  /**
   * Build a call for the sponsor to pay for, simulate it, and say what `caller` has to sign. `contractId` is the Landed contract for
   * a person's action, or a passkey account itself for a change to it.
   */
  async function prepareSponsored(contractId: string, fn: string, args: xdr.ScVal[], caller: string) {
    const account = await getAccountSteady(chain.server, sponsor.public);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: s.network.passphrase }).addOperation(new Contract(contractId).call(fn, ...args)).setTimeout(300).build();
    const sim = await chain.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) return { kind: "refused" as const, simError: sim.error };
    const assembled = rpc.assembleTransaction(tx, sim).build();
    const op = assembled.operations[0] as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
    const validUntil = (await chain.server.getLatestLedger()).sequence + 300;
    const signers: { index: number; payload: string }[] = [];
    (op.auth ?? []).forEach((entry, index) => {
      if (inspectAuthEntry(entry).address !== caller) return;
      const preimage = buildAuthorizationEntryPreimage(entry, validUntil, s.network.passphrase);
      signers.push({ index, payload: Buffer.from(hash(preimage.toXDR())).toString("hex") });
    });
    if (signers.length === 0) return { kind: "no_auth" as const };
    remember(op.func);
    return { kind: "ready" as const, xdr: assembled.toXDR(), validUntil, signers };
  }

  app.post("/v1/sponsored/prepare", async (c) => {
    const b = (await c.req.json().catch(() => null)) as ActionBody | null;
    if (!b || !isAccount(b.caller)) return c.json({ error: "bad_request", message: "caller is required" }, 400);
    const pre = await prepareAction(b);
    if (pre) return c.json({ error: "bad_request", message: pre.error }, pre.status);
    const call = callFor(b);
    if ("error" in call) return c.json({ error: "bad_request", message: call.error }, call.status);
    const p = await prepareSponsored(s.contractId, call.fn, call.args, b.caller);
    if (p.kind === "refused") return c.json({ error: "chain_error", message: friendlyChainError(new ChainError(call.fn, p.simError)) }, 409);
    if (p.kind === "no_auth") return c.json({ error: "no_auth_needed", message: "That account does not need to sign this transaction." }, 409);
    return c.json({ xdr: p.xdr, valid_until: p.validUntil, signers: p.signers, sponsor: sponsor.public, network_passphrase: s.network.passphrase, action: b.action, ...(call.extra ?? {}) });
  });

  /**
   * Send a call this API prepared, once the signatures are on its authorisation entries. The sponsor pays the fee. Only a call this API
   * built can be sent (`wasPrepared`). A refusal of the request is returned; a failure on the chain is thrown.
   */
  async function submitSponsored(b: { xdr?: unknown; valid_until?: unknown; signatures?: unknown; backup?: unknown } | null): Promise<{ ok: true; hash: string; ledger: number | undefined; backedUp?: boolean } | { ok: false; status: 400 | 403; error: string; message?: string }> {
    if (!b || typeof b.xdr !== "string" || typeof b.valid_until !== "number" || !Array.isArray(b.signatures) || b.signatures.length === 0) return { ok: false, status: 400, error: "bad_request" };
    const signatures = b.signatures as { index: number; signature_scval: string }[];
    let inner: Transaction;
    try {
      inner = TransactionBuilder.fromXDR(b.xdr, s.network.passphrase) as Transaction;
    } catch {
      return { ok: false, status: 400, error: "bad_request", message: "not a transaction" };
    }
    const op = inner.operations[0] as { type?: string; func?: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
    const fn = op?.func;
    const ok = inner.operations.length === 1 && op.type === "invokeHostFunction" && fn !== undefined && wasPrepared(fn) && inner.source === sponsor.public;
    if (!ok) return { ok: false, status: 403, error: "not_allowed", message: "Only a call prepared by this API can be sponsored. Prepare it again." };
    const auth = [...(op.auth ?? [])];
    try {
      for (const sg of signatures) {
        const entry = auth[sg.index];
        if (!entry) return { ok: false, status: 400, error: "bad_request", message: "no such authorisation entry" };
        const value = xdr.ScVal.fromXDR(sg.signature_scval, "base64");
        auth[sg.index] = await authorizeEntry(entry, async () => ({ signatureScVal: value }), b.valid_until, s.network.passphrase);
      }
    } catch (e) {
      return { ok: false, status: 400, error: "bad_request", message: e instanceof Error ? e.message : String(e) };
    }
    const r = await sponsorSend(fn!, auth);
    indexTick().catch(() => undefined);
    membersCache = null;
    afterSponsored(fn!);
    // An encrypted copy of a sealed answer rides along with the seal (sealedBackup.ts). The seal is on chain by now, so a copy that cannot be kept
    // never undoes it: the person is told it was not kept.
    return { ok: true, hash: r.hash, ledger: r.ledger, ...(b.backup !== undefined ? { backedUp: keepBackup(fn!, b.backup) } : {}) };
  }

  /** Keep the encrypted copy of a sealed answer that came with the seal that just went on chain. False when it could not be kept. */
  function keepBackup(fn: xdr.HostFunction, attached: unknown): boolean {
    try {
      const row = backupFor(fn, s.contractId, attached);
      if ("problem" in row) {
        console.log(`[sealed] backup not kept: ${row.problem}`);
        return false;
      }
      const nowS = Math.floor(Date.now() / 1000);
      db.prepare("INSERT INTO sealed_backups (check_id, checker, blob, created_at) VALUES (?,?,?,?) ON CONFLICT(check_id, checker) DO UPDATE SET blob = excluded.blob, created_at = excluded.created_at").run(row.checkId, row.checker, row.blob, nowS);
      // A copy is only wanted until the answer is opened, which is a matter of minutes: keep it for two weeks at most.
      db.prepare("DELETE FROM sealed_backups WHERE created_at < ?").run(nowS - 14 * 86_400);
      return true;
    } catch (e) {
      console.log(`[sealed] backup not kept: ${errorText(e)}`);
      return false;
    }
  }

  app.post("/v1/sponsored/submit", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { xdr?: string; valid_until?: number; signatures?: { index: number; signature_scval: string }[]; backup?: unknown } | null;
    try {
      const out = await submitSponsored(b);
      if (!out.ok) return c.json(out.message ? { error: out.error, message: out.message } : { error: out.error }, out.status);
      return c.json({ hash: out.hash, ledger: out.ledger, explorer_url: `${EXPLORER_TX}${out.hash}`, fee_paid_by: sponsor.public, ...(out.backedUp !== undefined ? { backed_up: out.backedUp } : {}) });
    } catch (e) {
      return chainFail(c, e);
    }
  });

  /**
   * The encrypted copy of a checker's sealed answer, if one was kept with the seal (sealedBackup.ts), and the commitment sealed on chain, so the
   * page can check what it restores against it. The copy is unreadable without the passkey, so it is given to anyone who asks.
   */
  const backupRead = slidingLimiter(60, 3_600_000);
  app.get("/v1/checks/:id/sealed-backup", async (c) => {
    const id = c.req.param("id");
    const checker = c.req.query("checker");
    if (!HEX64.test(id) || !isAccount(checker)) return c.json({ error: "bad_request", message: "A check id (64 hex characters) and a checker address are required." }, 400);
    if (!backupRead(addressOf(c))) return c.json({ error: "rate_limited", message: "Too many requests. Try again later." }, 429);
    const row = db.prepare("SELECT blob FROM sealed_backups WHERE check_id = ? AND checker = ?").get(id, checker) as { blob: string } | undefined;
    const ck = await chain.getCheck(id).catch(() => null);
    const slot = ck?.slots.find((x) => x.checker === checker);
    return c.json({ has_backup: row !== undefined, blob: row?.blob ?? null, commitment: slot && !/^0+$/.test(slot.commitment) ? slot.commitment : null, state: slot?.state ?? null });
  });

  /**
   * Open a sealed answer. This needs no signature from the checker: only someone who knows the salt
   * can make a reveal that matches the seal, and the contract checks it. So the sponsor can send it
   * for anyone. The photo may come with it; it is stored once the reveal is on chain.
   */
  app.post("/v1/checks/:id/reveal", async (c) => {
    const id = c.req.param("id");
    const b = (await c.req.json().catch(() => null)) as { checker?: string; yes?: boolean; salt?: string; evidence_hash?: string; data?: string; lat_e6?: number; lon_e6?: number; accuracy_m?: number } | null;
    if (!HEX64.test(id) || !b || !isAccount(b.checker) || typeof b.yes !== "boolean" || typeof b.salt !== "string" || !HEX64.test(b.salt) || typeof b.evidence_hash !== "string" || !HEX64.test(b.evidence_hash)) {
      return c.json({ error: "bad_request", message: "checker, yes, salt and evidence_hash are required" }, 400);
    }
    const reading = readingOf(b);
    if ("error" in reading) return c.json({ error: "bad_request", message: reading.error }, 400);
    const photo = b.data === undefined ? null : decodeData(b.data);
    if (b.data !== undefined && (!photo || createHash("sha256").update(photo).digest("hex") !== b.evidence_hash)) return c.json({ error: "bad_request", message: "The photo does not match evidence_hash." }, 400);
    try {
      const fn = xdr.HostFunction.hostFunctionTypeInvokeContract(
        new xdr.InvokeContractArgs({ contractAddress: Address.fromString(s.contractId).toScAddress(), functionName: "reveal_answer", args: chain.revealAnswerArgs(unhex(id), b.checker, b.yes, unhex(b.salt), unhex(b.evidence_hash), reading) }),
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

  const validCredential = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{16,1400}$/.test(v);
  const validPoint = (v: unknown): v is string => typeof v === "string" && /^04[0-9a-f]{128}$/i.test(v);
  const keyIdHex = (credentialId: string): string => credentialKeyId(credentialId).toString("hex");

  /**
   * Create a passkey account. The browser just made the passkey, so it holds the private key. The account is version 2: this
   * passkey is its first, and `recovery_key` (the public half of the recovery code the browser made, 64 hex characters) is its
   * recovery key if one is given. The wait before a recovery finishes is this server's (RECOVERY_DELAY_S).
   */
  app.post("/v1/passkeys/register", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { credential_id?: unknown; public_key?: unknown; recovery_key?: unknown } | null;
    if (!b || !validCredential(b.credential_id) || !validPoint(b.public_key)) return c.json({ error: "bad_request", message: "credential_id (base64url) and public_key (130 hex characters) are required" }, 400);
    if (b.recovery_key !== undefined && b.recovery_key !== null && !(typeof b.recovery_key === "string" && /^[0-9a-f]{64}$/i.test(b.recovery_key))) {
      return c.json({ error: "bad_request", message: "recovery_key must be 64 hex characters (an ed25519 public key)" }, 400);
    }
    const account = passkeyAccountAddress(sponsor.public, b.credential_id, s.network.passphrase);
    const point = b.public_key.toLowerCase();
    const existing = await readAccount(chain, account);
    if (existing) {
      if (!existing.passkeys.some((k) => Buffer.from(k.key).toString("hex") === point)) return c.json({ error: "conflict", message: "This passkey id already belongs to another key." }, 409);
      return c.json({ account, created: false, version: existing.version, explorer_url: `${EXPLORER_CONTRACT}${account}` });
    }
    const credentialId = b.credential_id;
    const recoveryKey = typeof b.recovery_key === "string" ? unhex(b.recovery_key) : null;
    const id = await oneAtATime(() =>
      deployWasm(chain.server, sponsor, "passkey_account_v2", [signerScVal(credentialKeyId(credentialId), unhex(point)), optionalRecoveryScVal(recoveryKey, recoveryDelay)], passkeySalt(credentialId)),
    );
    if (id !== account) throw new Error(`passkey account deployed at ${id}, expected ${account}`);
    return c.json({ account, created: true, version: 2, recovery: { enabled: recoveryKey !== null, delay_seconds: recoveryDelay }, explorer_url: `${EXPLORER_CONTRACT}${account}` }, 201);
  });

  const challenges = new Map<string, number>();
  app.post("/v1/passkeys/challenge", (c) => {
    const now = Date.now();
    for (const [k, until] of challenges) if (until < now) challenges.delete(k);
    const challenge = toBase64Url(randomBytes(32));
    challenges.set(challenge, now + 5 * 60_000);
    return c.json({ challenge, expires_in_seconds: 300 });
  });

  /**
   * Sign in: which account does this passkey control? Proven by a signature, never taken on trust. The account is the one the
   * passkey's user handle names (a passkey added to an account later) or the one its credential id fixes (the first passkey).
   */
  app.post("/v1/passkeys/login", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { credential_id?: unknown; challenge?: unknown; authenticator_data?: unknown; client_data_json?: unknown; signature?: unknown; user_handle?: unknown } | null;
    if (!b || !validCredential(b.credential_id) || typeof b.challenge !== "string" || typeof b.authenticator_data !== "string" || typeof b.client_data_json !== "string" || typeof b.signature !== "string") {
      return c.json({ error: "bad_request", message: "credential_id, challenge, authenticator_data, client_data_json and signature are required" }, 400);
    }
    const until = challenges.get(b.challenge);
    challenges.delete(b.challenge); // one use only
    if (!until || until < Date.now()) return c.json({ error: "challenge_expired", message: "The sign-in request expired. Try again." }, 401);
    const keyId = keyIdHex(b.credential_id);
    const derived = passkeyAccountAddress(sponsor.public, b.credential_id, s.network.passphrase);
    let found = false;
    let why = "This passkey is no longer on that account: it was removed, or replaced in a recovery.";
    for (const account of loginCandidates({ derived, userHandleB64: b.user_handle })) {
      const view = await readAccount(chain, account);
      if (!view) continue;
      found = true;
      for (const key of keysFor(view, keyId)) {
        const v = verifyLoginAssertion(key, { authenticatorData: b.authenticator_data, clientDataJson: b.client_data_json, signature: b.signature }, b.challenge);
        if (v.ok) return c.json({ account, version: view.version, explorer_url: `${EXPLORER_CONTRACT}${account}` });
        why = v.reason;
      }
    }
    if (!found) return c.json({ error: "no_account", message: "This passkey has no Landed account yet. Create one first." }, 404);
    return c.json({ error: "bad_signature", message: why }, 401);
  });

  // --- Changing an account, and recovering it (contracts/passkey-account-v2, docs/RECOVERY.md) -----------------
  //
  // A change is a call on the ACCOUNT itself, signed by one of its passkeys (or, to start a recovery, by the recovery code) and
  // paid for by the sponsor: prepare here, sign in the browser, send with POST /v1/sponsored/submit like any other action.

  const accountFail = (c: Context, e: unknown) => {
    const ce = e instanceof ChainError ? e : new ChainError("call", errorText(e));
    return c.json({ error: "chain_error", message: accountErrorText(ce.contractCode, errorText(e)), code: ce.contractCode ?? null }, 409);
  };
  const when = (readyAt: number): string => `${new Date(readyAt * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const security = (kind: string, title: string, body: string, account: string, ttlS: number): Message => ({ kind, group: "work", title, body, url: "/#/ask", tag: `account:${account}`, urgency: "high", ttlS });

  app.get("/v1/accounts/:account", async (c) => {
    const account = c.req.param("account");
    if (!StrKey.isValidContract(account)) return c.json({ error: "bad_request", message: "A passkey account is a contract address (C…)." }, 400);
    const view = await readAccount(chain, account);
    if (!view) return c.json({ error: "not_found", message: "There is no passkey account at that address." }, 404);
    return c.json({
      account,
      version: view.version,
      passkeys: view.passkeys.map((k) => ({ id: k.id })),
      max_passkeys: MAX_PASSKEYS,
      recovery: view.recovery ? { enabled: true, delay_seconds: view.recovery.delaySeconds } : { enabled: false, delay_seconds: null },
      pending: view.pending ? { signer: view.pending.signer, ready_at: view.pending.readyAt } : null,
      // Guardians and ID-check recovery exist only on an account made after they were added (`extended`).
      extended: view.extended,
      guardians: view.guardians ? { addresses: view.guardians.addresses, threshold: view.guardians.threshold, delay_seconds: view.guardians.delaySeconds } : null,
      approvals: view.approvals.map((a) => ({ guardian: a.guardian, signer: a.signer, at: a.at })),
      desk: view.desk ? { enabled: true, delay_seconds: view.desk.delaySeconds, ours: view.desk.key === deskHex } : { enabled: false, delay_seconds: null, ours: false },
      desk_offered: deskOffered,
      server_time: Math.floor(Date.now() / 1000),
    });
  });

  app.post("/v1/accounts/:account/prepare", async (c) => {
    const account = c.req.param("account");
    if (!StrKey.isValidContract(account)) return c.json({ error: "bad_request", message: "A passkey account is a contract address (C…)." }, 400);
    const change = parseChange(await c.req.json().catch(() => null));
    if (typeof change === "string") return c.json({ error: "bad_request", message: change }, 400);
    const view = await readAccount(chain, account);
    if (!view) return c.json({ error: "not_found", message: "There is no passkey account at that address." }, 404);
    const refusal = refuseChange(view, change, keyIdHex, { account, deskOffered });
    if (refusal) return c.json({ error: "refused", message: refusal }, 409);
    if (change.action === "set_guardians") {
      // A guardian must be a Landed account that can answer: a mistyped address would leave guardians nobody can use.
      for (const g of change.guardians) {
        if (!(await readAccount(chain, g))) return c.json({ error: "refused", message: `${g.slice(0, 6)}…${g.slice(-4)} is not a Landed account. Ask your guardian to copy their address from Your account.` }, 409);
      }
    }
    const call = accountCall(change, recoveryDelay, Buffer.from(deskHex, "hex"));
    const p = await prepareSponsored(account, call.fn, call.args, account);
    if (p.kind === "refused") return c.json({ error: "chain_error", message: accountErrorText(new ChainError(call.fn, p.simError).contractCode, errorText(p.simError)) }, 409);
    if (p.kind === "no_auth") return c.json({ error: "no_auth_needed", message: "That account does not need to sign this change." }, 409);
    return c.json({ xdr: p.xdr, valid_until: p.validUntil, signers: p.signers, sponsor: sponsor.public, network_passphrase: s.network.passphrase, action: change.action });
  });

  // A guardian approves a recovery. The GUARDIAN signs (its own account's passkey), not the account being recovered: prepare here, sign in the
  // guardian's browser, send with POST /v1/sponsored/submit. The sponsor pays, so a guardian needs no XLM.
  const approveLimit = slidingLimiter(20, 3_600_000);
  app.post("/v1/accounts/:account/approve", async (c) => {
    const account = c.req.param("account");
    if (!StrKey.isValidContract(account)) return c.json({ error: "bad_request", message: "A passkey account is a contract address (C…)." }, 400);
    const b = (await c.req.json().catch(() => null)) as { guardian?: unknown; credential_id?: unknown; public_key?: unknown } | null;
    if (!b || typeof b.guardian !== "string" || !StrKey.isValidContract(b.guardian)) return c.json({ error: "bad_request", message: "guardian must be your account's address (C…)." }, 400);
    if (typeof b.credential_id !== "string" || !/^[A-Za-z0-9_-]{16,1400}$/.test(b.credential_id) || typeof b.public_key !== "string" || !/^04[0-9a-f]{128}$/i.test(b.public_key)) {
      return c.json({ error: "bad_request", message: "credential_id (base64url) and public_key (130 hex characters) are required." }, 400);
    }
    if (!approveLimit(addressOf(c))) return c.json({ error: "rate_limited", message: "Too many requests. Try again later." }, 429);
    const view = await readAccount(chain, account);
    if (!view) return c.json({ error: "not_found", message: "There is no passkey account at that address." }, 404);
    const publicKey = b.public_key.toLowerCase();
    const refusal = refuseApproval(view, b.guardian, keyIdHex(b.credential_id), publicKey);
    if (refusal) return c.json({ error: "refused", message: refusal }, 409);
    const p = await prepareSponsored(account, "approve_recovery", [addr(b.guardian), signerScVal(credentialKeyId(b.credential_id), unhex(publicKey))], b.guardian);
    if (p.kind === "refused") return c.json({ error: "chain_error", message: accountErrorText(new ChainError("approve_recovery", p.simError).contractCode, errorText(p.simError)) }, 409);
    if (p.kind === "no_auth") return c.json({ error: "no_auth_needed", message: "That account does not need to sign this." }, 409);
    return c.json({ xdr: p.xdr, valid_until: p.validUntil, signers: p.signers, sponsor: sponsor.public, network_passphrase: s.network.passphrase, action: "approve_recovery" });
  });

  // --- Recovery by ID check -------------------------------------------------------------------------------------------------------------
  //
  // Only on a server started with ID_DESK_RECOVERY=on and a real ID provider (deskRecovery.ts says why), and only for an account whose owner
  // opted in with a passkey. Step one checks the person (an ID number and a selfie, as for becoming a checker) and finds their account; step
  // two takes the new passkey and has the ID desk start the recovery, which then waits and can be cancelled like any other.
  const deskRecoveryLimit = slidingLimiter(10, 3_600_000);
  const deskTokenKey = `${s.internalToken}|${deskHex}`;
  const usedDeskTokens = new Set<string>();
  const deskRecoveryDeps = idProvider
    ? { provider: idProvider, deskSalt: s.deskSalt, chain, read: (a: string) => readAccount(chain, a), deskHex, tokenKey: deskTokenKey, log: (line: string) => console.log(line) }
    : null;

  app.post("/v1/recover/desk/verify", async (c) => {
    if (!deskOffered || !deskRecoveryDeps) return c.json({ error: "not_offered", message: "This server does not offer recovery by ID check." }, 404);
    const raw = await readBodyCapped(c.req.raw, 1_000_000);
    if (!raw.ok) return c.json({ error: "bad_request", message: raw.reason === "too_large" ? "That request is too large. Take the selfie again." : "The request could not be read." }, raw.reason === "too_large" ? 413 : 400);
    const body = (() => {
      try {
        return JSON.parse(raw.text || "null");
      } catch {
        return null;
      }
    })();
    // The provider can cost money on every call, and a selfie is not a thing to guess at: ten tries an hour from one address.
    if (!deskRecoveryLimit(addressOf(c))) return c.json({ error: "rate_limited", message: "Too many ID checks. Wait a while and try again." }, 429);
    try {
      const r = await verifyForRecovery(deskRecoveryDeps, body);
      return c.json(safe(r.body), r.status as 200 | 400 | 403 | 404 | 409 | 422 | 429 | 502 | 503);
    } catch (e) {
      return chainFail(c, e);
    }
  });

  app.post("/v1/recover/desk/start", async (c) => {
    if (!deskOffered || !deskRecoveryDeps) return c.json({ error: "not_offered", message: "This server does not offer recovery by ID check." }, 404);
    const body = await c.req.json().catch(() => null);
    try {
      const ok = await checkStart(deskRecoveryDeps, usedDeskTokens, body, keyIdHex);
      if ("status" in ok) return c.json(safe(ok.body), ok.status as 400 | 403 | 409);
      const p = await prepareSponsored(ok.account, "start_desk_recovery", [signerScVal(credentialKeyId(ok.credentialId), unhex(ok.publicKey))], ok.account);
      if (p.kind === "refused") return c.json({ error: "chain_error", message: accountErrorText(new ChainError("start_desk_recovery", p.simError).contractCode, errorText(p.simError)) }, 409);
      if (p.kind === "no_auth") return c.json({ error: "no_auth_needed", message: "That account does not need to sign this." }, 409);
      // The ID desk's key signs for the account: this is the whole of what that key can do (the contract accepts it for this one call).
      const desk = Keypair.fromSecret(s.desk.secret);
      const signatures = p.signers.map((sg) => ({ index: sg.index, signature_scval: deskSignatureScVal(desk.sign(Buffer.from(sg.payload, "hex"))).toXDR("base64") }));
      const out = await submitSponsored({ xdr: p.xdr, valid_until: p.validUntil, signatures });
      if (!out.ok) return c.json(out.message ? { error: out.error, message: out.message } : { error: out.error }, out.status);
      usedDeskTokens.add(ok.nonce);
      if (usedDeskTokens.size > 2000) for (const n of [...usedDeskTokens].slice(0, 500)) usedDeskTokens.delete(n);
      const view = await readAccount(chain, ok.account);
      return c.json({ hash: out.hash, explorer_url: `${EXPLORER_TX}${out.hash}`, account: ok.account, ready_at: view?.pending?.readyAt ?? null });
    } catch (e) {
      return chainFail(c, e);
    }
  });

  // --- Sending tokens to another wallet address ----------------------------------------------------------
  //
  // A person signs a plain token transfer from their own account. A passkey account (C…) signs with its passkey and the sponsor pays the
  // fee, as for every other action: prepare here, sign in the browser, send with POST /v1/sponsored/submit. A demo key (G…) gets an
  // unsigned transaction to sign and send with POST /v1/transactions. The API never holds anything: it cannot move a token the person
  // did not sign for. See services/api/src/transfers.ts.

  const transferLimit = slidingLimiter(30, 3_600_000);
  app.post("/v1/transfers", async (c) => {
    const t = parseTransfer(await c.req.json().catch(() => null));
    if (typeof t === "string") return c.json({ error: "bad_request", message: t }, 400);
    const refused = refuseDestination(t.to, { contractId: s.contractId, tokenId: s.tokenId, issuer: s.issuer.public, tokenCode: s.tokenCode });
    if (refused) return c.json({ error: "refused", message: refused }, 409);
    if (!transferLimit(t.from)) return c.json({ error: "rate_limited", message: "Too many transfers from this account in the last hour. Try again later." }, 429);
    try {
      const have = await balanceOf(t.from);
      if (have < t.amount) return c.json({ error: "insufficient", message: `This account holds ${(Number(have) / Number(ONE)).toFixed(2)} ${s.tokenCode}, less than that.` }, 409);
      // A classic account can hold the token only after it has added it; a contract account (C…) can always receive it.
      if (StrKey.isValidEd25519PublicKey(t.to) && !(await hasTrustline(t.to))) {
        return c.json({ error: "no_trustline", message: `That address cannot receive ${s.tokenCode} yet: it has not added the token. Ask its owner to add ${s.tokenCode} first, or send to a Landed account (C…).` }, 409);
      }
      if (StrKey.isValidEd25519PublicKey(t.from)) {
        const xdrB64 = await chain.buildUnsignedFor(s.tokenId, t.from, "transfer", addr(t.from), addr(t.to), i128(t.amount));
        return c.json({ kind: "classic", xdr: xdrB64, network_passphrase: s.network.passphrase });
      }
      const p = await prepareSponsored(s.tokenId, "transfer", [addr(t.from), addr(t.to), i128(t.amount)], t.from);
      if (p.kind === "refused") return c.json({ error: "chain_error", message: `The transfer was refused: ${errorText(p.simError)}` }, 409);
      if (p.kind === "no_auth") return c.json({ error: "no_auth_needed", message: "That account does not need to sign this transfer." }, 409);
      return c.json({ kind: "sponsored", xdr: p.xdr, valid_until: p.validUntil, signers: p.signers, sponsor: sponsor.public, network_passphrase: s.network.passphrase, action: "transfer" });
    } catch (e) {
      return chainFail(c, e);
    }
  });

  // --- The Ask assistant ---------------------------------------------------------------------------------
  //
  // Advice on a question before it is asked: warnings, a clearer wording, a fee. It decides nothing and never sees the checkers. The built-in
  // rules always answer. An AI answers too only when the owner started the API with ASK_ASSISTANT=claude or qwen (services/api/src/assist.ts).

  const assistLimit = { perAddress: slidingLimiter(15, 3_600_000), everyone: slidingLimiter(120, 3_600_000) };
  app.post("/v1/ask/assist", async (c) => {
    const input = parseAssistInput(await c.req.json().catch(() => null));
    if (typeof input === "string") return c.json({ error: "bad_request", message: input }, 400);
    // Claude costs money on every call and this route is open to anyone: cap one address, and everyone together. The rules cost nothing.
    if (assistant.model && !(assistLimit.perAddress(addressOf(c)) && assistLimit.everyone("all"))) return c.json({ error: "rate_limited", message: "Too many requests to the assistant just now. Try again later." }, 429);
    const r = await rules().catch(() => null);
    const fees = { min: r ? Math.max(1, Math.ceil(Number(r.minFee) / Number(ONE))) : 1, max: r ? Math.max(1, Math.floor(Number(r.maxFee) / Number(ONE))) : 100 };
    return c.json(await assistant.assist(input, fees));
  });

  /** The sponsor completes a recovery whose time has come. Anyone may ask: it only finishes what the recovery code started and no passkey cancelled. */
  async function finishRecovery(account: string): Promise<{ hash: string }> {
    const fn = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(account).toScAddress(), functionName: "finish_recovery", args: [] }));
    const r = await sponsorSend(fn, []);
    db.prepare("UPDATE recoveries SET finished_at = ? WHERE account = ? AND finished_at IS NULL").run(Math.floor(Date.now() / 1000), account);
    notifier.tell(account, security("recovery-finished", "Your account was recovered", "A new passkey now controls this account, and the old ones were removed. The recovery code was used up: make a new one in Your account.", account, 7 * 86_400), { dedupe: `recovery-finished|${r.hash}`, at: Date.now(), push: true, always: true });
    return { hash: r.hash };
  }

  app.post("/v1/accounts/:account/finish-recovery", async (c) => {
    const account = c.req.param("account");
    if (!StrKey.isValidContract(account)) return c.json({ error: "bad_request", message: "A passkey account is a contract address (C…)." }, 400);
    const view = await readAccount(chain, account);
    if (!view || view.version !== 2) return c.json({ error: "not_found", message: "There is no recoverable account at that address." }, 404);
    if (!view.pending) return c.json({ error: "no_recovery", message: "No recovery is waiting on this account." }, 409);
    if (view.pending.readyAt > Math.floor(Date.now() / 1000)) return c.json({ error: "not_ready", message: `The recovery can finish at ${when(view.pending.readyAt)}.`, ready_at: view.pending.readyAt }, 409);
    try {
      const r = await finishRecovery(account);
      return c.json({ hash: r.hash, explorer_url: `${EXPLORER_TX}${r.hash}`, fee_paid_by: sponsor.public });
    } catch (e) {
      return accountFail(c, e);
    }
  });

  /** What was just sent to a passkey account, noticed: a started recovery is kept (so it finishes by itself) and the owner is told. */
  function afterSponsored(fn: xdr.HostFunction): void {
    try {
      if (fn.type !== "hostFunctionTypeInvokeContract") return;
      const target = Address.fromScAddress(fn.invokeContract.contractAddress).toString();
      if (target !== s.contractId) void onAccountCall(target, fn.invokeContract.functionName.toString());
    } catch {
      /* not a contract call */
    }
  }

  async function onAccountCall(account: string, name: string): Promise<void> {
    if (!["start_recovery", "approve_recovery", "start_desk_recovery", "cancel_recovery", "set_recovery", "set_guardians", "set_desk"].includes(name)) return;
    try {
      const view = await readAccount(chain, account);
      const nowS = Math.floor(Date.now() / 1000);
      const starts = name === "start_recovery" || name === "approve_recovery" || name === "start_desk_recovery";
      if (starts && view?.pending) {
        db.prepare(
          "INSERT INTO recoveries (account, signer, ready_at, started_at, finished_at, cancelled_at) VALUES (?,?,?,?,NULL,NULL) ON CONFLICT(account) DO UPDATE SET signer = excluded.signer, ready_at = excluded.ready_at, started_at = excluded.started_at, finished_at = NULL, cancelled_at = NULL",
        ).run(account, view.pending.signer, view.pending.readyAt, nowS);
        const who = name === "start_recovery" ? "Someone used your recovery code." : name === "approve_recovery" ? "Your guardians approved a recovery." : "Someone passed the ID check for your account.";
        notifier.tell(
          account,
          security("recovery-started", "A recovery was started on your account", `${who} It takes effect at ${when(view.pending.readyAt)}. If that was not you, open Your account now and cancel it.`, account, Math.max(60, view.pending.readyAt - nowS)),
          { dedupe: `recovery-started|${account}|${view.pending.readyAt}`, at: Date.now(), push: true, always: true },
        );
      } else if (name === "approve_recovery" && view && view.approvals.length > 0) {
        // One guardian has approved: not enough to start anything, but the owner should know.
        const need = view.guardians?.threshold ?? 0;
        notifier.tell(account, security("recovery-approval", "A guardian approved a recovery of your account", `${view.approvals.length} of the ${need} guardians needed have approved a new passkey for your account. If that was not you, open Your account and cancel it.`, account, 7 * 86_400), {
          dedupe: `recovery-approval|${account}|${view.approvals.length}|${view.approvals[view.approvals.length - 1]?.at ?? 0}`,
          at: Date.now(),
          push: true,
          always: true,
        });
      } else if (!starts && name !== "set_guardians" && name !== "set_desk" && !view?.pending) {
        const open = db.prepare("SELECT 1 FROM recoveries WHERE account = ? AND finished_at IS NULL AND cancelled_at IS NULL").get(account);
        if (!open) return;
        db.prepare("UPDATE recoveries SET cancelled_at = ? WHERE account = ? AND finished_at IS NULL AND cancelled_at IS NULL").run(nowS, account);
        notifier.tell(account, security("recovery-cancelled", "The recovery on your account was cancelled", "No passkey was changed.", account, 86_400), { dedupe: `recovery-cancelled|${account}|${nowS}`, at: Date.now(), push: true, always: true });
      }
    } catch (e) {
      console.log(`[recovery] could not note ${name} on ${account}: ${errorText(e)}`);
    }
  }

  let recoveryBusy = false;
  /** Finishes the recoveries whose time has come, so a person who started one need not keep the page open. Safe to call often. */
  async function recoveryTick(): Promise<void> {
    if (recoveryBusy) return;
    recoveryBusy = true;
    try {
      const nowS = Math.floor(Date.now() / 1000);
      const due = db.prepare("SELECT account FROM recoveries WHERE finished_at IS NULL AND cancelled_at IS NULL AND ready_at <= ?").all(nowS) as { account: string }[];
      for (const { account } of due) {
        const view = await readAccount(chain, account);
        if (!view?.pending) {
          // Cancelled, or finished by someone else: nothing is waiting any more.
          db.prepare("UPDATE recoveries SET cancelled_at = ? WHERE account = ? AND finished_at IS NULL AND cancelled_at IS NULL").run(nowS, account);
          continue;
        }
        if (view.pending.readyAt > nowS) {
          db.prepare("UPDATE recoveries SET ready_at = ?, signer = ? WHERE account = ?").run(view.pending.readyAt, view.pending.signer, account);
          continue;
        }
        try {
          await finishRecovery(account);
        } catch (e) {
          // The ledger's clock can be a few seconds behind this one: "not ready yet" is tried again on the next tick.
          const code = e instanceof ChainError ? e.contractCode : null;
          if (code !== 12) console.log(`[recovery] could not finish the recovery of ${account}: ${errorText(e)}`);
        }
      }
    } finally {
      recoveryBusy = false;
    }
  }

  // --- Demo-only endpoints ------------------------------------------------------

  const demoOnly = async (c: Context, next: () => Promise<void>) => {
    if (!deps.demoMode) return c.json({ error: "demo_disabled", message: "Test endpoints are disabled unless DEMO_MODE=true." }, 404);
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
      return c.json({ error: "bad_request", message: "checker must be an automated checker and behave one of honest, lie, absent, hide" }, 400);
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
    const b = (await c.req.json().catch(() => null)) as { checker?: string; private?: boolean } | null;
    if (!b || !isAccount(b.checker)) return c.json({ error: "bad_request", message: "checker is required" }, 400);
    // A private practice: nobody is picked, so the other simulated checkers must stay away until a reset
    // (they would otherwise come back and take the seats before a person could).
    const isPrivate = b.private === true;
    const me = await chain.getChecker(b.checker);
    if (!me) return c.json({ error: "not_a_checker", message: "Register as a checker first." }, 409);
    const r = await rules();
    const fee = r.minFee * 2n <= r.maxFee ? r.minFee * 2n : r.minFee;
    const stake = fee * BigInt(r.stakeMultiple);
    if (!me.available || me.suspended || me.deposit - me.reserved < stake) {
      return c.json({ error: "not_ready", message: `To be picked you must be on duty with at least ${stake / ONE} ${s.tokenCode} of free deposit.` }, 409);
    }
    if (isPrivate && !me.hasChain) return c.json({ error: "not_ready", message: "A private draw needs a private-draw key, and this account has none." }, 409);
    const inZone = simulated.filter((x) => x.zone === me.zone);
    if (inZone.length === 0) return c.json({ error: "no_partner", message: "This zone has no automated checker to pair you with. Ask a friend to register here and ask a question from another account." }, 409);
    // Keep one simulated checker on duty; the others come back by themselves once the check has started.
    await Promise.all(inZone.map((x, i) => fetchJson(`${x.url}/control/duty`, internal({ method: "POST", body: JSON.stringify({ on: i === 0, until_next_check: i !== 0 && !isPrivate }) }), 60_000).catch(() => null)));
    membersCache = null;
    const place = DEMO_PLACES.find((p) => p.zone === me.zone) ?? DEMO_PLACES[0]!;
    const record: QuestionRecord = { v: 1, zone: me.zone, place: place.place, place_id: place.id, question: place.question };
    const id = randomBytes(32);
    const seal = randomBytes(32);
    const qHash = questionHash(record);
    db.prepare("INSERT INTO checks (check_id, requester, zone, question_json, question_hash, fee, seal, scenario, created_at, private) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id.toString("hex"), s.requester.public, me.zone, JSON.stringify(record), qHash.toString("hex"), fee.toString(), seal.toString("hex"), "honest", Math.floor(Date.now() / 1000), isPrivate ? 1 : 0);
    try {
      if ((await balanceOf(s.requester.public)) < fee) await submitClassic(chain.server, s.issuer.secret, [Operation.payment({ destination: s.requester.public, asset, amount: "1000" })], "demo faucet");
      await chain.createCheck(s.requester.secret, id, me.zone, qHash, seal, fee, { private: isPrivate });
    } catch (e) {
      return chainFail(c, e);
    }
    indexTick().catch(() => undefined);
    // `hint` is the made-up truth the simulated partner will answer. Demo only: a real check has no such hint.
    return c.json({ check_id: id.toString("hex"), partner: inZone[0]!.name, place: place.place, question: place.question, hint: place.truth ? "yes" : "no", private: isPrivate });
  });

  app.post("/demo/reset", demoOnly, async (c) => {
    db.exec("DELETE FROM plans");
    const results = await Promise.all(simulated.map((x) => fetchJson(`${x.url}/control/duty`, internal({ method: "POST", body: JSON.stringify({ on: true }) }), 60_000).then((r) => r.ok, () => false)));
    membersCache = null;
    return c.json({ ok: results.every(Boolean), message: "Every automated checker is on duty and honest again." });
  });

  // --- Internal (simulated checkers, keeper, examiner) -----------------------------

  const internalOnly = async (c: Context, next: () => Promise<void>) => {
    if (c.req.header("authorization") !== `Bearer ${s.internalToken}`) return c.json({ error: "forbidden" }, 403);
    await next();
  };

  /** The checks where this simulated checker still has something to do. */
  app.get("/internal/jobs", internalOnly, async (c) => {
    const checker = c.req.query("checker") ?? "";
    // A program that polls every few seconds only needs its newest checks, not its whole history.
    const jobs = (await jobsFor(checker, 6, true)).filter((j) => j.todo !== null || ((j.my as { state: string; evidence_stored: boolean }).state === "Revealed" && !(j.my as { evidence_stored: boolean }).evidence_stored));
    // A private check has nobody picked: a checker has to look at it to learn whether it holds a ticket.
    const open = (await claimableFor(checker).catch(() => [])).map((j) => ({ check_id: j.check_id as string, todo: "claim" }));
    const seen = new Set(jobs.map((j) => j.check_id));
    return c.json({ jobs: [...jobs.map((j) => ({ check_id: j.check_id, todo: j.todo })), ...open.filter((j) => !seen.has(j.check_id))] });
  });

  /**
   * DEMO: lift a SIMULATED checker's suspension. The demo's hidden tests suspend simulated
   * checkers after a few failures, and a demo that runs for days would run out of them. The
   * contract's owner signs it (this demo holds that throwaway key); a real owner would look
   * at what happened first. Never available for a person's account.
   */
  app.post("/internal/reinstate", internalOnly, async (c) => {
    const b = (await c.req.json().catch(() => null)) as { checker?: string } | null;
    if (!deps.demoMode || !b || typeof b.checker !== "string" || !simulatedBy.has(b.checker)) return c.json({ error: "forbidden", message: "Only an automated checker, and only when test endpoints are on." }, 403);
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
    let sealedOrder = ck ? ck.slots.filter((x) => x.sealedRound).findIndex((x) => x.checker === checker) : -1;
    // In a private draw nobody is picked yet when a checker asks what to do, so it has no place in the
    // order. Give each one the next place the first time it asks (the server answers one at a time, so two
    // checkers asking together get different places). A scenario then means the same in either kind of draw:
    // "the first to take a seat lies" is the first to ask.
    if (ck?.privateDraw && sealedOrder < 0 && ck.status === "Sealing") {
      const had = db.prepare("SELECT n FROM claim_order WHERE check_id = ? AND checker = ?").get(id, checker) as { n: number } | undefined;
      if (had) sealedOrder = had.n;
      else {
        const n = (db.prepare("SELECT COUNT(*) AS n FROM claim_order WHERE check_id = ?").get(id) as { n: number }).n;
        db.prepare("INSERT INTO claim_order (check_id, checker, n) VALUES (?,?,?)").run(id, checker, n);
        sealedOrder = n;
      }
    }
    return c.json({ behave: planFor(scenario, explicit, sealedOrder) });
  });

  // --- Web app (built files) -----------------------------------------------------

  const dist = deps.webDist;
  if (dist && existsSync(join(dist, "index.html"))) {
    const mime: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json" };
    app.get("*", (c) => {
      const url = new URL(c.req.url).pathname;
      if (url.startsWith("/v1/") || url.startsWith("/demo/") || url.startsWith("/internal/")) return c.json({ error: "not_found" }, 404);
      const safePath = url.replace(/\.\.+/g, "").replace(/^\/+/, "");
      const file = safePath && existsSync(join(dist, safePath)) && statSync(join(dist, safePath)).isFile() ? join(dist, safePath) : join(dist, "index.html");
      const ext = file.slice(file.lastIndexOf("."));
      return new Response(readFileSync(file), { headers: { "content-type": mime[ext] ?? "application/octet-stream", "cache-control": file.endsWith("index.html") ? "no-store" : file.endsWith("/sw.js") ? "no-cache" : "public, max-age=300" } });
    });
  }

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: "upstream", message: err.message }, err.status as 409 | 502);
    return c.json({ error: "internal", message: err instanceof Error ? err.message : String(err) }, 500);
  });

  return { app, indexTick, recoveryTick, db, snapshot };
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
