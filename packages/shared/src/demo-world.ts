// THE DEMO'S MADE-UP WORLD. Simulated checkers cannot visit anywhere, so the demo
// gives them a list of made-up places, each with a made-up truth and a made-up
// picture. Nothing here is real, and the app labels it "simulated" wherever it
// shows. Safe to bundle for the browser.

export interface DemoZone {
  id: number;
  name: string;
  /** Shown next to the name. */
  note: string;
}

export const DEMO_ZONES: DemoZone[] = [
  { id: 1, name: "Lagos · Lekki", note: "Open to anyone." },
  { id: 2, name: "Lagos · Yaba", note: "People only. A check needs at least two people registered here." },
];

/**
 * The names of the demo's seven simulated checkers: common Nigerian first names and surnames (Igbo, Yoruba, Hausa, Ijaw), put together for the
 * demo. They are made up, chosen to avoid the names of well-known people, and are not meant to point at anyone: a name that happens to match a
 * real person is a coincidence. A name ends in " (automated)": that is what the check page and the timeline show beside it (the Network page
 * strips it and shows an Automated badge), and it must stay, because these are programs and not people.
 */
export const SIMULATED_CHECKER_NAMES: Record<string, string> = {
  A: "Adaeze Nwosu",
  B: "Tunde Adebayo",
  C: "Ibrahim Suleiman",
  D: "Funmilayo Olawale",
  E: "Emeka Ugwu",
  F: "Hauwa Mohammed",
  G: "Ebiere Tamuno",
};

/** The names these checkers had before, which state may still hold: the plain "Checker A", and for a short time a first name with an initial. */
const EARLIER_NAMES: Record<string, string> = { A: "Adaeze N.", B: "Tunde A.", C: "Ibrahim S.", D: "Funmilayo O.", E: "Emeka U.", F: "Hauwa M.", G: "Ebiere T." };

/** The stored name of automated checker `id`, with the suffix that says what it is. */
export const simulatedName = (id: string): string => `${SIMULATED_CHECKER_NAMES[id] ?? `Checker ${id}`} (automated)`;

/**
 * State saved before these names existed holds "Checker A (simulated)", or the short-lived "Adaeze N. (simulated)", or the full name with
 * "(simulated)". Give those the current names when it is loaded, so a server that already runs does not need its saved state rewritten.
 * A name that is anything else (one a person chose) is left as it is.
 */
export function withSimulatedNames<T extends { id: string; name: string }>(checkers: T[]): T[] {
  const ours = (c: { id: string; name: string }): boolean => {
    const base = c.name.replace(/ \((?:simulated|automated)\)$/, "");
    return base !== c.name && (base === `Checker ${c.id}` || base === EARLIER_NAMES[c.id] || base === SIMULATED_CHECKER_NAMES[c.id]);
  };
  return checkers.map((c) => (ours(c) ? { ...c, name: simulatedName(c.id) } : c));
}

export interface DemoPlace {
  id: string;
  zone: number;
  place: string;
  question: string;
  /** Where the place is, in degrees. The streets are real, the buildings are made up. */
  lat: number;
  lon: number;
  /** The made-up truth a simulated checker "sees". */
  truth: boolean;
  /** What the made-up picture shows when the answer is yes, and when it is no. */
  sceneYes: string;
  sceneNo: string;
}

export const DEMO_PLACES: DemoPlace[] = [
  {
    id: "plot-14",
    zone: 1,
    place: "Plot 14, Admiralty Way, Lekki (made up)",
    question: "Is the roof on the building?",
    lat: 6.4318,
    lon: 3.4618,
    truth: true,
    sceneYes: "A two-storey building with all its roof sheets on.",
    sceneNo: "A two-storey building with bare rafters and no roof sheets.",
  },
  {
    id: "depot-3",
    zone: 1,
    place: "Depot 3, Free Zone road, Lekki (made up)",
    question: "Has the cement delivery arrived?",
    lat: 6.4411,
    lon: 3.5361,
    truth: false,
    sceneYes: "Pallets of cement bags stacked in the loading bay.",
    sceneNo: "An empty loading bay. No cement bags.",
  },
  {
    id: "borehole-7",
    zone: 1,
    place: "Clinic borehole, Ajah (made up)",
    question: "Is the borehole pumping water?",
    lat: 6.4698,
    lon: 3.5852,
    truth: true,
    sceneYes: "Water running from the borehole tap into a bucket.",
    sceneNo: "A dry tap and a silent pump.",
  },
];

export const demoPlace = (id: string | undefined): DemoPlace | undefined => DEMO_PLACES.find((p) => p.id === id);

/**
 * What a simulated checker answers. For a made-up place it is that place's made-up truth.
 * For anything else a simulated checker cannot know, so it answers yes: the app says so
 * before a requester asks a question of their own.
 */
export function simulatedAnswer(placeId: string | undefined): boolean {
  return demoPlace(placeId)?.truth ?? true;
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if ((line + " " + word).trim().length > width) {
      out.push(line.trim());
      line = word;
    } else {
      line += " " + word;
    }
  }
  if (line.trim()) out.push(line.trim());
  return out.slice(0, 4);
}

/**
 * The picture an automated checker attaches. It is a drawing with words, plainly marked as a drawing and not a
 * photo, that carries the one-time code the way a real photo must.
 */
export function simulatedPhotoSvg(o: { place: string; scene: string; code: string; checker: string; yes: boolean; takenAt: string }): string {
  const scene = wrap(o.scene, 44)
    .map((l, i) => `<text x="40" y="${214 + i * 30}" font-size="22" fill="#f2f0e8">${esc(l)}</text>`)
    .join("");
  const place = wrap(o.place, 52)
    .map((l, i) => `<text x="40" y="${128 + i * 24}" font-size="17" fill="#a7a79a">${esc(l)}</text>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480" font-family="DM Sans, Arial, sans-serif">
<rect width="640" height="480" fill="#1b1c19"/>
<rect x="12" y="12" width="616" height="456" rx="18" fill="none" stroke="#c9a84c" stroke-opacity="0.5" stroke-dasharray="8 8"/>
<text x="40" y="62" font-size="15" letter-spacing="3" fill="#c9a84c" font-family="Space Mono, monospace">DRAWING, NOT A PHOTO</text>
<text x="40" y="88" font-size="14" fill="#6b6b62">No person visited this place. An automated checker drew this picture.</text>
${place}
${scene}
<rect x="40" y="350" width="560" height="86" rx="12" fill="#0f100d" stroke="#f2f0e8" stroke-opacity="0.1"/>
<text x="60" y="384" font-size="13" letter-spacing="2" fill="#a7a79a" font-family="Space Mono, monospace">ONE-TIME CODE</text>
<text x="60" y="420" font-size="32" font-weight="700" letter-spacing="6" fill="#f2f0e8" font-family="Space Mono, monospace">${esc(o.code)}</text>
<text x="580" y="384" font-size="13" text-anchor="end" fill="#a7a79a" font-family="Space Mono, monospace">ANSWER ${o.yes ? "YES" : "NO"}</text>
<text x="580" y="412" font-size="12" text-anchor="end" fill="#6b6b62" font-family="Space Mono, monospace">${esc(o.checker.slice(0, 6))}…${esc(o.checker.slice(-4))}</text>
<text x="580" y="430" font-size="12" text-anchor="end" fill="#6b6b62" font-family="Space Mono, monospace">${esc(o.takenAt)}</text>
</svg>`;
}
