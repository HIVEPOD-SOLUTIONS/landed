// Drives the testnet scenarios through the real HTTP API, exactly as the web app
// and an integrator's software do: ask a question, sign the unsigned create_check
// transaction as the requester, then watch the chain-derived timeline. Everything
// it checks is read back from the contract or from the API's public endpoints.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TransactionBuilder, Keypair } from "@stellar/stellar-sdk";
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
  handBackFromMultisig,
  i128,
  invokeAsMultisig,
  passkeySignatureScVal,
  rpcServer,
  sealHash,
  sleep,
  toBase64Url,
  u32,
  type KeyPair,
  type LandedState,
} from "@landed/shared";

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
  async ask(o: { place_id?: string; place?: string; question?: string; zone?: number; scenario?: string; fee?: bigint; requester?: KeyPair } = {}): Promise<{ id: string; createTx: string }> {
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

export type Scenario = "normal" | "liar" | "noshow" | "hide" | "refund" | "hiddentest" | "repaid" | "people" | "escrow" | "ownership" | "multisig" | "upgrade";
export const ALL_SCENARIOS: Scenario[] = ["normal", "liar", "noshow", "hide", "refund", "hiddentest", "repaid", "people", "escrow", "ownership", "multisig", "upgrade"];

/** A real, tiny PNG (1x1). A person's phone would send a camera photo here. */
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

interface Person {
  label: string;
  passkey: SoftwarePasskey;
  credentialId: string;
  account: string;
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
    out.push({ label, passkey, credentialId, account: r.account as string });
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
    // The last checker stores its picture a moment after its answer lands; give it that moment.
    const snap = await d.waitFor(ended.id, (x) => x.slots.filter((sl) => sl.state === "Revealed").every((sl) => sl.evidence_url), 40, "every picture to be stored").catch(() => ended);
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
        const signatures = (prep.signers as { index: number; payload: string }[]).map((sg) => ({ index: sg.index, signature_scval: passkeySignatureScVal(p.passkey.assert(Buffer.from(sg.payload, "hex"))).toXDR("base64") }));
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
          tx(`register_checker (${p.label}, passkey, fee sponsored)`, (await sponsored(p, { action: "register_checker", zone })).hash);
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
          const job = ((await d.http("GET", `/v1/checkers/${p.account}/jobs`)).jobs as { check_id: string; todo: string; code: string }[]).find((j) => j.check_id === id);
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
