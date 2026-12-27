// What the Become-a-checker page asks for and says, which depends on the ID desk this server runs. Pure, so it is tested
// (apps/web/test/identity.test.ts); the camera and the screens are in Selfie.tsx and Checker.tsx. The desk itself is
// services/api/src/desk.ts and docs/ID-DESK.md says what each kind checks.

import type { Info } from "./api";

/** How this server's ID desk looks from the page. */
export interface DeskView {
  /** The desk matches a live selfie against the photo on the ID, so the page has to take one. */
  needsSelfie: boolean;
  /** What the person types: "NIN" at Dojah, "ID number" at the simulated desk. */
  idName: string;
  /** "ID desk (no real check)", "Dojah sandbox (mock data)", "Dojah". */
  label: string;
  /** Nothing real is verified: the simulated desk, a provider's sandbox, or a fake. */
  simulated: boolean;
  /** The server's own sentence on what the desk checks. Empty from a server that did not say. */
  checks: string;
}

const SIMULATED: DeskView = { needsSelfie: false, idName: "ID number", label: "ID desk (no real check)", simulated: true, checks: "" };

/** An older server, or one that says nothing, is the simulated desk: that is what every server was before. */
export function deskView(info: Pick<Info, "features"> | null | undefined): DeskView {
  const d = info?.features?.identity_desk;
  if (!d) return { ...SIMULATED };
  return { needsSelfie: d.needs_selfie, idName: d.id_name, label: d.label, simulated: d.simulated, checks: d.checks ?? "" };
}

/** The short words beside an ID statement: "No real check" at the desk that checks nothing, otherwise the desk's own name. */
export function deskBadge(d: DeskView): string {
  return d.needsSelfie ? d.label : "No real check";
}

const compact = (s: string): string => s.replace(/[\s.\-_/]/g, "");

/** What is wrong with the ID number or the selfie before they are sent, in plain words; null when both will do. */
export function idProblem(d: DeskView, doc: string, selfie: string | null): string | null {
  const id = compact(doc);
  if (!d.needsSelfie) return id.length < 4 ? "Type an ID number of at least 4 characters. Make one up: nothing is checked." : null;
  if (d.idName === "NIN") {
    if (!/^\d{11}$/.test(id)) return "A NIN is 11 digits. Check the number.";
  } else if (id.length < 4) {
    return `Type your ${d.idName}.`;
  }
  return selfie ? null : "Take a selfie first.";
}

/** What the "Who runs what" card says the ID desk cannot do, and what it does with a number, for the desk this server runs. */
export function deskCannot(desk: { simulated: boolean; label: string; provider: string | null; recovery?: boolean } | null | undefined): string {
  // Where recovery by ID check is on, the desk's key can start a recovery of an account whose owner opted in. It still cannot move money by itself.
  const recovers = desk?.recovery ? " It can start a recovery of an account whose owner turned on recovery by ID check: that waits, and a passkey of the account can cancel it." : "";
  if (!desk || desk.provider === null) return "Move money. It checks nothing: it accepts any ID number you type, once, and keeps only a salted hash.";
  if (desk.simulated) return `Move money by itself. Its provider is "${desk.label}", so nothing real is verified: its data is made up. It sends one number and one selfie for each check and keeps only a salted hash of the number.${recovers}`;
  return `Move money by itself. It sends one number and one selfie to ${desk.label} for each check, and keeps only a salted hash of the number, never the picture.${recovers}`;
}

/** The short words on the ID desk card: "No real check" at the desk that checks nothing, otherwise the provider's own name for the desk. */
export function deskCardBadge(desk: { label: string; provider: string | null }): string {
  return desk.provider === null ? "No real check" : desk.label;
}

/**
 * The least average brightness (0 to 255) a selfie may have. A dark room, or a camera that has not adjusted to the light yet,
 * gives a picture no provider can match a face in. The check `looksBlank` makes refuses only a frame that is entirely black.
 */
export const SELFIE_MIN_BRIGHTNESS = 35;
export const selfieTooDark = (averageBrightness: number): boolean => averageBrightness < SELFIE_MIN_BRIGHTNESS;

/** How long the camera runs after its first picture before a selfie can be taken: a webcam's first pictures are dark until its exposure settles. */
export const SELFIE_SETTLE_MS = 1200;

/** The longest side of a selfie as it is sent, in pixels: enough for a face, small enough for a phone's mobile data. */
export const SELFIE_SIDE = 640;
export const SELFIE_QUALITY = 0.8;

/** The size to draw a w x h picture at so its longer side is at most `side`; never larger than the picture was. */
export function fitWithin(w: number, h: number, side: number): { width: number; height: number } {
  const k = Math.min(1, side / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}
