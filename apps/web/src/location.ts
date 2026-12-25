// Where the checker is, as the contract wants to hear it. Needs a secure page (https or localhost),
// like the camera. The reading is sealed with the answer, so it cannot be changed afterwards.

import { MAX_ACCURACY_M, distanceM, readingFromPosition, type GeoView, type Reading } from "@landed/shared-browser";

export function currentReading(timeoutMs = 20_000): Promise<Reading> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("no-geolocation"));
      return;
    }
    navigator.geolocation.getCurrentPosition((p) => resolve(readingFromPosition(p.coords)), reject, { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 });
  });
}

/** Plain words for why a reading could not be taken. */
export function whyNoReading(e: unknown): string {
  if (typeof window !== "undefined" && !window.isSecureContext) return "Your browser only shares location on a secure page (https). Open Landed over https, or from the same device that runs it.";
  const code = typeof e === "object" && e !== null && "code" in e ? Number((e as { code: number }).code) : 0;
  if (code === 1) return "Location was not allowed. Allow it for this site in your browser's settings and try again.";
  if (code === 2) return "Your device could not work out where it is. Move to where the sky is open, turn on location services, and try again.";
  if (code === 3) return "Finding your location took too long. Try again, ideally outdoors.";
  if (e instanceof Error && e.message === "no-geolocation") return "This browser cannot share a location.";
  return "Your location could not be read.";
}

/** What a reading says about the place, in a sentence. */
export function describeReading(geo: GeoView | null, r: Reading, verdict: "near" | "far" | "vague" | "none"): string {
  const metres = geo ? distanceM(geo.latE6, geo.lonE6, r.latE6, r.lonE6) : null;
  if (verdict === "vague") return `Your phone's location is only good to ${r.accuracyM} m. This check needs ${MAX_ACCURACY_M} m or better.`;
  if (verdict === "far") return `You are about ${metres} m from the place. This check allows ${geo!.radiusM} m (plus your reading's accuracy of ${r.accuracyM} m).`;
  if (verdict === "none") return "No location yet.";
  return geo ? `You are about ${metres} m from the place, good to ${r.accuracyM} m. That is close enough.` : `Location read, good to ${r.accuracyM} m.`;
}
