import { describe, expect, it } from "vitest";
import { looksBlank } from "@landed/shared-browser";
import { SELFIE_MIN_BRIGHTNESS, SELFIE_SETTLE_MS, SELFIE_SIDE, deskBadge, deskCannot, deskCardBadge, deskView, fitWithin, idProblem, selfieTooDark, type DeskView } from "../src/identity";

/** An /v1/info answer with only the part the page reads. */
const info = (identity_desk?: unknown) => ({ features: { identity: true, ...(identity_desk ? { identity_desk } : {}) } }) as unknown as Parameters<typeof deskView>[0];

const SIMULATED = { needsSelfie: false, idName: "ID number", label: "ID desk (no real check)", simulated: true, checks: "" } satisfies DeskView;
const SANDBOX = { needsSelfie: true, idName: "NIN", label: "Dojah sandbox (mock data)", simulated: true, checks: "Dojah's sandbox." } satisfies DeskView;
const SELFIE = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

describe("which ID desk the page is talking to", () => {
  it("is the simulated desk when the server says nothing, as every server was before the choice existed", () => {
    expect(deskView(null)).toEqual(SIMULATED);
    expect(deskView(undefined)).toEqual(SIMULATED);
    expect(deskView(info())).toEqual(SIMULATED);
  });

  it("reads the desk the server describes", () => {
    expect(deskView(info({ label: "Dojah sandbox (mock data)", needs_selfie: true, id_name: "NIN", simulated: true, checks: "Dojah's sandbox." }))).toEqual(SANDBOX);
    expect(deskView(info({ label: "Dojah", needs_selfie: true, id_name: "NIN", simulated: false }))).toEqual({ needsSelfie: true, idName: "NIN", label: "Dojah", simulated: false, checks: "" });
    expect(deskView(info({ label: "ID desk (no real check)", needs_selfie: false, id_name: "ID number", simulated: true, checks: "nothing" }))).toMatchObject({ needsSelfie: false, simulated: true });
  });

  it("shows the short words 'No real check' for the desk that checks nothing and the desk's own name for a provider's", () => {
    expect(deskBadge(SIMULATED)).toBe("No real check");
    expect(deskBadge(SANDBOX)).toBe("Dojah sandbox (mock data)");
    expect(deskCardBadge({ label: "ID desk (no real check)", provider: null })).toBe("No real check");
    expect(deskCardBadge({ label: "Dojah", provider: "dojah" })).toBe("Dojah");
  });
});

describe("what is wrong before anything is sent", () => {
  it("asks the simulated desk for a few characters and never for a selfie, with the same words as before", () => {
    const words = "Type an ID number of at least 4 characters. Make one up: nothing is checked.";
    expect(idProblem(SIMULATED, "", null)).toBe(words);
    expect(idProblem(SIMULATED, "a-b-c", null)).toBe(words); // separators do not count
    expect(idProblem(SIMULATED, "NG-1234-5678", null)).toBeNull();
    expect(idProblem(SIMULATED, "ab12", SELFIE)).toBeNull();
  });

  it("asks a NIN desk for 11 digits (separators allowed) and then a selfie", () => {
    expect(idProblem(SANDBOX, "", SELFIE)).toBe("A NIN is 11 digits. Check the number.");
    expect(idProblem(SANDBOX, "7012345678", SELFIE)).toBe("A NIN is 11 digits. Check the number.");
    expect(idProblem(SANDBOX, "701234567890", SELFIE)).toBe("A NIN is 11 digits. Check the number.");
    expect(idProblem(SANDBOX, "7012345678A", SELFIE)).toBe("A NIN is 11 digits. Check the number.");
    expect(idProblem(SANDBOX, "701 234-56789", null)).toBe("Take a selfie first.");
    expect(idProblem(SANDBOX, "701 234-56789", SELFIE)).toBeNull();
    expect(idProblem(SANDBOX, "70123456789", "")).toBe("Take a selfie first.");
  });

  it("asks another provider's desk only for something typed", () => {
    const other: DeskView = { ...SANDBOX, idName: "BVN" };
    expect(idProblem(other, "12", SELFIE)).toBe("Type your BVN.");
    expect(idProblem(other, "22334455667", null)).toBe("Take a selfie first.");
    expect(idProblem(other, "22334455667", SELFIE)).toBeNull();
  });
});

