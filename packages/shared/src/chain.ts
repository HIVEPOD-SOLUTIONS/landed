// Thin client for the Landed check contract on Stellar testnet.
// Reads go through simulation. Writes are built, simulated, signed and sent.
// Nothing in here holds a secret except the signer you pass to `invoke`.

import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  hash,
  rpc,
  scValToNative,
  xdr,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import { addr, bool, bytes, i128, i32, option, structScVal, u32, u64, unhex, hex } from "./encoding.js";
import { NO_READING } from "./encoding.js";
import type { Reading } from "./encoding.js";
import { SubmitError, errorText, getAccountSteady, prepareWithHeadroom, submitAndConfirm } from "./submit.js";
import type { Answer, AppealState, AppealView, CheckView, CheckerView, GeoView, Rules, SlotState, SlotView, Status, Tier, Totals } from "./types.js";

export interface TxResult {
  hash: string;
  ledger?: number;
}

export function rulesScVal(r: Rules): xdr.ScVal {
  return structScVal({
    min_fee: i128(r.minFee),
    max_fee: i128(r.maxFee),
    stake_multiple: u32(r.stakeMultiple),
    wrong_bps: u32(r.wrongBps),
    no_show_bps: u32(r.noShowBps),
    test_fail_bps: u32(r.testFailBps),
    protocol_fee_bps: u32(r.protocolFeeBps),
    seal_window: u64(r.sealWindow),
    reveal_window: u64(r.revealWindow),
    decide_window: u64(r.decideWindow),
    hold_period: u64(r.holdPeriod),
    max_checkers: u32(r.maxCheckers),
    max_failed_tests: u32(r.maxFailedTests),
    appeal_bond_multiple: u32(r.appealBondMultiple),
  });
}

/** What a requester chooses when asking, beyond the question and the fee. */
export interface CreateOptions {
  /** Nobody is picked at creation: checkers with a winning ticket claim the seats. */
  private?: boolean;
  /** Where the photo has to be taken. */
  geo?: GeoView | null;
  /** Who is repaid and may appeal, when it is not the account that signs. */
  beneficiary?: string | null;
}

export function geoScVal(g: GeoView | null | undefined): xdr.ScVal {
  return structScVal({ lat_e6: i32(g?.latE6 ?? 0), lon_e6: i32(g?.lonE6 ?? 0), radius_m: u32(g?.radiusM ?? 0) });
}

export function createOptionsScVal(o: CreateOptions = {}): xdr.ScVal {
  return structScVal({
    private_draw: bool(Boolean(o.private)),
    geo: geoScVal(o.geo),
    beneficiary: option(o.beneficiary ? addr(o.beneficiary) : null),
  });
}

/** The ID desk's statement that an identity belongs to one account until a time. */
export interface IdentityProofInput {
  identity: Uint8Array;
  expiresAt: bigint;
  /** 64-byte ed25519 signature. */
  attestation: Uint8Array;
}

export function identityProofScVal(p: IdentityProofInput): xdr.ScVal {
  return structScVal({ identity: bytes(p.identity), expires_at: u64(p.expiresAt), attestation: bytes(p.attestation) });
}

const big = (v: unknown): bigint => BigInt(v as bigint | number | string);
/** A unit enum arrives as ["Name"]. */
const unit = <T extends string>(v: unknown): T => (Array.isArray(v) ? v[0] : v) as T;
const answerOf = (n: unknown): Answer => (Number(n) === 1 ? "yes" : Number(n) === 2 ? "no" : null);

export function rulesFromNative(n: any): Rules {
  return {
    minFee: big(n.min_fee),
    maxFee: big(n.max_fee),
    stakeMultiple: Number(n.stake_multiple),
    wrongBps: Number(n.wrong_bps),
    noShowBps: Number(n.no_show_bps),
    testFailBps: Number(n.test_fail_bps),
    protocolFeeBps: Number(n.protocol_fee_bps),
    sealWindow: big(n.seal_window),
    revealWindow: big(n.reveal_window),
    decideWindow: big(n.decide_window),
    holdPeriod: big(n.hold_period),
    maxCheckers: Number(n.max_checkers),
    maxFailedTests: Number(n.max_failed_tests),
    appealBondMultiple: Number(n.appeal_bond_multiple ?? 0),
  };
}

