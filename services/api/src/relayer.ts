// Optional fee relayer for sponsored confirmations. Two real backends:
//   CHANNELS_API_KEY  OpenZeppelin Channels (managed Stellar relayer). Get a free testnet
//                     key at https://channels.openzeppelin.com/testnet/gen
//   RELAYER_URL       a relayer proxy that accepts POST {func, auth} (the kind Smart Account
//                     Kit uses), which holds the Channels key for you
// With neither set, the API pays the fee itself from its own sponsor account.
// Testnet only: the Channels URL defaults to the testnet service.

export interface RelayResult {
  hash: string;
  status?: string;
}

export interface Relayer {
  name: "channels" | "proxy";
  /** `func` is a base64 HostFunction, `auth` are base64 SorobanAuthorizationEntry, already signed. */
  send(func: string, auth: string[]): Promise<RelayResult>;
}

export class RelayerError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

type Env = Record<string, string | undefined>;
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const CHANNELS_TESTNET_URL = "https://channels.openzeppelin.com/testnet";

/** Reads the `{ success, data: { hash, status, transactionId } }` envelope relayer proxies answer with. */
export function parseProxyResponse(ok: boolean, status: number, body: unknown): RelayResult {
  const root = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const data = root && root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
  if (ok && root?.success === true && data && typeof data.hash === "string") {
    return { hash: data.hash, status: typeof data.status === "string" ? data.status : undefined };
  }
  const msg = [root?.message, (data as Record<string, unknown> | null)?.message, root?.error].find((m) => typeof m === "string" && m.trim() !== "") as string | undefined;
  const code = [root?.errorCode, root?.code, (data as Record<string, unknown> | null)?.code].find((c) => typeof c === "string") as string | undefined;
  throw new RelayerError(msg ?? `relayer answered ${status}`, code);
}

export function proxyRelayer(url: string, fetchImpl: FetchLike = fetch as unknown as FetchLike, timeoutMs = 120_000): Relayer {
  return {
    name: "proxy",
    async send(func, auth) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const r = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ func, auth }), signal: ctl.signal });
        const body = await r.json().catch(() => null);
        return parseProxyResponse(r.ok, r.status, body);
      } catch (e) {
        if (e instanceof RelayerError) throw e;
        throw new RelayerError(e instanceof Error && e.name === "AbortError" ? "relayer timed out" : e instanceof Error ? e.message : String(e), "TRANSPORT");
      } finally {
        clearTimeout(t);
      }
    },
  };
}

export interface ChannelsLike {
  submitSorobanTransaction(req: { func: string; auth: string[] }): Promise<{ hash?: string; status?: string }>;
}

export function channelsRelayer(client: ChannelsLike): Relayer {
  return {
    name: "channels",
    async send(func, auth) {
      try {
        const r = await client.submitSorobanTransaction({ func, auth });
        if (!r.hash) throw new RelayerError("Channels returned no transaction hash");
        return { hash: r.hash, status: r.status };
      } catch (e) {
        if (e instanceof RelayerError) throw e;
        const d = (e as { errorDetails?: { code?: string } }).errorDetails;
        throw new RelayerError(e instanceof Error ? e.message : String(e), d?.code);
      }
    },
  };
}

/** Builds the relayer the environment asks for, or null to use the built-in sponsor account. */
export async function relayerFromEnv(env: Env = process.env): Promise<Relayer | null> {
  if (env.CHANNELS_API_KEY) {
    const { ChannelsClient } = await import("@openzeppelin/relayer-plugin-channels");
    return channelsRelayer(new ChannelsClient({ baseUrl: env.CHANNELS_URL ?? CHANNELS_TESTNET_URL, apiKey: env.CHANNELS_API_KEY }) as unknown as ChannelsLike);
  }
  if (env.RELAYER_URL) return proxyRelayer(env.RELAYER_URL);
  return null;
}
