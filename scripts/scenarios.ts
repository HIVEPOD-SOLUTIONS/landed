// Drives the testnet scenarios through the real HTTP API, exactly as the web app
// and an integrator's software do: ask a question, sign the unsigned create_check
// transaction as the requester, then watch the chain-derived timeline. Everything
// it checks is read back from the contract or from the API's public endpoints.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TransactionBuilder, Keypair, StrKey } from "@stellar/stellar-sdk";
import { wrapFetchWithPayment } from "@x402/fetch";
import {
  DEMO_FEE,
  LandedChain,
  ONE,
  STATE_DIR,
  SoftwarePasskey,
  addr,
  adoptMultisig,
  bpsOf,
  bytes,
  demoPlace,
  deployWasm,
  formatUnits,
  friendbot,
  handBackFromMultisig,
  i128,
  invokeAsMultisig,
  accountUserHandle,
  credentialKeyId,
  newRecoverySeed,
  passkeySignatureScVal,
  passkeySignatureV2ScVal,
  recoveryKeypair,
  recoveryPublicKey,
  recoverySignatureScVal,
  rpcServer,
  sealHash,
  sleep,
  toBase64Url,
  u32,
  type KeyPair,
  type LandedState,
} from "@landed/shared";
import { buildPayingClient } from "./agent.js";

const EXPLORER = "https://stellar.expert/explorer/testnet/tx/";

export interface SnapSlot {
  checker: string;
  name: string;
  simulated: boolean;
  state: string;
  /** The contract took this checker off duty when it missed this check. */
  off_duty: boolean;
  sealed_round: boolean;
  answer: "yes" | "no" | null;
  evidence_hash: string | null;
  evidence_url: string | null;
  code: string;
  lost: string;
  paid: string;
  stake_held: boolean;
  reading: { lat: number; lon: number; accuracy_m: number; verdict: "near" | "far" | "vague" | "none"; distance_m: number | null } | null;
  hid: boolean;
}

export interface Snapshot {
  id: string;
  status: string;
  headline: string;
  answer: "yes" | "no" | null;
  fee: string;
  stake: string;
  slots: SnapSlot[];
  // (timeline entries carry the plain-words text the user sees)
  timeline: { at: string; name: string; text: string; txHash: string; explorerUrl: string }[];
  test: { known: "yes" | "no"; failed: number; to_insurance: string } | null;
  stakes_released: boolean;
  private_draw: boolean;
  geo: { lat: number; lon: number; radius_m: number } | null;
  settled: boolean;
  can_appeal: boolean;
  appeal_of: string | null;
  appeal: { state: "Open" | "Upheld" | "Overturned" | "Unresolved"; bond: string; appeal_check: string } | null;
  beneficiary: string;
}

export interface ScenarioResult {
  name: string;
  /** When this scenario started (ISO time). */
  ranAt?: string;
  checkId: string;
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

  sign(xdr: string, secret = this.s.requester.secret): string {
    const tx = TransactionBuilder.fromXDR(xdr, this.s.network.passphrase);
    tx.sign(Keypair.fromSecret(secret));
    return tx.toXDR();
  }

  async snapshot(id: string): Promise<Snapshot> {
    return retry("snapshot", () => this.http("GET", `/v1/checks/${id}`), 3);
  }

  async waitFor(id: string, done: (s: Snapshot) => boolean, timeoutS: number, label: string): Promise<Snapshot> {
    const deadline = Date.now() + timeoutS * 1000;
    let last: Snapshot | null = null;
    while (Date.now() < deadline) {
      try {
        last = await this.snapshot(id);
        if (done(last)) return last;
      } catch {
        /* transient: retry */
      }
      await sleep(1500);
    }
    throw new Error(`timed out waiting for ${label}; last status ${last?.status} ("${last?.headline}")`);
  }

  /** The check has ended one way or the other. */
  waitEnd = (id: string, timeoutS: number) => this.waitFor(id, (s) => s.status === "Final" || s.status === "Refunded", timeoutS, "the check to end");

  /** Ask as a classic account: draft, build, sign, send. Only the last step moves money, and it is not retried. */
  async ask(o: { place_id?: string; place?: string; question?: string; zone?: number; scenario?: string; fee?: bigint; requester?: KeyPair; private?: boolean; location?: { lat: number; lon: number; radius_m: number } } = {}): Promise<{ id: string; createTx: string }> {
    const who = o.requester ?? this.s.requester;
    const preset = demoPlace(o.place_id);
    const built = await retry("draft", async () => {
      const d = await this.http("POST", "/v1/checks", {
        requester: who.public,
        zone: o.zone ?? preset?.zone ?? 1,
        place: o.place ?? preset?.place,
        ...(preset ? { place_id: preset.id } : {}),
        question: o.question ?? preset?.question,
        fee: (o.fee ?? DEMO_FEE).toString(),
        consent: true,
        ...(o.scenario ? { scenario: o.scenario } : {}),
        ...(o.private ? { private: true } : {}),
        ...(o.location ? { location: o.location } : {}),
      });
      const tx = await this.http("POST", "/v1/actions/tx", { action: "create_check", check_id: d.check_id, caller: who.public });
      return { id: d.check_id as string, xdr: tx.xdr as string };
    });
    const sub = await this.http("POST", "/v1/transactions", { xdr: this.sign(built.xdr, who.secret) });
    return { id: built.id, createTx: sub.hash };
  }

  /** The self-issued demo token: top the requester up from the demo faucet when it runs low. */
  async ensureFunds(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      if ((await this.chain.tokenBalance(this.s.tokenId, this.s.requester.public)) >= 50n * ONE) return;
      await this.http("POST", "/demo/wallet/fund", { public: this.s.requester.public }).catch(() => null);
    }
  }

  async balances(): Promise<Record<string, string>> {
    const { s, chain } = this;
    const out: Record<string, string> = {};
    const f = (v: bigint) => formatUnits(v);
    out.requester = f(await chain.tokenBalance(s.tokenId, s.requester.public));
    for (const c of s.checkers) {
      out[`checker${c.id}Wallet`] = f(await chain.tokenBalance(s.tokenId, c.account.public));
      out[`checker${c.id}Deposit`] = f((await chain.getChecker(c.account.public))?.deposit ?? 0n);
    }
    const t = await chain.getTotals();
    out.protocolFees = f(t.protocolFees);
    out.insurance = f(t.insurance);
    out.contractHolds = f(await chain.tokenBalance(s.tokenId, s.contractId));
    return out;
  }

  duty = (body: { zone?: number; mode?: string; keep?: number; hold?: boolean }) => this.http("POST", "/demo/duty", body);
  reset = () => this.http("POST", "/demo/reset");
}

export type Scenario = "normal" | "liar" | "noshow" | "hide" | "refund" | "hiddentest" | "repaid" | "people" | "escrow" | "ownership" | "multisig" | "upgrade" | "identity" | "private" | "location" | "appeal" | "x402" | "recovery" | "transfer" | "guardians" | "deskrecovery";
export const ALL_SCENARIOS: Scenario[] = ["normal", "liar", "noshow", "hide", "refund", "hiddentest", "repaid", "people", "escrow", "ownership", "multisig", "upgrade", "identity", "private", "location", "appeal", "x402", "recovery", "transfer", "guardians"];
/** Scenarios that need the API started a special way, so a run of everything leaves them out (each says how to start it). */
export const OPTIONAL_SCENARIOS: Scenario[] = ["deskrecovery"];

/** A real, tiny PNG (1x1). A person's phone would send a camera photo here. */
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

interface Person {
  label: string;
  passkey: SoftwarePasskey;
  credentialId: string;
  account: string;
  /** 1: one passkey, no recovery (made before recovery existed). 2: up to five passkeys and a recovery code. */
  version: 1 | 2;
}

/**
 * Three software passkeys (two checkers and a requester), kept between runs so the "people" zone does
 * not fill up with a new pair on every run. A software passkey produces the same bytes a device does,
 * so the passkey account contract cannot tell the difference. Testnet keys, in the ignored state folder.
 */
async function loadPeople(d: Driver): Promise<Person[]> {
  const file = join(STATE_DIR, "people.json");
  const saved = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { label: string; pem: string; credentialId: string }[]) : [];
  const out: Person[] = [];
  for (const label of ["person 1", "person 2", "requester"]) {
    const old = saved.find((x) => x.label === label);
    const passkey = new SoftwarePasskey(old?.pem);
    const credentialId = old?.credentialId ?? toBase64Url(randomBytes(32));
    const r = await d.http("POST", "/v1/passkeys/register", { credential_id: credentialId, public_key: passkey.publicKey.toString("hex") });
    out.push({ label, passkey, credentialId, account: r.account as string, version: r.version === 1 ? 1 : 2 });
  }
  writeFileSync(file, JSON.stringify(out.map((p) => ({ label: p.label, pem: p.passkey.exportPrivate(), credentialId: p.credentialId })), null, 2), { mode: 0o600 });
  return out;
}

