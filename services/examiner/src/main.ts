import { serve } from "@hono/node-server";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { DEMO_FEE, LandedChain, STATE_DIR, installCrashGuard, loadState } from "@landed/shared";
import { createExaminer } from "./examiner.js";

installCrashGuard("examiner");

const s = loadState();
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(s.examiner.public);
const apiUrl = process.env.API_URL ?? `http://127.0.0.1:${s.ports.api}`;
mkdirSync(STATE_DIR, { recursive: true });

async function api<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${apiUrl}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const j = (await r.json().catch(() => ({}))) as T & { message?: string };
  if (!r.ok) throw new Error(j.message ?? `api ${path} ${r.status}`);
  return j;
}

const examiner = createExaminer({
  dbPath: process.env.EXAMINER_DB ?? join(STATE_DIR, "examiner.sqlite"),
  internalToken: s.internalToken,
  fee: DEMO_FEE,
  testers: s.testers.map((t) => ({
    address: t.public,
    sign: (xdr, passphrase) => {
      const tx = TransactionBuilder.fromXDR(xdr, passphrase);
      tx.sign(Keypair.fromSecret(t.secret));
      return tx.toXDR();
    },
  })),
  // A hidden test is asked through the same public API as any check.
  draft: (body) => api("/v1/checks", body),
  buildTx: (checkId, requester) => api("/v1/actions/tx", { action: "create_check", check_id: checkId, caller: requester }),
  submit: (xdr) => api("/v1/transactions", { xdr }),
  getCheck: (id) => chain.getCheck(id),
  revealTest: (id, yes, salt) => chain.revealTest(s.examiner.secret, Buffer.from(id, "hex"), yes, salt),
});

const port = Number(process.env.EXAMINER_PORT ?? s.ports.examiner);
serve({ fetch: examiner.app.fetch, port, hostname: "127.0.0.1" });
console.log(`[examiner] listening on http://127.0.0.1:${port} as ${s.examiner.public} (trusted in v1)`);

// Optional: ask a hidden test every N seconds without being told (off by default; the demo has a button).
const every = Number(process.env.EXAMINER_EVERY_S ?? 0);
if (every > 0) setInterval(() => void examiner.run().catch((e) => console.log(`[examiner] ${e instanceof Error ? e.message : e}`)), every * 1000);

let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await examiner.tick();
  } finally {
    running = false;
  }
}, 3000);
