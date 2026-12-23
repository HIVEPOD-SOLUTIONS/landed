// npm run smoke
//
// Runs the headline scenario against a demo that is ALREADY running (npm run demo):
// create a payout, press "Kill provider A" through the demo API, and wait for
// provider B to take over and the payout to settle. Exits non-zero on failure.

import { loadState } from "@fallbackpay/shared";
import { Driver, runScenario } from "./scenarios.js";

const s = loadState();
const apiUrl = process.env.API_URL ?? `http://127.0.0.1:${s.ports.api}`;
const which = (process.argv[2] ?? "failover") as Parameters<typeof runScenario>[1];

const d = new Driver(s, apiUrl);
console.log(`[smoke] ${which} against ${apiUrl} (contract ${s.contractId})`);
runScenario(d, which)
  .then((r) => {
    console.log(`[smoke] ${r.ok ? "PASS" : "FAIL"} ${r.name}: ${r.finalStatus} in ${r.seconds}s`);
    for (const t of r.txs) console.log(`  ${t.kind.padEnd(44)} ${t.url}`);
    process.exit(r.ok ? 0 : 1);
  })
  .catch((e) => {
    console.error(`[smoke] FAIL: ${e instanceof Error ? e.message : JSON.stringify(e)}`);
    process.exit(1);
  });
