import { serve } from "@hono/node-server";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { DEFAULT_PORTS, STATE_DIR, tryLoadState , installCrashGuard} from "@fallbackpay/shared";
import { createBank } from "./app.js";

installCrashGuard("bank");

mkdirSync(STATE_DIR, { recursive: true });
const port = Number(process.env.BANK_PORT ?? tryLoadState()?.ports.bank ?? DEFAULT_PORTS.bank);
const { app } = createBank({ dbPath: process.env.BANK_DB ?? join(STATE_DIR, "bank.sqlite") });
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
console.log(`[mock-bank] SIMULATED BANK listening on http://127.0.0.1:${port} (no real money)`);