function slotFromNative(n: any): SlotView {
  return {
    checker: String(n.checker),
    state: unit<SlotState>(n.state),
    sealedRound: Boolean(n.sealed_round),
    commitment: hex(n.commitment),
    answer: answerOf(n.answer),
    evidence: hex(n.evidence),
    lost: big(n.lost),
    stakeHeld: Boolean(n.stake_held),
    latE6: Number(n.lat_e6 ?? 0),
    lonE6: Number(n.lon_e6 ?? 0),
    accuracyM: Number(n.accuracy_m ?? 0),
  };
}

const isZero = (b: Uint8Array | undefined | null): boolean => !b || b.every((x) => x === 0);

function geoFromNative(g: any): GeoView | null {
  return g && Number(g.radius_m) > 0 ? { latE6: Number(g.lat_e6), lonE6: Number(g.lon_e6), radiusM: Number(g.radius_m) } : null;
}

export function appealFromNative(n: any): AppealView {
  return {
    appealCheck: hex(n.appeal_check),
    appellant: String(n.appellant),
    bond: big(n.bond),
    state: unit<AppealState>(n.state),
    originalAnswer: answerOf(n.original_answer),
    openedAt: big(n.opened_at),
  };
}

export function checkFromNative(n: any): CheckView {
  return {
    id: hex(n.id),
    requester: String(n.requester),
    beneficiary: String(n.beneficiary ?? n.requester),
    zone: Number(n.zone),
    questionHash: hex(n.question_hash),
    seal: hex(n.seal),
    fee: big(n.fee),
    stake: big(n.stake),
    rules: rulesFromNative(n.rules),
    status: unit<Status>(n.status),
    deadline: big(n.deadline),
    slots: (n.slots as unknown[]).map(slotFromNative),
    answer: answerOf(n.answer),
    held: big(n.held),
    createdAt: big(n.created_at),
    decidedAt: big(n.decided_at),
    releaseAfter: big(n.release_after),
    stakesReleased: Boolean(n.stakes_released),
    testRevealed: Boolean(n.test_revealed),
    privateDraw: Boolean(n.private_draw),
    seed: hex(n.seed ?? new Uint8Array(32)),
    pool: Number(n.pool ?? 0),
    round: Number(n.round ?? 0),
    epoch: Number(n.epoch ?? 0),
    geo: geoFromNative(n.geo),
    panel: Number(n.panel ?? 2),
    appealOf: n.appeal_of ? hex(n.appeal_of) : null,
    barred: ((n.barred as unknown[]) ?? []).map(String),
  };
}

export function checkerFromNative(n: any): CheckerView {
  return {
    zone: Number(n.zone),
    deposit: big(n.deposit),
    reserved: big(n.reserved),
    available: Boolean(n.available),
    suspended: Boolean(n.suspended),
    right: Number(n.right),
    wrong: Number(n.wrong),
    noShows: Number(n.no_shows),
    testsPassed: Number(n.tests_passed),
    testsFailed: Number(n.tests_failed),
    strikes: Number(n.strikes ?? 0),
    identity: isZero(n.identity) ? null : hex(n.identity),
    identityExpires: big(n.identity_expires ?? 0),
    hasChain: !isZero(n.chain),
    chainEnd: isZero(n.chain) ? null : hex(n.chain),
  };
}

export function totalsFromNative(n: any): Totals {
  return {
    deposits: big(n.deposits),
    activeFees: big(n.active_fees),
    held: big(n.held),
    protocolFees: big(n.protocol_fees),
    insurance: big(n.insurance),
    claimable: big(n.claimable),
  };
}

/** Is the check still running? */
export const isLive = (s: Status): boolean => s === "Sealing" || s === "Revealing" || s === "Deciding";

export interface ChainEvent {
  /** The event's name in snake_case, for example "created" or "no_show". */
  name: string;
  /** The check this event belongs to, when its topic is a check id. */
  checkId: string | null;
  /** The checker (or owner) this event is about, when its topic is an address. */
  subject: string | null;
  data: Record<string, unknown>;
  ledger: number;
  txHash: string;
  closedAt: string;
}

