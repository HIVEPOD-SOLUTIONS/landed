// npm run agent -- --question "Is the roof on at plot 14?" --place "Plot 14, Lekki" --zone 1 [--fee 2] [--private] [--api http://localhost:4000]
//
// An example paying agent. It buys ONE Landed check with ONE web request, paying with x402 on
// Stellar TESTNET, then waits for the answer and prints it with the transaction links.
// It uses the stock x402 client packages (@x402/fetch, @x402/stellar); nothing here is special.
//
// Testnet only. The key is a throwaway TESTNET key and its secret is never printed.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Keypair, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import { decodePaymentResponseHeader, wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { EXPLORER_TX, NETWORK_PASSPHRASE, STATE_DIR, formatUnits, parseUnits } from "@landed/shared";

export const USAGE = `Usage: npm run agent -- --question "<yes/no question>" --place "<where>" --zone <id> [options]

Buys one Landed check with a single web request, paying with x402 on Stellar TESTNET.
Two staked checkers go and look; the answer is saved on Stellar. Test token, not real money.

Required
  --question <text>   A yes/no question about the place.
  --place <text>      Where to go, in words.
  --zone <id>         The zone id (the list is in GET <api>/v1/info).

Options
  --fee <tokens>      The fee in test tokens, for example 2 or 2.5. Default: what the service suggests.
  --private           A private draw: the two checkers are not announced on chain before they answer.
  --lat <deg> --lon <deg> --radius <m>
                      A geofence: the checker's photo must be taken inside this circle.
  --place-id <id>     One of the demo's made-up places, for example plot-14.
  --cap <tokens>      The most this agent will pay for one check. Default 10.
  --api <url>         The Landed API. Default $API_URL, or http://localhost:4000.
  --no-wait           Print the check's links and stop; do not wait for the answer.
  --help              This text.

The agent's key
  $AGENT_SECRET if it is set (a TESTNET key only), otherwise a throwaway testnet key kept in
  .landed-checks/agent.json, which git ignores. A new key is funded through the demo's faucet
  (testnet XLM, a trustline to the test token, and 1,000 test tokens). The secret is never printed.

By running this you confirm that the place is your own property, a business, a delivery or a public
project, and not a private person's home without their signed consent.

Exit code: 0 an answer, 3 refunded (no answer was reached), 1 a problem, 2 wrong arguments.
`;

export interface Args {
  question?: string;
  place?: string;
  zone?: number;
  /** Base units, as the API wants it. */
  fee?: string;
  private: boolean;
  lat?: number;
  lon?: number;
  radius?: number;
  placeId?: string;
  /** Base units. */
  cap: bigint;
  api: string;
  wait: boolean;
  help: boolean;
}

export class UsageError extends Error {}

