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
import { addr, bool, bytes, i128, structScVal, u32, u64, unhex, hex } from "./encoding.js";
import { SubmitError, errorText, getAccountSteady, prepareWithHeadroom, submitAndConfirm } from "./submit.js";
import type { Answer, CheckView, CheckerView, Rules, SlotState, SlotView, Status, Tier, Totals } from "./types.js";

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
  });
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
  };
}

export function checkFromNative(n: any): CheckView {
  return {
    id: hex(n.id),
    requester: String(n.requester),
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

  createCheckArgs(requester: string, checkId: Uint8Array, zone: number, questionHash: Uint8Array, seal: Uint8Array, fee: bigint): xdr.ScVal[] {
    return [addr(requester), bytes(checkId), u32(zone), bytes(questionHash), bytes(seal), i128(fee)];
  }
  sealAnswerArgs(checkId: Uint8Array, checker: string, commitment: Uint8Array): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bytes(commitment)];
  }
  revealAnswerArgs(checkId: Uint8Array, checker: string, yes: boolean, salt: Uint8Array, evidence: Uint8Array): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bool(yes), bytes(salt), bytes(evidence)];
  }
  decideArgs(checkId: Uint8Array, checker: string, yes: boolean, evidence: Uint8Array): xdr.ScVal[] {
    return [bytes(checkId), addr(checker), bool(yes), bytes(evidence)];
  }

  // ----- Signed calls (for services that hold their own testnet key) ------------

  createCheck(secret: string, checkId: Uint8Array, zone: number, questionHash: Uint8Array, seal: Uint8Array, fee: bigint) {
    return this.invoke(secret, "create_check", ...this.createCheckArgs(Keypair.fromSecret(secret).publicKey(), checkId, zone, questionHash, seal, fee));
  }
  registerChecker(secret: string, zone: number) {
    return this.invoke(secret, "register_checker", addr(Keypair.fromSecret(secret).publicKey()), u32(zone));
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
  revealAnswer(payerSecret: string, checkId: Uint8Array, checker: string, yes: boolean, salt: Uint8Array, evidence: Uint8Array) {
    return this.invoke(payerSecret, "reveal_answer", ...this.revealAnswerArgs(checkId, checker, yes, salt, evidence));
  }
  decide(secret: string, checkId: Uint8Array, yes: boolean, evidence: Uint8Array) {
    return this.invoke(secret, "decide", ...this.decideArgs(checkId, Keypair.fromSecret(secret).publicKey(), yes, evidence));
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
  25: "This checker is suspended after failed hidden tests, so it cannot go on duty. Only the contract's owner can lift a suspension.",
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
