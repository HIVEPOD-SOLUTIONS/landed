// How this program talks to the Stellar network on a slow or lossy connection.
//
// THE PROBLEM. Node connects to a host name by trying its addresses one after another. It gives each address except the
// last one only 250 ms: if the connection is not made by then, it ABANDONS that attempt (it does not wait for it) and goes
// on to the next address. A connection whose handshake takes longer than 250 ms, as on a slow or lossy link where a lost
// SYN is sent again only after a full second, is abandoned at every address in turn. The last address is often an IPv6 one
// with no route, which fails at once, and the request ends with "fetch failed" (ETIMEDOUT) although the server is up.
//
// MEASURED on the owner's machine on 26 December 2026: 20 requests each to soroban-testnet.stellar.org, taken in turn.
//   Node's default, 250 ms             18 failed, all ETIMEDOUT, each after about 0.8 s
//   2000 ms                             1 failed
//   4000 ms                             0 failed (the link was slow: the median request took 3.5 s)
//   one address only, no auto-select    1 failed (undici's own 10 s connect timeout)
// With the default, the API, the keeper and every checker logged thousands of "fetch failed" lines in a few hours.

import net from "node:net";

/** Milliseconds each address gets to answer before Node goes on to the next one. Node's own default is 250. */
export const CONNECT_ATTEMPT_MS = 4000;

/**
 * Give each address a few seconds to answer. `LANDED_CONNECT_ATTEMPT_MS` (a whole number from 10 to 60000) changes it.
 * Safe to call twice. It is called when @landed/shared loads, so every service and script has it. Returns what it set,
 * or 0 on a Node too old to have the setting.
 */
export function tuneNetwork(env: Record<string, string | undefined> = process.env): number {
  const raw = env.LANDED_CONNECT_ATTEMPT_MS?.trim();
  const asked = raw ? Number(raw) : NaN;
  const valid = Number.isInteger(asked) && asked >= 10 && asked <= 60_000;
  if (raw && !valid) console.warn(`[landed] LANDED_CONNECT_ATTEMPT_MS must be a whole number from 10 to 60000, not "${raw}": using ${CONNECT_ATTEMPT_MS}.`);
  const ms = valid ? asked : CONNECT_ATTEMPT_MS;
  if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout !== "function") return 0;
  net.setDefaultAutoSelectFamilyAttemptTimeout(ms);
  return ms;
}

/**
 * What is under a bare "fetch failed": the code of the network error that caused it, such as ETIMEDOUT or ECONNREFUSED.
 * Node's fetch, and the Stellar SDK on top of it, hide the cause one or two levels down.
 */
export function networkCause(e: unknown): string | undefined {
  let c: unknown = e instanceof Error ? e.cause : undefined;
  for (let depth = 0; depth < 4 && c !== undefined && c !== null; depth++) {
    const code = (c as { code?: unknown }).code;
    if (typeof code === "string" && code !== "") return code;
    const inner = (c as { errors?: unknown }).errors;
    if (Array.isArray(inner)) {
      const codes = [...new Set(inner.map((x) => (x as { code?: unknown } | null)?.code).filter((x): x is string => typeof x === "string" && x !== ""))];
      if (codes.length > 0) return codes.join("+");
    }
    c = (c as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * Did this fail because the network did (a connect that timed out, a request that was aborted), rather than because the
 * server or the contract said no? A read can be tried again after the first kind. The second kind will say the same again.
 */
export function isNetworkError(e: unknown): boolean {
  if (networkCause(e) !== undefined) return true;
  const text = e instanceof Error ? e.message : e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string" ? (e as { message: string }).message : typeof e === "string" ? e : "";
  return /fetch failed|aborted due to timeout|operation was aborted|timed out|timeout of \d+\s?ms|socket hang up|network/i.test(text);
}

/**
 * A log function that says a repeating failure once in `everyMs`, with how many times it happened in between, instead of
 * every time. (One loop here once wrote the same line every 2 seconds for hours.)
 */
export function rateLimited(say: (line: string) => void, everyMs = 60_000, now: () => number = Date.now): (line: string) => void {
  let last = -Infinity;
  let skipped = 0;
  return (line) => {
    const t = now();
    if (t - last < everyMs) {
      skipped += 1;
      return;
    }
    say(skipped > 0 ? `${line} (${skipped} more since the last line)` : line);
    last = t;
    skipped = 0;
  };
}
