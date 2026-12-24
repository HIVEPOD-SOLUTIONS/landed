// Thin client for the Landed contract on Stellar testnet.
// Reads go through simulation. Writes are built, simulated, signed and sent.
// Nothing in here holds a secret except the signer you pass to `invoke`.

import {
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import { addr, bytes, i128, quoteScVal, attestationScVal, structScVal, sym, u32, u64, unhex, hex } from "./encoding.js";
import { fundingScVal, strayScVal } from "./encoding.js";
import { SubmitError, submitAndConfirm } from "./submit.js";
import type { Attestation, Funding, PayoutView, ProviderView, Quote, Rules, Status, Stray, Totals } from "./types.js";

export interface PayoutRequestInput {
  id: Buffer;
  confirmer: string | null;
  primary: string;
  backup: string;
  amount: bigint;
  fee: bigint;
  fiatMinor: bigint;
  currency: string;
  termsHash: Buffer;
}

export interface TxResult {
  hash: string;
  ledger?: number;
}

export function rulesScVal(r: Rules): xdr.ScVal {
  return structScVal({
    primary_window: u64(r.primaryWindow),
    backup_window: u64(r.backupWindow),
    proof_grace: u64(r.proofGrace),
    dispute_window: u64(r.disputeWindow),
    arbiter_window: u64(r.arbiterWindow),
    funding_window: u64(r.fundingWindow),
    dispute_bond_bps: u32(r.disputeBondBps),
    late_penalty_bps: u32(r.latePenaltyBps),
    fraud_slash_bps: u32(r.fraudSlashBps),
    protocol_fee_bps: u32(r.protocolFeeBps),
    reserve_bps: u32(r.reserveBps),
    min_amount: i128(r.minAmount),
    max_amount: i128(r.maxAmount),
  });
}

export function payoutRequestScVal(r: PayoutRequestInput): xdr.ScVal {
  return structScVal({
    id: bytes(r.id),
    confirmer: r.confirmer ? addr(r.confirmer) : xdr.ScVal.scvVoid(),
    primary: addr(r.primary),
    backup: addr(r.backup),
    amount: i128(r.amount),
    fee: i128(r.fee),
    fiat_minor: i128(r.fiatMinor),
    currency: sym(r.currency),
    terms_hash: bytes(r.termsHash),
  });
}

const big = (v: unknown): bigint => BigInt(v as bigint | number | string);

function rulesFromNative(n: any): Rules {
  return {
    primaryWindow: big(n.primary_window),
    backupWindow: big(n.backup_window),
    proofGrace: big(n.proof_grace),
    disputeWindow: big(n.dispute_window),
    arbiterWindow: big(n.arbiter_window),
    fundingWindow: big(n.funding_window),
    disputeBondBps: Number(n.dispute_bond_bps),
    latePenaltyBps: Number(n.late_penalty_bps),
    fraudSlashBps: Number(n.fraud_slash_bps),
    protocolFeeBps: Number(n.protocol_fee_bps),
    reserveBps: Number(n.reserve_bps),
    minAmount: big(n.min_amount),
    maxAmount: big(n.max_amount),
  };
}

export function payoutFromNative(n: any): PayoutView {
  const status = (Array.isArray(n.status) ? n.status[0] : n.status) as Status;
  return {
    id: hex(n.id),
    sender: n.sender,
    confirmer: n.confirmer ?? null,
    primary: n.primary,
    backup: n.backup,
    attempt: Number(n.attempt),
    amount: big(n.amount),
    fee: big(n.fee),
    fiatMinor: big(n.fiat_minor),
    currency: String(n.currency),
    termsHash: hex(n.terms_hash),
    status,
    attemptStartedAt: big(n.attempt_started_at),
    currentDeadline: big(n.current_deadline),
    disputeDeadline: big(n.dispute_deadline),
    arbiterDeadline: big(n.arbiter_deadline),
    heldPenalty: big(n.held_penalty),
    rules: rulesFromNative(n.rules),
    receiptHash: hex(n.receipt_hash),
    depositId: big(n.deposit_id),
    fundingDeadline: big(n.funding_deadline),
    quotesValidUntil: big(n.quotes_valid_until),
    bond: big(n.bond),
    bondHolder: n.bond_holder ?? null,
    primaryTbill: Boolean(n.primary_tbill),
    backupTbill: Boolean(n.backup_tbill),
    tbillPrice: big(n.tbill_price),
    heldPenaltyT: big(n.held_penalty_t),
  };
}

export function providerFromNative(n: any): ProviderView {
  return {
    quoteKey: hex(n.quote_key),
    active: Boolean(n.active),
    deposit: big(n.deposit),
    reserved: big(n.reserved),
    delivered: Number(n.delivered),
    missed: Number(n.missed),
    disputesLost: Number(n.disputes_lost),
    tbillDeposit: big(n.tbill_deposit),
    tbillReserved: big(n.tbill_reserved),
  };
}

export function totalsFromNative(n: any): Totals {
  return {
    deposits: big(n.deposits),
    activeFunds: big(n.active_funds),
    heldPenalties: big(n.held_penalties),
    claimable: big(n.claimable),
    protocolFees: big(n.protocol_fees),
    insurance: big(n.insurance),
    bonds: big(n.bonds),
    tbillDeposits: big(n.tbill_deposits),
    tbillHeld: big(n.tbill_held),
    tbillClaimable: big(n.tbill_claimable),
    tbillInsurance: big(n.tbill_insurance),
  };
}

export interface ChainEvent {
  name: string;
  payoutId: string | null;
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
  }
  private async anyAccount() {
    if (!this.viewSource) throw new Error("call setViewSource(publicKey) with any funded testnet account");
    return this.server.getAccount(this.viewSource);
  }

  async getPayout(idHex: string): Promise<PayoutView | null> {
    try {
      return payoutFromNative(await this.view("get_payout", bytes(unhex(idHex))));
    } catch (e) {
      if (e instanceof ChainError && /Error\(Contract, #3\)/.test(e.message)) return null;
      throw e;
    }
  }

  async getProvider(address: string): Promise<ProviderView> {
    return providerFromNative(await this.view("get_provider", addr(address)));
  }

  /** Reserve (basis points of a payout) this provider must hold for its next payout. Version 4+; older contracts answer with the rule. */
  async getReserveBps(address: string): Promise<number> {
    try {
      return Number(await this.view("get_reserve_bps", addr(address)));
    } catch {
      return (await this.getRules()).reserveBps;
    }
  }

  /** The reserve basis points actually taken from (primary, backup) for a payout; null if the contract cannot say. */
  async getPayoutReserveBps(idHex: string): Promise<[number, number] | null> {
    try {
      const [a, b] = await this.view<[number, number]>("get_payout_reserve_bps", bytes(unhex(idHex)));
      return [Number(a), Number(b)];
    } catch {
      return null;
    }
  }

  /** Disputes an address opened and how they ended (version 4+). */
  async getClaimant(who: string): Promise<{ opened: number; rejected: number; upheld: number; flagged: boolean } | null> {
    try {
      const r = await this.view<{ opened: number; rejected: number; upheld: number }>("get_claimant", addr(who));
      const flagged = Boolean(await this.view("is_flagged_claimant", addr(who)));
      return { opened: Number(r.opened), rejected: Number(r.rejected), upheld: Number(r.upheld), flagged };
    } catch {
      return null;
    }
  }

  async getTotals(): Promise<Totals> {
    return totalsFromNative(await this.view("get_totals"));
  }

  async getRules(): Promise<Rules> {
    return rulesFromNative(await this.view("get_rules"));
  }

  /** Token balance of the contract itself, via the token contract. */
  async tokenBalance(tokenId: string, holder: string): Promise<bigint> {
    const source = await this.anyAccount();
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.passphrase })
      .addOperation(new Contract(tokenId).call("balance", addr(holder)))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new ChainError("balance", sim.error);
    const ret = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.retval;
    return BigInt(scValToNative(ret!) as bigint);
  }

  /** Build an unsigned, simulated transaction (what the API returns to a wallet). */
  async buildUnsigned(sourcePublic: string, method: string, ...args: xdr.ScVal[]): Promise<string> {
    return this.buildUnsignedFor(this.contractId, sourcePublic, method, ...args);
  }

  /** Same, for any contract (for example the token). */
  async buildUnsignedFor(contractId: string, sourcePublic: string, method: string, ...args: xdr.ScVal[]): Promise<string> {
    const account = await this.server.getAccount(sourcePublic);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.passphrase })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(120)
      .build();
    const prepared = await this.server.prepareTransaction(tx);
    return prepared.toXDR();
  }

  /** Sign and send one contract call. Waits for the ledger to confirm it. */
  async invoke(signerSecret: string, method: string, ...args: xdr.ScVal[]): Promise<TxResult> {
    const kp = Keypair.fromSecret(signerSecret);
    const account = await this.server.getAccount(kp.publicKey());
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.passphrase })
      .addOperation(this.contract().call(method, ...args))
      .setTimeout(120)
      .build();
    let prepared;
    try {
      prepared = await this.server.prepareTransaction(tx);
    } catch (e) {
      throw new ChainError(method, e instanceof Error ? e.message : String(e));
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

  // ----- Typed wrappers for each contract function --------------------------------

  createPayoutArgs(
    sender: string,
    req: PayoutRequestInput,
    pq: Quote,
    psig: Uint8Array,
    bq: Quote,
    bsig: Uint8Array,
  ): xdr.ScVal[] {
    return [addr(sender), payoutRequestScVal(req), quoteScVal(pq), bytes(psig), quoteScVal(bq), bytes(bsig)];
  }

  createDepositPayoutArgs(
    sender: string,
    req: PayoutRequestInput,
    depositId: bigint,
    pq: Quote,
    psig: Uint8Array,
    bq: Quote,
    bsig: Uint8Array,
  ): xdr.ScVal[] {
    return [addr(sender), payoutRequestScVal(req), u64(depositId), quoteScVal(pq), bytes(psig), quoteScVal(bq), bytes(bsig)];
  }

  fundFromDeposit(secret: string, payoutId: Buffer, f: Funding, sigs: Uint8Array[]) {
    return this.invoke(secret, "fund_from_deposit", bytes(payoutId), fundingScVal(f), xdr.ScVal.scvVec(sigs.map((x) => bytes(x))));
  }
  cancelUnfunded(secret: string, payoutId: Buffer) {
    return this.invoke(secret, "cancel_unfunded", bytes(payoutId));
  }
  refundStray(secret: string, s: Stray, sigs: Uint8Array[]) {
    return this.invoke(secret, "refund_stray", strayScVal(s), xdr.ScVal.scvVec(sigs.map((x) => bytes(x))));
  }
  async isTxUsed(txHashHex: string): Promise<boolean> {
    return Boolean(await this.view("is_tx_used", bytes(unhex(txHashHex))));
  }
  /** The registered attestor public keys (hex, slot order) and the threshold. */
  async getAttestors(): Promise<{ keys: string[]; threshold: number }> {
    const [keys, threshold] = await this.view<[Uint8Array[], number]>("get_attestors");
    return { keys: keys.map((k) => hex(k)), threshold: Number(threshold) };
  }

  /** The T-bill collateral config, or null if none is set. */
  async getTbillConfig(): Promise<{ token: string; oracle: string; haircutBps: number; maxAge: bigint } | null> {
    const c = await this.view<any>("get_tbill_config");
    return c ? { token: c.token, oracle: c.oracle, haircutBps: Number(c.haircut_bps), maxAge: big(c.max_age) } : null;
  }

  /** Oracle price (7 decimals) and the ledger time it was set. */
  async oraclePrice(oracleId: string): Promise<{ price: bigint; updated: bigint }> {
    const source = await this.anyAccount();
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.passphrase })
      .addOperation(new Contract(oracleId).call("price"))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new ChainError("price", sim.error);
    const [price, updated] = scValToNative((sim as rpc.Api.SimulateTransactionSuccessResponse).result!.retval) as [bigint, bigint];
    return { price: big(price), updated: big(updated) };
  }

  async getUnaccounted(): Promise<bigint> {
    return BigInt(await this.view<bigint>("get_unaccounted"));
  }

  submitProof(secret: string, payoutId: Buffer, a: Attestation, sigs: Uint8Array[]) {
    return this.invoke(secret, "submit_proof", bytes(payoutId), attestationScVal(a), xdr.ScVal.scvVec(sigs.map((x) => bytes(x))));
  }

  reportBadDestination(secret: string, payoutId: Buffer, a: Attestation, sigs: Uint8Array[]) {
    return this.invoke(secret, "report_bad_destination", bytes(payoutId), attestationScVal(a), xdr.ScVal.scvVec(sigs.map((x) => bytes(x))));
  }

  failOver(secret: string, payoutId: Buffer) {
    return this.invoke(secret, "fail_over", bytes(payoutId));
  }
  refundExpired(secret: string, payoutId: Buffer) {
    return this.invoke(secret, "refund_expired", bytes(payoutId));
  }
  finalize(secret: string, payoutId: Buffer) {
    return this.invoke(secret, "finalize", bytes(payoutId));
  }
  resolveTimeout(secret: string, payoutId: Buffer) {
    return this.invoke(secret, "resolve_timeout", bytes(payoutId));
  }
  confirmReceived(secret: string, payoutId: Buffer, caller: string) {
    return this.invoke(secret, "confirm_received", bytes(payoutId), addr(caller));
  }
  openDispute(secret: string, payoutId: Buffer, caller: string, reasonHash: Buffer) {
    return this.invoke(secret, "open_dispute", bytes(payoutId), addr(caller), bytes(reasonHash));
  }
  resolveDispute(secret: string, payoutId: Buffer, providerWins: boolean) {
    return this.invoke(secret, "resolve_dispute", bytes(payoutId), nativeToScVal(providerWins, { type: "bool" }));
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
        payoutId: idTopic && Buffer.isBuffer(idTopic) ? hex(idTopic) : idTopic instanceof Uint8Array ? hex(idTopic) : null,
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
  PayoutExists: 2,
  PayoutNotFound: 3,
  ProviderNotFound: 4,
  ProviderInactive: 5,
  ProviderExists: 6,
  SamePrimaryBackup: 7,
  ProviderIsSender: 8,
  AmountOutOfRange: 9,
  InvalidFee: 10,
  InvalidFiatAmount: 11,
  BadQuote: 12,
  QuoteExpired: 13,
  InsufficientDeposit: 14,
  WrongStatus: 15,
  TooLate: 16,
  TooEarly: 17,
  NotActiveProvider: 18,
  BadAttestation: 19,
  AttestationExpired: 20,
  PaidAtOutOfRange: 21,
  NotParty: 22,
  NothingClaimable: 23,
  InvalidAmount: 24,
  InvalidRules: 25,
  NoPendingAdmin: 26,
  Overflow: 27,
  InsufficientProtocolFees: 28,
  InsufficientUnreserved: 29,
  DepositIdInvalid: 30,
  DepositIdUsed: 31,
  TxAlreadyUsed: 32,
  FundingMismatch: 33,
  FundsNotFound: 34,
  FundingClosed: 35,
  BadSignatureSet: 36,
  NotEnoughSignatures: 37,
  InvalidAttestorSet: 38,
  TbillNotConfigured: 39,
  StalePrice: 40,
  InvalidPrice: 41,
} as const;

/** "Already done" counts as success for the keeper (two keepers can race). */
export function isAlreadyDone(e: unknown): boolean {
  if (!(e instanceof ChainError)) return false;
  const c = e.contractCode;
  return c === ContractError.WrongStatus || c === ContractError.TooEarly || c === ContractError.PayoutNotFound;
}

export { Address };
