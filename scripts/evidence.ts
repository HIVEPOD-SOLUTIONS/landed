// npm run evidence [-- --only liar,refund] [-- --repeat liar:10]
//
// Starts the whole stack, runs the testnet scenarios against the real contract,
// and writes docs/EVIDENCE.md + docs/evidence.json with contract IDs and
// transaction hashes. The contract, every transaction and every balance are real
// (testnet). The checkers in most scenarios are simulated, and say so.
//
// After a run of the WHOLE set it also rewrites the short summary between the
// EVIDENCE markers in README.md and the PROOF markers in docs/SUBMISSION.md, so
// what those pages claim is always what the last full run recorded.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, loadState } from "@landed/shared";
import { ALL_SCENARIOS, Driver, runScenario, type Scenario, type ScenarioResult } from "./scenarios.js";
import { startStack } from "./stack.js";

const argv = process.argv.slice(2);
const flag = (n: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const only = flag("only");
const msg = (e: unknown): string => (e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
const repeat = flag("repeat")?.split(":");
const failed = (name: string, e: unknown): ScenarioResult => ({ name, checkId: "", finalStatus: "error", ok: false, seconds: 0, txs: [], balances: { before: {}, after: {} }, notes: [msg(e)] });

async function main() {
  const stack = await startStack({ demoMode: true, quiet: true, keepers: 2 });
  const s = loadState();
  const d = new Driver(s, stack.apiUrl);
  const results: ScenarioResult[] = [];
  try {
    const names = (only ? only.split(",") : ALL_SCENARIOS) as Scenario[];
    for (const n of names) {
      console.log(`\n=== scenario: ${n} ===`);
      try {
        const r = await runScenario(d, n);
        results.push(r);
        console.log(`${r.ok ? "PASS" : "FAIL"} ${n} -> ${r.finalStatus} in ${r.seconds}s${r.checkId ? ` (${r.checkId.slice(0, 12)}…)` : ""}`);
        for (const note of r.notes.filter((x) => x.startsWith("FAILED"))) console.log(`  ${note}`);
      } catch (e) {
        console.log(`FAIL ${n}: ${msg(e)}`);
        results.push(failed(n, e));
      }
    }
    const [again, times] = [repeat?.[0] as Scenario | undefined, Number(repeat?.[1] ?? 0)];
    for (let i = 0; again && i < times; i++) {
      console.log(`\n=== ${again} repeat ${i + 1}/${times} ===`);
      try {
        const r = await runScenario(d, again);
        r.name = `${again}-repeat-${i + 1}`;
        results.push(r);
        console.log(`${r.ok ? "PASS" : "FAIL"} -> ${r.finalStatus} in ${r.seconds}s`);
      } catch (e) {
        results.push(failed(`${again}-repeat-${i + 1}`, e));
        console.log(`FAIL: ${msg(e)}`);
      }
    }
  } finally {
    await stack.stop();
  }
  writeEvidence(s, results);
  if (!only) writeSummaries(s, results);
  else console.log("\nA partial run (--only): the summaries in README.md and docs/SUBMISSION.md were left as they are.");
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} scenarios passed. Evidence written to docs/EVIDENCE.md`);
  process.exit(bad ? 1 : 0);
}

function writeEvidence(s: ReturnType<typeof loadState>, results: ScenarioResult[]) {
  const url = "https://stellar.expert/explorer/testnet";
  const lines: string[] = [
    "# Testnet evidence",
    "",
    `Generated ${new Date().toISOString()} by \`npm run evidence\`. Stellar **testnet** only. The contract, the transactions and the balances are real. The checkers are simulated programs, except in the \`people\` scenario, where passkey accounts do what people's phones would do.`,
    "",
    `- Landed check contract: [\`${s.contractId}\`](${url}/contract/${s.contractId})`,
    `- Token (${s.tokenMode}): \`${s.tokenCode}\` contract [\`${s.tokenId}\`](${url}/contract/${s.tokenId}), issuer \`${s.tokenIssuer}\``,
    `- Deploy transaction: [\`${s.deployTx}\`](${url}/tx/${s.deployTx})`,
    `- Contract WASM hash: \`${s.wasmHash}\``,
    "",
  ];
  for (const r of results) {
    lines.push(`## ${r.name}: ${r.ok ? "passed" : "FAILED"}`, "", `${r.checkId ? `Check \`${r.checkId}\`, final state **${r.finalStatus}**` : "No check of its own"}, ${r.seconds}s.`, "");
    if (r.notes.length) lines.push(...r.notes.map((n) => `- ${n}`), "");
    lines.push("| Step | Transaction |", "|---|---|");
    for (const t of r.txs) lines.push(`| ${t.kind.replace(/\|/g, "/")} | [\`${t.hash.slice(0, 16)}…\`](${t.url}) |`);
    lines.push("", "| Balance (tUSDC) | Before | After |", "|---|---:|---:|");
    for (const k of Object.keys(r.balances.after)) lines.push(`| ${k} | ${r.balances.before[k] ?? ""} | ${r.balances.after[k]} |`);
    lines.push("");
  }
  writeFileSync(join(REPO_ROOT, "docs", "EVIDENCE.md"), lines.join("\n"));
  writeFileSync(join(REPO_ROOT, "docs", "evidence.json"), JSON.stringify({ contractId: s.contractId, tokenId: s.tokenId, results }, null, 2));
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
};

/** The one transaction that best stands for a scenario: where its check was settled, else its first step. */
function keyTx(r: ScenarioResult): { hash: string; url: string } | null {
  const txs = r.txs.filter((t) => /\/tx\//.test(t.url));
  return txs.find((t) => /^This was a hidden test/.test(t.kind)) ?? txs.find((t) => /^(The answer is|No answer was reached)/.test(t.kind)) ?? txs.find((t) => /^pause/.test(t.kind)) ?? txs[0] ?? null;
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
  const day = new Date().toISOString().slice(0, 10);
  const row = (r: ScenarioResult): string => {
    const base = r.name.replace(/-repeat-\d+$/, "") as Scenario;
    const tx = keyTx(r);
    const shows = r.name === base ? SHOWS[base] ?? "" : `The \`${base}\` scenario again.`;
    return `| \`${r.name}\` | ${shows} | ${r.ok ? "passed" : "**FAILED**"} | ${r.seconds}s | ${tx ? `[\`${tx.hash.slice(0, 12)}…\`](${tx.url})` : ""} |`;
  };
  const body = (evidencePath: string): string =>
    [
      `Recorded on ${day} by \`npm run evidence\`, on Stellar **testnet**: **${passed} of ${results.length} scenarios passed**${passed === results.length ? "" : " (the failures are listed below and in the full record)"}. The full record, with every transaction and the balances before and after, is in ${evidencePath}.`,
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
