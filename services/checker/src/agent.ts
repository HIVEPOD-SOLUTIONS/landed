// A SIMULATED CHECKER. In real use a checker is a person with a phone. For the
// demo, this program stands in for one: it "travels" for a few seconds, reads the
// demo's made-up truth for the place, draws a picture marked "Simulated photo",
// and then does exactly what a person's phone would do on chain: seal an answer,
// reveal it, or answer in the open.
//
// It holds its own testnet key and signs its own transactions. Before every step it
// re-reads the contract, so it never acts on a check that has moved on.
//
// DEMO ONLY: it asks the API for a "plan" before it acts. A plan can make it lie,
// stay away, seal and then hide its answer, or send a location far from the place, so a person
// can watch the contract deal with a bad checker. Without a plan it is honest.
//
// In a private draw nobody is picked for it: it looks at every open private check in its zone,
// works out from its own hash chain whether it holds a winning ticket (nobody else can tell),
// and only then travels, and claims a seat and seals in one call.

import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import {
  DatabaseSync,
  MIN_SECONDS_LEFT_TO_ANSWER,
  NO_READING,
  demoPlace,
  holdsTicket,
  oneTimeCode,
  questionHash,
  sealHash,
  simulatedAnswer,
  simulatedPhotoSvg,
  toE6,
  type CheckView,
  type QuestionRecord,
  type Reading,
} from "@landed/shared";

export type Behaviour = "honest" | "lie" | "absent" | "hide" | "far";

export interface CheckerDeps {
  id: string;
  name: string;
  address: string;
  dbPath: string;
  /** Seconds between being picked and answering: the "journey". Also gives a person time to press a demo control. */
  travelSeconds: number;
  internalToken: string;
  /** Check ids where this checker still has something to do. */
  listJobs: () => Promise<string[]>;
  getCheck: (idHex: string) => Promise<CheckView | null>;
  /** The public question text. It is only trusted if it matches the hash on chain. */
  getQuestion: (idHex: string) => Promise<QuestionRecord | null>;
  getPlan: (idHex: string) => Promise<Behaviour>;
  chainTime: () => Promise<number>;
  seal: (idHex: string, commitment: Buffer) => Promise<{ hash: string }>;
  reveal: (idHex: string, yes: boolean, salt: Buffer, evidence: Buffer, reading: Reading) => Promise<{ hash: string }>;
  decide: (idHex: string, yes: boolean, evidence: Buffer, reading: Reading) => Promise<{ hash: string }>;
  /** Private draw: the link of this checker's hash chain that a claim reveals next, or null if it has no chain. */
  nextLink?: () => Promise<Buffer | null>;
  /** Private draw: take a seat in the sealed round and seal in one call. */
  claimSeal?: (idHex: string, link: Buffer, commitment: Buffer) => Promise<{ hash: string }>;
  /** Private draw: take the seat for the extra answer and give it in the open. */
  claimDecide?: (idHex: string, link: Buffer, yes: boolean, evidence: Buffer, reading: Reading) => Promise<{ hash: string }>;
  /** Renew what runs out: the ID desk's statement, and a draw chain that is nearly used up. */
  maintain?: () => Promise<void>;
  uploadEvidence: (idHex: string, svg: string) => Promise<void>;
  /** Go on or off duty on chain. */
  setAvailable: (on: boolean) => Promise<{ hash: string }>;
  /** This checker's own record on chain (null if it is not registered). */
  profile: () => Promise<{ available: boolean; suspended: boolean; deposit: bigint; reserved?: bigint } | null>;
  /** DEMO: ask the demo's owner to lift this simulated checker's suspension. */
  askReinstate: () => Promise<void>;
  /** Add this much to the deposit from the checker's own wallet (the demo faucet refills the wallet). */
  topUp: (amount: bigint) => Promise<void>;
  /** Refill the deposit to `depositTarget` when it falls below `depositFloor`. Leave both out to never refill. */
  depositFloor?: bigint;
  depositTarget?: bigint;
  /** Milliseconds between looks at its own record. Default 10000. */
  upkeepMs?: number;
  /** How many checks have ever been created (to notice "the next check has started"). */
  createdCount: () => Promise<number>;
  /**
   * Two checkers who act in the same ledger collide: the second one's transaction was simulated
   * before the first one changed the check, so it fails and has to be sent again. To avoid that,
   * checkers spread their answers over up to this many milliseconds. Default 6000 (about a ledger).
   */
  staggerMs?: number;
  now?: () => number;
  log?: (m: string) => void;
}

