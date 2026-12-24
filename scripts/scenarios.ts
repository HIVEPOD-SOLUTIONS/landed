// Drives the four testnet scenarios (and a dispute) through the real HTTP API,
// exactly as the web app does: ask for a quote, sign the unsigned create_payout
// transaction as the sender, then watch the chain-derived timeline.

import { TransactionBuilder, Keypair } from "@stellar/stellar-sdk";
import { LandedChain, ONE, SoftwarePasskey, addr, adoptMultisig, bytes, formatUnits, handBackFromMultisig, invokeAsMultisig, passkeySignatureScVal, sleep, u32, type LandedState } from "@landed/shared";

export interface Snapshot {
  // (timeline entries carry the plain-words text the user sees)
  id: string;
  status: string;
  headline: string;
  attempt?: number;
  timeline: { at: string; kind: string; text: string; txHash: string; explorerUrl: string }[];
  transfers: { reference: string; provider: string; status: string; amountMinor: string }[];
  seconds_left?: number | null;
}

export interface ScenarioResult {
  name: string;
  payoutId: string;
  finalStatus: string;
  ok: boolean;
  seconds: number;
  txs: { kind: string; hash: string; url: string }[];
  balances: { before: Record<string, string>; after: Record<string, string> };
  notes: string[];
}

/** Retry an idempotent step a few times: testnet RPC occasionally hiccups. */
export async function retry<T>(label: string, fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await sleep(1500 * (i + 1));
    }
  }
  const m = last instanceof Error ? last.message : JSON.stringify(last, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  throw new Error(`${label} failed after ${tries} tries: ${m}`);
}

export class Driver {
  readonly chain: LandedChain;
  constructor(
    readonly s: LandedState,
    readonly apiUrl: string,
  ) {
    this.chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
    this.chain.setViewSource(s.keeper.public);
  }

