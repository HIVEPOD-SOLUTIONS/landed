// npm run evidence [-- --only failover] [-- --failover-runs 10]
//
// Starts the whole stack, runs the testnet scenarios against the real contract,
// and writes docs/EVIDENCE.md + docs/evidence.json with contract IDs and
// transaction hashes. Nothing here is mocked except the bank and the exchange rate.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, loadState } from "@landed/shared";
import { Driver, runScenario, type ScenarioResult } from "./scenarios.js";
import { startStack } from "./stack.js";

const argv = process.argv.slice(2);
const flag = (n: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const only = flag("only");
const msg = (e: unknown): string => (e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
const failoverRuns = Number(flag("failover-runs") ?? 0);

async function main() {
  const stack = await startStack({ demoMode: true, quiet: true, keepers: 2 });
  const s = loadState();
  const d = new Driver(s, stack.apiUrl);
  const results: ScenarioResult[] = [];
  try {
    const names = (only ? only.split(",") : ["normal", "failover", "bothfail", "baddest", "dispute", "deposit", "stray", "rejected", "quorum", "passkey", "ownership", "multisig"]) as Parameters<typeof runScenario>[1][];
    for (const n of names) {
      console.log(`\n=== scenario: ${n} ===`);
      try {
        const r = await runScenario(d, n, { stopService: stack.stopService, startService: stack.startService });
        results.push(r);
        console.log(`${r.ok ? "PASS" : "FAIL"} ${n} -> ${r.finalStatus} in ${r.seconds}s (${r.payoutId.slice(0, 12)}…)`);
      } catch (e) {
        console.log(`FAIL ${n}: ${msg(e)}`);
        results.push({ name: n, payoutId: "", finalStatus: "error", ok: false, seconds: 0, txs: [], balances: { before: {}, after: {} }, notes: [msg(e)] });
      }
    }
    for (let i = 0; i < failoverRuns; i++) {
      console.log(`\n=== failover repeat ${i + 1}/${failoverRuns} ===`);
      try {
        const r = await runScenario(d, "failover");
        r.name = `failover-repeat-${i + 1}`;
        results.push(r);
        console.log(`${r.ok ? "PASS" : "FAIL"} -> ${r.finalStatus} in ${r.seconds}s`);
      } catch (e) {
        results.push({ name: `failover-repeat-${i + 1}`, payoutId: "", finalStatus: "error", ok: false, seconds: 0, txs: [], balances: { before: {}, after: {} }, notes: [msg(e)] });
        console.log(`FAIL: ${msg(e)}`);
      }
    }
  } finally {
    await stack.stop();
  }
  writeEvidence(s, results);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} scenarios passed. Evidence written to docs/EVIDENCE.md`);
  process.exit(failed ? 1 : 0);
}

function writeEvidence(s: ReturnType<typeof loadState>, results: ScenarioResult[]) {
  const url = "https://stellar.expert/explorer/testnet";
  const lines: string[] = [
    "# Testnet evidence",
    "",
    `Generated ${new Date().toISOString()} by \`npm run evidence\`. Stellar **testnet** only. The bank and exchange rate are simulated.`,
    "",
    `- Landed contract: [\`${s.contractId}\`](${url}/contract/${s.contractId})`,
    `- Token (${s.tokenMode}): \`${s.tokenCode}\` contract [\`${s.tokenId}\`](${url}/contract/${s.tokenId}), issuer \`${s.tokenIssuer}\``,
    `- Deploy transaction: [\`${s.deployTx}\`](${url}/tx/${s.deployTx})`,
    `- Contract WASM hash: \`${s.wasmHash}\``,
    "",
  ];
  for (const r of results) {
    lines.push(`## ${r.name}: ${r.ok ? "passed" : "FAILED"}`, "", `Payout \`${r.payoutId}\`, final state **${r.finalStatus}**, ${r.seconds}s.`, "");
    if (r.notes.length) lines.push(...r.notes.map((n) => `- ${n}`), "");
    lines.push("| Step | Transaction |", "|---|---|");
    for (const t of r.txs) lines.push(`| ${t.kind} | [\`${t.hash.slice(0, 16)}…\`](${t.url}) |`);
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
