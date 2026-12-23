import { serve } from "@hono/node-server";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { LandedChain, STATE_DIR, attestorPort, collectQuorum, loadState, rawPublicKey, slotsToHex, type AttestationJson, type BankTransfer , installCrashGuard} from "@fallbackpay/shared";
import { createProvider } from "./agent.js";

installCrashGuard("provider");

const which = (process.env.PROVIDER_ID ?? process.argv[2] ?? "").toUpperCase();
if (which !== "A" && which !== "B") {
  console.error("Usage: PROVIDER_ID=A|B tsx services/provider/src/main.ts");
  process.exit(1);
}
const s = loadState();
const p = s.providers[which];
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(s.keeper.public);
const bankUrl = process.env.BANK_URL ?? `http://127.0.0.1:${s.ports.bank}`;
const apiUrl = process.env.API_URL ?? `http://127.0.0.1:${s.ports.api}`;
const attestorUrls = s.attestors.map((_k, i) => `http://127.0.0.1:${attestorPort(s, i)}`);
const attestorKeys = s.attestors.map((k) => rawPublicKey(k.secret).toString("hex"));
const auth = { authorization: `Bearer ${s.internalToken}` };

mkdirSync(STATE_DIR, { recursive: true });

const agent = createProvider({
  id: which,
  name: p.name,
  address: p.account.public,
  quoteSecret: p.quote.secret,
  rateKoboPerUsdc: BigInt(p.rateKoboPerUsdc),
  minFeeBps: 50,
  // A real provider is not instant. This also leaves a human time to press "Kill provider A" in the demo.
  sendDelaySeconds: Number(process.env.PROVIDER_SEND_DELAY_S ?? 10),
  networkId: chain.networkId,
  contractId: s.contractId,
  dbPath: process.env.PROVIDER_DB ?? join(STATE_DIR, `provider-${which}.sqlite`),
  getPayout: (id) => chain.getPayout(id),
  listActive: async () => {
    const r = await fetch(`${apiUrl}/internal/active?provider=${p.account.public}`, { headers: auth });
    if (!r.ok) throw new Error(`api ${r.status}`);
    return ((await r.json()) as { ids: string[] }).ids;
  },
  getTerms: async (id) => {
    const r = await fetch(`${apiUrl}/internal/terms/${id}?provider=${p.account.public}`, { headers: auth });
    if (r.status === 404 || r.status === 403) return null;
    if (!r.ok) throw new Error(`api ${r.status}`);
    return (await r.json()) as { salt: string; details: any };
  },
  sendTransfer: async (t) => {
    const r = await fetch(`${bankUrl}/transfers`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(t) });
    if (!r.ok) throw new Error(`bank ${r.status}`);
    return ((await r.json()) as { transfer: BankTransfer }).transfer;
  },
  getTransfer: async (ref) => {
    const r = await fetch(`${bankUrl}/transfers/${encodeURIComponent(ref)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`bank ${r.status}`);
    return ((await r.json()) as { transfer: BankTransfer }).transfer;
  },
  requestAttestation: async (id, attempt) => {
    const q = await collectQuorum<AttestationJson>({ urls: attestorUrls, path: "/attest", body: { payout_id: id, attempt }, field: "attestation", keys: attestorKeys, threshold: s.attestorThreshold });
    return q.ok ? { attestation: q.message, signatures: slotsToHex(q.signatures) } : { refused: q.refused, message: q.message };
  },
  submitProof: (id, att, sig) => chain.submitProof(p.account.secret, Buffer.from(id, "hex"), att, sig),
  reportBad: (id, att, sig) => chain.reportBadDestination(p.account.secret, Buffer.from(id, "hex"), att, sig),
});

const port = Number(process.env.PROVIDER_PORT ?? p.port);
serve({ fetch: agent.app.fetch, port, hostname: "127.0.0.1" });
console.log(`[provider ${which}] ${p.name} listening on http://127.0.0.1:${port} as ${p.account.public}`);
setInterval(() => void agent.tick(), 2000);
