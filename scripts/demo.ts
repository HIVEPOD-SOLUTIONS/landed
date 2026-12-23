// npm run demo
//
// One command. It: checks prerequisites, creates throwaway testnet accounts and
// funds them (friendbot, no manual faucet), deploys or reuses the contract,
// creates the self-issued test token, funds provider deposits, builds the web
// app if needed, starts every service and prints the URL.
// Testnet only. The bank and exchange rate are simulated.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "@fallbackpay/shared";
import { setup } from "./setup.js";
import { startStack } from "./stack.js";

const fresh = process.argv.includes("--fresh");

async function main() {
  console.log("\nLanded demo (Stellar TESTNET, simulated bank)\n");
  const state = await setup({ fresh });

  if (!existsSync(join(REPO_ROOT, "apps", "web", "dist", "index.html"))) {
    console.log("[demo] building the web app (first run only)…");
    const r = spawnSync("npm", ["run", "build", "--workspace", "@fallbackpay/web"], { cwd: REPO_ROOT, stdio: "inherit" });
    if (r.status !== 0) throw new Error("web build failed");
  }

  const stack = await startStack({ demoMode: true });
  const url = `http://localhost:${state.ports.api}`;
  console.log(`
────────────────────────────────────────────────────────────
  Fallback Pay is running:   ${url}

  1. Open the page, press "Get test tokens", then "Get quote".
  2. Send the payout, then press "Kill provider A".
  3. Watch Provider B take over once the deadline passes.

  Contract: https://stellar.expert/explorer/testnet/contract/${state.contractId}
  Logs:     .landed/logs/        Stop: Ctrl+C
────────────────────────────────────────────────────────────`);

  const shutdown = async () => {
    console.log("\n[demo] stopping…");
    await stack.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(`\n[demo] ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
