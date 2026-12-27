import { serve } from "@hono/node-server";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { LandedChain, REPO_ROOT, STATE_DIR, errorText, installCrashGuard, loadState, rateLimited } from "@landed/shared";
import { createApi } from "./app.js";
import { deskFromEnv } from "./desk.js";
import { recoveryDelayFromEnv } from "./accounts.js";
import { assistantFromEnv } from "./assist.js";
import { deskRecoveryFromEnv } from "./deskRecovery.js";

installCrashGuard("api");

const s = loadState();
mkdirSync(STATE_DIR, { recursive: true });
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(s.keeper.public);
const demoMode = process.env.DEMO_MODE === "true";

// The ID desk is simulated unless ID_DESK=dojah. A provider that is half set up must stop the API: falling back to the simulated desk
// in silence would let someone believe their people are being checked.
const desk = deskFromEnv(process.env, { log: (line) => console.log(line) });
for (const w of desk.warnings) console.log(`[api] ${w}`);
if (desk.problems.length > 0) {
  for (const p of desk.problems) console.error(`[api] ID desk settings: ${p}`);
  process.exit(1);
}
if (desk.provider) console.log(`[api] ID desk: ${desk.provider.label}`);

// Recovery by ID check is off unless ID_DESK_RECOVERY=on, and never runs on the simulated desk: with a check that checks nothing, anyone could
// type an ID number and take over an account that opted in. A setting that cannot be used stops the API (deskRecovery.ts).
const deskRecovery = deskRecoveryFromEnv(process.env, desk.provider);
for (const w of deskRecovery.warnings) console.log(`[api] ${w}`);
if (deskRecovery.problems.length > 0) {
  for (const p of deskRecovery.problems) console.error(`[api] Recovery by ID check settings: ${p}`);
  process.exit(1);
}

// How long a started account recovery waits. A setting that cannot be used stops the API: a recovery delay of nothing would turn the
// recovery code into a second owner key, and quietly using another number would hide that the setting was wrong.
const recoveryDelay = recoveryDelayFromEnv(process.env, demoMode);
if (recoveryDelay.problem) {
  console.error(`[api] ${recoveryDelay.problem}`);
  process.exit(1);
}

// The Ask assistant always has its built-in rules. Claude or Qwen takes part only when ASK_ASSISTANT=claude or qwen. Turned on without a key, the API stops:
// running on rules alone would let the owner believe an AI was helping.
const assist = assistantFromEnv(process.env, { log: rateLimited(console.log) });
for (const w of assist.warnings) console.log(`[api] ${w}`);
if (assist.problems.length > 0) {
  for (const p of assist.problems) console.error(`[api] Ask assistant settings: ${p}`);
  process.exit(1);
}

const { app, indexTick, recoveryTick } = createApi({
  state: s,
  chain,
  dbPath: process.env.API_DB ?? join(STATE_DIR, "api.sqlite"),
  stateDir: STATE_DIR,
  demoMode,
  idProvider: desk.provider,
  recoveryDelaySeconds: recoveryDelay.seconds,
  assistant: assist.assistant,
  deskRecovery: deskRecovery.offered,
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
// Finishes any account recovery whose waiting time is up (it does nothing unless one is waiting).
setInterval(() => void recoveryTick().catch((e) => indexerFailed(`[api] recovery: ${errorText(e)}`)), 5000);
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
