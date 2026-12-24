import { serve } from "@hono/node-server";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { LandedChain, REPO_ROOT, STATE_DIR, i128, loadState , installCrashGuard} from "@landed/shared";
import { createApi } from "./app.js";
import { relayerFromEnv } from "./relayer.js";

installCrashGuard("api");

const s = loadState();
mkdirSync(STATE_DIR, { recursive: true });
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(s.keeper.public);
const demoMode = process.env.DEMO_MODE === "true";

const { app, indexTick } = createApi({
  state: s,
  chain,
  dbPath: process.env.API_DB ?? join(STATE_DIR, "api.sqlite"),
  demoMode,
  webDist: join(REPO_ROOT, "apps", "web", "dist"),
  relayer: await relayerFromEnv(),
});

const port = Number(process.env.API_PORT ?? s.ports.api);
// Only the API is ever reachable from outside. In a container it listens on all interfaces (API_HOST=0.0.0.0)
// so the reverse proxy can reach it; the other services stay on 127.0.0.1 inside the container.
const host = process.env.API_HOST ?? "127.0.0.1";
serve({ fetch: app.fetch, port, hostname: host });
console.log(`[api] http://${host}:${port}  demo endpoints ${demoMode ? "ENABLED" : "disabled"}`);

let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await indexTick();
  } catch (e) {
    console.log(`[api] indexer: ${e instanceof Error ? e.message : e}`);
  } finally {
    running = false;
  }
}, 2000);

// DEMO ONLY: keep the mock T-bill oracle fresh. A real oracle updates itself; this one is set by hand.
if (demoMode && s.tbill) {
  const oracle = new LandedChain(s.network.rpc, s.network.passphrase, s.tbill.oracleId);
  const refresh = async () => {
    try {
      await oracle.invoke(s.admin.secret, "set_price", i128(10_500_000n));
    } catch (e) {
      console.log(`[api] oracle refresh failed: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
    }
  };
  void refresh();
  setInterval(() => void refresh(), 120_000);
  console.log(`[api] mock T-bill oracle refreshed every 2 minutes (price 1.05, DEMO ONLY)`);
}