describe("the size of a selfie", () => {
  it("scales the longer side down to the limit and keeps the shape", () => {
    expect(fitWithin(1280, 720, SELFIE_SIDE)).toEqual({ width: 640, height: 360 });
    expect(fitWithin(720, 1280, SELFIE_SIDE)).toEqual({ width: 360, height: 640 });
    expect(fitWithin(1000, 1000, SELFIE_SIDE)).toEqual({ width: 640, height: 640 });
    expect(fitWithin(1920, 1080, 640)).toEqual({ width: 640, height: 360 });
  });

  it("never makes a picture larger, and never makes one with no pixels", () => {
    expect(fitWithin(320, 240, SELFIE_SIDE)).toEqual({ width: 320, height: 240 });
    expect(fitWithin(640, 480, SELFIE_SIDE)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(10_000, 1, SELFIE_SIDE)).toEqual({ width: 640, height: 1 });
    expect(fitWithin(1, 10_000, SELFIE_SIDE)).toEqual({ width: 1, height: 640 });
  });
});

describe("a selfie taken too soon or in the dark", () => {
  /** A w x h RGBA picture of one flat colour. */
  const flat = (rgb: [number, number, number], n = 400): Uint8ClampedArray => Uint8ClampedArray.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 255 : rgb[i % 4]!));

  it("refuses a dim picture that the black-frame check lets through, and takes a lit one", () => {
    // What a webcam sends before its exposure has settled: dark, but not entirely black, so `looksBlank` calls it fine.
    const dark = looksBlank(flat([14, 12, 11]), 11);
    expect(dark.blank).toBe(false);
    expect(selfieTooDark(dark.averageBrightness)).toBe(true);
    expect(selfieTooDark(looksBlank(flat([0, 0, 0]), 11).averageBrightness)).toBe(true);
    expect(selfieTooDark(looksBlank(flat([110, 95, 85]), 11).averageBrightness)).toBe(false);
  });

  it("draws the line at one number, and leaves the camera running a moment first", () => {
    expect(selfieTooDark(SELFIE_MIN_BRIGHTNESS - 1)).toBe(true);
    expect(selfieTooDark(SELFIE_MIN_BRIGHTNESS)).toBe(false);
    expect(SELFIE_MIN_BRIGHTNESS).toBeGreaterThan(6); // above the black-frame limit, or the check adds nothing
    expect(SELFIE_SETTLE_MS).toBeGreaterThanOrEqual(1000);
  });
});

describe("what the roles panel says about the ID desk", () => {
  it("says the simulated desk checks nothing", () => {
    expect(deskCannot({ simulated: true, label: "ID desk (no real check)", provider: null })).toMatch(/checks nothing: it accepts any ID number/);
    expect(deskCannot(undefined)).toMatch(/checks nothing/);
  });

  it("says a provider's sandbox or a fake verifies nobody, by name", () => {
    const t = deskCannot({ simulated: true, label: "Dojah sandbox (mock data)", provider: "dojah" });
    expect(t).toMatch(/Dojah sandbox \(mock data\)/);
    expect(t).toMatch(/nothing real is verified/);
    expect(t).toMatch(/only a salted hash/);
    expect(t).not.toMatch(/checks nothing: it accepts any/);
  });

  it("says a real provider is sent the number and the selfie, and that only a hash is kept", () => {
    expect(deskCannot({ simulated: true, label: "Fake Dojah (local test server)", provider: "dojah", recovery: true })).toMatch(/can start a recovery of an account whose owner turned on recovery by ID check.*a passkey of the account can cancel it/);
    expect(deskCannot({ simulated: true, label: "Fake Dojah (local test server)", provider: "dojah", recovery: false })).not.toMatch(/start a recovery/);
    expect(deskCannot({ simulated: false, label: "Dojah", provider: "dojah", recovery: true })).toMatch(/start a recovery/);
    const t = deskCannot({ simulated: false, label: "Dojah", provider: "dojah" });
    expect(t).toMatch(/sends one number and one selfie to Dojah/);
    expect(t).toMatch(/never the picture/);
    expect(t).not.toMatch(/nothing real is verified/);
  });
});