  async http<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(`${this.apiUrl}${path}`, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const j = (await r.json().catch(() => ({}))) as any;
    if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${j.message ?? j.error ?? ""}`);
    return j as T;
  }

  sign(xdr: string, secret = this.s.sender.secret): string {
    const tx = TransactionBuilder.fromXDR(xdr, this.s.network.passphrase);
    tx.sign(Keypair.fromSecret(secret));
    return tx.toXDR();
  }

  async snapshot(id: string): Promise<Snapshot> {
    return retry("snapshot", () => this.http("GET", `/v1/payouts/${id}`), 3);
  }

  async waitFor(id: string, want: string | string[], timeoutS: number, label = ""): Promise<Snapshot> {
    const wants = Array.isArray(want) ? want : [want];
    const deadline = Date.now() + timeoutS * 1000;
    let last: Snapshot | null = null;
    while (Date.now() < deadline) {
      try {
        last = await this.snapshot(id);
        if (wants.includes(last.status)) return last;
      } catch {
        /* transient: retry */
      }
      await sleep(1500);
    }
    throw new Error(`timed out waiting for ${wants.join("/")}${label ? ` (${label})` : ""}; last status ${last?.status}`);
  }

  /**
   * The self-issued demo token only: top the sender up from the demo faucet when it runs low, so a long
   * evidence run (22 payouts of 100) cannot stall on an empty wallet. The Circle USDC instance has no
   * faucet we control, so it is left alone.
   */
  async ensureSenderFunds(): Promise<void> {
    if (this.s.tokenMode !== "self-issued") return;
    const need = BigInt(process.env.PAYOUT_USDC ?? "100") * ONE * 2n;
    for (let i = 0; i < 5; i++) {
      if ((await this.chain.tokenBalance(this.s.tokenId, this.s.sender.public)) >= need) return;
      await this.http("POST", "/demo/wallet/fund", { public: this.s.sender.public }).catch(() => null);
    }
  }

  async balances(): Promise<Record<string, string>> {
    const { s, chain } = this;
    const out: Record<string, string> = {};
    const f = (v: bigint) => formatUnits(v);
    out.sender = f(await chain.tokenBalance(s.tokenId, s.sender.public));
    for (const id of ["A", "B"] as const) {
      const p = s.providers[id];
      const wallet = await chain.tokenBalance(s.tokenId, p.account.public);
      const dep = (await chain.getProvider(p.account.public)).deposit;
      out[`provider${id}Wallet`] = f(wallet);
      out[`provider${id}Deposit`] = f(dep);
    }
    const t = await chain.getTotals();
    if (this.s.tbill) {
      out.providerATbillDeposit = f((await chain.getProvider(s.providers.A.account.public)).tbillDeposit);
      const tb = async (who: string) => chain.tokenBalance(this.s.tbill!.tokenId, who).catch(() => 0n); // no trustline = 0
      out.providerBTbillWallet = f(await tb(s.providers.B.account.public));
      out.senderTbillWallet = f(await tb(s.sender.public));
    }
    out.bondsHeld = f(t.bonds);
    out.protocolFees = f(t.protocolFees);
    out.insurance = f(t.insurance);
    out.contractHolds = f(await chain.tokenBalance(s.tokenId, s.contractId));
    return out;
  }

  async quoteAndSend(account: string, amountUnits = BigInt(process.env.PAYOUT_USDC ?? "100") * ONE, mode?: "deposit", confirmer?: string): Promise<{ id: string; createTx: string; depositAddress?: string }> {
    // Quoting and building are safe to repeat (each attempt is a fresh quote id);
    // only the final submit sends money, and it is not retried.
    const p = await retry("quote", async () => {
      const q = await this.http("POST", "/v1/quotes", {
        amount: amountUnits.toString(),
        currency: "NGN",
        sender: this.s.sender.public,
        recipient: { name: "Test Recipient", bank_code: "000", account_number: account },
        ...(mode ? { mode } : {}),
        ...(confirmer ? { confirmer } : {}),
      });
      const built = await this.http("POST", "/v1/payouts", { quote_id: q.quote_id });
      return { ...built, deposit_address: q.deposit_address as string | undefined };
    });
    const sub = await this.http("POST", "/v1/transactions", { xdr: this.sign(p.xdr) });
    return { id: p.payout_id, createTx: sub.hash, depositAddress: p.deposit_address };
  }

  /** Pay a deposit address from the sender's wallet (a plain token transfer to a W... address). */
  async payDeposit(id: string, amount?: bigint): Promise<string> {
    const t = await this.http("POST", "/demo/wallet/pay-deposit", { public: this.s.sender.public, payout_id: id, ...(amount !== undefined ? { amount: amount.toString() } : {}) });
    return (await this.http("POST", "/v1/transactions", { xdr: this.sign(t.xdr) })).hash;
  }

  async waitForStray(txHashes: Set<string>, timeoutS: number): Promise<{ tx_hash: string; amount: string }> {
    const deadline = Date.now() + timeoutS * 1000;
    while (Date.now() < deadline) {
      const r = await this.http<{ refunds: { tx_hash: string; amount: string }[] }>("GET", "/v1/strays").catch(() => ({ refunds: [] }));
      const fresh = r.refunds.find((x) => !txHashes.has(x.tx_hash));
      if (fresh) return fresh;
      await sleep(2000);
    }
    throw new Error("timed out waiting for the stray refund");
  }

  async confirm(id: string): Promise<string> {
    const a = await this.http("POST", `/v1/payouts/${id}/actions`, { action: "confirm", caller: this.s.sender.public });
    return (await this.http("POST", "/v1/transactions", { xdr: this.sign(a.xdr) })).hash;
  }

  async dispute(id: string): Promise<string> {
    const a = await this.http("POST", `/v1/payouts/${id}/actions`, { action: "dispute", caller: this.s.sender.public });
    return (await this.http("POST", "/v1/transactions", { xdr: this.sign(a.xdr) })).hash;
  }

  kill = (p: "A" | "B") => this.http("POST", `/demo/providers/${p}/kill`);
  revive = (p: "A" | "B") => this.http("POST", `/demo/providers/${p}/revive`);
}

type Scenario = "normal" | "failover" | "bothfail" | "baddest" | "dispute" | "deposit" | "stray" | "rejected" | "quorum" | "passkey" | "ownership" | "multisig";

export interface Hooks {
  stopService?: (name: string) => Promise<void>;
  startService?: (name: string) => Promise<void>;
}

const EXPLORER = "https://stellar.expert/explorer/testnet/tx/";

export async function runScenario(d: Driver, which: Scenario, hooks: Hooks = {}): Promise<ScenarioResult> {
  const t0 = Date.now();
  const notes: string[] = [];
  const extra: { kind: string; hash: string; url: string }[] = [];
  await retry("sender funds", () => d.ensureSenderFunds());
  const before = await retry("balances", () => d.balances());
  await retry("revive", () => Promise.all([d.revive("A"), d.revive("B")]));
  await sleep(1500);

  const account = which === "baddest" ? "0000000000" : "0000000001";
  const depositMode = which === "deposit" || which === "stray";
  // Passkey scenario: the RECIPIENT, who holds no XLM, is the confirmer through a passkey smart account.
  const passkey = which === "passkey" ? new SoftwarePasskey() : null;
  let passkeyAccount: string | undefined;
  if (passkey) {
    const acct = await d.http("POST", "/demo/passkey/account", { public_key: passkey.publicKey.toString("hex") });
    passkeyAccount = acct.account as string;
    notes.push(`passkey smart account ${passkeyAccount} (public key ${passkey.publicKey.toString("hex").slice(0, 16)}…)`);
    extra.push({ kind: "passkey smart account deployed (sponsor pays)", hash: passkeyAccount, url: `https://stellar.expert/explorer/testnet/contract/${passkeyAccount}` });
  }
  const { id, createTx, depositAddress } = await d.quoteAndSend(account, BigInt(process.env.PAYOUT_USDC ?? "100") * ONE, depositMode ? "deposit" : undefined, passkeyAccount);
  extra.push({ kind: depositMode ? "create_deposit_payout (sender)" : "create_payout (sender)", hash: createTx, url: EXPLORER + createTx });
  if (depositAddress) notes.push(`deposit address ${depositAddress}`);
  notes.push(`payout ${id}`);
  // Version 4: a Poor provider reserves 120% for a payout, everyone else 100%. The counters cannot have
  // moved yet (nothing has completed since this payout was created), so the label read now is the one used.
  let reserveOk = true;
  if (!depositMode) {
    const created = await d.chain.getPayout(id);
    if (!created) throw new Error("the payout is not on chain");
    const [aBps, bBps] = (await d.chain.view<[number, number]>("get_payout_reserve_bps", bytes(Buffer.from(id, "hex")))).map(Number) as [number, number];
    const labelOf = async (who: string) => String((await d.chain.view<[number, number, unknown]>("get_reliability", addr(who)))[2]);
    const [la, lb] = [await labelOf(created.primary), await labelOf(created.backup)];
    const want = (l: string) => (l === "Poor" ? 12_000 : 10_000);
    reserveOk = aBps === want(la) && bBps === want(lb);
    notes.push(`reserve taken: primary ${aBps / 100}% (rated ${la}), backup ${bBps / 100}% (rated ${lb})${reserveOk ? "" : " - EXPECTED " + want(la) / 100 + "% and " + want(lb) / 100 + "%"}`);
  }
  let final: Snapshot;
  // Version 4: the record of who opens disputes. The sender account opens them in these two scenarios.
  const claimantBefore = which === "dispute" || which === "rejected" ? await d.chain.getClaimant(d.s.sender.public) : null;

