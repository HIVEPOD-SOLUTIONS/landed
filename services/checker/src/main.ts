import { serve } from "@hono/node-server";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { LandedChain, ONE, STATE_DIR, installCrashGuard, loadState, type QuestionRecord } from "@landed/shared";
import { createChecker, type Behaviour } from "./agent.js";

installCrashGuard("checker");

const which = (process.env.CHECKER_ID ?? process.argv[2] ?? "").toUpperCase();
const s = loadState();
const me = s.checkers.find((c) => c.id === which);
if (!me) {
  console.error(`Usage: CHECKER_ID=${s.checkers.map((c) => c.id).join("|")} tsx services/checker/src/main.ts`);
  process.exit(1);
}
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(me.account.public);
const apiUrl = process.env.API_URL ?? `http://127.0.0.1:${s.ports.api}`;
const auth = { authorization: `Bearer ${s.internalToken}`, "content-type": "application/json" };
const bin = (id: string) => Buffer.from(id, "hex");

mkdirSync(STATE_DIR, { recursive: true });

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${apiUrl}${path}`, { ...init, headers: { ...auth, ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(8000) });
  const body = (await r.json().catch(() => ({}))) as T & { message?: string };
  if (!r.ok) throw new Error(`api ${path.split("?")[0]} ${r.status}${body.message ? `: ${body.message}` : ""}`);
  return body;
}

const depositTarget = BigInt(process.env.CHECKER_DEPOSIT ?? "100") * ONE;

const agent = createChecker({
  id: me.id,
  name: me.name,
  address: me.account.public,
  dbPath: process.env.CHECKER_DB ?? join(STATE_DIR, `checker-${me.id}.sqlite`),
  // A real checker has to travel. This also leaves a person time to press a demo control.
  travelSeconds: Number(process.env.CHECKER_TRAVEL_S ?? 10),
  internalToken: s.internalToken,
  listJobs: async () => (await api<{ jobs: { check_id: string }[] }>(`/internal/jobs?checker=${me.account.public}`)).jobs.map((j) => j.check_id),
  getCheck: (id) => chain.getCheck(id),
  getQuestion: async (id) => (await api<{ question: QuestionRecord | null }>(`/v1/checks/${id}`)).question,
  getPlan: async (id) => (await api<{ behave: Behaviour }>(`/internal/plan?check_id=${id}&checker=${me.account.public}`)).behave,
  chainTime: () => chain.chainTime(),
  seal: (id, commitment) => chain.sealAnswer(me.account.secret, bin(id), commitment),
  // A reveal needs no signature; this checker simply pays its own fee.
  reveal: (id, yes, salt, evidence) => chain.revealAnswer(me.account.secret, bin(id), me.account.public, yes, salt, evidence),
  decide: (id, yes, evidence) => chain.decide(me.account.secret, bin(id), yes, evidence),
  uploadEvidence: async (id, svg) => {
    await api("/v1/evidence", { method: "POST", body: JSON.stringify({ check_id: id, checker: me.account.public, data: Buffer.from(svg, "utf8").toString("base64") }) });
  },
  setAvailable: (on) => chain.setAvailable(me.account.secret, on),
  profile: () => chain.getChecker(me.account.public),
  askReinstate: async () => {
    await api("/internal/reinstate", { method: "POST", body: JSON.stringify({ checker: me.account.public }) });
  },
  topUp: async (amount) => {
    // The wallet is refilled by the demo faucet (a self-issued test token), then the deposit from the wallet.
    if ((await chain.tokenBalance(s.tokenId, me.account.public)) < amount) await api("/demo/wallet/fund", { method: "POST", body: JSON.stringify({ public: me.account.public }) });
    await chain.deposit(me.account.secret, amount);
  },
  // Deposits only ever shrink (penalties come out of them; earnings go to the wallet), so a demo
  // that runs for days would run its simulated checkers dry. Refill at half.
  depositTarget,
  depositFloor: depositTarget / 2n,
  createdCount: async () => (await api<{ count: number }>("/internal/created-count")).count,
});

const port = Number(process.env.CHECKER_PORT ?? me.port);
serve({ fetch: agent.app.fetch, port, hostname: "127.0.0.1" });
console.log(`[checker ${me.id}] ${me.name} (SIMULATED) listening on http://127.0.0.1:${port} as ${me.account.public}`);
setInterval(() => void agent.tick(), 2500);
