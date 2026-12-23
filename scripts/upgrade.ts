// npm run upgrade [-- --wasm path/to/landed.wasm] [-- --cancel]
//
// Upgrade the deployed Fallback Pay contract IN PLACE, through its timelock, so you do
// not have to redeploy: the contract address, payouts, deposits and balances stay.
//
//   1. build the new code:   npm run build:contract
//   2. run this:             npm run upgrade
//
// It uploads the new WASM, announces it on chain, waits out the delay, executes
// the upgrade and checks that the new code can read the stored data.
//
// WARNING: new code must keep the stored data layout. Adding a function is safe;
// changing a stored struct (the Payout, Provider, Rules, Totals fields) is not,
// and the check at the end will fail. Keep the old WASM hash from the output so
// you can announce it again if you need to go back.

import { readFileSync } from "node:fs";
import { LandedChain, loadState, rpcServer, saveState, upgradeContract } from "@fallbackpay/shared";

const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);

async function main() {
  const s = loadState();
  const log = (m: string) => console.log(`[upgrade] ${m}`);
  if (args.includes("--cancel")) {
    const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
    chain.setViewSource(s.admin.public);
    const r = await chain.invoke(s.admin.secret, "cancel_upgrade");
    log(`cancelled the announced upgrade (${r.hash})`);
    return;
  }
  if (s.tokenMode === "circle") log("this is the Circle USDC instance");
  const wasmPath = flag("wasm");
  const previous = s.wasmHash;
  const up = await upgradeContract(rpcServer(), s.admin, s.contractId, { wasm: wasmPath ? readFileSync(wasmPath) : undefined, log });
  saveState({ ...s, wasmHash: up.wasmHash, upgradeable: true });
  console.log(`
Upgraded ${s.contractId}
  now running code ${up.wasmHash} (version ${up.version})
  previous code     ${previous}
  announced in tx   ${up.proposeTx ?? "(already announced)"}
  executed in tx    ${up.executeTx}`);
}

main().catch((e) => {
  console.error(`\n[upgrade] failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