  switch (which) {
    case "normal": {
      await d.waitFor(id, "ProofSubmitted", 120, "provider A proof");
      const h = await d.confirm(id);
      extra.push({ kind: "confirm_received (sender)", hash: h, url: EXPLORER + h });
      final = await d.waitFor(id, "Settled", 60);
      break;
    }
    case "failover": {
      await d.kill("A");
      notes.push("killed provider A right after the payout was created");
      await d.waitFor(id, "ActiveBackup", 180, "failover");
      await d.waitFor(id, "ProofSubmitted", 180, "provider B proof");
      const h = await d.confirm(id);
      extra.push({ kind: "confirm_received (sender)", hash: h, url: EXPLORER + h });
      final = await d.waitFor(id, "Settled", 60);
      await d.revive("A");
      break;
    }
    case "bothfail": {
      await Promise.all([d.kill("A"), d.kill("B")]);
      notes.push("killed both providers");
      final = await d.waitFor(id, "Refunded", 300, "both-fail refund");
      await Promise.all([d.revive("A"), d.revive("B")]);
      break;
    }
    case "baddest": {
      final = await d.waitFor(id, "Refunded", 120, "bad destination refund");
      break;
    }
    case "deposit": {
      await d.waitFor(id, "AwaitingFunds", 60, "deposit payout created");
      const paid = await d.payDeposit(id);
      extra.push({ kind: "token transfer to the W... deposit address (sender wallet)", hash: paid, url: EXPLORER + paid });
      await d.waitFor(id, "ProofSubmitted", 180, "funded, then provider A proof");
      const h = await d.confirm(id);
      extra.push({ kind: "confirm_received (sender)", hash: h, url: EXPLORER + h });
      final = await d.waitFor(id, "Settled", 60);
      break;
    }
    case "stray": {
      await d.waitFor(id, "AwaitingFunds", 60, "deposit payout created");
      const known = new Set<string>(((await d.http("GET", "/v1/strays")) as { refunds: { tx_hash: string }[] }).refunds.map((r) => r.tx_hash));
      const wrong = await d.payDeposit(id, 50n * ONE); // half the amount: not a valid funding
      extra.push({ kind: "WRONG-amount transfer to the deposit address (50 of 101)", hash: wrong, url: EXPLORER + wrong });
      const refund = await d.waitForStray(known, 180);
      extra.push({ kind: `refund_stray: ${formatUnits(BigInt(refund.amount))} sent back`, hash: refund.tx_hash, url: EXPLORER + refund.tx_hash });
      notes.push(`unaccounted tokens in the contract afterwards: ${formatUnits(await d.chain.getUnaccounted())}`);
      const paid = await d.payDeposit(id); // now the right amount
      extra.push({ kind: "exact transfer to the deposit address", hash: paid, url: EXPLORER + paid });
      await d.waitFor(id, "ProofSubmitted", 180, "funded, then provider A proof");
      const h = await d.confirm(id);
      extra.push({ kind: "confirm_received (sender)", hash: h, url: EXPLORER + h });
      final = await d.waitFor(id, "Settled", 60);
      break;
    }
    case "ownership": {
      // OpenZeppelin Ownable and Pausable, on chain. Pause must stop NEW payouts only, and ownership
      // must move in two steps. Owner and pauser are the admin; the confirmer account is the stand-in new owner.
      const admin = d.s.admin, other = d.s.confirmer;
      const view = async <T,>(m: string): Promise<T> => d.chain.view<T>(m);
      const step = async (label: string, who: typeof admin, method: string, ...args: Parameters<LandedChain["invoke"]>[2][]) => {
        const r = await d.chain.invoke(who.secret, method, ...args);
        extra.push({ kind: label, hash: r.hash, url: EXPLORER + r.hash });
        return r;
      };
      const expectFail = async (label: string, run: () => Promise<unknown>) => {
        try {
          await run();
        } catch (e) {
          notes.push(`${label}: refused as expected (${(e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 110)})`);
          return;
        }
        throw new Error(`EXPECTED "${label}" to be refused, but it went through`);
      };
      await d.waitFor(id, "ProofSubmitted", 120, "provider A proof");
      if ((await view<string | null>("get_owner")) !== admin.public) throw new Error("the contract owner is not the admin account");
      await step("pause (owner)", admin, "pause", addr(admin.public));
      if (!(await view<boolean>("paused"))) throw new Error("paused() is false right after pause");
      // Confirm FIRST: the dispute window is short in the demo and a keeper finalises the payout when it
      // ends, so a slow step before this would race the keeper.
      const h = await d.confirm(id);
      extra.push({ kind: "confirm_received while PAUSED (settlement is never blocked)", hash: h, url: EXPLORER + h });
      final = await d.waitFor(id, "Settled", 60);
      if (!(await view<boolean>("paused"))) throw new Error("the contract unpaused itself");
      await expectFail("a new payout while paused", () => d.quoteAndSend("0000000001", 5n * ONE));
      await step("unpause (owner)", admin, "unpause", addr(admin.public));
      await expectFail("pause by a non-owner", () => d.chain.invoke(other.secret, "pause", addr(other.public)));
      await expectFail("renounce_ownership", () => d.chain.invoke(admin.secret, "renounce_ownership"));
      const live = (await d.chain.latestLedger()) + 200;
      await step("transfer_ownership (offer; nothing changes yet)", admin, "transfer_ownership", addr(other.public), u32(live));
      if ((await view<string | null>("get_owner")) !== admin.public) throw new Error("ownership moved before it was accepted");
      await step("accept_ownership (new owner)", other, "accept_ownership");
      if ((await view<string | null>("get_owner")) !== other.public) throw new Error("ownership did not move after acceptance");
      await expectFail("pause by the OLD owner", () => d.chain.invoke(admin.secret, "pause", addr(admin.public)));
      await step("transfer_ownership back (new owner offers)", other, "transfer_ownership", addr(admin.public), u32((await d.chain.latestLedger()) + 200));
      await step("accept_ownership (original owner)", admin, "accept_ownership");
      if ((await view<string | null>("get_owner")) !== admin.public) throw new Error("ownership did not return to the original admin");
      notes.push(`contract version ${await view<number>("version")}, owner ${admin.public}`);
      break;
    }
    case "multisig": {
      // Own the contract with a 2-of-3 multisig account and use it. The keys are saved before ownership
      // moves (STATE_DIR/multisig.json) so a run that dies halfway can still hand it back.
      const admin = d.s.admin, feePayer = d.s.keeper;
      await d.waitFor(id, "ProofSubmitted", 120, "provider A proof");
      // Confirm first: the dispute window is short and a keeper finalises when it ends.
      const h = await d.confirm(id);
      extra.push({ kind: "confirm_received (sender)", hash: h, url: EXPLORER + h });
      final = await d.waitFor(id, "Settled", 60);
      const expectFail = async (label: string, run: () => Promise<unknown>) => {
        try {
          await run();
        } catch (e) {
          notes.push(`${label}: refused as expected (${(e instanceof Error ? e.message : String(e)).split("\n")[0]!.slice(0, 120)})`);
          return;
        }
        throw new Error(`EXPECTED "${label}" to be refused, but it went through`);
      };
      const { file, txs: adoption } = await adoptMultisig(d.chain, admin, feePayer, { signers: 3, threshold: 2 });
      for (const t of adoption) extra.push({ kind: t.kind, hash: t.hash, url: EXPLORER + t.hash });
      notes.push(`multisig account ${file.contractId}: 2 of 3 ed25519 keys; it now owns the contract`);
      const keys = file.signers.map((k) => Keypair.fromSecret(k.secret));
      const as = (ks: Keypair[], method: string, ...a: Parameters<typeof addr>[0][] | any[]) => invokeAsMultisig(d.chain, feePayer, file.contractId, ks, method, ...a);
      try {
        await expectFail("pause with ONE of the three keys", () => as([keys[0]!], "pause", addr(file.contractId)));
        await expectFail("pause by the old admin key", () => d.chain.invoke(admin.secret, "pause", addr(admin.public)));
        await expectFail("pause signed twice by the SAME key", () => as([keys[1]!, keys[1]!], "pause", addr(file.contractId)));
        const p = await as([keys[0]!, keys[2]!], "pause", addr(file.contractId));
        extra.push({ kind: "pause: signed by keys 1 and 3", hash: p.hash, url: EXPLORER + p.hash });
        if (!(await d.chain.view<boolean>("paused"))) throw new Error("paused() is false after the multisig paused it");
        const u = await as([keys[1]!, keys[2]!], "unpause", addr(file.contractId));
        extra.push({ kind: "unpause: signed by keys 2 and 3", hash: u.hash, url: EXPLORER + u.hash });
        if (await d.chain.view<boolean>("paused")) throw new Error("paused() is still true after unpause");
      } finally {
        // Always hand ownership back, even if a step above failed, so the contract is never left stranded.
        for (const t of await handBackFromMultisig(d.chain, file, admin, feePayer)) extra.push({ kind: t.kind, hash: t.hash, url: EXPLORER + t.hash });
        if (await d.chain.view<boolean>("paused").catch(() => false)) {
          const r = await d.chain.invoke(admin.secret, "unpause", addr(admin.public));
          extra.push({ kind: "unpause (cleanup)", hash: r.hash, url: EXPLORER + r.hash });
        }
      }
      notes.push(`ownership is back with ${admin.public}`);
      break;
    }
    case "rejected": {
      // The sender disputes, the arbiter rejects the dispute: the provider is paid and keeps the bond.
      await d.waitFor(id, "ProofSubmitted", 120, "provider A proof");
      const h = await d.dispute(id);
      extra.push({ kind: "open_dispute + bond (sender)", hash: h, url: EXPLORER + h });
      await d.waitFor(id, "Disputed", 60);
      const r = await d.chain.resolveDispute(d.s.arbiter.secret, Buffer.from(id, "hex"), true);
      extra.push({ kind: "resolve_dispute: provider wins, bond forfeited (arbiter)", hash: r.hash, url: EXPLORER + r.hash });
      final = await d.waitFor(id, "Settled", 60);
      break;
    }
    case "passkey": {
      await d.waitFor(id, "ProofSubmitted", 150, "provider proof");
      // The recipient confirms with their passkey. The sponsor pays the fee: the passkey account holds no XLM.
      const prep = await d.http("POST", "/v1/sponsored/prepare", { payout_id: id, caller: passkeyAccount });
      const signatures = (prep.signers as { index: number; payload: string }[]).map((sg) => ({
        index: sg.index,
        signature_scval: passkeySignatureScVal(passkey!.assert(Buffer.from(sg.payload, "hex"))).toXDR("base64"),
      }));
      const sub = await d.http("POST", "/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until, signatures });
      extra.push({ kind: "confirm_received by the passkey account (fee paid by sponsor)", hash: sub.hash, url: EXPLORER + sub.hash });
      notes.push(`fee paid by the sponsor account ${sub.fee_paid_by}`);
      // The same signature must not work for anything else: replaying it on a modified request fails.
      const replay = await d.http("POST", "/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until + 1, signatures }).then(() => "accepted", (e) => String(e.message));
      notes.push(`replay with a different expiry: ${replay.startsWith("POST") ? "refused" : replay}`);
      final = await d.waitFor(id, "Settled", 60);
      break;
    }
    case "quorum": {
      // One attestor of N goes down: the remaining quorum still proves delivery.
      if (!hooks.stopService || !hooks.startService) throw new Error("the quorum scenario needs the stack's stopService/startService");
      await hooks.stopService("attestor-1");
      notes.push(`attestor-1 stopped (${d.s.attestors.length - 1} of ${d.s.attestors.length} left, ${d.s.attestorThreshold} needed)`);
      try {
        await d.waitFor(id, "ProofSubmitted", 150, "proof with one attestor down");
        const h = await d.confirm(id);
        extra.push({ kind: "confirm_received (sender)", hash: h, url: EXPLORER + h });
        final = await d.waitFor(id, "Settled", 60);
      } finally {
        await hooks.startService("attestor-1");
      }
      break;
    }
    case "dispute": {
      await d.waitFor(id, "ProofSubmitted", 120, "provider A proof");
      const h = await d.dispute(id);
      extra.push({ kind: "open_dispute (sender)", hash: h, url: EXPLORER + h });
      await d.waitFor(id, "Disputed", 60);
      const r = await d.chain.resolveDispute(d.s.arbiter.secret, Buffer.from(id, "hex"), false);
      extra.push({ kind: "resolve_dispute: sender wins (arbiter)", hash: r.hash, url: EXPLORER + r.hash });
      final = await d.waitFor(id, "Refunded", 60);
      break;
    }
  }

  // Let the indexer catch up so every event has a transaction hash.
  await sleep(3000);
  final = await d.snapshot(id);
  const seen = new Set(extra.map((e) => e.hash));
  const txs = [...extra];
  for (const e of final.timeline) {
    if (!seen.has(e.txHash)) {
      seen.add(e.txHash);
      txs.push({ kind: e.kind, hash: e.txHash, url: e.explorerUrl });
    }
  }
  const expectStatus: Record<Scenario, string> = { normal: "Settled", failover: "Settled", bothfail: "Refunded", baddest: "Refunded", dispute: "Refunded", deposit: "Settled", stray: "Settled", rejected: "Settled", quorum: "Settled", passkey: "Settled", ownership: "Settled", multisig: "Settled" };
  let ok = final.status === expectStatus[which] && reserveOk;
  if (which === "failover" && d.s.tbill) {
    // Provider A posts mock T-bills, so its late penalty must have been charged in mTBILL.
    const pen = final.timeline.find((t) => t.kind === "penalized");
    const inTbill = Boolean(pen && /mTBILL/.test(pen.text));
    notes.push(inTbill ? `A's late penalty was charged in mTBILL: "${pen!.text}"` : "EXPECTED the late penalty in mTBILL but it was not");
    ok = ok && inTbill;
  }
  if (claimantBefore) {
    const after = await d.chain.getClaimant(d.s.sender.public);
    const ruling = which === "rejected" ? "rejected" : "upheld";
    const good = Boolean(after) && after!.opened === claimantBefore.opened + 1 && after![ruling] === claimantBefore[ruling] + 1;
    notes.push(good ? `claimant record for the disputing sender: ${after!.opened} opened, ${after!.rejected} rejected, ${after!.upheld} upheld${after!.flagged ? " (flagged as a repeat claimant)" : ""}` : `EXPECTED the claimant record to gain one opened and one ${ruling}, got ${JSON.stringify(after)} from ${JSON.stringify(claimantBefore)}`);
    ok = ok && good;
  }
  if (which === "rejected") {
    const forfeited = final.timeline.some((t) => t.kind === "bond_released" && /went to/.test(t.text));
    notes.push(forfeited ? "the dispute bond was forfeited to the provider" : "EXPECTED the bond to be forfeited but it was not");
    ok = ok && forfeited;
  }
  return {
    name: which,
    payoutId: id,
    finalStatus: final.status,
    ok,
    seconds: Math.round((Date.now() - t0) / 1000),
    txs,
    balances: { before, after: await retry("balances", () => d.balances()) },
    notes,
  };
}