/** Reads the command line. Pure, so it can be tested. */
export function parseArgs(argv: string[], env: Record<string, string | undefined> = process.env): Args {
  const a: Args = { private: false, cap: parseUnits("10"), api: (env.API_URL ?? "http://localhost:4000").replace(/\/+$/, ""), wait: true, help: false };
  const withValue = new Set(["question", "place", "zone", "fee", "lat", "lon", "radius", "place-id", "cap", "api"]);
  const flags = new Set(["private", "no-wait", "help"]);
  const num = (name: string, v: string): number => {
    const n = Number(v);
    if (v.trim() === "" || !Number.isFinite(n)) throw new UsageError(`--${name} must be a number, got "${v}".`);
    return n;
  };
  const tokens = (name: string, v: string): bigint => {
    try {
      return parseUnits(v);
    } catch {
      throw new UsageError(`--${name} must be an amount of test tokens such as 2 or 2.5, got "${v}".`);
    }
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h") {
      a.help = true;
      continue;
    }
    if (!arg.startsWith("--")) throw new UsageError(`Unexpected "${arg}". Options start with --.`);
    const eq = arg.indexOf("=");
    const name = arg.slice(2, eq === -1 ? undefined : eq);
    if (flags.has(name)) {
      if (eq !== -1) throw new UsageError(`--${name} takes no value.`);
      if (name === "private") a.private = true;
      else if (name === "no-wait") a.wait = false;
      else a.help = true;
      continue;
    }
    if (!withValue.has(name)) throw new UsageError(`Unknown option --${name}.`);
    const value = eq !== -1 ? arg.slice(eq + 1) : argv[++i];
    if (value === undefined) throw new UsageError(`--${name} needs a value.`);
    switch (name) {
      case "question":
        a.question = value;
        break;
      case "place":
        a.place = value;
        break;
      case "zone": {
        const z = num(name, value);
        if (!Number.isInteger(z) || z < 0) throw new UsageError(`--zone must be a whole number, got "${value}".`);
        a.zone = z;
        break;
      }
      case "fee": {
        const fee = tokens(name, value);
        if (fee <= 0n) throw new UsageError("--fee must be more than zero.");
        a.fee = fee.toString();
        break;
      }
      case "cap": {
        a.cap = tokens(name, value);
        if (a.cap <= 0n) throw new UsageError("--cap must be more than zero.");
        break;
      }
      case "lat":
        a.lat = num(name, value);
        break;
      case "lon":
        a.lon = num(name, value);
        break;
      case "radius":
        a.radius = num(name, value);
        break;
      case "place-id":
        a.placeId = value;
        break;
      case "api":
        a.api = value.replace(/\/+$/, "");
        break;
    }
  }
  if (a.help) return a;
  for (const [flag, v] of [["question", a.question], ["place", a.place], ["zone", a.zone]] as const) if (v === undefined || v === "") throw new UsageError(`--${flag} is required.`);
  const geo = [a.lat, a.lon, a.radius].filter((v) => v !== undefined).length;
  if (geo !== 0 && geo !== 3) throw new UsageError("A geofence needs all three of --lat, --lon and --radius.");
  if (a.fee !== undefined && BigInt(a.fee) > a.cap) throw new UsageError(`--fee ${formatUnits(BigInt(a.fee))} is above the cap of ${formatUnits(a.cap)}. Raise --cap if you mean it.`);
  return a;
}

/**
 * The paying client: the stock x402 client with the stock Stellar "exact" scheme, allowed to pay ONE
 * token on ONE network, and no more than `cap` per payment.
 *
 * Why the spend controls are set: by default the stock client only pays USDC, and only up to $1.
 * Landed's test token is not USDC, so without this the client refuses to pay with
 * "All payment requirements were rejected by spendControls".
 */
export function buildPayingClient(o: { secret: string; tokenId: string; cap: bigint; rpcUrl?: string }): x402Client {
  const signer = createEd25519Signer(o.secret, "stellar:testnet");
  return new x402Client()
    .register("stellar:testnet", new ExactStellarScheme(signer, o.rpcUrl ? { url: o.rpcUrl } : undefined))
    .setSpendControls({ allowedAssets: [{ network: "stellar:testnet", asset: o.tokenId, maxAmountPerPayment: o.cap.toString() }] });
}

// ---------------------------------------------------------------- the run

const say = (line = ""): void => console.log(line ? `[agent] ${line}` : "");
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const short = (a: string): string => `${a.slice(0, 4)}…${a.slice(-4)}`;
const words = (e: unknown): string => (e instanceof Error ? e.message : String(e));

class Stop extends Error {
  constructor(
    message: string,
    readonly code = 1,
  ) {
    super(message);
  }
}

async function http(method: "GET" | "POST", url: string, body?: unknown, ms = 20_000): Promise<{ status: number; json: any }> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  } catch (e) {
    throw new Stop(`Could not reach ${url}: ${words(e)}. Is the API running? Start it with ./landed`);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json };
}

/** A throwaway testnet key: $AGENT_SECRET, or the one in .landed-checks/agent.json, or a new one saved there. */
function loadKey(): { keypair: Keypair; where: string } {
  const fromEnv = process.env.AGENT_SECRET?.trim();
  if (fromEnv) {
    try {
      return { keypair: Keypair.fromSecret(fromEnv), where: "$AGENT_SECRET" };
    } catch {
      throw new Stop("AGENT_SECRET is not a valid Stellar secret key. (Its value is not shown.)");
    }
  }
  const file = join(STATE_DIR, "agent.json");
  if (existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as { secret?: string };
      return { keypair: Keypair.fromSecret(String(saved.secret)), where: `.landed-checks/agent.json` };
    } catch {
      throw new Stop(`${file} could not be read. Delete it to make a new throwaway key.`);
    }
  }
  const keypair = Keypair.random();
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify({ public: keypair.publicKey(), secret: keypair.secret(), note: "A throwaway Stellar TESTNET key for scripts/agent.ts. Never use it on mainnet." }, null, 2), { mode: 0o600 });
  return { keypair, where: `.landed-checks/agent.json (new key)` };
}

