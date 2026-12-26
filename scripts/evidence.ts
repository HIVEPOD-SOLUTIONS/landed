// npm run evidence [-- --only liar,refund] [-- --repeat liar:10] [-- --summaries-only]
//
// Starts the whole stack, runs the testnet scenarios against the real contract,
// and writes docs/EVIDENCE.md + docs/evidence.json with contract IDs and
// transaction hashes. The contract, every transaction and every balance are real
// (testnet). The checkers in most scenarios are simulated, and say so.
//
// It also rewrites the short summary between the EVIDENCE markers in README.md and
// the PROOF markers in docs/SUBMISSION.md, so what those pages claim is always what
// the record holds.
//
// A partial run (--only) ADDS to the record: its scenarios replace the ones of the
// same name and the rest stay, as long as the record is for the same contract and
// the same code. Each scenario says when it ran.
//
// --summaries-only runs nothing: it rewrites the two short summaries from the record that is saved.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, errorText, loadState, sleep } from "@landed/shared";
import { ALL_SCENARIOS, Driver, runScenario, type Scenario, type ScenarioResult } from "./scenarios.js";
import { startStack } from "./stack.js";

const argv = process.argv.slice(2);
const flag = (n: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const only = flag("only");
const msg = errorText;
const repeat = flag("repeat")?.split(":");
const failed = (name: string, e: unknown): ScenarioResult => ({ name, ranAt: new Date().toISOString(), checkId: "", finalStatus: "error", ok: false, seconds: 0, txs: [], balances: { before: {}, after: {} }, notes: [msg(e)] });

/**
 * Run one scenario. If it is STOPPED by an error (the network dropped a transaction, the RPC gave a
 * wrong answer), run it once more and say so in its record. A scenario that runs to its end and
 * finds something wrong is not run again: that is a result.
 */
async function attempt(d: Driver, n: Scenario): Promise<ScenarioResult> {
  try {
    return await runScenario(d, n);
  } catch (first) {
    // These move the contract's ownership or announce an upgrade. If one stops halfway, a person
    // looks at where it stopped before anything is tried again (npm run multisig, npm run setup).
    if (n === "ownership" || n === "multisig" || n === "upgrade") return failed(n, first);
    console.log(`  stopped by an error (${msg(first).slice(0, 160)}); running it once more`);
    await sleep(20_000);
    try {
      const r = await runScenario(d, n);
      r.notes.unshift(`NOTE: a first attempt was stopped by an error, and this is the second attempt. The error: ${msg(first).slice(0, 300)}`);
      return r;
    } catch (second) {
      return failed(n, second);
    }
  }
}

async function main() {
  if (argv.includes("--summaries-only")) {
    const s = loadState();
    const saved = priorResults(s);
    if (saved.length === 0) throw new Error("There is no saved record for this contract and this code. Run npm run evidence first.");
    writeSummaries(s, saved);
    return;
  }
  const stack = await startStack({ demoMode: true, quiet: true, keepers: 2, simulatedIdDesk: true });
  const s = loadState();
  const d = new Driver(s, stack.apiUrl);
  const results: ScenarioResult[] = [];
  try {
    const names = (only ? only.split(",") : ALL_SCENARIOS) as Scenario[];
    for (const n of names) {
      console.log(`\n=== scenario: ${n} ===`);
      const r = await attempt(d, n);
      results.push(r);
      console.log(`${r.ok ? "PASS" : "FAIL"} ${n} -> ${r.finalStatus} in ${r.seconds}s${r.checkId ? ` (${r.checkId.slice(0, 12)}…)` : ""}`);
      for (const note of r.notes.filter((x) => x.startsWith("FAILED") || r.finalStatus === "error")) console.log(`  ${note}`);
    }
    const [again, times] = [repeat?.[0] as Scenario | undefined, Number(repeat?.[1] ?? 0)];
    for (let i = 0; again && i < times; i++) {
      console.log(`\n=== ${again} repeat ${i + 1}/${times} ===`);
      const r = await attempt(d, again);
      r.name = `${again}-repeat-${i + 1}`;
      results.push(r);
      console.log(`${r.ok ? "PASS" : "FAIL"} -> ${r.finalStatus} in ${r.seconds}s`);
    }
  } finally {
    await stack.stop();
  }
  const record = only ? mergeInto(priorResults(s), results) : results;
  writeEvidence(s, record);
  writeSummaries(s, record);
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} scenarios passed. Evidence written to docs/EVIDENCE.md${record.length > results.length ? ` (the record now holds ${record.length} scenarios)` : ""}`);
  process.exit(bad ? 1 : 0);
}

const JSON_FILE = join(REPO_ROOT, "docs", "evidence.json");

/** What the record already holds, if it is for this contract running this code. Otherwise nothing. */
function priorResults(s: ReturnType<typeof loadState>): ScenarioResult[] {
  if (!existsSync(JSON_FILE)) return [];
  try {
    const old = JSON.parse(readFileSync(JSON_FILE, "utf8")) as { contractId?: string; wasmHash?: string; results?: ScenarioResult[] };
    return old.contractId === s.contractId && old.wasmHash === s.wasmHash && Array.isArray(old.results) ? old.results : [];
  } catch {
    return [];
  }
}

/**
 * New results replace those of the same name where they stand; the others are added at the end.
 * A result that replaces one that did not pass says so, with what went wrong the first time.
 */
function mergeInto(old: ScenarioResult[], fresh: ScenarioResult[]): ScenarioResult[] {
  const out = old.map((o) => {
    const f = fresh.find((x) => x.name === o.name);
    if (!f) return o;
    if (!o.ok) {
      const problem = o.notes.find((n) => n.startsWith("FAILED")) ?? o.notes[o.notes.length - 1] ?? "no detail was recorded";
      f.notes.unshift(`NOTE: an earlier run of this scenario${o.ranAt ? ` (started ${o.ranAt})` : ""} did not pass, and this is a later run. What went wrong then: ${problem.slice(0, 300)}`);
    }
    return f;
  });
  for (const f of fresh) if (!old.some((o) => o.name === f.name)) out.push(f);
  return out;
}

function writeEvidence(s: ReturnType<typeof loadState>, results: ScenarioResult[]) {
  const url = "https://stellar.expert/explorer/testnet";
  const lines: string[] = [
    "# Testnet evidence",
    "",
    `Written ${new Date().toISOString()} by \`npm run evidence\`. Stellar **testnet** only. Every scenario below ran against this contract and this code, and says when. The contract, the transactions and the balances are real. The checkers are simulated programs, except in the \`people\` scenario, where passkey accounts do what people's phones would do.`,
    "",
    `- Landed check contract: [\`${s.contractId}\`](${url}/contract/${s.contractId})`,
    `- Token (${s.tokenMode}): \`${s.tokenCode}\` contract [\`${s.tokenId}\`](${url}/contract/${s.tokenId}), issuer \`${s.tokenIssuer}\``,
    `- Deploy transaction: [\`${s.deployTx}\`](${url}/tx/${s.deployTx})`,
    `- Contract WASM hash: \`${s.wasmHash}\``,
    "",
  ];
  for (const r of results) {
    lines.push(`## ${r.name}: ${r.ok ? "passed" : "FAILED"}`, "", `${r.checkId ? `Check \`${r.checkId}\`, final state **${r.finalStatus}**` : "No check of its own"}, ${r.seconds}s${r.ranAt ? `, started ${r.ranAt}` : ""}.`, "");
    if (r.notes.length) lines.push(...r.notes.map((n) => `- ${n}`), "");
    lines.push("| Step | Transaction |", "|---|---|");
    for (const t of r.txs) lines.push(`| ${t.kind.replace(/\|/g, "/")} | [\`${t.hash.slice(0, 16)}…\`](${t.url}) |`);
    lines.push("", "| Balance (tUSDC) | Before | After |", "|---|---:|---:|");
    for (const k of Object.keys(r.balances.after)) lines.push(`| ${k} | ${r.balances.before[k] ?? ""} | ${r.balances.after[k]} |`);
    lines.push("");
  }
  writeFileSync(join(REPO_ROOT, "docs", "EVIDENCE.md"), lines.join("\n"));
  writeFileSync(JSON_FILE, JSON.stringify({ contractId: s.contractId, tokenId: s.tokenId, wasmHash: s.wasmHash, results }, null, 2));
}

