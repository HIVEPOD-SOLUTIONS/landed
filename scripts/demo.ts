// npm run demo   (or ./landed)
//
// One command. It: checks prerequisites, creates throwaway testnet accounts and
// funds them (friendbot, no manual faucet), deploys or reuses the contract,
// creates the self-issued test token, registers seven simulated checkers with
// deposits, builds the web app if it is missing or older than its code, starts every service and prints the URL.
// Testnet only. The checkers are simulated: no person visits anywhere.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, STATE_DIR, errorText } from "@landed/shared";
import { setup } from "./setup.js";
import { startStack } from "./stack.js";

const fresh = process.argv.includes("--fresh");

/**
 * Why the web app has to be built again, or null if the build is up to date. It is built when it is
 * missing, and when anything it is made from is newer than it: otherwise a start after a code change
 * would quietly serve the old page.
 */
function webBuildIsStale(): string | null {
  const index = join(REPO_ROOT, "apps", "web", "dist", "index.html");
  if (!existsSync(index)) return "first run";
  const built = statSync(index).mtimeMs;
  let newest = 0;
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === "dist" || e.name.startsWith(".")) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else newest = Math.max(newest, statSync(p).mtimeMs);
    }
  };
  for (const d of [join("apps", "web"), join("packages", "shared", "src")]) walk(join(REPO_ROOT, d));
  return newest > built ? "the code changed since it was built" : null;
}

async function main() {
  console.log("\nLanded demo (Stellar TESTNET, simulated checkers)\n");
  const state = await setup({ fresh });

  const stale = webBuildIsStale();
  if (stale) {
    console.log(`[demo] building the web app (${stale})…`);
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
  console.error(`\n[demo] ${errorText(e)}`);
  process.exit(1);
});
