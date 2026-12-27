import { describe, expect, it } from "vitest";
import { DEMO_PLACES, DEMO_ZONES, SIMULATED_CHECKER_NAMES, demoPlace, simulatedAnswer, simulatedName, simulatedPhotoSvg, withSimulatedNames } from "../src/index.js";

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
    expect(svg).toContain("DRAWING, NOT A PHOTO");
    expect(svg).toContain("No person visited this place");
    expect(svg).toContain("K7M2QX");
    expect(svg).toContain("ANSWER NO");
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;b&gt;");
    expect(svg).not.toMatch(/<script/i);
  });
});

describe("the simulated checkers' names", () => {
  const ids = ["A", "B", "C", "D", "E", "F", "G"];

  it("are seven different full names, a first name and a surname, none of them a number or a letter", () => {
    expect(Object.keys(SIMULATED_CHECKER_NAMES).sort()).toEqual(ids);
    const names = ids.map((id) => SIMULATED_CHECKER_NAMES[id]!);
    expect(new Set(names).size).toBe(7);
    expect(new Set(names.map((n) => n.split(" ")[0])).size).toBe(7);
    for (const n of names) expect(n, n).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });

  it("avoid the names of well-known people the demo must not seem to be about", () => {
    const famous = ["Emeka Okafor", "Tunde Bakare", "Funmilayo Ransome-Kuti", "Hauwa Ibrahim", "Ibrahim Babangida", "Chinua Achebe", "Wole Soyinka"];
    for (const n of Object.values(SIMULATED_CHECKER_NAMES)) expect(famous, n).not.toContain(n);
  });

  it("still say what they are: every stored name ends in (automated)", () => {
    for (const id of ids) {
      expect(simulatedName(id)).toBe(`${SIMULATED_CHECKER_NAMES[id]} (automated)`);
      expect(simulatedName(id)).toMatch(/ \(automated\)$/);
    }
    // An id without a name of its own keeps the plain form, still marked.
    expect(simulatedName("Z")).toBe("Checker Z (automated)");
  });

  it("replace the old names in state saved before them, and leave any other name alone", () => {
    const saved = [
      { id: "A", name: "Checker A (simulated)", port: 1 },
      { id: "E", name: "Checker E (simulated)", port: 2 },
      { id: "B", name: "Somebody's own choice (simulated)", port: 3 },
      { id: "G", name: "Ebiere T. (simulated)", port: 4 }, // the short-lived first name and initial
      { id: "C", name: "Ibrahim Suleiman (simulated)", port: 5 }, // the full name before the tag said "automated"
      { id: "D", name: "Funmilayo Olawale (automated)", port: 6 }, // already current
    ];
    expect(withSimulatedNames(saved)).toEqual([
      { id: "A", name: "Adaeze Nwosu (automated)", port: 1 },
      { id: "E", name: "Emeka Ugwu (automated)", port: 2 },
      { id: "B", name: "Somebody's own choice (simulated)", port: 3 },
      { id: "G", name: "Ebiere Tamuno (automated)", port: 4 },
      { id: "C", name: "Ibrahim Suleiman (automated)", port: 5 },
      { id: "D", name: "Funmilayo Olawale (automated)", port: 6 },
    ]);
    // The saved list itself is not changed, and doing it twice changes nothing more.
    expect(saved[0]!.name).toBe("Checker A (simulated)");
    expect(withSimulatedNames(withSimulatedNames(saved))).toEqual(withSimulatedNames(saved));
  });
});