/** What each scenario shows, in one line. */
const SHOWS: Record<Scenario, string> = {
  normal: "Two sealed answers match. Both checkers are paid at once.",
  liar: "One checker lies. A third decides, and the liar pays the two who were right.",
  noshow: "One checker stays away: charged, taken off duty and replaced. It comes back on duty by itself.",
  hide: "One checker seals an answer and never opens it: charged like a wrong answer.",
  refund: "Nobody is left to answer: the requester gets the fee back plus the penalty.",
  hiddentest: "Two checkers agree on a wrong answer and are paid. The hidden test is opened and both lose their stake.",
  repaid: "A liar wins the vote in a hidden test. The honest checker is repaid when it is opened.",
  people: "No simulated checker: three passkey accounts, fees paid by the sponsor, each photo bound to its sealed answer.",
  escrow: "Another contract reads the answer and pays a seller (`contracts/milestone-escrow`).",
  ownership: "Pause stops only new checks. Ownership moves in two steps and cannot be renounced.",
  multisig: "A 2-of-3 multisig account owns the contract, pauses and unpauses it, and hands it back.",
  upgrade: "The upgrade timelock: announced in public, refused before the delay, cancelled, announced again and run after the delay. The code announced is the code already running, so nothing changes.",
  identity: "One person, one checker account. The (simulated) ID desk signs a hash of an ID number; the contract refuses a second account, a copied statement and a withdrawn identity.",
  private: "A private draw: nobody is picked when the question is asked. Checkers who hold a winning ticket take a seat after they have been, so nobody can know in advance who will answer.",
  location: "A check that asks for the photo to be taken at the place. A checker who reports a faraway location cannot open its answer and is charged like one who hid it.",
  appeal: "Two liars agree on a wrong answer and are paid. The requester appeals; a panel of three fresh checkers puts it right, the liars pay, the bond comes back.",
  x402: "An agent buys a check with one web request, paying with the stock x402 client. The gateway fronts the fee and names the agent as beneficiary.",
  recovery: "An account survives losing its passkey: a backup passkey, a replaced recovery code, a recovery cancelled by a passkey, then every passkey lost and the account recovered with the code. Same address, same balance.",
  transfer: "Tokens move between wallet addresses. A passkey account sends to another passkey account and to a classic account, a classic account sends to a passkey account, and the sender and receiver change by exactly the amount. Sending to itself, the Landed contract, the token, its issuer, a classic address without the token, more than the account holds, or with another account's passkey is refused.",
  guardians: "An account survives losing every passkey AND its recovery code, because its owner named three guardians, two of whom must agree. A stranger cannot approve, one guardian cannot approve twice, a passkey can cancel the approvals and a started recovery, and when two guardians agree the account waits and then the new passkey is its only passkey. Same address, same balance.",
  deskrecovery: "An account whose owner opted in to recovery by ID check is recovered by someone who passes the ID provider's check as its owner: the ID desk starts the recovery, a passkey can cancel it, and after the wait the new passkey takes over. Needs the API started against a fake or real ID provider with ID_DESK_RECOVERY=on, so it is not in the full run.",
};

