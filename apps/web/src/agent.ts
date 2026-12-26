// The paying agent behind the "For agents" page: scripts/agent.ts, run in the browser so every step can be watched.
//
// It uses the stock x402 client packages (@x402/fetch, @x402/stellar) and talks to the same POST /v1/agent/checks that any
// other agent would. Nothing here is special. It is TESTNET only, and the key is a throwaway one kept in this browser:
// it is not the person's passkey account (a passkey account, C…, cannot pay with x402; docs/X402.md says why).
//
// The x402 packages are loaded when a purchase starts, so the rest of the app does not carry them.

import { Keypair, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { formatUnits } from "@landed/shared-browser";

export const AGENT_KEY = "landed.agentKey.v1";
export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

// ---------------------------------------------------------------- the agent's key

function storage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** A new throwaway testnet key, kept in this browser when it can be. */
export function newAgentKey(store: Pick<Storage, "getItem" | "setItem"> | null = storage()): Keypair {
  const kp = Keypair.random();
  try {
    store?.setItem(AGENT_KEY, kp.secret());
  } catch {
    /* private window: the key lives for this tab only */
  }
  return kp;
}

/** The key kept in this browser, or a new one. */
export function loadAgentKey(store: Pick<Storage, "getItem" | "setItem"> | null = storage()): Keypair {
  try {
    const saved = store?.getItem(AGENT_KEY);
    if (saved) return Keypair.fromSecret(saved);
  } catch {
    /* storage unavailable, or the saved value is not a key: make a new one */
  }
  return newAgentKey(store);
}

// ---------------------------------------------------------------- what the page is told while it works

export interface Step {
  kind: "info" | "ok" | "warn" | "error";
  text: string;
  /** Something to look at: a decoded header, say. */
  detail?: string;
  href?: string;
  linkLabel?: string;
}
export type Say = (s: Step) => void;

/** The parts of the Landed API this needs. The page passes its own `api`; the tests pass a fake. */
export interface AgentApi {
  balance(pub: string): Promise<{ balance: string }>;
  walletPrepare(pub: string): Promise<{ needs_trustline: boolean; xdr?: string; network_passphrase?: string }>;
  walletFund(pub: string): Promise<{ funded: boolean; balance: string }>;
  submit(xdr: string): Promise<{ hash: string; explorer_url: string }>;
}

/** The parts of GET /v1/info this needs. */
export interface AgentInfo {
  demo_mode: boolean;
  passphrase: string;
  rpc: string;
  token: { id: string; code: string };
  features?: { x402?: { route: string } };
}

export interface AgentBody {
  question: string;
  place: string;
  zone: number;
  consent: true;
  /** Base units, an integer string. */
  fee?: string;
  private?: true;
  place_id?: string;
  location?: { lat: number; lon: number; radius_m: number };
}

export interface Settlement {
  success: boolean;
  transaction?: string;
  errorReason?: string;
  payer?: string;
}

export interface Bought {
  checkId: string;
  out: Record<string, any>;
  settlement: Settlement | null;
}

/** The check was created, but its payment was not confirmed. The check is real, so the page can still show it. */
export class UnsettledError extends Error {
  constructor(
    message: string,
    readonly checkId: string,
  ) {
    super(message);
  }
}

/** The public test network is sometimes slow or unreachable; say that in plain words instead of "fetch failed". */
export function friendly(message: string): string {
  return /fetch failed|failed to fetch|networkerror/i.test(message) ? "Landed's server could not reach the Stellar test network just now. The public test network is sometimes slow: try again in a moment." : message;
}

const words = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const shortAddr = (a: string): string => `${a.slice(0, 4)}…${a.slice(-4)}`;

// ---------------------------------------------------------------- the paying client

/**
 * The stock x402 client with the stock Stellar "exact" scheme, allowed to pay ONE token on ONE network, and no more
 * than `cap` per payment. By default the stock client pays only USDC, and only up to $1; Landed's token is neither, so
 * without these spend controls it refuses before it signs anything.
 */
export async function buildAgentClient(o: { secret: string; tokenId: string; cap: bigint; rpcUrl?: string }) {
  const [{ x402Client }, { createEd25519Signer }, { ExactStellarScheme }] = await Promise.all([import("@x402/fetch"), import("@x402/stellar"), import("@x402/stellar/exact/client")]);
  const signer = createEd25519Signer(o.secret, "stellar:testnet");
  return new x402Client()
    .register("stellar:testnet", new ExactStellarScheme(signer, o.rpcUrl ? { url: o.rpcUrl } : undefined))
    .setSpendControls({ allowedAssets: [{ network: "stellar:testnet", asset: o.tokenId, maxAmountPerPayment: o.cap.toString() }] });
}

// ---------------------------------------------------------------- funding

/** Give a new demo key what it needs to pay: testnet XLM, a trustline to the test token, and test tokens. */
export async function ensureFunds(o: { api: AgentApi; keypair: Keypair; need: bigint; code: string; demo: boolean; passphrase: string; say: Say; sleep?: (ms: number) => Promise<void> }): Promise<void> {
  const me = o.keypair.publicKey();
  const wait = o.sleep ?? pause;
  const balance = async (): Promise<bigint> => {
    try {
      return BigInt(String((await o.api.balance(me)).balance ?? "0"));
    } catch {
      return 0n; // an account that does not exist yet holds nothing
    }
  };
  const have = await balance();
  if (have >= o.need) {
    o.say({ kind: "info", text: `The agent holds ${formatUnits(have)} ${o.code}.` });
    return;
  }
  if (!o.demo) {
    throw new Error(`The agent holds ${formatUnits(have)} ${o.code} and needs ${formatUnits(o.need)}. This server is not in demo mode, so it cannot hand out test tokens: send some to ${me} and try again.`);
  }
  o.say({ kind: "info", text: `The agent holds ${formatUnits(have)} ${o.code}. Getting testnet XLM and test tokens from the demo faucet (a new account can take a minute).` });
  const prep = await o.api.walletPrepare(me);
  if (prep.needs_trustline && prep.xdr) {
    const tx = TransactionBuilder.fromXDR(prep.xdr, prep.network_passphrase ?? o.passphrase) as Transaction;
    tx.sign(o.keypair);
    const sent = await o.api.submit(tx.toXDR());
    o.say({ kind: "ok", text: `Added a trustline to ${o.code}, signed with the agent's key.`, href: sent.explorer_url, linkLabel: "Transaction" });
  }
  await o.api.walletFund(me);
  for (let i = 0; i < 8; i++) {
    const now = await balance();
    if (now >= o.need) {
      o.say({ kind: "ok", text: `Funded. The agent holds ${formatUnits(now)} ${o.code}.` });
      return;
    }
    await wait(2000);
  }
  throw new Error("The faucet said it paid, but the balance has not arrived yet. Wait a moment and try again.");
}

// ---------------------------------------------------------------- reading the headers

/** A payment header is base64 of JSON. */
export function decodeHeader(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

const pretty = (v: unknown): string | undefined => (v === null || v === undefined ? undefined : JSON.stringify(v, null, 2));

/** Does this call to fetch carry a signed payment? (The x402 wrapper may hand over a Request or a URL and options.) */
function carriesPayment(input: RequestInfo | URL, init?: RequestInit): boolean {
  const headers = input instanceof Request ? input.headers : new Headers(init?.headers);
  return headers.has("PAYMENT-SIGNATURE");
}

// ---------------------------------------------------------------- the purchase

/**
 * Buy one check with one paid request, telling `say` what happens. `fetchImpl` is the page's own fetch: the request goes to
 * the same server that served the page.
 */
export async function buyCheck(o: { origin: string; info: AgentInfo; keypair: Keypair; body: AgentBody; cap: bigint; api: AgentApi; say: Say; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> }): Promise<Bought> {
  const { info, say } = o;
  if (info.passphrase !== TESTNET_PASSPHRASE) throw new Error("This server is not on Stellar testnet. The agent page only runs on testnet.");
  const route = info.features?.x402?.route;
  if (!route) throw new Error("This server has no x402 gateway to buy from.");
  const url = `${o.origin.replace(/\/+$/, "")}${route.startsWith("/") ? route : `/${route}`}`;
  const code = info.token.code;
  const me = o.keypair.publicKey();
  const base = o.fetchImpl ?? fetch.bind(globalThis);

  const [{ wrapFetchWithPayment, decodePaymentResponseHeader }, client] = await Promise.all([
    import("@x402/fetch"),
    buildAgentClient({ secret: o.keypair.secret(), tokenId: info.token.id, cap: o.cap, rpcUrl: info.rpc }),
  ]);

  client.onBeforePaymentCreation(async ({ selectedRequirements: r }) => {
    say({ kind: "info", text: `The service asks ${formatUnits(BigInt(r.amount))} ${code} for this check, paid to ${shortAddr(r.payTo)} (Landed's gateway). The agent's cap is ${formatUnits(o.cap)}.` });
    await ensureFunds({ api: o.api, keypair: o.keypair, need: BigInt(r.amount), code, demo: info.demo_mode, passphrase: info.passphrase, say, sleep: o.sleep });
    say({ kind: "info", text: "Signing a transfer authorisation to the gateway. Nothing is sent to Stellar yet: the gateway settles it only when the check exists." });
  });

  /** Reports each request the x402 client makes, so the two sides of the 402 are visible. */
  const watched: typeof fetch = async (input, init) => {
    const paid = carriesPayment(input, init);
    say({ kind: "info", text: paid ? "Same request again, now with the signed payment (PAYMENT-SIGNATURE header)." : `POST ${route} with the question and no payment.` });
    const res = await base(input, init);
    if (!paid && res.status === 402) {
      say({ kind: "ok", text: "402 Payment Required: the price, in the PAYMENT-REQUIRED header. Nobody pays for a bad request: the service checked the question first.", detail: pretty(decodeHeader(res.headers.get("PAYMENT-REQUIRED"))) });
    }
    return res;
  };
  const pay = wrapFetchWithPayment(watched, client);

  say({ kind: "info", text: `The agent is ${shortAddr(me)}, a plain Stellar account with its own key kept in this browser. It needs no XLM: the sponsor pays the network fee.` });
  let res: Response;
  try {
    res = await pay(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o.body), signal: AbortSignal.timeout(300_000) });
  } catch (e) {
    const m = words(e);
    throw new Error(`${m}${/spendControls/.test(m) ? " (The agent only pays up to its cap, in the one test token.)" : ""}`);
  }
  const text = await res.text();
  let out: Record<string, any> = {};
  try {
    out = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  const settlement = (() => {
    const h = res.headers.get("PAYMENT-RESPONSE");
    try {
      return h ? (decodePaymentResponseHeader(h) as Settlement) : null;
    } catch {
      return null;
    }
  })();

  if (res.status !== 200) {
    if (out.check_id && settlement && !settlement.success) {
      throw new UnsettledError(`The check was created (${String(out.check_id).slice(0, 10)}…), but the payment was not confirmed (${settlement.errorReason ?? "no reason given"}). You may not have been charged: look at the agent's balance before you try again.`, String(out.check_id));
    }
    throw new Error(`The service answered ${res.status}: ${out.message ?? out.error ?? text.slice(0, 200)}`);
  }
  say({ kind: "ok", text: "200: paid, and the check is on Stellar. The gateway fronted the fee, named this agent as the beneficiary, and settled the agent's payment afterwards.", detail: pretty(settlement), href: out.explorer_url, linkLabel: "Check created" });
  if (settlement?.transaction) say({ kind: "ok", text: "The agent's payment, settled on Stellar.", href: out.payment?.explorer_url, linkLabel: "Payment" });
  return { checkId: String(out.check_id), out, settlement };
}
