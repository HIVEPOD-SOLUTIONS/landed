import { serve } from "@hono/node-server";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { LandedChain, REPO_ROOT, STATE_DIR, errorText, installCrashGuard, loadState, rateLimited } from "@landed/shared";
import { createApi } from "./app.js";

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
  stateDir: STATE_DIR,
  demoMode,
  webDist: join(REPO_ROOT, "apps", "web", "dist"),
});

const port = Number(process.env.API_PORT ?? s.ports.api);
// Only the API is ever reachable from outside. In a container it listens on all interfaces (API_HOST=0.0.0.0)
// so the reverse proxy can reach it; the other services stay on 127.0.0.1 inside the container.
const host = process.env.API_HOST ?? "127.0.0.1";
serve({ fetch: app.fetch, port, hostname: host });
console.log(`[api] http://${host}:${port}  demo endpoints ${demoMode ? "ENABLED" : "disabled"}`);

let running = false;
const indexerFailed = rateLimited(console.log); // a failing network once wrote this line every 2 seconds for hours
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await indexTick();
  } catch (e) {
    indexerFailed(`[api] indexer: ${errorText(e)}`);
  } finally {
    running = false;
  }
}, 2000);
