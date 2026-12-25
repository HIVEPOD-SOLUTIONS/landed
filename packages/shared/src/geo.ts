// Location proof. The contract checks that a reading is close to the place; this is the same
// arithmetic, so a checker's phone can tell before it seals whether the contract will accept the
// reading. Integer maths only, as on chain. Browser-safe.

import type { GeoView } from "./types.js";
import type { Reading } from "./encoding.js";

/** A reading less accurate than this (metres) does not count as a location. */
export const MAX_ACCURACY_M = 200;
export const MIN_GEO_RADIUS_M = 25;
export const MAX_GEO_RADIUS_M = 10_000;
/** The radius the Ask page proposes. */
export const DEFAULT_GEO_RADIUS_M = 150;

/** cos(latitude) x 10_000 for 0 to 90 whole degrees. Same table as the contract. */
const COS_1E4: readonly number[] = Array.from({ length: 91 }, (_, d) => Math.round(Math.cos((d * Math.PI) / 180) * 10_000));

const inRange = (latE6: number, lonE6: number): boolean => Math.abs(latE6) <= 90_000_000 && Math.abs(lonE6) <= 180_000_000;

export const toE6 = (degrees: number): number => Math.round(degrees * 1_000_000);
export const fromE6 = (e6: number): number => e6 / 1_000_000;

/** A place is on the globe with a radius the contract accepts. */
export function validGeo(g: GeoView): boolean {
  return inRange(g.latE6, g.lonE6) && g.radiusM >= MIN_GEO_RADIUS_M && g.radiusM <= MAX_GEO_RADIUS_M;
}

/** East-west and north-south distance in whole metres, as the contract computes it (flat earth, rounded down). */
function offsetsM(aLatE6: number, aLonE6: number, bLatE6: number, bLonE6: number): { dx: bigint; dy: bigint } {
  const dlat = BigInt(Math.abs(aLatE6 - bLatE6));
  let dlon = BigInt(Math.abs(aLonE6 - bLonE6));
  if (dlon > 180_000_000n) dlon = 360_000_000n - dlon;
  const mid = BigInt(Math.abs(Math.trunc((aLatE6 + bLatE6) / 2)));
  const whole = mid / 1_000_000n;
  const i = Number(whole > 90n ? 90n : whole);
  const frac = mid % 1_000_000n;
  const c0 = BigInt(COS_1E4[i]!);
  const c1 = BigInt(COS_1E4[Math.min(i + 1, 90)]!);
  const cos = c0 + ((c1 - c0) * frac) / 1_000_000n;
  return { dy: (dlat * 111_195n) / 1_000_000n, dx: (dlon * 111_195n * cos) / (1_000_000n * 10_000n) };
}

/** Metres between two points as the contract measures them. For showing people how far off a reading was. */
export function distanceM(aLatE6: number, aLonE6: number, bLatE6: number, bLonE6: number): number {
  const { dx, dy } = offsetsM(aLatE6, aLonE6, bLatE6, bLonE6);
  return Math.floor(Math.sqrt(Number(dx * dx + dy * dy)));
}

/** The contract's rule: within `radius + accuracy` metres, and an accuracy it can trust. */
export function readingOk(geo: GeoView | null, r: Reading): boolean {
  if (r.accuracyM > 0 && !inRange(r.latE6, r.lonE6)) return false;
  if (!geo) return true;
  if (r.accuracyM <= 0 || r.accuracyM > MAX_ACCURACY_M) return false;
  const { dx, dy } = offsetsM(geo.latE6, geo.lonE6, r.latE6, r.lonE6);
  const reach = BigInt(geo.radiusM) + BigInt(r.accuracyM);
  return dx * dx + dy * dy <= reach * reach;
}

/** How a reading compares with the place, for people. */
export type LocationVerdict = "near" | "far" | "vague" | "none";

export function locationVerdict(geo: GeoView | null, r: Reading): LocationVerdict {
  if (r.accuracyM <= 0) return "none";
  if (r.accuracyM > MAX_ACCURACY_M) return "vague";
  if (!geo) return "near";
  return readingOk(geo, r) ? "near" : "far";
}

/** A browser geolocation reading as the contract wants it. Accuracy is at least 1 m: 0 means none. */
export function readingFromPosition(p: { latitude: number; longitude: number; accuracy: number }): Reading {
  return { latE6: toE6(p.latitude), lonE6: toE6(p.longitude), accuracyM: Math.max(1, Math.round(p.accuracy)) };
}
