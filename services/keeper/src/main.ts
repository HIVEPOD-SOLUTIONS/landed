import { LandedChain, attestorPort, collectQuorum, collectQuorumMany, fundingFromJson, loadState, rawPublicKey, strayFromJson, type FundingJson, type StrayJson , installCrashGuard} from "@fallbackpay/shared";
import { createKeeper } from "./keeper.js";

installCrashGuard("keeper");

const s = loadState();
const which = process.env.KEEPER ?? "1";
const kp = which === "2" ? s.keeper2 : s.keeper;
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(kp.public);

let cursor = Number(process.env.KEEPER_START_LEDGER ?? s.deployedLedger);
const attestorUrls = s.attestors.map((_k, i) => `http://127.0.0.1:${attestorPort(s, i)}`);
const attestorKeys = s.attestors.map((k) => rawPublicKey(k.secret).toString("hex"));

const keeper = createKeeper({
  getPayout: (id) => chain.getPayout(id),
  chainTime: () => chain.chainTime(),
  call: async (action, id) => {
    const bytes = Buffer.from(id, "hex");
    if (action === "fail_over") return chain.failOver(kp.secret, bytes);
    if (action === "refund_expired") return chain.refundExpired(kp.secret, bytes);
    if (action === "finalize") return chain.finalize(kp.secret, bytes);
    if (action === "cancel_unfunded") return chain.cancelUnfunded(kp.secret, bytes);
    return chain.resolveTimeout(kp.secret, bytes);
  },
  fund: async (id) => {
    const q = await collectQuorum<FundingJson>({ urls: attestorUrls, path: "/attest/funding", body: { payout_id: id }, field: "funding", keys: attestorKeys, threshold: s.attestorThreshold });
    if (!q.ok) return null; // no deposit yet, the window closed, or not enough attestors agree
    return chain.fundFromDeposit(kp.secret, Buffer.from(id, "hex"), fundingFromJson(q.message), q.signatures);
  },
  sweepStrays: async () => {
    const list = await collectQuorumMany<StrayJson>({ urls: attestorUrls, path: "/attest/strays", body: {}, listField: "strays", itemField: "stray", keys: attestorKeys, threshold: s.attestorThreshold, timeoutMs: 40_000 });
    let n = 0;
    for (const x of list) {
      try {
        await chain.refundStray(kp.secret, strayFromJson(x.message), x.signatures);
        n++;
      } catch (e) {
        console.log(`[keeper ${which}] stray ${x.message.tx_hash.slice(0, 8)}: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
      }
    }
    return n;
  },
  discover: async () => {
    const opened: string[] = [];
    const closed: string[] = [];
    const { events, latest } = await chain.events(cursor);
    for (const e of events) {
      if (!e.payoutId) continue;
      if (e.name === "created" || e.name === "deposit_created") opened.push(e.payoutId);
      if (e.name === "settled" || e.name === "refunded" || e.name === "cancelled") closed.push(e.payoutId);
    }
    cursor = Math.max(cursor, latest - 1);
    return { opened, closed };
  },
  log: (m) => console.log(`[keeper ${which}] ${m}`),
});

console.log(`[keeper ${which}] watching ${s.contractId} as ${kp.public}`);
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await keeper.tick();
  } catch (e) {
    console.log(`[keeper ${which}] tick failed: ${e instanceof Error ? e.message : e}`);
  } finally {
    running = false;
  }
}, 3000);
