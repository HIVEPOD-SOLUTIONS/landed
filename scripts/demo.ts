// npm run demo   (or ./landed)
//
// One command. It: checks prerequisites, creates throwaway testnet accounts and
// funds them (friendbot, no manual faucet), deploys or reuses the contract,
// creates the self-issued test token, registers four simulated checkers with
// deposits, builds the web app if needed, starts every service and prints the URL.
// Testnet only. The checkers are simulated: no person visits anywhere.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, STATE_DIR } from "@landed/shared";
import { setup } from "./setup.js";
import { startStack } from "./stack.js";

const fresh = process.argv.includes("--fresh");

async function main() {
  console.log("\nLanded demo (Stellar TESTNET, simulated checkers)\n");
  const state = await setup({ fresh });

  if (!existsSync(join(REPO_ROOT, "apps", "web", "dist", "index.html"))) {
    console.log("[demo] building the web app (first run only)…");
    const r = spawnSync("npm", ["run", "build", "--workspace", "@landed/web"], { cwd: REPO_ROOT, stdio: "inherit" });
    if (r.status !== 0) throw new Error("web build failed");
  }

  const stack = await startStack({ demoMode: true });
  const url = `http://localhost:${state.ports.api}`;
  console.log(`
────────────────────────────────────────────────────────────
  Landed is running:   ${url}

  1. Open the page, create an account, press "Get test tokens".
  2. Ask a question about one of the made-up places.
  3. Pick "One lies" and watch a third checker decide and the liar pay.

  Contract: https://stellar.expert/explorer/testnet/contract/${state.contractId}
  Logs:     ${join(STATE_DIR, "logs")}
  Stop:     Ctrl+C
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