export class LandedChain {
  readonly server: rpc.Server;

  constructor(
    readonly rpcUrl: string,
    readonly passphrase: string,
    readonly contractId: string,
  ) {
    this.server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
  }

  get networkId(): Buffer {
    return Buffer.from(hash(Buffer.from(this.passphrase)));
  }

  private contract(): Contract {
    return new Contract(this.contractId);
  }

  /** Read-only call through simulation. */
  async view<T = unknown>(method: string, ...args: xdr.ScVal[]): Promise<T> {
    return this.viewOn<T>(this.contractId, method, ...args);
  }

  /** Read-only call on any contract (for example a passkey account's `public_key`). */
  async viewOn<T = unknown>(contractId: string, method: string, ...args: xdr.ScVal[]): Promise<T> {
    // Simulation needs a source account that exists; any funded account works.
    const source = await this.anyAccount();
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.passphrase })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new ChainError(method, sim.error);
    const ret = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.retval;
    return (ret ? scValToNative(ret) : undefined) as T;
  }

  private viewSource: string | null = null;
  setViewSource(publicKey: string): void {
    this.viewSource = publicKey;
    this.viewAccount = null;
  }
  private viewAccount: { at: number; account: Awaited<ReturnType<rpc.Server["getAccount"]>> } | null = null;
  private async anyAccount() {
    if (!this.viewSource) throw new Error("call setViewSource(publicKey) with any funded testnet account");
    // A simulation does not care about the sequence number, so the account is fetched once a minute, not once a read.
    if (!this.viewAccount || Date.now() - this.viewAccount.at > 60_000) {
      try {
        this.viewAccount = { at: Date.now(), account: await getAccountSteady(this.server, this.viewSource) };
      } catch (e) {
        // A copy we already hold is as good as a fresh one for a simulation. Only fail with none at all.
        if (!this.viewAccount) throw e;
      }
    }
    return this.viewAccount.account;
  }

  async getCheck(idHex: string): Promise<CheckView | null> {
    try {
      return checkFromNative(await this.view("get_check", bytes(unhex(idHex))));
    } catch (e) {
      if (e instanceof ChainError && e.contractCode === ContractError.CheckNotFound) return null;
      throw e;
    }
  }

  async getChecker(address: string): Promise<CheckerView | null> {
    try {
      return checkerFromNative(await this.view("get_checker", addr(address)));
    } catch (e) {
      if (e instanceof ChainError && e.contractCode === ContractError.CheckerNotFound) return null;
      throw e;
    }
  }

  async getZone(zone: number): Promise<string[]> {
    return ((await this.view<unknown[]>("get_zone", u32(zone))) ?? []).map(String);
  }

  /** Reliability as the contract computes it: score out of 100, jobs counted and a label. */
  async getReliability(address: string): Promise<{ score: number; jobs: number; label: Tier } | null> {
    try {
      const [score, jobs, label] = await this.view<[number, number, string]>("get_reliability", addr(address));
      return { score: Number(score), jobs: Number(jobs), label: String(label) as Tier };
    } catch (e) {
      if (e instanceof ChainError && e.contractCode === ContractError.CheckerNotFound) return null;
      throw e;
    }
  }

  async getAppeal(checkIdHex: string): Promise<AppealView | null> {
    const n = await this.view<unknown>("get_appeal", bytes(unhex(checkIdHex)));
    return n ? appealFromNative(n) : null;
  }

  /** Who holds an identity on chain, and whether the desk withdrew it. Null if it was never used or withdrawn. */
  async getIdentity(identityHex: string): Promise<{ owner: string | null; revoked: boolean } | null> {
    const n = await this.view<{ owner?: string; revoked?: boolean } | undefined>("get_identity", bytes(unhex(identityHex)));
    return n ? { owner: n.owner ? String(n.owner) : null, revoked: Boolean(n.revoked) } : null;
  }

  /** The ID desk's public key (hex), or null while registration is open. */
  async getAttester(): Promise<string | null> {
    const n = await this.view<Uint8Array | undefined>("get_attester");
    return n ? hex(n) : null;
  }

  async getTotals(): Promise<Totals> {
    return totalsFromNative(await this.view("get_totals"));
  }

  async getRules(): Promise<Rules> {
    return rulesFromNative(await this.view("get_rules"));
  }

  /** A token balance, via the token contract. */
  async tokenBalance(tokenId: string, holder: string): Promise<bigint> {
    return BigInt((await this.viewOn<bigint>(tokenId, "balance", addr(holder))) ?? 0n);
  }

  /** Build an unsigned, simulated transaction (what the API returns to a wallet). */
  async buildUnsigned(sourcePublic: string, method: string, ...args: xdr.ScVal[]): Promise<string> {
    return this.buildUnsignedFor(this.contractId, sourcePublic, method, ...args);
  }

  /** Same, for any contract (for example the token). */
  async buildUnsignedFor(contractId: string, sourcePublic: string, method: string, ...args: xdr.ScVal[]): Promise<string> {
    const account = await getAccountSteady(this.server, sourcePublic);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.passphrase })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(120)
      .build();
    const prepared = await prepareWithHeadroom(this.server, tx);
    return prepared.toXDR();
  }

  /** Sign and send one contract call. Waits for the ledger to confirm it. */
  async invoke(signerSecret: string, method: string, ...args: xdr.ScVal[]): Promise<TxResult> {
    const kp = Keypair.fromSecret(signerSecret);
    let account;
    try {
      account = await getAccountSteady(this.server, kp.publicKey());
    } catch (e) {
      throw new ChainError(method, errorText(e));
    }
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.passphrase })
      .addOperation(this.contract().call(method, ...args))
      .setTimeout(120)
      .build();
    let prepared;
    try {
      prepared = await prepareWithHeadroom(this.server, tx);
    } catch (e) {
      throw new ChainError(method, errorText(e));
    }
    prepared.sign(kp);
    return this.sendAndWait(prepared.toXDR(), method);
  }

  /** Submit an already-signed envelope (from a wallet) and wait for the result. */
  async submitSigned(envelopeXdr: string): Promise<TxResult> {
    const tx = TransactionBuilder.fromXDR(envelopeXdr, this.passphrase);
    return this.sendAndWait(tx.toXDR(), "submit");
  }

  private async sendAndWait(envelopeXdr: string, what: string): Promise<TxResult> {
    const tx = TransactionBuilder.fromXDR(envelopeXdr, this.passphrase);
    try {
      const done = await submitAndConfirm(this.server, tx, what);
      return { hash: done.hash, ledger: done.ledger };
    } catch (e) {
      if (e instanceof SubmitError) throw new ChainError(what, e.message);
      throw e;
    }
  }

  // ----- The arguments of each contract function, in order -----------------------

  createCheckArgs(
    requester: string,
    checkId: Uint8Array,
    zone: number,
    questionHash: Uint8Array,
    seal: Uint8Array,
    fee: bigint,
    opts: CreateOptions = {},
  ): xdr.ScVal[] {
    return [addr(requester), bytes(checkId), u32(zone), bytes(questionHash), bytes(seal), i128(fee), createOptionsScVal(opts)];
  }
  registerCheckerArgs(checker: string, zone: number, proof?: IdentityProofInput | null, chainEnd?: Uint8Array | null): xdr.ScVal[] {
    return [addr(checker), u32(zone), option(proof ? identityProofScVal(proof) : null), option(chainEnd ? bytes(chainEnd) : null)];
  }
  verifyIdentityArgs(checker: string, proof: IdentityProofInput): xdr.ScVal[] {
    return [addr(checker), identityProofScVal(proof)];
  }
  claimSealArgs(checkId: Uint8Array, checker: string, secret: Uint8Array, commitment: Uint8Array): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bytes(secret), bytes(commitment)];
  }
  claimDecideArgs(checkId: Uint8Array, checker: string, secret: Uint8Array, yes: boolean, evidence: Uint8Array, r: Reading): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bytes(secret), bool(yes), bytes(evidence), i32(r.latE6), i32(r.lonE6), u32(r.accuracyM)];
  }
  openAppealArgs(checkId: Uint8Array, requester: string, appealId: Uint8Array): xdr.ScVal[] {
    return [bytes(checkId), addr(requester), bytes(appealId)];
  }
  sealAnswerArgs(checkId: Uint8Array, checker: string, commitment: Uint8Array): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bytes(commitment)];
  }
  revealAnswerArgs(checkId: Uint8Array, checker: string, yes: boolean, salt: Uint8Array, evidence: Uint8Array, r: Reading = NO_READING): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bool(yes), bytes(salt), bytes(evidence), i32(r.latE6), i32(r.lonE6), u32(r.accuracyM)];
  }
  decideArgs(checkId: Uint8Array, checker: string, yes: boolean, evidence: Uint8Array, r: Reading = NO_READING): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bool(yes), bytes(evidence), i32(r.latE6), i32(r.lonE6), u32(r.accuracyM)];
  }

  // ----- Signed calls (for services that hold their own testnet key) ------------

  createCheck(secret: string, checkId: Uint8Array, zone: number, questionHash: Uint8Array, seal: Uint8Array, fee: bigint, opts: CreateOptions = {}) {
    return this.invoke(secret, "create_check", ...this.createCheckArgs(Keypair.fromSecret(secret).publicKey(), checkId, zone, questionHash, seal, fee, opts));
  }
  registerChecker(secret: string, zone: number, proof?: IdentityProofInput | null, chainEnd?: Uint8Array | null) {
    return this.invoke(secret, "register_checker", ...this.registerCheckerArgs(Keypair.fromSecret(secret).publicKey(), zone, proof, chainEnd));
  }
  verifyIdentity(secret: string, proof: IdentityProofInput) {
    return this.invoke(secret, "verify_identity", ...this.verifyIdentityArgs(Keypair.fromSecret(secret).publicKey(), proof));
  }
  setChain(secret: string, chainEnd: Uint8Array) {
    return this.invoke(secret, "set_chain", addr(Keypair.fromSecret(secret).publicKey()), bytes(chainEnd));
  }
  claimSeal(secret: string, checkId: Uint8Array, link: Uint8Array, commitment: Uint8Array) {
    return this.invoke(secret, "claim_seal", ...this.claimSealArgs(checkId, Keypair.fromSecret(secret).publicKey(), link, commitment));
  }
  claimDecide(secret: string, checkId: Uint8Array, link: Uint8Array, yes: boolean, evidence: Uint8Array, r: Reading = NO_READING) {
    return this.invoke(secret, "claim_decide", ...this.claimDecideArgs(checkId, Keypair.fromSecret(secret).publicKey(), link, yes, evidence, r));
  }
  openAppeal(secret: string, checkId: Uint8Array, appealId: Uint8Array) {
    return this.invoke(secret, "open_appeal", ...this.openAppealArgs(checkId, Keypair.fromSecret(secret).publicKey(), appealId));
  }
  /** Owner only. */
  setAttester(ownerSecret: string, desk: Uint8Array) {
    return this.invoke(ownerSecret, "set_attester", bytes(desk));
  }
  deposit(secret: string, amount: bigint) {
    return this.invoke(secret, "deposit", addr(Keypair.fromSecret(secret).publicKey()), i128(amount));
  }
  withdraw(secret: string, amount: bigint) {
    return this.invoke(secret, "withdraw", addr(Keypair.fromSecret(secret).publicKey()), i128(amount));
  }
  setAvailable(secret: string, available: boolean) {
    return this.invoke(secret, "set_available", addr(Keypair.fromSecret(secret).publicKey()), bool(available));
  }
  sealAnswer(secret: string, checkId: Uint8Array, commitment: Uint8Array) {
    return this.invoke(secret, "seal_answer", ...this.sealAnswerArgs(checkId, Keypair.fromSecret(secret).publicKey(), commitment));
  }
  /** Needs no signature from the checker: `payerSecret` only pays the fee. */
  revealAnswer(payerSecret: string, checkId: Uint8Array, checker: string, yes: boolean, salt: Uint8Array, evidence: Uint8Array, r: Reading = NO_READING) {
    return this.invoke(payerSecret, "reveal_answer", ...this.revealAnswerArgs(checkId, checker, yes, salt, evidence, r));
  }
  decide(secret: string, checkId: Uint8Array, yes: boolean, evidence: Uint8Array, r: Reading = NO_READING) {
    return this.invoke(secret, "decide", ...this.decideArgs(checkId, Keypair.fromSecret(secret).publicKey(), yes, evidence, r));
  }
  /** Time-based: anyone can call it after a deadline. */
  advance(payerSecret: string, checkId: Uint8Array) {
    return this.invoke(payerSecret, "advance", bytes(checkId));
  }
  /** Anyone can call it after the hold period. */
  releaseStakes(payerSecret: string, checkId: Uint8Array) {
    return this.invoke(payerSecret, "release_stakes", bytes(checkId));
  }
  /** Examiner only. */
  revealTest(examinerSecret: string, checkId: Uint8Array, yes: boolean, salt: Uint8Array) {
    return this.invoke(examinerSecret, "reveal_test", bytes(checkId), bool(yes), bytes(salt));
  }

  // ----- Events ------------------------------------------------------------

  async latestLedger(): Promise<number> {
    return (await this.server.getLatestLedger()).sequence;
  }

  /** Ledger close time in unix seconds (what the contract sees as "now"). */
  async chainTime(): Promise<number> {
    const l = (await this.server.getLatestLedger()) as { closeTime?: string | number };
    return l.closeTime !== undefined ? Number(l.closeTime) : Math.floor(Date.now() / 1000);
  }

  /** Raw events of ANY contract (for example the token), topics and data decoded to native values. */
  async rawEvents(
    contractId: string,
    startLedger: number,
  ): Promise<{ events: { topics: unknown[]; data: unknown; ledger: number; txHash: string; closedAt: string }[]; latest: number }> {
    const res = await this.server.getEvents({ startLedger, filters: [{ type: "contract", contractIds: [contractId] }], limit: 200 });
    const events = res.events.map((e) => ({
      topics: e.topic.map((t) => scValToNative(t) as unknown),
      data: scValToNative(e.value) as unknown,
      ledger: e.ledger,
      txHash: e.txHash,
      closedAt: e.ledgerClosedAt,
    }));
    const last = events[events.length - 1];
    return { events, latest: res.events.length >= 200 && last ? last.ledger : res.latestLedger };
  }

  /** Events emitted by this contract since `startLedger`. Returns them oldest first. */
  async events(startLedger: number): Promise<{ events: ChainEvent[]; latest: number }> {
    const res = await this.server.getEvents({
      startLedger,
      filters: [{ type: "contract", contractIds: [this.contractId] }],
      limit: 200,
    });
    const out: ChainEvent[] = [];
    for (const e of res.events) {
      const topics = e.topic.map((t) => scValToNative(t));
      const name = String(topics[0]);
      const idTopic = topics[1];
      out.push({
        name,
        checkId: idTopic instanceof Uint8Array ? hex(idTopic) : null,
        subject: typeof idTopic === "string" ? idTopic : null,
        data: (scValToNative(e.value) ?? {}) as Record<string, unknown>,
        ledger: e.ledger,
        txHash: e.txHash,
        closedAt: e.ledgerClosedAt,
      });
    }
    // A full page means there may be more: resume from the last event's ledger
    // (re-reading that ledger is harmless, callers de-duplicate) instead of
    // jumping to the tip and skipping events.
    const full = res.events.length >= 200;
    const last = out[out.length - 1];
    return { events: out, latest: full && last ? last.ledger : res.latestLedger };
  }
}

