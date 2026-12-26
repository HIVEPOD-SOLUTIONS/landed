// npm run smoke [scenario]
//
// Runs one scenario against a demo that is ALREADY running (./landed): by default the
// headline one, where a checker lies, a third checker decides and the liar pays the two
// who were right. Exits non-zero on failure.
//   scenarios: normal, liar, noshow, hide, refund, hiddentest, repaid, people, escrow, ownership, multisig, upgrade,
//              identity, private, location, appeal, x402

import { loadState } from "@landed/shared";
import { ALL_SCENARIOS, OPTIONAL_SCENARIOS, Driver, runScenario, type Scenario } from "./scenarios.js";

const s = loadState();
const apiUrl = process.env.API_URL ?? `http://127.0.0.1:${s.ports.api}`;
const which = (process.argv[2] ?? "liar") as Scenario;
if (![...ALL_SCENARIOS, ...OPTIONAL_SCENARIOS].includes(which)) {
  console.error(`[smoke] unknown scenario "${which}". Pick one of: ${[...ALL_SCENARIOS, ...OPTIONAL_SCENARIOS].join(", ")}`);
  process.exit(1);
}

const d = new Driver(s, apiUrl);
console.log(`[smoke] ${which} against ${apiUrl} (contract ${s.contractId})`);
// The scenarios that register a person type a made-up ID number, which only the simulated ID desk accepts.
const features = await fetch(`${apiUrl}/v1/info`).then((r) => r.json() as Promise<{ features?: { identity_desk?: { label: string; needs_selfie: boolean } } }>).catch(() => null);
const deskLabel = features?.features?.identity_desk;
if (deskLabel?.needs_selfie) console.log(`[smoke] WARNING: this stack's ID desk is "${deskLabel.label}", which wants a real NIN and a selfie. A scenario that registers a person will fail. Run it against a stack started without ID_DESK=dojah.`);
runScenario(d, which)
  .then((r) => {
    for (const n of r.notes) console.log(`  ${n}`);
    for (const t of r.txs) console.log(`  ${t.kind.slice(0, 96).padEnd(96)} ${t.url}`);
    console.log(`[smoke] ${r.ok ? "PASS" : "FAIL"} ${r.name}: ${r.finalStatus} in ${r.seconds}s`);
    process.exit(r.ok ? 0 : 1);
  })
  .catch((e) => {
    console.error(`[smoke] FAIL: ${e instanceof Error ? e.message : JSON.stringify(e)}`);
    process.exit(1);
  });