export async function runScenario(d: Driver, which: Scenario): Promise<ScenarioResult> {
  const t0 = Date.now();
  const notes: string[] = [];
  const extra: { kind: string; hash: string; url: string }[] = [];
  const failures: string[] = [];
  /** Record what was checked; a false one fails the scenario. */
  const check = (ok: boolean, what: string) => {
    notes.push(`${ok ? "OK" : "FAILED"}: ${what}`);
    if (!ok) failures.push(what);
  };
  const tx = (kind: string, hash: string) => extra.push({ kind, hash, url: EXPLORER + hash });
  const expectFail = async (label: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (e) {
      // A call refused in simulation carries the contract's error. One refused on chain is a failed transaction.
      const why = (e instanceof Error ? e.message : String(e)).split("\n")[0]!;
      const failedTx = /transaction ([0-9a-f]{64}) FAILED/.exec(why);
      notes.push(`OK: ${label}: refused (${failedTx ? `it failed on chain, transaction ${failedTx[1]}` : why.slice(0, 110)})`);
      return;
    }
    notes.push(`FAILED: "${label}" should have been refused, but it went through`);
    failures.push(label);
  };

  await retry("requester funds", () => d.ensureFunds());
  await retry("reset", () => d.reset());
  await sleep(1000);
  // The demo zone is open to anyone. A person on duty there can be drawn like any checker, and a
  // person who does not answer changes who is paid what. Say so, so a surprise explains itself.
  const others = ((await d.http("GET", "/v1/checkers").catch(() => ({ checkers: [] }))).checkers as { simulated: boolean; available: boolean; suspended: boolean; zone: number; name: string }[]).filter((c) => !c.simulated && c.available && !c.suspended && c.zone === d.s.zones[0]!.id);
  if (others.length > 0 && which !== "people") notes.push(`NOTE: ${others.length} account(s) that are not simulated are on duty in ${d.s.zones[0]!.name} and may be picked: ${others.map((c) => c.name).join(", ")}`);
  const before = await retry("balances", () => d.balances());
  const rules = await d.chain.getRules();
  const fee = DEMO_FEE;
  const stake = fee * BigInt(rules.stakeMultiple);
  const cut = bpsOf(fee, rules.protocolFeeBps);
  const wrong = bpsOf(stake, rules.wrongBps);
  const noShow = bpsOf(stake, rules.noShowBps);
  const testFail = bpsOf(stake, rules.testFailBps);
  const u = (v: bigint | string) => `${formatUnits(BigInt(v))} ${d.s.tokenCode}`;
  const each = (pot: bigint) => pot / 2n;

  let id = "";
  let final: Snapshot | null = null;

  /** Checks shared by every scenario that reaches an answer. */
  const checkResult = async (ended: Snapshot, truth: boolean, pot: bigint) => {
    // The last checker stores its picture a moment after its answer lands, and the API's index of who was paid
    // can trail the chain by a few seconds; give both that moment. If they never show, check what is there NOW
    // (not the snapshot taken when the check ended), so a failure names what is really missing.
    const settled = (x: Snapshot) => x.slots.filter((sl) => sl.state === "Revealed").every((sl) => sl.evidence_url) && (pot === 0n || x.slots.filter((sl) => sl.state === "Revealed" && sl.answer === x.answer).every((sl) => BigInt(sl.paid) > 0n));
    const snap = await d.waitFor(ended.id, settled, 40, "every picture to be stored and the winners' payments to be indexed").catch(() => d.snapshot(ended.id));
    final = snap;
    check(snap.status === "Final", `the check is final (status ${snap.status})`);
    check(snap.answer === (truth ? "yes" : "no"), `the answer on chain is ${truth ? "YES" : "NO"}, ${which === "people" ? "what both people answered" : "the made-up truth for this place"} (got ${snap.answer})`);
    check((await d.chain.view<boolean | null>("is_yes", bytes(Buffer.from(snap.id, "hex")))) === truth, "another contract reading is_yes() gets the same answer");
    const winners = snap.slots.filter((s) => s.state === "Revealed" && s.answer === snap.answer);
    check(winners.length === 2, `exactly two checkers match the result (${winners.map((w) => w.name).join(", ")})`);
    const paid = winners.map((w) => BigInt(w.paid));
    check(paid.reduce((a, b) => a + b, 0n) === pot && paid.every((p) => p === each(pot) || p === pot - each(pot)), `they shared ${u(pot)}: ${paid.map(u).join(" and ")}`);
    const res = await d.http("GET", `/v1/results/${snap.id}`);
    check(res.status === "final" && res.answer === snap.answer && Boolean(res.proof?.tx), `GET /v1/results gives the app the same answer with the transaction that settled it`);
    for (const s of snap.slots.filter((x) => x.state === "Revealed")) {
      const r = s.evidence_url ? await fetch(`${d.apiUrl}${s.evidence_url}`) : null;
      const body = r?.ok ? Buffer.from(await r.arrayBuffer()) : null;
      const good = Boolean(body) && createHash("sha256").update(body!).digest("hex") === s.evidence_hash;
      check(good, `${s.name}'s picture is stored and its SHA-256 is the hash it revealed on chain${good && r!.headers.get("content-type")?.includes("svg") ? ` (a simulated picture showing code ${s.code}: ${body!.toString("utf8").includes(s.code) ? "present" : "MISSING"})` : ""}`);
    }
  };

  switch (which) {
    case "normal": {
      const place = demoPlace("depot-3")!;
      const a = await d.ask({ place_id: place.id, scenario: "honest" });
      id = a.id;
      tx("create_check (requester)", a.createTx);
      final = await d.waitEnd(id, 150);
      await checkResult(final, place.truth, fee - cut);
      check(final.slots.length === 2, "only the two picked checkers were needed");
      break;
    }
    case "liar": {
      const place = demoPlace("plot-14")!;
      const a = await d.ask({ place_id: place.id, scenario: "one_lies" });
      id = a.id;
      tx("create_check (requester)", a.createTx);
      await d.waitFor(id, (s) => s.status === "Deciding" || s.status === "Final", 150, "the answers to differ");
      final = await d.waitEnd(id, 200);
      await checkResult(final, place.truth, fee - cut + wrong);
      const liar = final.slots.find((s) => s.state === "Revealed" && s.answer !== final!.answer);
      check(Boolean(liar) && BigInt(liar!.lost) === wrong && BigInt(liar!.paid) === 0n, `the checker who lied (${liar?.name}) lost ${u(wrong)} and was paid nothing`);
      check(final.slots.length === 3 && final.slots[2]!.sealed_round === false, "a third checker was picked and answered in the open");
      break;
    }
    case "noshow": {
      const place = demoPlace("borehole-7")!;
      const a = await d.ask({ place_id: place.id, scenario: "one_absent" });
      id = a.id;
      tx("create_check (requester)", a.createTx);
      notes.push(`waiting out the ${rules.sealWindow}s the checkers have to seal`);
      final = await d.waitEnd(id, Number(rules.sealWindow) + 200);
      await checkResult(final, place.truth, fee - cut + noShow);
      const gone = final.slots.find((s) => s.state === "NoShow");
      check(Boolean(gone) && BigInt(gone!.lost) === noShow, `the checker who stayed away (${gone?.name}) was charged ${u(noShow)}`);
      check(final.slots.length === 3 && final.slots[2]!.sealed_round === true, "its replacement joined the sealed round, so the two answers stayed independent");
      check(gone?.off_duty === true && final.timeline.some((t) => t.name === "no_show" && /taken off duty/.test(t.text)), "the contract took it off duty in the same step, so it is not drawn for the next check either");
      // Coming back is the checker's own step. A person presses a button; the simulated checker does it by itself.
      const back = gone ? await retry("back on duty", async () => ((await d.chain.getChecker(gone.checker))?.available ? true : Promise.reject(new Error("still off duty"))), 8).catch(() => false) : false;
      check(back, `${gone?.name} put itself back on duty afterwards`);
      break;
    }
    case "hide": {
      const place = demoPlace("depot-3")!;
      const a = await d.ask({ place_id: place.id, scenario: "one_hides" });
      id = a.id;
      tx("create_check (requester)", a.createTx);
      final = await d.waitEnd(id, Number(rules.sealWindow) + Number(rules.revealWindow) + 200);
      await checkResult(final, place.truth, fee - cut + wrong);
      const hid = final.slots.find((s) => s.state === "NoShow");
      check(Boolean(hid) && BigInt(hid!.lost) === wrong && hid!.off_duty === true, `the checker who sealed and hid its answer (${hid?.name}) was charged ${u(wrong)}, the same as a wrong answer, and taken off duty`);
      check(final.timeline.some((t) => t.name === "no_show" && /never opened/.test(t.text)), "the timeline says it sealed an answer and never opened it");
      break;
    }
    case "refund": {
      // Only two checkers on duty, and one of them stays away: nobody is left to replace it.
      const place = demoPlace("plot-14")!;
      await d.duty({ zone: place.zone, keep: 2, hold: true });
      notes.push("two simulated checkers were sent off duty for this run, leaving two");
      await sleep(8000);
      try {
        const a = await d.ask({ place_id: place.id, scenario: "one_absent" });
        id = a.id;
        tx("create_check (requester)", a.createTx);
        final = await d.waitEnd(id, Number(rules.sealWindow) + 200);
      } finally {
        await d.reset();
      }
      check(final.status === "Refunded" && final.answer === null, `no answer was reached and the check was refunded (status ${final.status})`);
      const refunded = final.timeline.find((t) => t.name === "refunded");
      check(Boolean(refunded) && refunded!.text.includes(formatUnits(fee + noShow)), `the requester got ${u(fee + noShow)}: the fee plus the no-show penalty ("${refunded?.text}")`);
      const absent = final.slots.find((s) => s.state === "NoShow");
      check(absent?.off_duty === true, `the checker who stayed away (${absent?.name}) was taken off duty as well as charged`);
      const sealed = final.slots.find((s) => s.state !== "NoShow");
      check(Boolean(sealed) && BigInt(sealed!.lost) === 0n && !sealed!.stake_held, `the checker who did seal (${sealed?.name}) lost nothing and has its stake back`);
      check((await d.chain.view<boolean | null>("is_yes", bytes(Buffer.from(id, "hex")))) == null, "is_yes() gives no answer for a refunded check");
      break;
    }
    case "hiddentest":
    case "repaid": {
      // The examiner asks a hidden test through the public API. Nothing marks it until it is opened.
      const place = demoPlace(which === "hiddentest" ? "depot-3" : "plot-14")!;
      const insuranceBefore = (await d.chain.getTotals()).insurance;
      const r = await d.http("POST", "/demo/hidden-test", { place_id: place.id, scenario: which === "hiddentest" ? "both_lie" : "liar_wins" });
      id = r.check_id as string;
      const settled = await d.waitFor(id, (s) => s.status === "Final", 200, "the wrong answer to win");
      check(settled.answer === (place.truth ? "no" : "yes"), `the liars won: the answer on chain is ${settled.answer?.toUpperCase()}, which is wrong`);
      if (!settled.test) check(true, "until the examiner opens it, nothing on chain or in the API marks this check as a test");
      final = await d.waitFor(id, (s) => s.test !== null, 120, "the examiner to open the hidden test");
      check(final.test!.known === (place.truth ? "yes" : "no") && final.test!.failed === 2, `the examiner opened the seal: known answer ${final.test!.known.toUpperCase()}, ${final.test!.failed} checkers failed`);
      const liars = final.slots.filter((s) => s.state === "Revealed" && s.answer !== final!.test!.known);
      check(liars.length === 2 && liars.every((l) => BigInt(l.lost) === testFail), `each of the two liars lost its whole stake for the job, ${u(testFail)} (${liars.map((l) => l.name).join(", ")})`);
      const insurance = (await d.chain.getTotals()).insurance - insuranceBefore;
      if (which === "hiddentest") {
        check(insurance === 2n * testFail, `the insurance pool grew by ${u(2n * testFail)}`);
      } else {
        const honest = final.slots.find((s) => s.state === "Revealed" && s.answer === final!.test!.known);
        check(Boolean(honest) && BigInt(honest!.lost) === 0n, `the honest checker (${honest?.name}) lost the vote and ${u(wrong)}, and got it back when the test was opened`);
        check(final.timeline.some((t) => t.name === "repaid"), "the timeline shows the repayment");
        check(insurance === 2n * testFail - wrong, `the insurance pool grew by ${u(2n * testFail - wrong)}: what the liars lost, less the repayment`);
      }
      check(final.stakes_released, "stakes were released when the test was opened");
      break;
    }
    case "people": {
      // No simulated checker here. Three passkey accounts do what three people's phones would do, through
      // the same public API as the web app: they hold no XLM, and every fee is paid by the sponsor.
      const zone = d.s.zones[1]!.id;
      const [p1, p2, asker] = (await loadPeople(d)) as [Person, Person, Person];
      const sponsored = async (p: Person, body: Record<string, unknown>) => {
        const prep = await d.http("POST", "/v1/sponsored/prepare", { ...body, caller: p.account });
        const signatures = (prep.signers as { index: number; payload: string }[]).map((sg) => ({ index: sg.index, signature_scval: (p.version === 2 ? passkeySignatureV2ScVal(credentialKeyId(p.credentialId), p.passkey.assert(Buffer.from(sg.payload, "hex"))) : passkeySignatureScVal(p.passkey.assert(Buffer.from(sg.payload, "hex")))).toXDR("base64") }));
        return d.http<{ hash: string; fee_paid_by: string }>("POST", "/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until, signatures });
      };
      notes.push(`passkey accounts: ${p1.account}, ${p2.account} (checkers) and ${asker.account} (requester)`);

      // Signing in: a signature over a one-time challenge, checked against the key the account holds on chain.
      const { challenge } = await d.http("POST", "/v1/passkeys/challenge", {});
      const a = p1.passkey.assert(Buffer.from(challenge, "base64url"));
      const login = await d.http("POST", "/v1/passkeys/login", { credential_id: p1.credentialId, challenge, authenticator_data: toBase64Url(a.authenticatorData), client_data_json: toBase64Url(a.clientDataJson), signature: toBase64Url(a.signature) });
      check(login.account === p1.account, "signing in with the passkey opens the account that passkey controls");
      const c2 = (await d.http("POST", "/v1/passkeys/challenge", {})).challenge as string;
      const bad = p2.passkey.assert(Buffer.from(c2, "base64url"));
      await expectFail("signing in to person 1's account with person 2's passkey", () => d.http("POST", "/v1/passkeys/login", { credential_id: p1.credentialId, challenge: c2, authenticator_data: toBase64Url(bad.authenticatorData), client_data_json: toBase64Url(bad.clientDataJson), signature: toBase64Url(bad.signature) }));

      for (const p of [p1, p2, asker]) await d.http("POST", "/demo/wallet/fund", { public: p.account }).catch(() => null);
      for (const p of [p1, p2]) {
        let me = await d.chain.getChecker(p.account);
        if (!me) {
          // The contract has an ID desk: a person needs its signed statement to join. (The demo's desk checks nothing.)
          const att = await d.http("POST", "/v1/identity/attest", { account: p.account, document: `scenario-${p.label}` });
          const proof = { identity: att.identity, expires_at: att.expires_at, attestation: att.attestation };
          tx(`register_checker (${p.label}, passkey, with the ID desk's statement, fee sponsored)`, (await sponsored(p, { action: "register_checker", zone, proof })).hash);
          me = (await d.chain.getChecker(p.account))!;
        }
        if (me.deposit - me.reserved < stake) tx(`deposit (${p.label}, passkey, fee sponsored)`, (await sponsored(p, { action: "deposit", amount: (5n * stake).toString() })).hash);
        if (!me.available) await sponsored(p, { action: "set_available", available: true });
      }

      const wallets = await Promise.all([p1, p2].map((p) => d.chain.tokenBalance(d.s.tokenId, p.account)));
      try {
        const draft = await d.http("POST", "/v1/checks", { requester: asker.account, zone, place: "Our own shop front, Yaba (a test)", question: "Is the shutter open?", fee: fee.toString(), consent: true });
        id = draft.check_id as string;
        const created = await sponsored(asker, { action: "create_check", check_id: id });
        tx("create_check (requester's passkey; the sponsor paid the fee)", created.hash);
        check(created.fee_paid_by === d.s.sponsor.public, "the sponsor paid the network fee, so the passkey account needs no XLM");

        // Each "person" takes a photo, seals an answer bound to that photo, and keeps the salt.
        const sealed = new Map<string, { salt: Buffer; photo: Buffer }>();
        for (const p of [p1, p2]) {
          // A phone asks again every few seconds; the API's index can trail the chain by a moment, so ask the same way.
          const jobOf = async () => ((await d.http("GET", `/v1/checkers/${p.account}/jobs`)).jobs as { check_id: string; todo: string; code: string }[]).find((j) => j.check_id === id);
          let job = await jobOf().catch(() => undefined);
          for (let i = 0; i < 20 && job?.todo !== "seal"; i++) {
            await sleep(2000);
            job = await jobOf().catch(() => undefined);
          }
          check(job?.todo === "seal" && /^[A-HJ-NP-Z2-9]{6}$/.test(job.code), `${p.label} sees the job with its one-time code (${job?.code})`);
          const photo = Buffer.concat([TINY_PNG, Buffer.from(`\ncode ${job?.code}`)]);
          const salt = randomBytes(32);
          const commitment = sealHash(Buffer.from(id, "hex"), p.account, true, salt, createHash("sha256").update(photo).digest());
          tx(`seal_answer (${p.label}'s passkey)`, (await sponsored(p, { action: "seal", check_id: id, commitment: commitment.toString("hex") })).hash);
          sealed.set(p.account, { salt, photo });
        }
        await d.waitFor(id, (s) => s.status === "Revealing", 60, "both answers to be sealed");
        // The photo stays on the "phone" until now: nobody, not even the API, saw it before both sealed.
        await expectFail("storing a photo that is not the one committed on chain", () => d.http("POST", "/v1/evidence", { check_id: id, checker: p1.account, data: TINY_PNG.toString("base64") }));
        for (const p of [p1, p2]) {
          const mine = sealed.get(p.account)!;
          const r = await d.http("POST", `/v1/checks/${id}/reveal`, { checker: p.account, yes: true, salt: mine.salt.toString("hex"), evidence_hash: createHash("sha256").update(mine.photo).digest("hex"), data: mine.photo.toString("base64") });
          tx(`reveal_answer (${p.label}; needs no signature, sent by the sponsor)`, r.hash);
          check(r.evidence_stored === true, `${p.label}'s photo was stored once its hash was on chain`);
        }
        final = await d.waitEnd(id, 60);
        await checkResult(final, true, fee - cut);
        const after = await Promise.all([p1, p2].map((p) => d.chain.tokenBalance(d.s.tokenId, p.account)));
        check(after.every((v, i) => v - wallets[i]! === each(fee - cut)), `each passkey account's balance rose by ${u(each(fee - cut))}`);
        check(final.slots.every((s) => !s.simulated && s.checker.startsWith("C")), "both checkers are passkey smart accounts (C…), not simulated checkers");
      } finally {
        // Off duty again, so these two are not picked for anyone else's check in this zone.
        for (const p of [p1, p2]) await sponsored(p, { action: "set_available", available: false }).catch(() => null);
      }
      break;
    }
    case "escrow": {
      // Another contract acts on a Landed answer. The example escrow (contracts/milestone-escrow) holds a
      // payment for a seller and releases it when Landed says yes, with one cross-contract call.
      const place = demoPlace("plot-14")!;
      const buyer = d.s.requester;
      const seller = d.s.testers[1]!;
      // A third account, neither buyer nor seller, deploys the escrow and settles it. Not a keeper's
      // account: a running keeper sends its own transactions and the two would race for sequence numbers.
      const third = d.s.testers[0]!;
      const price = 25n * ONE;
      const escrowId = await deployWasm(rpcServer(), third, "milestone_escrow", []);
      notes.push(`example escrow contract ${escrowId}`);
      extra.push({ kind: "example escrow contract deployed", hash: escrowId, url: `https://stellar.expert/explorer/testnet/contract/${escrowId}` });
      const escrow = new LandedChain(d.s.network.rpc, d.s.network.passphrase, escrowId);
      escrow.setViewSource(d.s.keeper.public);
      // The buyer asks (a draft gives the check its id), locks the price against that id, then signs the check.
      const draft = await d.http("POST", "/v1/checks", { requester: buyer.public, zone: place.zone, place: place.place, place_id: place.id, question: place.question, fee: fee.toString(), consent: true, scenario: "honest" });
      id = draft.check_id as string;
      const sellerBefore = await d.chain.tokenBalance(d.s.tokenId, seller.public);
      tx(`escrow.open: the buyer locks ${u(price)} for the seller against this check`, (await escrow.invoke(buyer.secret, "open", addr(buyer.public), addr(seller.public), addr(d.s.tokenId), i128(price), addr(d.s.contractId), bytes(Buffer.from(id, "hex")))).hash);
      await expectFail("settling the escrow before the question has even been asked", () => escrow.invoke(third.secret, "settle", bytes(Buffer.from(id, "hex"))));
      const built = await d.http("POST", "/v1/actions/tx", { action: "create_check", check_id: id, caller: buyer.public });
      tx("create_check (the buyer asks Landed)", (await d.http("POST", "/v1/transactions", { xdr: d.sign(built.xdr, buyer.secret) })).hash);
      await expectFail("settling the escrow while the checkers are still out", () => escrow.invoke(third.secret, "settle", bytes(Buffer.from(id, "hex"))));
      final = await d.waitEnd(id, 150);
      await checkResult(final, place.truth, fee - cut);
      // The answer is final, but the buyer could still appeal it, so the escrow waits until it cannot change.
      await expectFail("settling the escrow while an appeal could still replace the answer", () => escrow.invoke(third.secret, "settle", bytes(Buffer.from(id, "hex"))));
      notes.push(`waiting out the ${rules.holdPeriod}s in which the buyer could still appeal`);
      await d.waitFor(id, (s) => s.settled === true, Number(rules.holdPeriod) + 120, "the answer to be settled");
      // Anyone can settle: here the third account.
      tx("escrow.settle: the escrow reads Landed's answer and pays the seller", (await escrow.invoke(third.secret, "settle", bytes(Buffer.from(id, "hex")))).hash);
      const got = (await d.chain.tokenBalance(d.s.tokenId, seller.public)) - sellerBefore;
      check(got === price, `the seller received ${u(price)} from the escrow, released by Landed's YES (got ${u(got)})`);
      const state = await escrow.view<{ outcome: unknown }>("get", bytes(Buffer.from(id, "hex")));
      check(String(Array.isArray(state.outcome) ? state.outcome[0] : state.outcome) === "PaidSeller", "the escrow records that it paid the seller");
      await expectFail("settling the same escrow twice", () => escrow.invoke(third.secret, "settle", bytes(Buffer.from(id, "hex"))));
      break;
    }
    case "ownership": {
      // OpenZeppelin Ownable and Pausable, on chain. Pause must stop NEW checks only, and ownership
      // must move in two steps. A tester account stands in for the new owner (not a keeper's account:
      // a running keeper sends its own transactions and the two would race for sequence numbers).
      const admin = d.s.admin;
      const other = d.s.testers[0]!;
      const view = async <T,>(m: string): Promise<T> => d.chain.view<T>(m);
      const step = async (label: string, who: KeyPair, method: string, ...args: Parameters<LandedChain["invoke"]>[2][]) => {
        const r = await d.chain.invoke(who.secret, method, ...args);
        tx(label, r.hash);
        return r;
      };
      check((await view<string | null>("get_owner")) === admin.public, "the contract's owner is the admin account");
      const place = demoPlace("borehole-7")!;
      const a = await d.ask({ place_id: place.id, scenario: "one_lies" });
      id = a.id;
      tx("create_check (requester)", a.createTx);
      await step("pause (owner)", admin, "pause", addr(admin.public));
      check(await view<boolean>("paused"), "paused() is true");
      await expectFail("a new check while paused", () => d.ask({ place_id: place.id }));
      // The check that was already running finishes while paused: answers, a third checker, the slash and the payments.
      final = await d.waitEnd(id, 200);
      await checkResult(final, place.truth, fee - cut + wrong);
      check(await view<boolean>("paused"), "the contract was still paused when that check finished");
      await step("unpause (owner)", admin, "unpause", addr(admin.public));
      await expectFail("pause by a non-owner", () => d.chain.invoke(other.secret, "pause", addr(other.public)));
      await expectFail("renounce_ownership", () => d.chain.invoke(admin.secret, "renounce_ownership"));
      await step("transfer_ownership (offer; nothing changes yet)", admin, "transfer_ownership", addr(other.public), u32((await d.chain.latestLedger()) + 200));
      check((await view<string | null>("get_owner")) === admin.public, "the owner does not change until the offer is accepted");
      await step("accept_ownership (new owner)", other, "accept_ownership");
      check((await view<string | null>("get_owner")) === other.public, "the new owner is in place after accepting");
      await expectFail("pause by the OLD owner", () => d.chain.invoke(admin.secret, "pause", addr(admin.public)));
      await step("transfer_ownership back (new owner offers)", other, "transfer_ownership", addr(admin.public), u32((await d.chain.latestLedger()) + 200));
      await step("accept_ownership (original owner)", admin, "accept_ownership");
      check((await view<string | null>("get_owner")) === admin.public, "ownership is back with the admin account");
      notes.push(`contract version ${await view<number>("version")}`);
      break;
    }
    case "multisig": {
      // Own the contract with a 2-of-3 multisig account and use it. The keys are saved before ownership
      // moves (STATE_DIR/multisig.json) so a run that dies halfway can still hand it back.
      // The admin account pays the fees. It must not be an account a running service sends from: the
      // keeper's account was used here before, its own transactions raced these for sequence numbers,
      // and a transaction signed by the multisig was dropped by the network.
      const admin = d.s.admin;
      const feePayer = d.s.admin;
      const { file, txs: adoption } = await adoptMultisig(d.chain, admin, feePayer, { signers: 3, threshold: 2 });
      for (const t of adoption) tx(t.kind, t.hash);
      notes.push(`multisig account ${file.contractId}: 2 of 3 ed25519 keys; it now owns the contract`);
      const keys = file.signers.map((k) => Keypair.fromSecret(k.secret));
      const as = (ks: Keypair[], method: string, ...a: any[]) => invokeAsMultisig(d.chain, feePayer, file.contractId, ks, method, ...a);
      try {
        await expectFail("pause with ONE of the three keys", () => as([keys[0]!], "pause", addr(file.contractId)));
        await expectFail("pause by the old admin key", () => d.chain.invoke(admin.secret, "pause", addr(admin.public)));
        await expectFail("pause signed twice by the SAME key", () => as([keys[1]!, keys[1]!], "pause", addr(file.contractId)));
        tx("pause: signed by keys 1 and 3", (await as([keys[0]!, keys[2]!], "pause", addr(file.contractId))).hash);
        check(await d.chain.view<boolean>("paused"), "the multisig paused the contract");
        tx("unpause: signed by keys 2 and 3", (await as([keys[1]!, keys[2]!], "unpause", addr(file.contractId))).hash);
        check(!(await d.chain.view<boolean>("paused")), "and unpaused it");
      } finally {
        // Always hand ownership back, even if a step above failed, so the contract is never left stranded.
        for (const t of await handBackFromMultisig(d.chain, file, admin, feePayer)) tx(t.kind, t.hash);
        if (await d.chain.view<boolean>("paused").catch(() => false)) tx("unpause (cleanup)", (await d.chain.invoke(admin.secret, "unpause", addr(admin.public))).hash);
      }
      check((await d.chain.view<string | null>("get_owner")) === admin.public, "ownership is back with the admin account");
      break;
    }
    case "upgrade": {
      // The upgrade timelock, on the live contract. The code announced is the code ALREADY running, so
      // nothing changes: this shows that an upgrade must be announced, cannot run before the delay, and
      // can be cancelled. It does not show a migration.
      const admin = d.s.admin;
      const other = d.s.testers[0]!;
      const running = Buffer.from(d.s.wasmHash, "hex");
      const pending = () => d.chain.view<{ wasm_hash: Uint8Array; executable_at: bigint } | undefined>("get_pending_upgrade");
      if (await pending()) tx("cancel_upgrade (left announced by an interrupted run)", (await d.chain.invoke(admin.secret, "cancel_upgrade")).hash);
      const delay = Number(await d.chain.view<bigint>("get_upgrade_delay"));
      const version = Number(await d.chain.view<number>("version"));
      notes.push(`upgrade delay ${delay}s, contract version ${version}, code ${d.s.wasmHash}`);
      check(!(await pending()), "no upgrade is announced to begin with");
      await expectFail("an upgrade announced by an account that is not the owner", () => d.chain.invoke(other.secret, "propose_upgrade", bytes(running)));
      tx("propose_upgrade (owner): the code hash and the earliest time are now public", (await d.chain.invoke(admin.secret, "propose_upgrade", bytes(running))).hash);
      const first = await pending();
      check(Boolean(first) && Buffer.from(first!.wasm_hash).equals(running) && Number(first!.executable_at) >= (await d.chain.chainTime()) + delay - 15, `anyone can read what is coming and when: not before ${first ? new Date(Number(first.executable_at) * 1000).toISOString() : "?"}`);
      await expectFail("running the upgrade before the delay is over", () => d.chain.invoke(admin.secret, "execute_upgrade"));
      await expectFail("announcing a second upgrade while one is pending", () => d.chain.invoke(admin.secret, "propose_upgrade", bytes(running)));
      tx("cancel_upgrade (owner)", (await d.chain.invoke(admin.secret, "cancel_upgrade")).hash);
      check(!(await pending()), "the owner can withdraw an announced upgrade");
      await expectFail("running an upgrade that was cancelled", () => d.chain.invoke(admin.secret, "execute_upgrade"));

      tx("propose_upgrade (owner), again", (await d.chain.invoke(admin.secret, "propose_upgrade", bytes(running))).hash);
      const due = Number((await pending())!.executable_at);
      notes.push(`waiting out the ${delay}s delay`);
      for (;;) {
        const left = due - (await d.chain.chainTime());
        if (left < 0) break;
        await sleep(Math.min(10_000, (left + 1) * 1000));
      }
      await expectFail("running the upgrade by an account that is not the owner", () => d.chain.invoke(other.secret, "execute_upgrade"));
      tx("execute_upgrade (owner), after the delay", (await d.chain.invoke(admin.secret, "execute_upgrade")).hash);
      check(!(await pending()), "nothing is pending after it ran");
      const [rulesAfter, totals] = [await d.chain.getRules(), await d.chain.getTotals()];
      check(Number(await d.chain.view<number>("version")) === version && rulesAfter.stakeMultiple === rules.stakeMultiple && totals.deposits > 0n, `the contract still answers, with its rules and its ${u(totals.deposits)} of deposits in place`);
      // And it still works: one honest check, start to finish.
      const place = demoPlace("depot-3")!;
      const a = await d.ask({ place_id: place.id, scenario: "honest" });
      id = a.id;
      tx("create_check (requester), after the upgrade", a.createTx);
      final = await d.waitEnd(id, 150);
      await checkResult(final, place.truth, fee - cut);
      break;
    }
    case "identity": {
      // One person, one checker account. The contract trusts one key (the ID desk) to say which identity
      // belongs to which account. The demo's desk is SIMULATED: it checks nothing, so what is shown here
      // is what the CONTRACT enforces whoever the desk is.
      const zone = d.s.zones[0]!.id;
      const info = await d.http("GET", "/v1/identity");
      check(info.required === true && info.desk.simulated === true, "the contract has an ID desk set (a simulated one), so joining needs its signed statement");
      const fresh = async (label: string): Promise<Keypair> => {
        const kp = Keypair.random();
        await retry(`friendbot (${label})`, () => friendbot(kp.publicKey(), rpcServer()));
        return kp;
      };
      const act = async (kp: Keypair, body: Record<string, unknown>) => {
        const built = await d.http("POST", "/v1/actions/tx", { ...body, caller: kp.publicKey() });
        return d.http<{ hash: string }>("POST", "/v1/transactions", { xdr: d.sign(built.xdr, kp.secret()) });
      };
      const person = await fresh("person");
      const twin = await fresh("second account of the same person");
      const number = `scenario-${randomBytes(5).toString("hex")}`;
      notes.push(`two new testnet accounts: ${person.publicKey()} and ${twin.publicKey()}; the made-up ID number is hashed by the desk and never shown`);

      await expectFail("joining without the ID desk's statement", () => act(person, { action: "register_checker", zone }));
      const att = await d.http("POST", "/v1/identity/attest", { account: person.publicKey(), document: number });
      check(/^[0-9a-f]{64}$/.test(att.identity) && !att.identity.includes(number), "the desk signed a hash of the ID number, not the number");
      const proof = { identity: att.identity, expires_at: att.expires_at, attestation: att.attestation };
      tx("register_checker (with the desk's signed statement)", (await act(person, { action: "register_checker", zone, proof })).hash);
      const me = await d.chain.getChecker(person.publicKey());
      check(me !== null && me.identity === att.identity && me.identityExpires > BigInt(Math.floor(Date.now() / 1000)), "the contract recorded the identity and when the statement runs out");

      await expectFail("the desk signing the same ID number for a second account", () => d.http("POST", "/v1/identity/attest", { account: twin.publicKey(), document: number }));
      await expectFail("the second account using the first account's signed statement", () => act(twin, { action: "register_checker", zone, proof }));
      await expectFail("the first account joining a second time", () => act(person, { action: "register_checker", zone, proof }));

      const rev = await fetch(`${d.apiUrl}/internal/identity/revoke`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${d.s.internalToken}` }, body: JSON.stringify({ identity: att.identity }) });
      const revoked = (await rev.json()) as { hash?: string; message?: string };
      check(rev.ok && Boolean(revoked.hash), `the desk withdrew the identity (${revoked.hash ? "signature relayed on chain" : revoked.message})`);
      if (revoked.hash) tx("revoke_identity (the desk's signature, relayed by anyone)", revoked.hash);
      const after = await d.chain.getChecker(person.publicKey());
      check(after?.suspended === true && after.available === false, "the account holding it was suspended and taken off duty at once");
      check(!(await d.chain.getZone(zone)).includes(person.publicKey()), "and it no longer holds a seat in the zone");
      await expectFail("going back on duty after the identity was withdrawn", () => act(person, { action: "set_available", available: true }));
      await expectFail("the contract's owner lifting a suspension that came from the desk", () => d.chain.invoke(d.s.admin.secret, "reinstate_checker", addr(person.publicKey())));
      await expectFail("the desk signing the withdrawn ID number for a new account", () => d.http("POST", "/v1/identity/attest", { account: twin.publicKey(), document: number }));
      break;
    }
    case "private": {
      // A private draw: nobody is picked when the question is asked. Each checker works out, from a hash
      // chain only it holds, whether it has a winning ticket. Those who do go, then take a seat and seal
      // in one call, so nobody can know who will answer, the requester included.
      const place = demoPlace("depot-3")!;
      const a = await d.ask({ place_id: place.id, scenario: "honest", private: true });
      id = a.id;
      tx("create_check (requester), private draw", a.createTx);
      const early = await d.snapshot(id);
      check(early.private_draw === true && early.slots.length === 0, `right after it was asked nobody was picked: the check has no checker on it (${early.slots.length})`);
      const onChain = await d.chain.getCheck(id);
      check(Boolean(onChain) && onChain!.privateDraw && onChain!.pool >= 2 && !/^0+$/.test(onChain!.seed), `the contract recorded how many checkers could hold a ticket (${onChain?.pool}) and a seed nobody could know before (${onChain?.seed.slice(0, 8)}…)`);
      final = await d.waitEnd(id, 260);
      await checkResult(final, place.truth, fee - cut);
      const claims = final.timeline.filter((t) => t.name === "claimed");
      check(claims.length === 2, `exactly two checkers took a seat (${claims.length} claimed events), and only then did the check show who they were`);
      check(final.slots.every((s) => s.sealed_round) && final.slots.every((s) => !s.off_duty), "every seat was a sealed-round seat; nobody was assigned by the contract");
      break;
    }
    case "location": {
      // A check can ask for the photo to be taken at the place. The contract refuses to open an answer whose
      // location is missing, too vague or too far. A phone's location can be faked: this is evidence, not proof.
      const place = demoPlace("plot-14")!;
      const where = { lat: place.lat, lon: place.lon, radius_m: 150 };
      const a = await d.ask({ place_id: place.id, scenario: "honest", location: where });
      tx("create_check (requester), photo must be taken within 150 m of the place", a.createTx);
      const first = await d.waitEnd(a.id, 200);
      check(first.geo?.radius_m === 150 && Math.abs((first.geo?.lat ?? 0) - place.lat) < 1e-6, "the place and its radius are part of the check (and of the hash of the question)");
      check(first.slots.filter((s) => s.state === "Revealed").every((s) => s.reading?.verdict === "near"), `both readings were near the place (${first.slots.map((s) => `${s.name}: ${s.reading ? `${s.reading.distance_m} m, good to ${s.reading.accuracy_m} m` : "none"}`).join("; ")})`);
      notes.push(`first check ${a.id} (both near)`);

      // Now one checker reports a location about six kilometres away.
      const b = await d.ask({ place_id: place.id, scenario: "honest", location: where });
      id = b.id;
      tx("create_check (requester), second check", b.createTx);
      const picked = await d.snapshot(id);
      const wanderer = picked.slots[0]!;
      await d.http("POST", `/demo/checks/${id}/plan`, { checker: wanderer.checker, behave: "far" });
      notes.push(`${wanderer.name} was told to report a location far from the place`);
      final = await d.waitEnd(id, Number(rules.sealWindow) + Number(rules.revealWindow) + Number(rules.decideWindow) + 200);
      await checkResult(final, place.truth, fee - cut + wrong);
      const refused = final.slots.find((s) => s.checker === wanderer.checker)!;
      check(refused.state === "NoShow" && refused.hid && BigInt(refused.lost) === wrong, `${wanderer.name}'s answer could not be opened (the contract refused its faraway location), so it was charged ${u(wrong)}, the same as one who hid its answer`);
      check(final.slots.filter((s) => s.state === "Revealed").every((s) => s.reading?.verdict === "near"), "the two answers that count both came from near the place");
      break;
    }
    case "appeal": {
      // The requester disputes an answer. Two liars agreed on a wrong answer, so they were paid. A panel of
      // three fresh checkers puts it right, and the people who lied pay for it.
      const place = demoPlace("depot-3")!; // the made-up truth is NO
      const requester = d.s.requester;
      const walletBefore = await d.chain.tokenBalance(d.s.tokenId, requester.public);
      const a = await d.ask({ place_id: place.id, scenario: "both_lie" });
      id = a.id;
      tx("create_check (requester)", a.createTx);
      const wrongFinal = await d.waitFor(id, (s) => s.status === "Final", 200, "the liars' answer to become final");
      check(wrongFinal.answer === "yes", "two checkers lied the same way: the answer on chain is YES, which is wrong, and they were paid");
      check(wrongFinal.can_appeal === true, "the requester is offered an appeal while the winners' stakes are held");
      const liars = wrongFinal.slots.filter((s) => s.state === "Revealed").map((s) => s.checker);

      await expectFail("an appeal by someone who did not ask", () => d.http("POST", "/v1/actions/tx", { action: "open_appeal", check_id: id, caller: d.s.testers[0]!.public }));
      const built = await d.http("POST", "/v1/actions/tx", { action: "open_appeal", check_id: id, caller: requester.public });
      const appealId = built.appeal_id as string;
      const sub = await d.http<{ hash: string }>("POST", "/v1/transactions", { xdr: d.sign(built.xdr, requester.secret) });
      tx(`open_appeal (the requester puts up the bond: ${u(fee * BigInt(rules.appealBondMultiple))})`, sub.hash);
      const open = await d.snapshot(id);
      check(open.appeal?.state === "Open" && open.appeal.appeal_check === appealId, "the appeal is open and points at its panel");
      await expectFail("releasing the winners' stakes while the appeal is open", () => d.chain.invoke(d.s.testers[0]!.secret, "release_stakes", bytes(Buffer.from(id, "hex"))));
      await expectFail("a second appeal of the same answer", () => d.http("POST", "/v1/actions/tx", { action: "open_appeal", check_id: id, caller: requester.public }));

      const panel = await d.waitEnd(appealId, 300);
      check(panel.status === "Final" && panel.answer === "no", `the panel of three said NO, the truth (status ${panel.status}, answer ${panel.answer})`);
      check(panel.slots.filter((s) => s.sealed_round).length >= 3 && panel.slots.every((s) => !liars.includes(s.checker)), "the panel is three checkers who answered nothing before: neither of the liars is on it");
      const settled = await d.waitFor(id, (s) => s.appeal?.state === "Overturned" && s.settled, 60, "the appeal to settle");
      final = settled;
      check(settled.answer === "no", "the answer on the first check was replaced by the panel's: NO");
      check((await d.chain.view<boolean | null>("is_yes", bytes(Buffer.from(id, "hex")))) === false, "another contract reading is_yes() now gets NO");
      const res = await d.http("GET", `/v1/results/${id}`);
      check(res.settled === true && res.appeal?.state === "Overturned", "GET /v1/results says the answer is settled and was overturned");
      const lost = settled.slots.filter((s) => liars.includes(s.checker)).map((s) => BigInt(s.lost));
      check(lost.length === 2 && lost.every((l) => l === wrong), `each liar lost ${u(wrong)}, half its stake, the usual price of a wrong answer`);
      // The panel's payouts are indexed a moment after its answer: wait for them rather than read them early.
      const paidPanel = await d.waitFor(appealId, (x) => x.slots.filter((s) => s.state === "Revealed").every((s) => BigInt(s.paid) > 0n), 40, "the panel's payments to be indexed").catch(() => panel);
      const earned = paidPanel.slots.filter((s) => s.state === "Revealed" && s.answer === "no").reduce((a2, s) => a2 + BigInt(s.paid), 0n);
      check(earned === 2n * wrong, `the panel shared exactly what the liars lost: ${u(2n * wrong)} (${u(earned)})`);
      const walletAfter = await d.chain.tokenBalance(d.s.tokenId, requester.public);
      check(walletBefore - walletAfter === fee, `the bond came back: the requester is down only the ${u(fee)} fee for the first answer (down ${u(walletBefore - walletAfter)})`);
      check(settled.stakes_released, "the stakes held for the first answer were released with the verdict");
      break;
    }
    case "x402": {
      // An agent buys a check with ONE web request, paying with x402 (the stock @x402 client) on testnet.
      // Landed's gateway fronts the fee and creates the check with the agent named as beneficiary.
      const place = demoPlace("plot-14")!;
      const agent = Keypair.random();
      const prep = await d.http("POST", "/demo/wallet/prepare", { public: agent.publicKey() });
      if (prep.needs_trustline) await d.http("POST", "/v1/transactions", { xdr: d.sign(prep.xdr, agent.secret()) });
      await d.http("POST", "/demo/wallet/fund", { public: agent.publicKey() });
      const agentBefore = await d.chain.tokenBalance(d.s.tokenId, agent.publicKey());
      const gatewayBefore = await d.chain.tokenBalance(d.s.tokenId, d.s.gateway.public);
      notes.push(`a new testnet agent account ${agent.publicKey()} with ${u(agentBefore)}; the gateway is ${d.s.gateway.public}`);
      const body = { question: place.question, place: place.place, zone: place.zone, place_id: place.id, consent: true, fee: fee.toString() };
      const url = `${d.apiUrl}/v1/agent/checks`;
      const post = (b: unknown, f: typeof fetch = fetch) => f(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });

      const bad = await post({ ...body, consent: false });
      check(bad.status === 400, "a request that cannot be served (no consent) is refused with 400 before any price is named");
      const first = await post(body);
      check(first.status === 402 && Boolean(first.headers.get("PAYMENT-REQUIRED")), "asking without paying is answered 402, with the price in the PAYMENT-REQUIRED header");
      const required = JSON.parse(Buffer.from(first.headers.get("PAYMENT-REQUIRED")!, "base64").toString("utf8")) as { accepts: { scheme: string; network: string; asset: string; payTo: string; amount: string }[] };
      const want = required.accepts[0]!;
      check(want.scheme === "exact" && want.network === "stellar:testnet" && want.asset === d.s.tokenId && want.payTo === d.s.gateway.public && want.amount === fee.toString(), `the price is the stock x402 'exact' scheme: ${u(want.amount)} of the test token to the gateway account`);

      const pay = wrapFetchWithPayment(fetch, buildPayingClient({ secret: agent.secret(), tokenId: d.s.tokenId, cap: 10n * ONE, rpcUrl: d.s.network.rpc }));
      const paid = await post(body, pay);
      const j = (await paid.json()) as { check_id?: string; explorer_url?: string; message?: string };
      check(paid.status === 200 && Boolean(j.check_id), `the stock x402 client paid and got the check back in the same call (HTTP ${paid.status}${j.message ? `: ${j.message}` : ""})`);
      id = j.check_id!;
      const receipt = paid.headers.get("PAYMENT-RESPONSE") ? (JSON.parse(Buffer.from(paid.headers.get("PAYMENT-RESPONSE")!, "base64").toString("utf8")) as { success: boolean; transaction: string; payer: string }) : null;
      check(receipt?.success === true && receipt.payer === agent.publicKey(), "the PAYMENT-RESPONSE header is a settlement receipt naming the agent as payer");
      if (receipt?.transaction) tx("x402 settlement: the agent's payment of the fee to the gateway", receipt.transaction);
      if (j.explorer_url) tx("create_check (signed by the gateway, which fronted the fee)", j.explorer_url.split("/").pop()!);
      final = await d.waitEnd(id, 200);
      await checkResult(final, place.truth, fee - cut);
      const ck = await d.chain.getCheck(id);
      check(ck?.requester === d.s.gateway.public && ck?.beneficiary === agent.publicKey(), "on chain the gateway signed as requester and the agent is named beneficiary, so refunds and appeals go to the agent");
      const agentAfter = await d.chain.tokenBalance(d.s.tokenId, agent.publicKey());
      const gatewayAfter = await d.chain.tokenBalance(d.s.tokenId, d.s.gateway.public);
      check(agentBefore - agentAfter === fee, `the agent paid exactly the fee, ${u(fee)}, and nothing else (down ${u(agentBefore - agentAfter)})`);
      check(gatewayAfter === gatewayBefore, `the gateway is back where it started: it fronted ${u(fee)} and was repaid it (${u(gatewayBefore)} then ${u(gatewayAfter)})`);
      break;
    }
    case "recovery": {
      // An account that survives losing its passkey (contracts/passkey-account-v2, docs/RECOVERY.md), through the public API as the web
      // app uses it, with software passkeys and a recovery code: a backup passkey, signing in with it, replacing the recovery code,
      // cancelling a recovery, then losing every passkey and coming back with the code. The account address, and what it holds, stay.
      // It waits out the API's recovery delay once (RECOVERY_DELAY_S: 120 s on the demo, at least 60).
      const info = await d.http("GET", "/v1/info");
      const delayS = Number(info.features?.recovery?.delay_seconds ?? 0);
      if (!delayS) throw new Error("this API does not offer account recovery (no features.recovery in /v1/info)");
      if (delayS > 900) throw new Error(`the recovery delay is ${delayS} s: start the API with RECOVERY_DELAY_S=60 to run this scenario`);

      const newPasskey = () => ({ pk: new SoftwarePasskey(), credentialId: toBase64Url(randomBytes(32)) });
      type Key = ReturnType<typeof newPasskey>;
      const pub = (k: Key) => k.pk.publicKey.toString("hex");
      const idOf = (k: Key) => credentialKeyId(k.credentialId).toString("hex");
      const signWith = (k: Key) => (payloadHex: string) => passkeySignatureV2ScVal(credentialKeyId(k.credentialId), k.pk.assert(Buffer.from(payloadHex, "hex"))).toXDR("base64");
      const signWithCode = (seed: Uint8Array) => (payloadHex: string) => recoverySignatureScVal(recoveryKeypair(seed).sign(Buffer.from(payloadHex, "hex"))).toXDR("base64");
      const codeKey = (seed: Uint8Array) => Buffer.from(recoveryPublicKey(seed)).toString("hex");
      const change = async (account: string, body: Record<string, unknown>, sign: (payloadHex: string) => string) => {
        const prep = await d.http("POST", `/v1/accounts/${account}/prepare`, body);
        const signatures = (prep.signers as { index: number; payload: string }[]).map((sg) => ({ index: sg.index, signature_scval: sign(sg.payload) }));
        return d.http<{ hash: string }>("POST", "/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until, signatures });
      };
      const view = (account: string) => d.http("GET", `/v1/accounts/${account}`);
      const signIn = async (k: Key, accountForHandle?: string) => {
        const { challenge } = await d.http("POST", "/v1/passkeys/challenge", {});
        const a = k.pk.assert(Buffer.from(challenge, "base64url"));
        return d.http("POST", "/v1/passkeys/login", {
          credential_id: k.credentialId,
          challenge,
          authenticator_data: toBase64Url(a.authenticatorData),
          client_data_json: toBase64Url(a.clientDataJson),
          signature: toBase64Url(a.signature),
          ...(accountForHandle ? { user_handle: toBase64Url(accountUserHandle(accountForHandle)) } : {}),
        });
      };

      // 1. A new account: one passkey and a recovery code (made in the browser; only its public half goes to the server).
      const p1 = newPasskey();
      let seed = newRecoverySeed();
      const reg = await d.http("POST", "/v1/passkeys/register", { credential_id: p1.credentialId, public_key: pub(p1), recovery_key: codeKey(seed) });
      const account = reg.account as string;
      check(reg.version === 2 && reg.created === true && reg.recovery?.enabled === true, `a new account is a version 2 account with a recovery code: ${account}`);
      let v = await view(account);
      check(v.version === 2 && v.passkeys.length === 1 && v.recovery.enabled === true && v.recovery.delay_seconds === delayS && v.pending === null, `it starts with one passkey, a recovery code (waiting ${delayS} s) and nothing pending`);
      await d.http("POST", "/demo/wallet/fund", { public: account });
      const held = BigInt((await d.http("GET", `/demo/balance/${account}`)).balance);
      check(held > 0n, `it holds ${formatUnits(held)} test tokens, which must still be there at the end`);
      const first = await signIn(p1);
      check(first.account === account && first.version === 2, "signing in with the first passkey opens the account");

      // 2. A backup passkey (a second device): added by the first passkey, found again through the account its user handle names.
      const p2 = newPasskey();
      const add = await change(account, { action: "add_passkey", credential_id: p2.credentialId, public_key: pub(p2) }, signWith(p1));
      tx("add a backup passkey (signed by the first passkey)", add.hash);
      check((await view(account)).passkeys.length === 2, "the account holds two passkeys");
      check((await signIn(p2, account)).account === account, "the backup passkey signs in to the same account, through its user handle");
      await expectFail("the backup passkey signing in with no user handle (nothing tells the server which account it is on)", () => signIn(p2));

      // 3. The backup passkey can do everything the first can: here it replaces the recovery code. The old code stops working.
      const oldSeed = seed;
      seed = newRecoverySeed();
      const rotate = await change(account, { action: "set_recovery", recovery_key: codeKey(seed) }, signWith(p2));
      tx("replace the recovery code (signed by the backup passkey)", rotate.hash);
      const probe = newPasskey();
      await expectFail("the replaced recovery code starting a recovery", () => change(account, { action: "start_recovery", credential_id: probe.credentialId, public_key: pub(probe) }, signWithCode(oldSeed)));

      // 4. Removing a passkey: it stops working, and the last one cannot be removed.
      const removed = await change(account, { action: "remove_passkey", passkey_id: idOf(p2) }, signWith(p1));
      tx("remove the backup passkey (signed by the first passkey)", removed.hash);
      check((await view(account)).passkeys.length === 1, "removing the backup leaves one passkey");
      await expectFail("signing in with the removed passkey", () => signIn(p2, account));
      await expectFail("removing the only passkey", () => change(account, { action: "remove_passkey", passkey_id: idOf(p1) }, signWith(p1)));

      // 5. The recovery code can start a recovery and nothing else; a passkey that still works can cancel it.
      const fresh = newPasskey(); // the passkey on the new phone
      await expectFail("the recovery code adding a passkey (it may only start a recovery)", () => change(account, { action: "add_passkey", credential_id: probe.credentialId, public_key: pub(probe) }, signWithCode(seed)));
      const started = await change(account, { action: "start_recovery", credential_id: fresh.credentialId, public_key: pub(fresh) }, signWithCode(seed));
      tx("start a recovery with the recovery code", started.hash);
      v = await view(account);
      check(v.pending !== null && v.pending.signer === idOf(fresh) && Math.abs(v.pending.ready_at - (v.server_time + delayS)) < 90, `the recovery is pending, for the new passkey, and ready in about ${delayS} s`);
      await expectFail("finishing the recovery before its time", () => d.http("POST", `/v1/accounts/${account}/finish-recovery`, {}));
      const cancelled = await change(account, { action: "cancel_recovery" }, signWith(p1));
      tx("cancel the recovery (signed by the first passkey)", cancelled.hash);
      check((await view(account)).pending === null, "a passkey cancelled the recovery before its time: nothing changed");

      // 6. Now lose every passkey: start again, and wait. Nobody has to press anything: the API finishes it when the time comes.
      const again = await change(account, { action: "start_recovery", credential_id: fresh.credentialId, public_key: pub(fresh) }, signWithCode(seed));
      tx("start the recovery again with the recovery code", again.hash);
      let finishHash: string | null = null;
      const t1 = Date.now();
      while (Date.now() - t1 < (delayS + 240) * 1000) {
        v = await view(account);
        if (!v.pending) break;
        if (v.pending.ready_at <= v.server_time) {
          try {
            finishHash = (await d.http<{ hash: string }>("POST", `/v1/accounts/${account}/finish-recovery`, {})).hash;
          } catch {
            /* the API's own timer finished it first, or the ledger's clock is a moment behind */
          }
        }
        await sleep(4000);
      }
      v = await view(account);
      check(v.pending === null && v.passkeys.length === 1 && v.passkeys[0]!.id === idOf(fresh), `after about ${Math.round((Date.now() - t1) / 1000)} s the new passkey is the account's only passkey`);
      if (finishHash) tx("finish the recovery (the sponsor; anyone may)", finishHash);
      else notes.push("the recovery was finished by the API's own timer");
      check(v.recovery.enabled === false, "the recovery code was used up: the account has none until the owner makes a new one");

      // 7. Same account, new passkey.
      check((await signIn(fresh, account)).account === account, "the new passkey signs in to the same account");
      await expectFail("the first passkey, which the recovery replaced, signing in", () => signIn(p1));
      const kept = BigInt((await d.http("GET", `/demo/balance/${account}`)).balance);
      check(kept === held, `the balance is untouched, ${formatUnits(kept)}: it is the same account`);
      seed = newRecoverySeed();
      const renewed = await change(account, { action: "set_recovery", recovery_key: codeKey(seed) }, signWith(fresh));
      tx("make a new recovery code (signed by the new passkey)", renewed.hash);
      check((await view(account)).recovery.enabled === true, "the new passkey made a new recovery code");
      break;
    }
    case "guardians": {
      // An account that survives losing every passkey AND its recovery code, because its owner named guardians (contracts/passkey-account-v2,
      // docs/RECOVERY.md), through the public API as the web app uses it, with software passkeys. Three guardian accounts, two of whom must agree.
      // It waits out the API's recovery delay once (RECOVERY_DELAY_S: 120 s on the demo, at least 60).
      const info = await d.http("GET", "/v1/info");
      const rec = info.features?.recovery;
      if (!rec?.guardians) throw new Error("this API does not offer guardians (no features.recovery.guardians in /v1/info)");
      const delayS = Number(rec.delay_seconds);
      if (delayS > 900) throw new Error(`the recovery delay is ${delayS} s: start the API with RECOVERY_DELAY_S=60 to run this scenario`);

      const newPasskey = () => ({ pk: new SoftwarePasskey(), credentialId: toBase64Url(randomBytes(32)) });
      type Key = ReturnType<typeof newPasskey>;
      const pub = (k: Key) => k.pk.publicKey.toString("hex");
      const idOf = (k: Key) => credentialKeyId(k.credentialId).toString("hex");
      const signWith = (k: Key) => (payloadHex: string) => passkeySignatureV2ScVal(credentialKeyId(k.credentialId), k.pk.assert(Buffer.from(payloadHex, "hex"))).toXDR("base64");
      const open = async (k: Key): Promise<string> => (await d.http("POST", "/v1/passkeys/register", { credential_id: k.credentialId, public_key: pub(k) })).account as string;
      const view = (account: string) => d.http("GET", `/v1/accounts/${account}`);
      const submit = (prep: any, sign: (payloadHex: string) => string) =>
        d.http<{ hash: string }>("POST", "/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until, signatures: (prep.signers as { index: number; payload: string }[]).map((sg) => ({ index: sg.index, signature_scval: sign(sg.payload) })) });
      const change = async (account: string, body: Record<string, unknown>, k: Key) => submit(await d.http("POST", `/v1/accounts/${account}/prepare`, body), signWith(k));
      /** A guardian approves recovering `account` to the new passkey. The GUARDIAN's passkey signs. */
      const approve = async (account: string, guardian: { account: string; key: Key }, to: Key) =>
        submit(await d.http("POST", `/v1/accounts/${account}/approve`, { guardian: guardian.account, credential_id: to.credentialId, public_key: pub(to) }), signWith(guardian.key));
      const signIn = async (k: Key, accountForHandle?: string) => {
        const { challenge } = await d.http("POST", "/v1/passkeys/challenge", {});
        const a = k.pk.assert(Buffer.from(challenge, "base64url"));
        return d.http("POST", "/v1/passkeys/login", {
          credential_id: k.credentialId,
          challenge,
          authenticator_data: toBase64Url(a.authenticatorData),
          client_data_json: toBase64Url(a.clientDataJson),
          signature: toBase64Url(a.signature),
          ...(accountForHandle ? { user_handle: toBase64Url(accountUserHandle(accountForHandle)) } : {}),
        });
      };

      // 1. The owner (one passkey, NO recovery code), three guardians and a stranger: each a passkey account the sponsor pays for.
      const owner = newPasskey();
      const guards = [newPasskey(), newPasskey(), newPasskey()].map((key) => ({ key, account: "" }));
      const stranger = { key: newPasskey(), account: "" };
      const account = await open(owner);
      for (const g of [...guards, stranger]) g.account = await open(g.key);
      check(new Set([account, ...guards.map((g) => g.account), stranger.account]).size === 5, `five passkey accounts: the owner ${account}, three guardians and a stranger`);
      let v = await view(account);
      check(v.version === 2 && v.extended === true && v.guardians === null && v.recovery.enabled === false, "the owner's account has guardians available, none named and no recovery code");
      await d.http("POST", "/demo/wallet/fund", { public: account });
      const held = BigInt((await d.http("GET", `/demo/balance/${account}`)).balance);
      check(held > 0n, `it holds ${formatUnits(held)} test tokens, which must still be there at the end`);

      // 2. Naming the guardians: a passkey signs it. What cannot work is refused before a signature is asked for.
      const names = guards.map((g) => g.account);
      await expectFail("naming a guardian that is not a Landed account", () => change(account, { action: "set_guardians", guardians: [names[0]!, StrKey.encodeContract(randomBytes(32))], threshold: 1 }, owner));
      await expectFail("naming the account itself as a guardian", () => change(account, { action: "set_guardians", guardians: [names[0]!, account], threshold: 1 }, owner));
      await expectFail("a threshold of nobody", () => change(account, { action: "set_guardians", guardians: names, threshold: 0 }, owner));
      await expectFail("a threshold above the number of guardians", () => change(account, { action: "set_guardians", guardians: names, threshold: 4 }, owner));
      await expectFail("a guardian naming guardians for an account that is not theirs", () => change(account, { action: "set_guardians", guardians: names, threshold: 2 }, guards[0]!.key));
      const named = await change(account, { action: "set_guardians", guardians: names, threshold: 2 }, owner);
      tx("name three guardians, two of whom must agree (signed by the owner's passkey)", named.hash);
      v = await view(account);
      check(v.guardians?.threshold === 2 && v.guardians.addresses.length === 3 && v.guardians.delay_seconds === delayS && v.pending === null, `the account names ${v.guardians?.addresses.length} guardians, ${v.guardians?.threshold} must agree, and a recovery they start waits ${delayS} s`);

      // 3. The owner has lost every passkey: a new one (the passkey on the new phone) is put to the guardians.
      const fresh = newPasskey();
      await expectFail("a stranger approving (not one of the guardians)", () => approve(account, stranger, fresh));
      const first = await approve(account, guards[0]!, fresh);
      tx("the first guardian approves the new passkey (signed by the guardian's own passkey)", first.hash);
      v = await view(account);
      check(v.pending === null && v.approvals.length === 1 && v.approvals[0].guardian === guards[0]!.account && v.approvals[0].signer === idOf(fresh), "one of two is not enough: nothing is pending, and the approval is on record");
      await expectFail("the same guardian approving the same passkey twice", () => approve(account, guards[0]!, fresh));

      // 4. A passkey the owner still has can stop it, and the approvals with it.
      const stopped = await change(account, { action: "cancel_recovery" }, owner);
      tx("cancel while it is only one approval (signed by the owner's passkey)", stopped.hash);
      check((await view(account)).approvals.length === 0, "cancelling cleared the approval: the guardians start again from nothing");

      // 5. Two guardians agree: the recovery starts, and waits.
      tx("the first guardian approves again", (await approve(account, guards[0]!, fresh)).hash);
      const second = await approve(account, guards[2]!, fresh);
      tx("the third guardian approves: two of three, so the recovery starts", second.hash);
      v = await view(account);
      check(v.pending !== null && v.pending.signer === idOf(fresh) && Math.abs(v.pending.ready_at - (v.server_time + delayS)) < 90 && v.approvals.length === 0, `the recovery is pending, for the new passkey, and ready in about ${delayS} s`);
      await expectFail("finishing the recovery before its time", () => d.http("POST", `/v1/accounts/${account}/finish-recovery`, {}));
      const cancelled = await change(account, { action: "cancel_recovery" }, owner);
      tx("the owner's passkey cancels the started recovery", cancelled.hash);
      check((await view(account)).pending === null, "a passkey cancelled the recovery before its time: nothing changed");

      // 6. Now lose every passkey for real: the guardians start it again, and nobody has to press anything afterwards.
      tx("the first guardian approves", (await approve(account, guards[0]!, fresh)).hash);
      tx("the second guardian approves: the recovery starts again", (await approve(account, guards[1]!, fresh)).hash);
      let finishHash: string | null = null;
      const t1 = Date.now();
      while (Date.now() - t1 < (delayS + 240) * 1000) {
        v = await view(account);
        if (!v.pending) break;
        if (v.pending.ready_at <= v.server_time) {
          try {
            finishHash = (await d.http<{ hash: string }>("POST", `/v1/accounts/${account}/finish-recovery`, {})).hash;
          } catch {
            /* the API's own timer finished it first, or the ledger's clock is a moment behind */
          }
        }
        await sleep(4000);
      }
      v = await view(account);
      check(v.pending === null && v.passkeys.length === 1 && v.passkeys[0]!.id === idOf(fresh), `after about ${Math.round((Date.now() - t1) / 1000)} s the new passkey is the account's only passkey`);
      if (finishHash) tx("finish the recovery (the sponsor; anyone may)", finishHash);
      else notes.push("the recovery was finished by the API's own timer");
      check(v.guardians?.threshold === 2, "the guardians are still the account's guardians: they are the owner's standing choice");

      // 7. Same account, new passkey.
      check((await signIn(fresh, account)).account === account, "the new passkey signs in to the same account");
      await expectFail("the owner's first passkey, which the recovery replaced, signing in", () => signIn(owner));
      const kept = BigInt((await d.http("GET", `/demo/balance/${account}`)).balance);
      check(kept === held, `the balance is untouched, ${formatUnits(kept)}: it is the same account`);
      break;
    }
    case "deskrecovery": {
      // Recovery by ID check (docs/RECOVERY.md), through the public API as the web app uses it, with software passkeys. The server must run with a
      // provider desk and ID_DESK_RECOVERY=on: the full run does not, so this is started by hand against a FAKE Dojah on this computer:
      //   npm run fake-dojah
      //   ID_DESK=dojah DOJAH_APP_ID=fake-app-id DOJAH_SECRET_KEY=fake-secret-key DOJAH_BASE_URL=http://127.0.0.1:4591 ID_DESK_RECOVERY=on ./landed start
      //   npm run smoke -- deskrecovery
      // The fake checks nothing real, so what is shown is what the ACCOUNT and the server enforce whoever the provider is.
      const info = await d.http("GET", "/v1/info");
      const rec = info.features?.recovery;
      if (!rec?.desk?.offered) throw new Error("this API does not offer recovery by ID check: start it with ID_DESK=dojah (and the fake Dojah) and ID_DESK_RECOVERY=on, as the comment at the top of this scenario says");
      const delayS = Number(rec.delay_seconds);
      if (delayS > 900) throw new Error(`the recovery delay is ${delayS} s: start the API with RECOVERY_DELAY_S=60 to run this scenario`);
      const zone = d.s.zones[1]!.id;

      const newPasskey = () => ({ pk: new SoftwarePasskey(), credentialId: toBase64Url(randomBytes(32)) });
      type Key = ReturnType<typeof newPasskey>;
      const pub = (k: Key) => k.pk.publicKey.toString("hex");
      const idOf = (k: Key) => credentialKeyId(k.credentialId).toString("hex");
      const signWith = (k: Key) => (payloadHex: string) => passkeySignatureV2ScVal(credentialKeyId(k.credentialId), k.pk.assert(Buffer.from(payloadHex, "hex"))).toXDR("base64");
      const open = async (k: Key): Promise<string> => (await d.http("POST", "/v1/passkeys/register", { credential_id: k.credentialId, public_key: pub(k) })).account as string;
      const view = (account: string) => d.http("GET", `/v1/accounts/${account}`);
      const submit = (prep: any, sign: (payloadHex: string) => string) =>
        d.http<{ hash: string }>("POST", "/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until, signatures: (prep.signers as { index: number; payload: string }[]).map((sg) => ({ index: sg.index, signature_scval: sign(sg.payload) })) });
      const change = async (account: string, body: Record<string, unknown>, k: Key) => submit(await d.http("POST", `/v1/accounts/${account}/prepare`, body), signWith(k));
      const sponsored = async (account: string, k: Key, body: Record<string, unknown>) => submit(await d.http("POST", "/v1/sponsored/prepare", { ...body, caller: account }), signWith(k));
      const signIn = async (k: Key, accountForHandle?: string) => {
        const { challenge } = await d.http("POST", "/v1/passkeys/challenge", {});
        const a = k.pk.assert(Buffer.from(challenge, "base64url"));
        return d.http("POST", "/v1/passkeys/login", {
          credential_id: k.credentialId,
          challenge,
          authenticator_data: toBase64Url(a.authenticatorData),
          client_data_json: toBase64Url(a.clientDataJson),
          signature: toBase64Url(a.signature),
          ...(accountForHandle ? { user_handle: toBase64Url(accountUserHandle(accountForHandle)) } : {}),
        });
      };
      // A picture the provider's fake accepts (it reads no pixels) and the server's own checks accept: a JPEG header and enough bytes.
      const selfie = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(2400)]).toString("base64")}`;
      const verify = (document: string) => d.http("POST", "/v1/recover/desk/verify", { document, selfie });
      // The fake Dojah matches 70123456780 to 70123456789. A NIN holds one checker account for good, so take the first ones nobody has used yet.
      const nins = Array.from({ length: 10 }, (_, n) => `7012345678${n}`);
      const used = new Set<string>();

      // 1. Two accounts that became checkers through the ID desk: the owner (who will opt in) and a bystander (who will not).
      const owner = newPasskey();
      const bystander = newPasskey();
      const account = await open(owner);
      const other = await open(bystander);
      await d.http("POST", "/demo/wallet/fund", { public: account });
      const held = BigInt((await d.http("GET", `/demo/balance/${account}`)).balance);
      const join = async (acct: string, k: Key): Promise<string> => {
        for (const nin of nins) {
          if (used.has(nin)) continue;
          try {
            const att = await d.http("POST", "/v1/identity/attest", { account: acct, document: nin, selfie });
            const proof = { identity: att.identity, expires_at: att.expires_at, attestation: att.attestation };
            used.add(nin);
            tx(`register_checker (the ID desk's statement for the fake Dojah's NIN ${nin.slice(0, 3)}…, fee sponsored)`, (await sponsored(acct, k, { action: "register_checker", zone, proof })).hash);
            return nin;
          } catch (e) {
            // 409: an earlier run tied this NIN to an account for good. Try the next one.
            if (!/-> 409/.test(String(e instanceof Error ? e.message : e))) throw e;
            used.add(nin);
          }
        }
        throw new Error("every NIN the fake Dojah matches is already tied to an account on this deployment: use a fresh deployment (a new state folder) to run this scenario again");
      };
      const ninOwner = await join(account, owner);
      const ninBystander = await join(other, bystander);
      check(ninOwner !== ninBystander, `two checker accounts, each tied to its own ID: ${account} and ${other}`);
      check((await d.chain.getChecker(account))?.identity != null, "the contract holds the owner's identity: that is what the ID check will find the account by");

      // 2. Nothing works until the owner opts in, with a passkey: the account holds the desk's key only if its owner put it there.
      const fresh = newPasskey();
      await expectFail("passing the ID check before the owner opted in", () => verify(ninOwner));
      const on = await change(account, { action: "set_desk", enabled: true }, owner);
      tx("the owner opts in to recovery by ID check (signed by the owner's passkey)", on.hash);
      let v = await view(account);
      check(v.desk.enabled === true && v.desk.ours === true && v.desk.delay_seconds === delayS, `the account holds this desk's key, and a recovery it starts waits ${delayS} s`);

      // 3. What the ID check must refuse.
      await expectFail("an ID the provider does not know", () => verify("70123456799"));
      await expectFail("an ID whose selfie does not match", () => verify("70000000001"));
      await expectFail("an ID that no account is tied to", () => verify(nins.find((n) => !used.has(n)) ?? "70123456799"));
      await expectFail("the bystander's ID: that account never opted in", () => verify(ninBystander));
      await expectFail("starting with a token that was never earned", () => d.http("POST", "/v1/recover/desk/start", { token: "forged.token", credential_id: fresh.credentialId, public_key: pub(fresh) }));
      v = await view(account);
      check(v.pending === null && v.passkeys.length === 1, "none of that touched the account");

      // 4. The owner lost everything. Passing the check finds the account, and the ID desk starts a recovery for a NEW passkey.
      const found = await verify(ninOwner);
      check(found.account === account && typeof found.token === "string" && found.delay_seconds === delayS, `the ID check found the owner's account, ${found.account}`);
      const started = await d.http<{ hash: string; ready_at: number }>("POST", "/v1/recover/desk/start", { token: found.token, credential_id: fresh.credentialId, public_key: pub(fresh) });
      tx("the ID desk starts the recovery (its own key signs; the sponsor pays)", started.hash);
      const spare = newPasskey();
      await expectFail("using the same ID check twice", () => d.http("POST", "/v1/recover/desk/start", { token: found.token, credential_id: spare.credentialId, public_key: pub(spare) }));
      v = await view(account);
      check(v.pending !== null && v.pending.signer === idOf(fresh) && Math.abs(v.pending.ready_at - (v.server_time + delayS)) < 90, `the recovery is pending, for the new passkey, and ready in about ${delayS} s`);
      await expectFail("finishing the recovery before its time", () => d.http("POST", `/v1/accounts/${account}/finish-recovery`, {}));

      // 5. A passkey the owner still has can stop it.
      const stopped = await change(account, { action: "cancel_recovery" }, owner);
      tx("the owner's passkey cancels the ID-check recovery", stopped.hash);
      check((await view(account)).pending === null, "a passkey cancelled it before its time: nothing changed");

      // 6. Again, and this time nobody cancels: the new passkey takes over after the wait.
      const again = await verify(ninOwner);
      const second = await d.http<{ hash: string }>("POST", "/v1/recover/desk/start", { token: again.token, credential_id: fresh.credentialId, public_key: pub(fresh) });
      tx("the ID desk starts the recovery again", second.hash);
      let finishHash: string | null = null;
      const t1 = Date.now();
      while (Date.now() - t1 < (delayS + 240) * 1000) {
        v = await view(account);
        if (!v.pending) break;
        if (v.pending.ready_at <= v.server_time) {
          try {
            finishHash = (await d.http<{ hash: string }>("POST", `/v1/accounts/${account}/finish-recovery`, {})).hash;
          } catch {
            /* the API's own timer finished it first, or the ledger's clock is a moment behind */
          }
        }
        await sleep(4000);
      }
      v = await view(account);
      check(v.pending === null && v.passkeys.length === 1 && v.passkeys[0]!.id === idOf(fresh), `after about ${Math.round((Date.now() - t1) / 1000)} s the new passkey is the account's only passkey`);
      if (finishHash) tx("finish the recovery (the sponsor; anyone may)", finishHash);
      else notes.push("the recovery was finished by the API's own timer");

      // 7. Same account, same balance, same checker identity, new passkey.
      check((await signIn(fresh, account)).account === account, "the new passkey signs in to the same account");
      await expectFail("the owner's first passkey, which the recovery replaced, signing in", () => signIn(owner));
      const kept = BigInt((await d.http("GET", `/demo/balance/${account}`)).balance);
      check(kept === held, `the balance is untouched, ${formatUnits(kept)}: it is the same account`);
      check((await d.chain.getChecker(account))?.identity != null, "and it is still a checker with its identity on file");
      break;
    }
    case "transfer": {
      // Sending tokens to another wallet address (POST /v1/transfers, services/api/src/transfers.ts), through the public API as the web
      // app uses it: a passkey account sends to another passkey account and to a classic account, a classic account sends to a passkey
      // account, and the refusals hold. Every amount is read back from the token contract, not from the API's answer.
      const newPasskey = () => ({ pk: new SoftwarePasskey(), credentialId: toBase64Url(randomBytes(32)) });
      type Key = ReturnType<typeof newPasskey>;
      const signWith = (k: Key) => (payloadHex: string) => passkeySignatureV2ScVal(credentialKeyId(k.credentialId), k.pk.assert(Buffer.from(payloadHex, "hex"))).toXDR("base64");
      const open = async (k: Key): Promise<string> => (await d.http("POST", "/v1/passkeys/register", { credential_id: k.credentialId, public_key: k.pk.publicKey.toString("hex") })).account as string;
      const held = async (a: string): Promise<bigint> => BigInt((await d.http("GET", `/demo/balance/${a}`)).balance);
      const prepare = (from: string, to: string, amount: bigint) => d.http("POST", "/v1/transfers", { from, to, amount: amount.toString() });
      /** A passkey account sends: prepare, sign what comes back with the passkey, and let the sponsor submit it and pay the fee. */
      const sendSponsored = async (from: string, to: string, amount: bigint, signer: Key) => {
        const prep = await prepare(from, to, amount);
        if (prep.kind !== "sponsored") throw new Error(`expected a sponsored transfer, the API said ${prep.kind}`);
        const signatures = (prep.signers as { index: number; payload: string }[]).map((sg) => ({ index: sg.index, signature_scval: signWith(signer)(sg.payload) }));
        return d.http<{ hash: string; fee_paid_by: string }>("POST", "/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until, signatures });
      };
      /** A classic account sends: prepare, sign the whole transaction with its key, submit it. It pays its own fee. */
      const sendClassic = async (from: KeyPair, to: string, amount: bigint) => {
        const prep = await prepare(from.public, to, amount);
        if (prep.kind !== "classic") throw new Error(`expected a classic transfer, the API said ${prep.kind}`);
        return d.http<{ hash: string }>("POST", "/v1/transactions", { xdr: d.sign(prep.xdr, from.secret) });
      };

      // 1. Two new passkey accounts; the first is given test tokens from the demo faucet.
      const alice = newPasskey();
      const bob = newPasskey();
      const aliceAccount = await open(alice);
      const bobAccount = await open(bob);
      check(aliceAccount !== bobAccount && aliceAccount.startsWith("C") && bobAccount.startsWith("C"), `two new passkey accounts: ${aliceAccount} and ${bobAccount}`);
      await d.http("POST", "/demo/wallet/fund", { public: aliceAccount });
      const start = await held(aliceAccount);
      check(start > 0n && (await held(bobAccount)) === 0n, `the first holds ${u(start)} from the faucet and the second holds nothing`);
      const sponsorAddress = (await d.http("GET", "/v1/roles")).sponsor as string;

      // 2. A passkey account sends to another passkey account: signed with the sender's passkey, the fee paid by the sponsor.
      const requester = d.s.requester;
      const twentyFive = 25n * ONE;
      const [a0, b0] = [await held(aliceAccount), await held(bobAccount)];
      const toBob = await sendSponsored(aliceAccount, bobAccount, twentyFive, alice);
      tx(`send ${u(twentyFive)} from one passkey account to another (signed by the sender's passkey)`, toBob.hash);
      check((await held(aliceAccount)) === a0 - twentyFive && (await held(bobAccount)) === b0 + twentyFive, `the sender went down by exactly ${u(twentyFive)} and the receiver went up by exactly ${u(twentyFive)}`);
      check(toBob.fee_paid_by === sponsorAddress, `the sponsor, ${sponsorAddress}, paid the network fee: the sender needed no XLM`);

      // 3. A passkey account sends to a classic account (it must have added the token, as the demo requester has).
      const five = 5n * ONE;
      const [a1, r1] = [await held(aliceAccount), await held(requester.public)];
      const toClassic = await sendSponsored(aliceAccount, requester.public, five, alice);
      tx(`send ${u(five)} from a passkey account to a classic account`, toClassic.hash);
      check((await held(aliceAccount)) === a1 - five && (await held(requester.public)) === r1 + five, `the passkey account went down by exactly ${u(five)} and the classic account up by exactly ${u(five)}`);

      // 4. A classic account sends to a passkey account: it signs the whole transaction and pays its own fee.
      const ten = 10n * ONE;
      const [b2, r2] = [await held(bobAccount), await held(requester.public)];
      const fromClassic = await sendClassic(requester, bobAccount, ten);
      tx(`send ${u(ten)} from a classic account to a passkey account (signed by its key)`, fromClassic.hash);
      check((await held(requester.public)) === r2 - ten && (await held(bobAccount)) === b2 + ten, `the classic account went down by exactly ${u(ten)} and the passkey account up by exactly ${u(ten)}`);

      // 5. What is refused, and nothing moves.
      const aliceBefore = await held(aliceAccount);
      const stranger = Keypair.random().publicKey(); // never funded: no account, so no trustline
      await expectFail("sending to your own address", () => prepare(aliceAccount, aliceAccount, ONE));
      await expectFail("sending to the Landed contract (nothing sent there could be taken out)", () => prepare(aliceAccount, d.s.contractId, ONE));
      await expectFail("sending to the token contract", () => prepare(aliceAccount, d.s.tokenId, ONE));
      await expectFail("sending to the token's issuer", () => prepare(aliceAccount, d.s.issuer.public, ONE));
      await expectFail("sending to a classic address that has not added the token", () => prepare(aliceAccount, stranger, ONE));
      await expectFail("sending to something that is not an address", () => prepare(aliceAccount, "hello", ONE));
      await expectFail("sending nothing", () => prepare(aliceAccount, bobAccount, 0n));
      await expectFail("sending more than the account holds", () => prepare(aliceAccount, bobAccount, aliceBefore + 1n));
      await expectFail("another account's passkey signing a transfer out of this one", () => sendSponsored(aliceAccount, bobAccount, ONE, bob));
      check((await held(aliceAccount)) === aliceBefore, `every refusal left the sender's ${u(aliceBefore)} untouched`);
      check(aliceBefore === start - twentyFive - five, `the sender's balance adds up: ${u(start)} less ${u(twentyFive)} and ${u(five)}`);
      break;
    }
  }

  const txs = [...extra];
  if (final) {
    // Every step of the check's own story, from the chain-derived timeline.
    const seen = new Set(txs.map((t) => t.hash));
    for (const t of final.timeline) {
      if (seen.has(t.txHash) && t.name === "created") continue;
      txs.push({ kind: t.text, hash: t.txHash, url: t.explorerUrl });
    }
    notes.unshift(`check ${id}`);
  }
  return {
    name: which,
    ranAt: new Date(t0).toISOString(),
    checkId: id,
    finalStatus: final?.status ?? "n/a",
    ok: failures.length === 0,
    seconds: Math.round((Date.now() - t0) / 1000),
    txs,
    balances: { before, after: await retry("balances", () => d.balances()) },
    notes,
  };
}