export class ChainError extends Error {
  constructor(
    readonly what: string,
    message: string,
  ) {
    super(`${what}: ${message}`);
  }

  /** Contract error number if the message carries one ("Error(Contract, #15)"). */
  get contractCode(): number | null {
    const m = /Error\(Contract, #(\d+)\)/.exec(this.message);
    return m ? Number(m[1]) : null;
  }
}

/** Contract error codes, mirrored from contracts/landed/src/types.rs. */
export const ContractError = {
  Paused: 1,
  CheckExists: 2,
  CheckNotFound: 3,
  CheckerNotFound: 4,
  CheckerExists: 5,
  ZoneFull: 6,
  NotEnoughCheckers: 7,
  FeeOutOfRange: 8,
  WrongStatus: 9,
  TooLate: 10,
  TooEarly: 11,
  NotAssigned: 12,
  AlreadyAnswered: 13,
  BadReveal: 14,
  BadTestSeal: 15,
  TestAlreadyRevealed: 16,
  NothingClaimable: 17,
  InvalidAmount: 18,
  InvalidRules: 19,
  Overflow: 20,
  InsufficientProtocolFees: 21,
  InsufficientUnreserved: 22,
  NothingToRelease: 23,
  InvalidZone: 24,
  Suspended: 25,
  BadLocation: 26,
  IdentityRequired: 27,
  IdentityExpired: 28,
  IdentityTaken: 29,
  IdentityRevoked: 30,
  NoAttester: 31,
  AppealOpen: 32,
  NotAppealable: 33,
  AlreadyAppealed: 34,
  NotEligible: 35,
  SlotsTaken: 36,
  BadChainSecret: 37,
  NoDrawChain: 38,
  NotPrivate: 39,
  NoUpgradePending: 42,
  UpgradeNotReady: 43,
  UpgradePending: 44,
  InvalidUpgradeDelay: 45,
  OwnershipCannotBeRenounced: 47,
  NotOwner: 48,
} as const;

/** Plain words for each contract error, for the people who hit them. */
export const CONTRACT_ERROR_TEXT: Record<number, string> = {
  1: "New checks are paused right now.",
  2: "That check already exists.",
  3: "That check does not exist.",
  4: "That account is not registered as a checker.",
  5: "That account is already a checker.",
  6: "That zone has all the checkers on duty it can hold right now. Try again later, or pick another zone.",
  7: "This zone does not have two checkers free for this check right now. Try a smaller fee, another zone, or later.",
  8: "The fee is outside the allowed range.",
  9: "The check is not at that step.",
  10: "The deadline for that step has passed.",
  11: "It is too early for that.",
  12: "That account was not picked for this step of the check.",
  13: "That checker has already answered.",
  14: "The revealed answer does not match the sealed answer.",
  15: "That is not the answer this hidden test was sealed with.",
  16: "This hidden test was already opened.",
  17: "There is nothing to claim.",
  18: "The amount must be more than zero.",
  19: "Those rules are not valid.",
  20: "The amount is too large.",
  21: "There are not that many protocol fees.",
  22: "That much of the deposit is not free: part of it is reserved for live checks.",
  23: "The stakes were already released.",
  24: "That zone is not valid.",
  25: "This checker is suspended, so it cannot go on duty. A suspension comes from failed hidden tests (only the contract's owner can lift it) or from the ID desk withdrawing the identity (nobody can).",
  26: "This check asked for a location, and the reading is missing, too vague or too far from the place.",
  27: "This account needs a signed identity statement from the ID desk to join or go on duty.",
  28: "The identity statement has run out. Get a new one from the ID desk.",
  29: "Another account already holds this identity. One person, one checker account.",
  30: "The ID desk withdrew this identity, so it cannot be used again.",
  31: "No ID desk is set up on this contract.",
  32: "An appeal is open on this check, so its stakes stay held until the panel decides.",
  33: "Only the person who asked can appeal, once, and only while the winners' stakes are still held.",
  34: "This answer was already appealed.",
  35: "This checker did not hold a winning ticket for this check.",
  36: "The seats of this round are already taken.",
  37: "That secret is not the next link of this checker's draw chain.",
  38: "This checker has not set up a draw chain, so it cannot be picked in a private draw.",
  39: "This check does not use the private draw.",
  42: "No upgrade is announced.",
  43: "The upgrade's waiting time is not over.",
  44: "An upgrade is already announced.",
  45: "The waiting time can only be made longer.",
  47: "Ownership cannot be given up, only handed over.",
  48: "Only the owner can do that.",
};

/** "Already done" counts as success for the keeper (two keepers can race). */
export function isAlreadyDone(e: unknown): boolean {
  if (!(e instanceof ChainError)) return false;
  const c = e.contractCode;
  return c === ContractError.WrongStatus || c === ContractError.TooEarly || c === ContractError.CheckNotFound || c === ContractError.NothingToRelease;
}

export { Address };