interface JobRow {
  check_id: string;
  state: "seen" | "skipped" | "sealing" | "sealed" | "revealed" | "deciding" | "decided" | "uploaded";
  yes: number | null;
  salt: string | null;
  evidence_hash: string | null;
  svg: string | null;
  first_seen: number;
  /** The location reading sealed with the answer (accuracy 0: none). */
  lat_e6: number;
  lon_e6: number;
  accuracy_m: number;
}

const rowReading = (r: JobRow): Reading => ({ latE6: r.lat_e6 ?? 0, lonE6: r.lon_e6 ?? 0, accuracyM: r.accuracy_m ?? 0 });

export function createChecker(deps: CheckerDeps) {
  const log = deps.log ?? ((m) => console.log(`[checker ${deps.id}] ${m}`));
  const clock = deps.now ?? (() => Date.now());
  const db = new DatabaseSync(deps.dbPath);
  db.exec(`CREATE TABLE IF NOT EXISTS jobs (
    check_id TEXT PRIMARY KEY, state TEXT NOT NULL, yes INTEGER, salt TEXT, evidence_hash TEXT, svg TEXT, first_seen INTEGER NOT NULL,
    lat_e6 INTEGER NOT NULL DEFAULT 0, lon_e6 INTEGER NOT NULL DEFAULT 0, accuracy_m INTEGER NOT NULL DEFAULT 0)`);
  for (const col of ["lat_e6", "lon_e6", "accuracy_m"]) {
    try {
      db.exec(`ALTER TABLE jobs ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`);
    } catch {
      // already there
    }
  }
  const getRow = (id: string) => db.prepare("SELECT * FROM jobs WHERE check_id = ?").get(id) as JobRow | undefined;
  const setState = (id: string, state: JobRow["state"]) => db.prepare("UPDATE jobs SET state = ? WHERE check_id = ?").run(state, id);

  const stagger = deps.staggerMs ?? 6000;
  /** A fixed share of the stagger for this checker on this check, so two checkers rarely pick the same moment. */
  const myDelay = (id: string): number => (stagger === 0 ? 0 : (createHash("sha256").update(deps.address + id).digest()[0]! % 6) * (stagger / 6));
  /** When this checker first saw that reveals were open, per check. */
  const revealSeen = new Map<string, number>();

  /** Off duty until the next check starts (a demo control), and the check count when that began. */
  let returnAfter: { count: number; at: number } | null = null;
  /** What the demo last asked for: on duty, unless it sent this checker away until told otherwise. */
  let wantOn = true;
  /** True from the moment the demo sent it away until it is back: so the log says why it was off duty. */
  let sentAway = false;
  let lastUpkeep = -Infinity;
  let lastNote = "";
  /** Log a standing condition once, not on every round. */
  const note = (m: string) => {
    if (m === lastNote) return;
    lastNote = m;
    log(m);
  };

  /**
   * What a person does for themselves between jobs. The contract takes a checker who misses a
   * check off duty, and it has to come back by itself; it also needs enough on deposit to be picked.
   * DEMO ONLY: it asks the demo's owner to lift a suspension too. A real owner would look first.
   */
  async function upkeep(): Promise<void> {
    let p = await deps.profile();
    if (!p) return;
    if (p.suspended) {
      await deps.askReinstate();
      p = await deps.profile();
      if (!p || p.suspended) return note("suspended after failed hidden tests: waiting for the owner to lift it");
      log("was suspended after failed hidden tests: the demo's owner lifted it");
    }
    if (deps.depositFloor !== undefined && deps.depositTarget !== undefined && p.deposit < deps.depositFloor) {
      await deps.topUp(deps.depositTarget - p.deposit);
      log("the deposit had run low: topped it up from the wallet");
    }
    await deps.maintain?.();
    if (!p.available) {
      await deps.setAvailable(true);
      log(sentAway ? "back on duty" : "was off duty (the contract does that to a checker who misses a check): back on duty");
    }
    sentAway = false;
    lastNote = "";
  }

  /**
   * Where this simulated checker "is" when it takes the photo: near the place (inside 40% of its
   * radius, a spot fixed by its address and the check) or, on a demo plan, six kilometres away. A
   * place it cannot locate gives no reading. A real checker's phone reports its real position.
   */
  function readingFor(q: QuestionRecord | null, id: string, far: boolean): Reading {
    const known = q?.place_id ? demoPlace(q.place_id) : undefined;
    const place = q?.geo ? { lat: q.geo.lat, lon: q.geo.lon, radius: q.geo.radius_m } : known ? { lat: known.lat, lon: known.lon, radius: 150 } : null;
    if (!place) return NO_READING;
    const h = createHash("sha256").update(deps.address + id).digest();
    const metres = place.radius * 0.4 * (h[0]! / 255);
    const angle = (h[1]! / 255) * 2 * Math.PI;
    const dNorth = metres * Math.cos(angle);
    const dEast = metres * Math.sin(angle);
    const latE6 = toE6(place.lat) + Math.round((dNorth / 111_195) * 1_000_000);
    let lonE6 = toE6(place.lon) + Math.round((dEast / (111_195 * Math.cos((place.lat * Math.PI) / 180))) * 1_000_000);
    if (far) lonE6 += 60_000;
    return { latE6, lonE6, accuracyM: 6 + (h[2]! % 20) };
  }

  /** What this simulated checker "sees", and the picture it attaches. */
  async function look(id: string, c: CheckView, lie: boolean, far = false): Promise<{ yes: boolean; svg: string; evidence: Buffer; reading: Reading }> {
    const q = await deps.getQuestion(id).catch(() => null);
    // Only trust the text if it is what the requester committed to on chain.
    const verified = q && questionHash(q).toString("hex") === c.questionHash ? q : null;
    const truth = simulatedAnswer(verified?.place_id);
    const yes = lie ? !truth : truth;
    const place = demoPlace(verified?.place_id);
    const scene = place ? (yes ? place.sceneYes : place.sceneNo) : "An automated checker cannot see a real place, so it answers yes.";
    const svg = simulatedPhotoSvg({
      place: verified?.place ?? "A place this checker could not read",
      scene,
      code: oneTimeCode(id, deps.address),
      checker: deps.address,
      yes,
      takenAt: `${new Date(clock()).toISOString().slice(0, 16).replace("T", " ")} UTC`,
    });
    return { yes, svg, evidence: createHash("sha256").update(svg, "utf8").digest(), reading: readingFor(verified, id, far) };
  }

  async function handle(id: string, chainNow: number): Promise<string> {
    const c = await deps.getCheck(id);
    if (!c) return "unknown check";
    const mine = c.slots.find((x) => x.checker === deps.address);
    if (!mine) return c.privateDraw ? handlePrivate(id, c, chainNow) : "not picked";
    let row = getRow(id);
    const myTurnToSeal = c.status === "Sealing" && mine.sealedRound && mine.state === "Assigned";
    const myTurnToDecide = c.status === "Deciding" && !mine.sealedRound && mine.state === "Assigned";

    if (myTurnToSeal || myTurnToDecide) {
      if (!row) {
        db.prepare("INSERT INTO jobs (check_id, state, first_seen) VALUES (?, 'seen', ?)").run(id, clock());
        return "picked: on the way";
      }
      if (row.state === "skipped") return "staying away";
      if (clock() - row.first_seen < deps.travelSeconds * 1000 + myDelay(id)) return "on the way";
      if (Number(c.deadline) - chainNow < MIN_SECONDS_LEFT_TO_ANSWER) return "too close to the deadline to answer";

      if (row.state === "seen") {
        const plan = await deps.getPlan(id).catch(() => "honest" as Behaviour);
        if (plan === "absent") {
          setState(id, "skipped");
          log(`${id.slice(0, 8)}: staying away (demo plan)`);
          return "staying away";
        }
        const seen = await look(id, c, plan === "lie", plan === "far");
        // Save the answer and the salt BEFORE sending anything, so a restart can still reveal it.
        db.prepare("UPDATE jobs SET state = ?, yes = ?, salt = ?, evidence_hash = ?, svg = ?, lat_e6 = ?, lon_e6 = ?, accuracy_m = ? WHERE check_id = ?").run(
          myTurnToSeal ? "sealing" : "deciding",
          seen.yes ? 1 : 0,
          randomBytes(32).toString("hex"),
          seen.evidence.toString("hex"),
          seen.svg,
          seen.reading.latE6,
          seen.reading.lonE6,
          seen.reading.accuracyM,
          id,
        );
        if (plan === "lie") log(`${id.slice(0, 8)}: lying (demo plan)`);
        if (plan === "far") log(`${id.slice(0, 8)}: reporting a location far from the place (demo plan)`);
        row = getRow(id)!;
      }
      const yes = row.yes === 1;
      const evidence = Buffer.from(row.evidence_hash!, "hex");
      if (myTurnToSeal) {
        const commitment = sealHash(Buffer.from(id, "hex"), deps.address, yes, Buffer.from(row.salt!, "hex"), evidence, rowReading(row));
        const r = await deps.seal(id, commitment);
        setState(id, "sealed");
        log(`${id.slice(0, 8)}: sealed an answer (${r.hash.slice(0, 10)}…)`);
        return "sealed";
      }
      const r = await deps.decide(id, yes, evidence, rowReading(row));
      setState(id, "decided");
      log(`${id.slice(0, 8)}: answered ${yes ? "yes" : "no"} in the open (${r.hash.slice(0, 10)}…)`);
      await upload(id);
      return "decided";
    }

    if (c.status === "Revealing" && mine.state === "Sealed") {
      if (!row || row.salt === null || row.yes === null) {
        log(`${id.slice(0, 8)}: cannot open the sealed answer: no record of it`);
        return "no record";
      }
      if (row.state === "skipped") return "cannot open the answer";
      const plan = await deps.getPlan(id).catch(() => "honest" as Behaviour);
      if (plan === "hide") return "hiding its answer (demo plan)";
      // Let the other checker open first if it sorts first, so the two reveals land in different ledgers.
      if (!revealSeen.has(id)) revealSeen.set(id, clock());
      const other = c.slots.find((x) => x.sealedRound && x.state === "Sealed" && x.checker !== deps.address);
      if (other && deps.address > other.checker && clock() - revealSeen.get(id)! < stagger) return "letting the other checker open first";
      if (Number(c.deadline) - chainNow < 2) return "too close to the deadline to reveal";
      let r: { hash: string };
      try {
        r = await deps.reveal(id, row.yes === 1, Buffer.from(row.salt, "hex"), Buffer.from(row.evidence_hash!, "hex"), rowReading(row));
      } catch (e) {
        // The contract refuses an answer whose location is missing, too vague or too far. Nothing to retry.
        if (/#26\b/.test(String(e instanceof Error ? e.message : e))) {
          setState(id, "skipped");
          log(`${id.slice(0, 8)}: the contract refused to open its answer: the location it sealed is not near the place`);
          return "refused: bad location";
        }
        throw e;
      }
      setState(id, "revealed");
      log(`${id.slice(0, 8)}: opened its answer: ${row.yes === 1 ? "yes" : "no"} (${r.hash.slice(0, 10)}…)`);
      await upload(id);
      return "revealed";
    }

    // The answer is public but the picture did not reach the API earlier: try again.
    if (mine.state === "Revealed" && row?.svg && row.state !== "uploaded") {
      await upload(id);
      return "uploaded";
    }
    return "nothing to do";
  }

  /**
   * A private check with an open seat. Nobody picked this checker: it holds a ticket, or it does
   * not, and only it can tell. If it does, it travels, looks, and claims a seat and seals in one call.
   */
  async function handlePrivate(id: string, c: CheckView, chainNow: number): Promise<string> {
    if (!deps.nextLink || !deps.claimSeal || !deps.claimDecide) return "no private draw here";
    const sealing = c.status === "Sealing";
    if (!sealing && c.status !== "Deciding") return "not open";
    if (c.requester === deps.address || c.beneficiary === deps.address || c.barred.includes(deps.address)) return "not eligible";
    const link = await deps.nextLink();
    if (!link) return "no draw chain";
    let row = getRow(id);
    if (!row) {
      if (!holdsTicket(c, link)) return "no winning ticket";
      const p = await deps.profile();
      if (!p || !p.available || p.suspended || p.deposit - (p.reserved ?? 0n) < c.stake) return "not ready to take a seat";
      db.prepare("INSERT INTO jobs (check_id, state, first_seen) VALUES (?, 'seen', ?)").run(id, clock());
      log(`${id.slice(0, 8)}: holds a winning ticket (nobody else can tell): on the way`);
      return "holds a ticket: on the way";
    }
    if (row.state === "skipped") return "staying away";
    if (row.state !== "seen") return "already took a seat";
    if (clock() - row.first_seen < deps.travelSeconds * 1000 + myDelay(id)) return "on the way";
    if (Number(c.deadline) - chainNow < MIN_SECONDS_LEFT_TO_ANSWER) return "too close to the deadline to answer";
    // The draw may have moved on while it travelled: the seats may be taken or the phase over.
    if (!holdsTicket(c, link)) {
      setState(id, "skipped");
      return "the ticket no longer wins";
    }
    const plan = await deps.getPlan(id).catch(() => "honest" as Behaviour);
    if (plan === "absent") {
      setState(id, "skipped");
      log(`${id.slice(0, 8)}: staying away (demo plan)`);
      return "staying away";
    }
    const seen = await look(id, c, plan === "lie", plan === "far");
    const salt = randomBytes(32);
    db.prepare("UPDATE jobs SET state = ?, yes = ?, salt = ?, evidence_hash = ?, svg = ?, lat_e6 = ?, lon_e6 = ?, accuracy_m = ? WHERE check_id = ?").run(
      sealing ? "sealing" : "deciding",
      seen.yes ? 1 : 0,
      salt.toString("hex"),
      seen.evidence.toString("hex"),
      seen.svg,
      seen.reading.latE6,
      seen.reading.lonE6,
      seen.reading.accuracyM,
      id,
    );
    if (plan === "lie") log(`${id.slice(0, 8)}: lying (demo plan)`);
    try {
      if (sealing) {
        const commitment = sealHash(Buffer.from(id, "hex"), deps.address, seen.yes, salt, seen.evidence, seen.reading);
        const r = await deps.claimSeal(id, link, commitment);
        setState(id, "sealed");
        log(`${id.slice(0, 8)}: took a seat and sealed an answer (${r.hash.slice(0, 10)}…)`);
        return "claimed and sealed";
      }
      const r = await deps.claimDecide(id, link, seen.yes, seen.evidence, seen.reading);
      setState(id, "decided");
      log(`${id.slice(0, 8)}: took the seat and answered ${seen.yes ? "yes" : "no"} in the open (${r.hash.slice(0, 10)}…)`);
      await upload(id);
      return "claimed and decided";
    } catch (e) {
      // Somebody else took the seat first, or the phase changed: nothing was spent, nothing to retry.
      if (/#(35|36|9|10)\b/.test(String(e instanceof Error ? e.message : e))) {
        setState(id, "skipped");
        log(`${id.slice(0, 8)}: the seat was gone before it could claim it`);
        return "seat gone";
      }
      throw e;
    }
  }

  async function upload(id: string): Promise<void> {
    const row = getRow(id);
    if (!row?.svg) return;
    try {
      await deps.uploadEvidence(id, row.svg);
      setState(id, "uploaded");
    } catch (e) {
      log(`${id.slice(0, 8)}: could not store the picture yet: ${e instanceof Error ? e.message.slice(0, 120) : e}`);
    }
  }

  let busy = false;
  async function tick(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      if (returnAfter) {
        // Back on duty once the next check has started, or after ten minutes whatever happens.
        const count = await deps.createdCount().catch(() => returnAfter!.count);
        if (count > returnAfter.count || clock() - returnAfter.at > 600_000) {
          returnAfter = null;
          lastUpkeep = -Infinity; // now, and through the path that tries again if the transaction fails
        }
      }
      if (!returnAfter && wantOn && clock() - lastUpkeep >= (deps.upkeepMs ?? 10_000)) {
        lastUpkeep = clock();
        await upkeep().catch((e) => note(`cannot look after itself right now: ${e instanceof Error ? e.message.slice(0, 160) : e}`));
      }
      let ids: string[];
      try {
        ids = await deps.listJobs();
      } catch (e) {
        // The API is slow or down. A deadline does not wait for it, so carry on with what this checker is
        // already doing (it keeps its own record): sealing, opening, or answering in the open.
        ids = (db.prepare("SELECT check_id FROM jobs WHERE state IN ('seen', 'sealing', 'deciding', 'sealed') ORDER BY first_seen DESC LIMIT 6").all() as { check_id: string }[]).map((r) => r.check_id);
        note(`cannot list jobs (${e instanceof Error ? e.message : e}); carrying on with ${ids.length} it already has`);
        if (ids.length === 0) return;
      }
      if (ids.length === 0) return;
      const chainNow = await deps.chainTime();
      for (const id of ids) {
        try {
          await handle(id, chainNow);
        } catch (e) {
          log(`${id.slice(0, 8)}: ${e instanceof Error ? e.message.slice(0, 180) : e}`);
        }
      }
    } finally {
      busy = false;
    }
  }

  // --- A small control surface for the demo -----------------------------------

  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, id: deps.id, name: deps.name, address: deps.address, simulated: true, off_until_next_check: returnAfter !== null }));
  app.post("/control/duty", async (c) => {
    if (c.req.header("authorization") !== `Bearer ${deps.internalToken}`) return c.json({ error: "forbidden" }, 403);
    const b = (await c.req.json().catch(() => ({}))) as { on?: boolean; until_next_check?: boolean };
    const on = b.on !== false;
    try {
      if (on) {
        // Also lifts a suspension (demo) and refills a low deposit, so "on duty" means it can be picked.
        returnAfter = null;
        wantOn = true;
        lastUpkeep = clock();
        await upkeep();
      } else {
        // Until this call is done nothing may put it back on duty: upkeep sees a checker that is off duty and
        // wants to be on duty, and does exactly that. It once did, between a practice check's simulation and its
        // execution, and the draw then read a checker's record the transaction had not declared.
        const wanted = wantOn;
        wantOn = false;
        try {
          if ((await deps.profile())?.available) await deps.setAvailable(false);
          const count = b.until_next_check ? await deps.createdCount() : 0;
          sentAway = true;
          // Sent away until told otherwise, unless it is to come back when the next check starts.
          wantOn = Boolean(b.until_next_check);
          returnAfter = b.until_next_check ? { count, at: clock() } : null;
        } catch (e) {
          wantOn = wanted;
          throw e;
        }
      }
      log(on ? "on duty" : `off duty${returnAfter ? " until the next check starts" : ""}`);
      return c.json({ ok: true, on, until_next_check: returnAfter !== null });
    } catch (e) {
      return c.json({ error: "failed", message: e instanceof Error ? e.message.slice(0, 200) : String(e) }, 502);
    }
  });

  return { app, tick, handle, db };
}
