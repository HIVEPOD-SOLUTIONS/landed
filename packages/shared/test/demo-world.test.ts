import { describe, expect, it } from "vitest";
import { DEMO_PLACES, DEMO_ZONES, demoPlace, simulatedAnswer, simulatedPhotoSvg } from "../src/index.js";

describe("the demo's made-up world", () => {
  it("has both yes and no truths, all in a zone that exists", () => {
    expect(DEMO_PLACES.some((p) => p.truth) && DEMO_PLACES.some((p) => !p.truth)).toBe(true);
    for (const p of DEMO_PLACES) {
      expect(DEMO_ZONES.some((z) => z.id === p.zone)).toBe(true);
      expect(p.place).toContain("made up");
    }
    expect(new Set(DEMO_PLACES.map((p) => p.id)).size).toBe(DEMO_PLACES.length);
  });
  it("answers the made-up truth for a made-up place, and yes for anything else", () => {
    expect(simulatedAnswer("depot-3")).toBe(false);
    expect(simulatedAnswer("plot-14")).toBe(true);
    expect(simulatedAnswer(undefined)).toBe(true);
    expect(simulatedAnswer("somewhere-real")).toBe(true);
    expect(demoPlace("nope")).toBeUndefined();
  });
  it("marks its picture as simulated, shows the code and escapes text", () => {
    const svg = simulatedPhotoSvg({ place: 'A <b>"place"</b> & more', scene: "A scene.", code: "K7M2QX", checker: "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVWX", yes: false, takenAt: "2026-12-25 10:00 UTC" });
    expect(svg).toContain("SIMULATED PHOTO");
    expect(svg).toContain("No person visited this place");
    expect(svg).toContain("K7M2QX");
    expect(svg).toContain("ANSWER NO");
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;b&gt;");
    expect(svg).not.toMatch(/<script/i);
  });
});
