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
// stay away, or seal and then hide its answer, so a person can watch the contract
// deal with a bad checker. Without a plan it is honest.

import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import {
  DatabaseSync,
  MIN_SECONDS_LEFT_TO_ANSWER,
  demoPlace,
  oneTimeCode,
  questionHash,
  sealHash,
  simulatedAnswer,
  simulatedPhotoSvg,
  type CheckView,
  type QuestionRecord,
} from "@landed/shared";

export type Behaviour = "honest" | "lie" | "absent" | "hide";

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
  reveal: (idHex: string, yes: boolean, salt: Buffer, evidence: Buffer) => Promise<{ hash: string }>;
  decide: (idHex: string, yes: boolean, evidence: Buffer) => Promise<{ hash: string }>;
  uploadEvidence: (idHex: string, svg: string) => Promise<void>;
  /** Go on or off duty on chain. */
  setAvailable: (on: boolean) => Promise<{ hash: string }>;
  /** This checker's own record on chain (null if it is not registered). */
  profile: () => Promise<{ available: boolean; suspended: boolean; deposit: bigint } | null>;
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
}

export function createChecker(deps: CheckerDeps) {
  const log = deps.log ?? ((m) => console.log(`[checker ${deps.id}] ${m}`));
  const clock = deps.now ?? (() => Date.now());
  const db = new DatabaseSync(deps.dbPath);
  db.exec(`CREATE TABLE IF NOT EXISTS jobs (
    check_id TEXT PRIMARY KEY, state TEXT NOT NULL, yes INTEGER, salt TEXT, evidence_hash TEXT, svg TEXT, first_seen INTEGER NOT NULL)`);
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
    if (!p.available) {
      await deps.setAvailable(true);
      log(sentAway ? "back on duty" : "was off duty (the contract does that to a checker who misses a check): back on duty");
    }
    sentAway = false;
    lastNote = "";
  }

  /** What this simulated checker "sees", and the picture it attaches. */
  async function look(id: string, c: CheckView, lie: boolean): Promise<{ yes: boolean; svg: string; evidence: Buffer }> {
    const q = await deps.getQuestion(id).catch(() => null);
    // Only trust the text if it is what the requester committed to on chain.
    const verified = q && questionHash(q).toString("hex") === c.questionHash ? q : null;
    const truth = simulatedAnswer(verified?.place_id);
    const yes = lie ? !truth : truth;
    const place = demoPlace(verified?.place_id);
    const scene = place ? (yes ? place.sceneYes : place.sceneNo) : "A simulated checker cannot see a real place, so it answers yes.";
    const svg = simulatedPhotoSvg({
      place: verified?.place ?? "A place this checker could not read",
      scene,
      code: oneTimeCode(id, deps.address),
      checker: deps.address,
      yes,
      takenAt: `${new Date(clock()).toISOString().slice(0, 16).replace("T", " ")} UTC`,
    });
    return { yes, svg, evidence: createHash("sha256").update(svg, "utf8").digest() };
  }

  async function handle(id: string, chainNow: number): Promise<string> {
    const c = await deps.getCheck(id);
    if (!c) return "unknown check";
    const mine = c.slots.find((x) => x.checker === deps.address);
    if (!mine) return "not picked";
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
        const seen = await look(id, c, plan === "lie");
        // Save the answer and the salt BEFORE sending anything, so a restart can still reveal it.
        db.prepare("UPDATE jobs SET state = ?, yes = ?, salt = ?, evidence_hash = ?, svg = ? WHERE check_id = ?").run(
          myTurnToSeal ? "sealing" : "deciding",
          seen.yes ? 1 : 0,
          randomBytes(32).toString("hex"),
          seen.evidence.toString("hex"),
          seen.svg,
          id,
        );
        if (plan === "lie") log(`${id.slice(0, 8)}: lying (demo plan)`);
        row = getRow(id)!;
      }
      const yes = row.yes === 1;
      const evidence = Buffer.from(row.evidence_hash!, "hex");
      if (myTurnToSeal) {
        const commitment = sealHash(Buffer.from(id, "hex"), deps.address, yes, Buffer.from(row.salt!, "hex"), evidence);
        const r = await deps.seal(id, commitment);
        setState(id, "sealed");
        log(`${id.slice(0, 8)}: sealed an answer (${r.hash.slice(0, 10)}…)`);
        return "sealed";
      }
      const r = await deps.decide(id, yes, evidence);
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
      const plan = await deps.getPlan(id).catch(() => "honest" as Behaviour);
      if (plan === "hide") return "hiding its answer (demo plan)";
      // Let the other checker open first if it sorts first, so the two reveals land in different ledgers.
      if (!revealSeen.has(id)) revealSeen.set(id, clock());
      const other = c.slots.find((x) => x.sealedRound && x.state === "Sealed" && x.checker !== deps.address);
      if (other && deps.address > other.checker && clock() - revealSeen.get(id)! < stagger) return "letting the other checker open first";
      if (Number(c.deadline) - chainNow < 2) return "too close to the deadline to reveal";
      const r = await deps.reveal(id, row.yes === 1, Buffer.from(row.salt, "hex"), Buffer.from(row.evidence_hash!, "hex"));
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
        log(`cannot list jobs: ${e instanceof Error ? e.message : e}`);
        return;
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
        if ((await deps.profile())?.available) await deps.setAvailable(false);
        sentAway = true;
        // Sent away until told otherwise, unless it is to come back when the next check starts.
        wantOn = Boolean(b.until_next_check);
        returnAfter = b.until_next_check ? { count: await deps.createdCount(), at: clock() } : null;
      }
      log(on ? "on duty" : `off duty${returnAfter ? " until the next check starts" : ""}`);
      return c.json({ ok: true, on, until_next_check: returnAfter !== null });
    } catch (e) {
      return c.json({ error: "failed", message: e instanceof Error ? e.message.slice(0, 200) : String(e) }, 502);
    }
  });

  return { app, tick, handle, db };
}
