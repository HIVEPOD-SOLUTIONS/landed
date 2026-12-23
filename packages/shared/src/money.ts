// Money helpers. USDC on Stellar has 7 decimals. Percentages are basis points
// and round down. All maths is bigint; nothing here touches a float.

export const DECIMALS = 7;
export const ONE = 10n ** BigInt(DECIMALS);
export const BPS = 10_000n;

/** "100.5" -> 1005000000n. Rejects more than 7 decimals or junk. */
export function parseUnits(s: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(s.trim());
  if (!m) throw new Error(`invalid amount: ${s}`);
  return BigInt(m[1]!) * ONE + BigInt((m[2] ?? "").padEnd(DECIMALS, "0"));
}

/** 1008000000n -> "100.8" (trailing zeros trimmed, at least 2 decimals kept). */
export function formatUnits(v: bigint, minDecimals = 2): string {
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / ONE;
  let frac = (abs % ONE).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  frac = frac.padEnd(minDecimals, "0");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}

export const bpsOf = (amount: bigint, bps: number | bigint): bigint => (amount * BigInt(bps)) / BPS;

/** Parse an integer string (JSON money) into a bigint, rejecting anything else. */
export function parseIntString(s: unknown, what = "value"): bigint {
  if (typeof s !== "string" || !/^-?\d+$/.test(s)) throw new Error(`${what} must be an integer string`);
  return BigInt(s);
}
