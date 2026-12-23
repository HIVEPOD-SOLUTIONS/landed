import { serve } from "@hono/node-server";
import { LandedChain, attestorPort, loadState, u64, type BankTransfer , installCrashGuard} from "@fallbackpay/shared";
import type { MuxedTransfer } from "./deposits.js";
import { createAttestor } from "./app.js";

installCrashGuard("attestor");

const s = loadState();
const index = Number(process.env.ATTESTOR_INDEX ?? 0);
const me = s.attestors[index];
if (!me) throw new Error(`no attestor key at index ${index}`);
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(s.keeper.public);
const bankUrl = process.env.BANK_URL ?? `http://127.0.0.1:${s.ports.bank}`;
const apiUrl = process.env.API_URL ?? `http://127.0.0.1:${s.ports.api}`;

// Deposit-address transfers: token transfers to the contract that carry a mux id.
const seen = new Map<string, MuxedTransfer>();
// Start at most about a day back: deposits only matter while a payout is open, and scanning every ledger
// since an old deployment made the first stray scan take longer than the keeper would wait.
let cursor = s.deployedLedger;
let cursorReady = false;
let scanning: Promise<MuxedTransfer[]> | null = null;
const asBig = (v: unknown): bigint | null => {
  if (typeof v === "bigint") return v;
  if (typeof v === "number" || typeof v === "string") return BigInt(v);
  return null;
};
async function scanTransfers(): Promise<MuxedTransfer[]> {
  if (!cursorReady) {
    cursor = Math.max(cursor, (await chain.latestLedger()) - 17_280);
    cursorReady = true;
  }
  for (let i = 0; i < 50; i++) {
    const { events, latest } = await chain.rawEvents(s.tokenId, cursor);
    for (const e of events) {
      if (e.topics[0] !== "transfer" || e.topics[2] !== s.contractId) continue;
      const d = e.data as { amount?: unknown; to_muxed_id?: unknown } | bigint;
      if (typeof d !== "object" || d === null) continue; // a plain transfer: no deposit id
      const depositId = asBig(d.to_muxed_id);
      const amount = asBig(d.amount);
      if (depositId === null || amount === null) continue;
      seen.set(`${e.txHash}:${e.ledger}`, { txHash: e.txHash, from: String(e.topics[1]), amount, depositId, ledger: e.ledger, closedAt: Math.floor(Date.parse(e.closedAt) / 1000) });
    }
    const next = Math.max(cursor, latest - 1);
    const more = next === cursor || events.length < 200 ? false : true;
    cursor = next;
    if (!more) break;
  }
  return [...seen.values()];
}

/** Concurrent callers share one scan instead of piling up. */
function refreshTransfers(): Promise<MuxedTransfer[]> {
  scanning ??= scanTransfers().finally(() => {
    scanning = null;
  });
  return scanning;
}

const { app } = createAttestor({
  deposits: {
    listTransfers: refreshTransfers,
    getDepositPayout: async (id) => {
      try {
        return Buffer.from(await chain.view<Uint8Array>("get_deposit_payout", u64(id))).toString("hex");
      } catch {
        return null;
      }
    },
    isTxUsed: (tx) => chain.isTxUsed(tx),
  },
  secret: me.secret,
  networkId: chain.networkId,
  contractId: s.contractId,
  getPayout: (id) => chain.getPayout(id),
  getTransfer: async (reference) => {
    const r = await fetch(`${bankUrl}/transfers/${encodeURIComponent(reference)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`bank ${r.status}`);
    return ((await r.json()) as { transfer: BankTransfer }).transfer;
  },
  getTerms: async (id) => {
    const r = await fetch(`${apiUrl}/internal/terms/${id}`, { headers: { authorization: `Bearer ${s.internalToken}` } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`api ${r.status}`);
    return (await r.json()) as { salt: string; details: any };
  },
});

const port = Number(process.env.ATTESTOR_PORT ?? attestorPort(s, index));
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
console.log(`[attestor ${index + 1}/${s.attestors.length}, needs ${s.attestorThreshold}] listening on http://127.0.0.1:${port}`);
