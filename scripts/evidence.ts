// npm run evidence [-- --only liar,refund] [-- --repeat liar:10]
//
// Starts the whole stack, runs the testnet scenarios against the real contract,
// and writes docs/EVIDENCE.md + docs/evidence.json with contract IDs and
// transaction hashes. The contract, every transaction and every balance are real
// (testnet). The checkers in most scenarios are simulated, and say so.

import { writeFileSync } from "node:fs";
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

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