async function run(args: Args): Promise<number> {
  const api = args.api;
  say("Landed example agent. Stellar TESTNET, test token (not real money).");
  say(`API: ${api}`);

  const info = (await http("GET", `${api}/v1/info`)).json;
  if (!info || !info.token || !info.passphrase) throw new Stop(`${api}/v1/info did not look like a Landed API.`);
  if (info.passphrase !== NETWORK_PASSPHRASE) throw new Stop("That API is not on Stellar testnet. This example only runs on testnet.");
  const token = info.token as { id: string; code: string };
  const demo = info.demo_mode === true;

  const { keypair, where } = loadKey();
  const me = keypair.publicKey();
  say(`This agent's account: ${me}`);
  say(`  key from ${where}; the secret is never printed.`);

  const client = buildPayingClient({ secret: keypair.secret(), tokenId: token.id, cap: args.cap, rpcUrl: typeof info.rpc === "string" ? info.rpc : undefined });

  /** Give a new demo key what it needs to pay: testnet XLM, a trustline to the test token, and test tokens. */
  async function ensureFunds(need: bigint): Promise<void> {
    const balance = async (): Promise<bigint> => BigInt(String((await http("GET", `${api}/demo/balance/${me}`)).json?.balance ?? "0"));
    const have = await balance();
    if (have >= need) {
      say(`Balance: ${formatUnits(have)} ${token.code}.`);
      return;
    }
    if (!demo) throw new Stop(`This account holds ${formatUnits(have)} ${token.code} and needs ${formatUnits(need)}. This API is not in demo mode, so it cannot hand out test tokens: send some to ${me} and run again.`);
    say(`Balance: ${formatUnits(have)} ${token.code}. Getting testnet XLM and test tokens from the demo faucet (a new account can take a minute)...`);
    const prep = await http("POST", `${api}/demo/wallet/prepare`, { public: me }, 90_000);
    if (prep.status !== 200) throw new Stop(`The faucet could not prepare the account: ${prep.json?.message ?? prep.json?.error ?? prep.status}`);
    if (prep.json.needs_trustline && prep.json.xdr) {
      const tx = TransactionBuilder.fromXDR(prep.json.xdr, prep.json.network_passphrase ?? NETWORK_PASSPHRASE) as Transaction;
      tx.sign(keypair);
      const sent = await http("POST", `${api}/v1/transactions`, { xdr: tx.toXDR() }, 90_000);
      if (sent.status !== 200) throw new Stop(`Could not add the test token to the account: ${sent.json?.message ?? sent.json?.error ?? sent.status}`);
      say(`  added a trustline to ${token.code}: ${sent.json.explorer_url ?? ""}`.trimEnd());
    }
    const gave = await http("POST", `${api}/demo/wallet/fund`, { public: me }, 90_000);
    if (gave.status !== 200) throw new Stop(`The faucet could not give test tokens: ${gave.json?.message ?? gave.json?.error ?? gave.status}`);
    for (let i = 0; i < 8; i++) {
      if ((await balance()) >= need) {
        say(`Funded. Balance: ${formatUnits(await balance())} ${token.code}.`);
        return;
      }
      await sleep(2000);
    }
    throw new Stop("The faucet said it paid, but the balance has not arrived yet. Wait a moment and run again.");
  }

  client.onBeforePaymentCreation(async ({ selectedRequirements: r }) => {
    say(`The service asks ${formatUnits(BigInt(r.amount))} ${token.code} for this check, paid to ${short(r.payTo)} (Landed's gateway). This agent's cap is ${formatUnits(args.cap)}.`);
    await ensureFunds(BigInt(r.amount));
    say("Paying (signing a transfer authorisation; Stellar settles it when the check exists)...");
  });
  const pay = wrapFetchWithPayment(fetch, client);

  const body = {
    question: args.question,
    place: args.place,
    zone: args.zone,
    consent: true,
    ...(args.fee !== undefined ? { fee: args.fee } : {}),
    ...(args.private ? { private: true } : {}),
    ...(args.lat !== undefined ? { location: { lat: args.lat, lon: args.lon, radius_m: args.radius } } : {}),
    ...(args.placeId ? { place_id: args.placeId } : {}),
  };
  say(`Asking: "${args.question}" at "${args.place}" (zone ${args.zone}${args.private ? ", private draw" : ""}).`);

  let res: Response;
  try {
    res = await pay(`${api}/v1/agent/checks`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) });
  } catch (e) {
    const m = words(e);
    throw new Stop(`${m}${/spendControls/.test(m) ? "\n  (The agent only pays up to its --cap, in the one test token.)" : ""}`);
  }
  const text = await res.text();
  let out: any = null;
  try {
    out = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  const settlement = (() => {
    const h = res.headers.get("PAYMENT-RESPONSE");
    try {
      return h ? decodePaymentResponseHeader(h) : null;
    } catch {
      return null;
    }
  })();

  if (res.status !== 200) {
    if (out?.check_id && settlement && !settlement.success) {
      say(`The check was created, but the payment was not confirmed (${settlement.errorReason ?? "no reason given"}).`);
      say(`  check ${out.check_id}`);
      say(`  follow it at ${out.status_url}`);
      throw new Stop("Payment not confirmed. You may not have been charged; look at the account's balance before you try again.");
    }
    throw new Stop(`The service answered ${res.status}: ${out?.message ?? out?.error ?? text.slice(0, 200)}`);
  }

  const id = String(out.check_id);
  say("Paid. The check is on Stellar.");
  say(`  check id     ${id}`);
  say(`  fee          ${out.fee_display}`);
  say(`  created in   ${out.explorer_url}`);
  if (settlement?.transaction) say(`  payment      ${EXPLORER_TX}${settlement.transaction}`);
  say(`  status       ${out.status_url}`);
  say(`  result       ${out.result_url}`);
  if (!args.wait) return 0;

  if (Array.isArray(info.simulated_checkers) && info.simulated_checkers.length > 0) say("In this demo the checkers are SIMULATED.");
  const sealWindow = Number(info.rules?.sealWindow ?? 0);
  if (sealWindow > 600) say(`This deployment gives checkers ${Math.round(sealWindow / 3600)} hours or more to answer. Waiting up to 20 minutes; the links above keep working after that.`);
  say("Waiting for the checkers...");

  const until = Date.now() + 20 * 60_000;
  let shown = 0;
  let last = "";
  let snap: any = null;
  while (Date.now() < until) {
    const r = await http("GET", `${api}/v1/checks/${id}`).catch((e) => {
      say(`(could not read the check just now: ${words(e)})`);
      return null;
    });
    snap = r?.status === 200 ? r.json : null;
    if (snap) {
      if (snap.status !== last) {
        say(`Status: ${snap.status}${snap.headline ? `. ${snap.headline}` : ""}`);
        last = snap.status;
      }
      const timeline: Array<{ text: string; explorerUrl?: string }> = Array.isArray(snap.timeline) ? snap.timeline : [];
      for (const t of timeline.slice(shown)) say(`  ${t.text}${t.explorerUrl ? `\n    ${t.explorerUrl}` : ""}`);
      shown = timeline.length;
      if (snap.status === "Final" || snap.status === "Refunded") break;
    }
    await sleep(3000);
  }
  if (!snap || (snap.status !== "Final" && snap.status !== "Refunded")) {
    say("No answer yet. Look again at:");
    say(`  ${out.status_url}`);
    return 0;
  }
  if (snap.status === "Refunded") {
    say("Refunded: no answer was reached. See the transaction links above for where the fee went.");
    return 3;
  }
  const result = (await http("GET", `${api}/v1/results/${id}`).catch(() => null))?.json;
  say("");
  say(`The answer is ${String(snap.answer ?? "?").toUpperCase()}. It is saved on Stellar.`);
  if (result?.proof?.explorer_url) say(`  proof        ${result.proof.explorer_url}`);
  return 0;
}

async function main(): Promise<void> {
  let args: Args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`[agent] ${words(e)}\n\n${USAGE}`);
    process.exit(2);
  }
  if (args.help) {
    console.log(USAGE);
    return;
  }
  try {
    process.exit(await run(args));
  } catch (e) {
    if (e instanceof Stop) {
      console.error(`[agent] ${e.message}`);
      process.exit(e.code);
    }
    console.error(`[agent] Failed: ${words(e)}`);
    process.exit(1);
  }
}

// Run only when started directly (npm run agent), not when a test imports parseArgs or buildPayingClient.
const direct = (() => {
  try {
    return process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (direct) void main();