/** The one transaction that best stands for a scenario: where its check was settled, else its first step. */
function keyTx(r: ScenarioResult): { hash: string; url: string } | null {
  const txs = r.txs.filter((t) => /\/tx\//.test(t.url));
  return (
    txs.find((t) => /^execute_upgrade/.test(t.kind)) ??
    txs.find((t) => /^escrow\.settle/.test(t.kind)) ??
    txs.find((t) => /^This was a hidden test/.test(t.kind)) ??
    txs.find((t) => /^(The answer is|No answer was reached)/.test(t.kind)) ??
    txs.find((t) => /^pause/.test(t.kind)) ??
    txs[0] ??
    null
  );
}

function replaceBetween(file: string, marker: string, body: string): void {
  const path = join(REPO_ROOT, file);
  const text = readFileSync(path, "utf8");
  const [open, close] = [`<!-- ${marker}:START -->`, `<!-- ${marker}:END -->`];
  const [a, b] = [text.indexOf(open), text.indexOf(close)];
  if (a < 0 || b < a) throw new Error(`${file} has no ${open} … ${close} block`);
  writeFileSync(path, `${text.slice(0, a + open.length)}\n${body}\n${text.slice(b)}`);
}

function writeSummaries(s: ReturnType<typeof loadState>, results: ScenarioResult[]) {
  const url = "https://stellar.expert/explorer/testnet";
  const passed = results.filter((r) => r.ok).length;
  const days = [...new Set(results.map((r) => (r.ranAt ?? new Date().toISOString()).slice(0, 10)))].sort();
  const day = days.length > 1 ? `${days[0]} to ${days[days.length - 1]}` : days[0] ?? new Date().toISOString().slice(0, 10);
  const row = (r: ScenarioResult): string => {
    const base = r.name.replace(/-repeat-\d+$/, "") as Scenario;
    const tx = keyTx(r);
    const shows = r.name === base ? SHOWS[base] ?? "" : `The \`${base}\` scenario again.`;
    return `| \`${r.name}\` | ${shows} | ${r.ok ? "passed" : "**FAILED**"} | ${r.seconds}s | ${tx ? `[\`${tx.hash.slice(0, 12)}…\`](${tx.url})` : ""} |`;
  };
  // A scenario that passed only after an earlier run of it failed, or after its first attempt was stopped by an error, says so here too.
  const named = (rs: ScenarioResult[]): string => rs.map((r) => `\`${r.name}\``).join(" and ");
  const later = results.filter((r) => r.ok && r.notes.some((n) => n.startsWith("NOTE: an earlier run of this scenario")));
  const second = results.filter((r) => r.ok && r.notes.some((n) => n.startsWith("NOTE: a first attempt was stopped by an error")));
  const history = [
    later.length ? `${named(later)} did not pass in an earlier run and passed in a later one, after a fix; what went wrong the first time is in the full record.` : "",
    second.length ? `${named(second)} passed on a second attempt, after the first was stopped by an error; the error is in the full record.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const body = (evidencePath: string): string =>
    [
      `Recorded on ${day} by \`npm run evidence\`, on Stellar **testnet**: **${passed} of ${results.length} scenarios passed**${passed === results.length ? "" : " (the failures are listed below and in the full record)"}.${history ? ` ${history}` : ""} The full record, with every transaction and the balances before and after, is in ${evidencePath}.`,
      "",
      `- Landed check contract: [\`${s.contractId}\`](${url}/contract/${s.contractId})`,
      `- Contract code (WASM hash): \`${s.wasmHash}\`, the SHA-256 of \`artifacts/landed.wasm\``,
      `- Deploy transaction: [\`${s.deployTx.slice(0, 12)}…\`](${url}/tx/${s.deployTx})`,
      `- Token: \`${s.tokenCode}\`, a self-issued test token, contract [\`${s.tokenId}\`](${url}/contract/${s.tokenId})`,
      "",
      "| Scenario | What it shows | Result | Took | A transaction to open |",
      "|---|---|---|---:|---|",
      ...results.map(row),
      "",
      "The checkers are simulated programs in every scenario except `people`. Times include the demo's waiting windows (two minutes to seal).",
    ].join("\n");
  replaceBetween("README.md", "EVIDENCE", body("[docs/EVIDENCE.md](docs/EVIDENCE.md)"));
  replaceBetween("docs/SUBMISSION.md", "PROOF", body("`docs/EVIDENCE.md` in the repository"));
  console.log("Summaries rewritten in README.md and docs/SUBMISSION.md");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
