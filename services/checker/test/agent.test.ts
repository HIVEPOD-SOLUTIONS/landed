import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { ONE, questionHash, sealHash, type CheckView, type QuestionRecord, type Rules, type SlotView, DEMO_PLACES, distanceM, type Reading, holdsTicket } from "@landed/shared";
import { createChecker, type Behaviour } from "../src/agent.js";

const ME = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const ID = "ab".repeat(32);
const ZERO = "0".repeat(64);
const RULES: Rules = { minFee: ONE, maxFee: 100n * ONE, stakeMultiple: 5, wrongBps: 5000, noShowBps: 1000, testFailBps: 10000, protocolFeeBps: 1000, sealWindow: 120n, revealWindow: 45n, decideWindow: 90n, holdPeriod: 45n, maxCheckers: 5, maxFailedTests: 3, appealBondMultiple: 3 };
// A made-up place whose made-up truth is NO.
const QUESTION: QuestionRecord = { v: 1, zone: 1, place: "Depot 3, Free Zone road, Lekki (made up)", place_id: "depot-3", question: "Has the cement delivery arrived?" };

const slot = (o: Partial<SlotView>): SlotView => ({ checker: ME, state: "Assigned", sealedRound: true, commitment: ZERO, answer: null, evidence: ZERO, lost: 0n, stakeHeld: true, latE6: 0, lonE6: 0, accuracyM: 0, ...o });
const check = (o: Partial<CheckView>): CheckView => ({ id: ID, requester: "GR", zone: 1, questionHash: questionHash(QUESTION).toString("hex"), seal: ZERO, fee: 2n * ONE, stake: 10n * ONE, rules: RULES, status: "Sealing", deadline: 1_000n, slots: [slot({}), slot({ checker: OTHER })], answer: null, held: 0n, createdAt: 0n, decidedAt: 0n, releaseAfter: 0n, stakesReleased: false, testRevealed: false, beneficiary: "GR", privateDraw: false, seed: "0".repeat(64), pool: 0, round: 0, epoch: 0, geo: null, panel: 2, appealOf: null, barred: [], ...o });

function world(start: CheckView = check({})) {
  const w = {
    check: start as CheckView | null,
    question: QUESTION as QuestionRecord | null,
    plan: "honest" as Behaviour,
    clock: 0,
    chainNow: 100,
    available: true,
    suspended: false,
    deposit: 100n * ONE,
    reinstated: 0,
    ownerDown: false,
    failDuty: 0,
    /** The RPC client rejects with a plain object ({ code, message }), not an Error: set to make setAvailable do that. */
    failDutyPlain: false,
    toppedUp: [] as bigint[],
    created: 3,
    /** While set, the API is slow to say how many checks have been created. */
    countGate: null as Promise<void> | null,
    sealed: [] as Buffer[],
    revealed: [] as { yes: boolean; salt: Buffer; evidence: Buffer; reading: Reading }[],
    decided: [] as { yes: boolean; evidence: Buffer }[],
    uploads: [] as string[],
    /** Private draw: the next link of this checker's chain, and the claims it made. */
    link: null as Buffer | null,
    claimed: [] as { link: Buffer; commitment: Buffer }[],
    claimedOpen: [] as { link: Buffer; yes: boolean }[],
    duty: [] as boolean[],
    failUpload: false,
    logs: [] as string[],
  };
  const dbPath = join(mkdtempSync(join(tmpdir(), "landed-checker-")), "c.sqlite");
  const make = () =>
    createChecker({
      id: "A",
      name: "Checker A (simulated)",
      address: ME,
      dbPath,
      travelSeconds: 10,
      staggerMs: 0,
      internalToken: "secret",
      listJobs: async () => (w.check ? [ID] : []),
      getCheck: async () => w.check,
      getQuestion: async () => w.question,
      getPlan: async () => w.plan,
      chainTime: async () => w.chainNow,
      seal: async (_id, commitment) => {
        w.sealed.push(commitment);
        w.check = { ...w.check!, slots: w.check!.slots.map((s) => (s.checker === ME ? { ...s, state: "Sealed" as const, commitment: commitment.toString("hex") } : s)) };
        return { hash: "1".repeat(64) };
      },
      reveal: async (_id, yes, salt, evidence, reading) => {
        w.revealed.push({ yes, salt, evidence, reading });
        w.check = { ...w.check!, slots: w.check!.slots.map((s) => (s.checker === ME ? { ...s, state: "Revealed" as const, answer: yes ? ("yes" as const) : ("no" as const), evidence: evidence.toString("hex") } : s)) };
        return { hash: "2".repeat(64) };
      },
      decide: async (_id, yes, evidence) => {
        w.decided.push({ yes, evidence });
        w.check = { ...w.check!, status: "Final", slots: w.check!.slots.map((s) => (s.checker === ME ? { ...s, state: "Revealed" as const, answer: yes ? ("yes" as const) : ("no" as const), evidence: evidence.toString("hex") } : s)) };
        return { hash: "3".repeat(64) };
      },
      uploadEvidence: async (_id, svg) => {
        if (w.failUpload) throw new Error("api down");
        w.uploads.push(svg);
      },
      nextLink: async () => w.link,
      claimSeal: async (_id, link, commitment) => {
        w.claimed.push({ link, commitment });
        w.check = { ...w.check!, slots: [...w.check!.slots, slot({ checker: ME, state: "Sealed", commitment: commitment.toString("hex") })] };
        return { hash: "5".repeat(64) };
      },
      claimDecide: async (_id, link, yes) => {
        w.claimedOpen.push({ link, yes });
        return { hash: "6".repeat(64) };
      },
      setAvailable: async (on) => {
        if (on && w.suspended) throw new Error("Error(Contract, #25)");
        // eslint-disable-next-line no-throw-literal
        if (w.failDutyPlain) throw { code: -32602, message: "RPC refused the call: invalid params" };
        if (w.failDuty > 0) {
          w.failDuty -= 1;
          throw new Error("set_available: transaction abc FAILED");
        }
        w.available = on;
        w.duty.push(on);
        return { hash: "4".repeat(64) };
      },
      profile: async () => ({ available: w.available, suspended: w.suspended, deposit: w.deposit }),
      askReinstate: async () => {
        if (w.ownerDown) throw new Error("the owner is not reachable");
        w.reinstated += 1;
        w.suspended = false;
      },
      topUp: async (amount) => {
        w.toppedUp.push(amount);
        w.deposit += amount;
      },
      depositTarget: 100n * ONE,
      depositFloor: 50n * ONE,
      createdCount: async () => {
        await w.countGate;
        return w.created;
      },
      now: () => w.clock,
      log: (m) => w.logs.push(m),
    });
  return { w, agent: make(), restart: make };
}

/** Walk the agent through picked -> travelled -> sealed. */
async function sealOnce(t: ReturnType<typeof world>) {
  await t.agent.tick(); // sees the job, starts "travelling"
  t.w.clock += 10_000;
  await t.agent.tick();
}

describe("a simulated checker", () => {
  it("travels first, then seals the made-up truth, bound to itself and its picture", async () => {
    const t = world();
    await t.agent.tick();
    t.w.clock += 9_000;
    await t.agent.tick();
    expect(t.w.sealed).toHaveLength(0); // still on the way
    t.w.clock += 1_000;
    await t.agent.tick();
    expect(t.w.sealed).toHaveLength(1);

    // Both in, reveals open.
    t.w.check = { ...t.w.check!, status: "Revealing" };
    await t.agent.tick();
    expect(t.w.revealed).toHaveLength(1);
    const r = t.w.revealed[0]!;
    expect(r.yes).toBe(false); // the cement has not arrived
    // What it revealed is exactly what it sealed.
    expect(sealHash(Buffer.from(ID, "hex"), ME, r.yes, r.salt, r.evidence, r.reading).equals(t.w.sealed[0]!)).toBe(true);
    // The place is a made-up one with coordinates, so it gives a reading: near the place, never exactly on it, and sealed with the answer.
    expect(r.reading.accuracyM).toBeGreaterThan(0);
    expect(distanceM(DEMO_PLACES.find((p) => p.id === "depot-3")!.lat * 1e6, DEMO_PLACES.find((p) => p.id === "depot-3")!.lon * 1e6, r.reading.latE6, r.reading.lonE6)).toBeLessThanOrEqual(60);
    // And the picture it stored is the one the evidence hash commits to.
    expect(t.w.uploads).toHaveLength(1);
    expect(createHash("sha256").update(t.w.uploads[0]!, "utf8").digest().equals(r.evidence)).toBe(true);
    expect(t.w.uploads[0]).toContain("DRAWING, NOT A PHOTO");
    expect(t.w.uploads[0]).toContain("An empty loading bay");
    await t.agent.tick();
    expect(t.w.revealed).toHaveLength(1); // nothing twice
  });

  it("does nothing on a check it was not picked for, or when it is not its turn", async () => {
    const t = world(check({ slots: [slot({ checker: OTHER })] }));
    t.w.clock = 60_000;
    await t.agent.tick();
    await t.agent.tick();
    expect(t.w.sealed).toHaveLength(0);
    const u = world(check({ status: "Deciding" })); // it is in the sealed round; an extra is deciding
    await sealOnce(u);
    expect(u.w.sealed.length + u.w.decided.length).toBe(0);
  });

  it("will not answer when the deadline is too close to make it", async () => {
    const t = world(check({ deadline: 105n })); // 5 seconds left on chain
    await sealOnce(t);
    expect(t.w.sealed).toHaveLength(0);
  });

  it("keeps its sealed answer across a restart and can still open it", async () => {
    const t = world();
    await sealOnce(t);
    expect(t.w.sealed).toHaveLength(1);
    const again = t.restart(); // same database, fresh process
    t.w.check = { ...t.w.check!, status: "Revealing" };
    await again.tick();
    expect(t.w.revealed).toHaveLength(1);
    const r = t.w.revealed[0]!;
    expect(sealHash(Buffer.from(ID, "hex"), ME, r.yes, r.salt, r.evidence, r.reading).equals(t.w.sealed[0]!)).toBe(true);
  });

  it("sends the same seal again if the first attempt's outcome is unknown", async () => {
    const t = world();
    await sealOnce(t);
    // Pretend the chain never saw it: the slot is still Assigned.
    t.w.check = check({});
    await t.agent.tick();
    expect(t.w.sealed).toHaveLength(2);
    expect(t.w.sealed[0]!.equals(t.w.sealed[1]!)).toBe(true);
  });

  it("only trusts a question that matches the hash on chain", async () => {
    const t = world();
    // The API hands back different words than the requester committed to.
    t.w.question = { ...QUESTION, place_id: "plot-14", question: "Is the roof on the building?" };
    await sealOnce(t);
    t.w.check = { ...t.w.check!, status: "Revealing" };
    await t.agent.tick();
    // It cannot verify the place, so it gives the default answer and says so in its picture.
    expect(t.w.revealed[0]!.yes).toBe(true);
    expect(t.w.uploads[0]).toContain("An automated checker cannot see a real");
    expect(t.w.uploads[0]).not.toContain("roof");
  });

  it("answers in the open when picked as the extra checker", async () => {
    const t = world(check({ status: "Deciding", slots: [slot({ checker: OTHER, state: "Revealed", answer: "yes" }), slot({ sealedRound: false })] }));
    await sealOnce(t);
    expect(t.w.sealed).toHaveLength(0);
    expect(t.w.decided).toEqual([{ yes: false, evidence: expect.any(Buffer) }]);
    expect(t.w.uploads).toHaveLength(1);
  });

  it("retries storing its picture if the API was down", async () => {
    const t = world();
    await sealOnce(t);
    t.w.check = { ...t.w.check!, status: "Revealing" };
    t.w.failUpload = true;
    await t.agent.tick();
    expect(t.w.revealed).toHaveLength(1);
    expect(t.w.uploads).toHaveLength(0);
    t.w.failUpload = false;
    await t.agent.tick();
    expect(t.w.uploads).toHaveLength(1);
    await t.agent.tick();
    expect(t.w.uploads).toHaveLength(1);
  });
});

describe("demo plans", () => {
  it("lie: seals and reveals the opposite of the truth, with a picture to match", async () => {
    const t = world();
    t.w.plan = "lie";
    await sealOnce(t);
    t.w.check = { ...t.w.check!, status: "Revealing" };
    await t.agent.tick();
    expect(t.w.revealed[0]!.yes).toBe(true);
    expect(t.w.uploads[0]).toContain("Pallets of cement bags");
    expect(t.w.uploads[0]).toContain("DRAWING, NOT A PHOTO");
  });

  it("absent: never seals, however long it waits", async () => {
    const t = world();
    t.w.plan = "absent";
    await sealOnce(t);
    t.w.plan = "honest"; // too late to change its mind: it stayed away
    t.w.clock += 60_000;
    await t.agent.tick();
    expect(t.w.sealed).toHaveLength(0);
  });

  it("hide: seals, then never opens, even if told after sealing", async () => {
    const t = world();
    await sealOnce(t);
    expect(t.w.sealed).toHaveLength(1);
    t.w.plan = "hide";
    t.w.check = { ...t.w.check!, status: "Revealing" };
    await t.agent.tick();
    await t.agent.tick();
    expect(t.w.revealed).toHaveLength(0);
  });
});

describe("duty control", () => {
  const post = (agent: ReturnType<typeof world>["agent"], body: unknown, token = "secret") =>
    agent.app.request("/control/duty", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

  it("needs the internal token", async () => {
    const t = world();
    expect((await post(t.agent, { on: false }, "wrong")).status).toBe(403);
    expect(t.w.duty).toEqual([]);
  });

  it("goes off duty until the next check starts, then comes back by itself", async () => {
    const t = world();
    t.w.check = null;
    expect((await post(t.agent, { on: false, until_next_check: true })).status).toBe(200);
    expect(t.w.duty).toEqual([false]);
    await t.agent.tick();
    expect(t.w.duty).toEqual([false]); // no new check yet
    t.w.created += 1;
    await t.agent.tick();
    expect(t.w.duty).toEqual([false, true]);
    await t.agent.tick();
    expect(t.w.duty).toEqual([false, true]);
  });

  it("is not put back on duty by its own upkeep while it is still being sent away", async () => {
    // A practice check sends six checkers away and then creates a check. If one is back on duty between the
    // check's simulation and its execution, the draw reads a record the transaction did not declare and fails.
    const t = world();
    t.w.check = null;
    let release!: () => void;
    t.w.countGate = new Promise<void>((r) => (release = r)); // the API is slow to say how many checks there are
    const sending = post(t.agent, { on: false, until_next_check: true });
    await new Promise((r) => setTimeout(r, 20)); // it is off duty now and waiting for the count
    expect(t.w.duty).toEqual([false]);
    t.w.clock += 60_000; // far more than the ten seconds between its looks at its own record
    await t.agent.tick();
    expect(t.w.duty).toEqual([false]); // upkeep must not have undone it
    release();
    expect((await sending).status).toBe(200);
    t.w.clock += 60_000;
    await t.agent.tick();
    expect(t.w.duty).toEqual([false]); // still away: no new check has started
    t.w.created += 1;
    await t.agent.tick();
    expect(t.w.duty).toEqual([false, true]);
  });

  it("still wants to be on duty when sending it away fails", async () => {
    const t = world();
    t.w.check = null;
    t.w.failDuty = 1;
    expect((await post(t.agent, { on: false, until_next_check: true })).status).toBe(502);
    expect(t.w.available).toBe(true);
    t.w.available = false; // the contract took it off duty some other way
    t.w.clock += 20_000;
    await t.agent.tick();
    expect(t.w.available).toBe(true); // upkeep still looks after it
  });

  it("does not send a transaction when it is already in that state", async () => {
    const t = world();
    await post(t.agent, { on: true });
    expect(t.w.duty).toEqual([]);
    const health = await (await t.agent.app.request("/health")).json();
    expect(health).toMatchObject({ ok: true, simulated: true, address: ME });
  });
});

describe("looking after itself between jobs", () => {
  const post = (agent: ReturnType<typeof world>["agent"], body: unknown) =>
    agent.app.request("/control/duty", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer secret" }, body: JSON.stringify(body) });

  it("comes back on duty after the contract took it off duty for missing a check", async () => {
    const t = world();
    t.w.check = null;
    await t.agent.tick();
    expect(t.w.duty).toEqual([]); // on duty already: nothing to send
    t.w.available = false; // the contract did this: no transaction of its own
    t.w.clock += 5_000;
    await t.agent.tick();
    expect(t.w.duty).toEqual([]); // it looks at its own record every ten seconds, not every round
    t.w.clock += 5_000;
    await t.agent.tick();
    expect(t.w.duty).toEqual([true]);
    expect(t.w.logs.join(" ")).toMatch(/back on duty/);
  });

  it("tries again when going back on duty fails on chain", async () => {
    const t = world();
    t.w.check = null;
    await post(t.agent, { on: false, until_next_check: true });
    t.w.created += 1; // the next check has started
    t.w.failDuty = 1; // another checker's transaction landed first and this one failed
    await t.agent.tick();
    expect(t.w.available).toBe(false);
    expect(t.w.logs.join(" ")).toMatch(/cannot look after itself right now/);
    t.w.clock += 10_000;
    await t.agent.tick();
    expect(t.w.available).toBe(true);
    expect(t.w.logs.at(-1)).toBe("back on duty");
  });

  it("stays away when the demo sent it away, and comes back when the demo says so", async () => {
    const t = world();
    t.w.check = null;
    await post(t.agent, { on: false });
    expect(t.w.duty).toEqual([false]);
    t.w.clock += 60_000;
    await t.agent.tick();
    expect(t.w.duty).toEqual([false]);
    await post(t.agent, { on: true });
    expect(t.w.duty).toEqual([false, true]);
  });

  it("asks the demo's owner to lift a suspension, then goes back on duty", async () => {
    const t = world();
    t.w.check = null;
    t.w.suspended = true;
    t.w.available = false;
    await t.agent.tick();
    expect(t.w.reinstated).toBe(1);
    expect(t.w.duty).toEqual([true]);
  });

  it("refills a deposit that has run low, and leaves a healthy one alone", async () => {
    const t = world();
    t.w.check = null;
    t.w.deposit = 95n * ONE; // one lost stake share: still plenty
    await t.agent.tick();
    expect(t.w.toppedUp).toEqual([]);
    t.w.deposit = 40n * ONE;
    t.w.clock += 10_000;
    await t.agent.tick();
    expect(t.w.toppedUp).toEqual([60n * ONE]);
    expect(t.w.deposit).toBe(100n * ONE);
  });

  it("keeps working on its jobs when it cannot look after itself, and says so once", async () => {
    const t = world();
    // Suspended while still on a check, and the owner does not answer.
    t.w.suspended = true;
    t.w.available = false;
    t.w.ownerDown = true;
    await t.agent.tick();
    t.w.clock += 10_000;
    await t.agent.tick();
    t.w.clock += 10_000;
    await t.agent.tick();
    expect(t.w.sealed).toHaveLength(1); // the job it was picked for is still done
    expect(t.w.duty).toEqual([]);
    expect(t.w.logs.filter((m) => /cannot look after itself/.test(m))).toHaveLength(1);
  });
});

describe("what it logs when it cannot look after itself", () => {
  it("says what the RPC said when it rejected with a plain object, not '[object Object]'", async () => {
    // The Stellar RPC client rejects with { code, message } objects. A VM's log once showed only "[object Object]" for every checker.
    const t = world();
    t.w.available = false;
    t.w.failDutyPlain = true;
    await t.agent.tick();
    const said = t.w.logs.filter((m) => /cannot look after itself/.test(m));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("RPC refused the call: invalid params");
    expect(t.w.logs.join("\n")).not.toContain("[object Object]");
  });

  it("still says what an ordinary Error said", async () => {
    const t = world();
    t.w.available = false;
    t.w.failDuty = 1;
    await t.agent.tick();
    expect(t.w.logs.filter((m) => /cannot look after itself/.test(m))[0]).toContain("set_available: transaction abc FAILED");
  });
});

describe("staggering", () => {
  it("lets the checker that sorts first open first, then stops waiting", async () => {
    // Two worlds are not needed: one agent, with the other checker's address sorting before or after it.
    const lower = "A".repeat(56);
    const t = world(check({ slots: [slot({}), slot({ checker: lower })] }));
    const agent = createChecker({
      id: "A",
      name: "Checker A (simulated)",
      address: ME,
      dbPath: join(mkdtempSync(join(tmpdir(), "landed-checker-")), "s.sqlite"),
      travelSeconds: 0,
      staggerMs: 6000,
      internalToken: "secret",
      listJobs: async () => [ID],
      getCheck: async () => t.w.check,
      getQuestion: async () => t.w.question,
      getPlan: async () => "honest",
      chainTime: async () => t.w.chainNow,
      seal: async (_id, commitment) => {
        t.w.sealed.push(commitment);
        t.w.check = { ...t.w.check!, status: "Revealing", slots: t.w.check!.slots.map((s) => ({ ...s, state: "Sealed" as const })) };
        return { hash: "1".repeat(64) };
      },
      reveal: async (_id, yes, salt, evidence, reading) => {
        t.w.revealed.push({ yes, salt, evidence, reading });
        return { hash: "2".repeat(64) };
      },
      decide: async () => ({ hash: "3".repeat(64) }),
      uploadEvidence: async () => undefined,
      setAvailable: async () => ({ hash: "4".repeat(64) }),
      profile: async () => ({ available: true, suspended: false, deposit: 100n * ONE }),
      askReinstate: async () => undefined,
      topUp: async () => undefined,
      createdCount: async () => 0,
      now: () => t.w.clock,
      log: () => undefined,
    });
    await agent.tick(); // picked
    t.w.clock += 6_000; // past any stagger on the seal
    await agent.tick();
    expect(t.w.sealed).toHaveLength(1);
    // Reveals are open and the other checker (which sorts first) has not opened yet: wait.
    await agent.tick();
    expect(t.w.revealed).toHaveLength(0);
    t.w.clock += 6_000; // it has waited long enough
    await agent.tick();
    expect(t.w.revealed).toHaveLength(1);
  });
});

describe("a simulated checker in a private draw", () => {
  /** A private check with nobody picked. `pool` decides how likely a ticket is: 1 means everybody wins. */
  const open = (pool: number, round = 0) => check({ privateDraw: true, slots: [], pool, round, seed: "5".repeat(64), epoch: 0 });
  const winning = (c: CheckView, wins: boolean): Buffer => {
    for (let i = 0; ; i++) {
      const link = createHash("sha256").update(`link-${i}`).digest();
      if (holdsTicket(c, link) === wins) return link;
    }
  };

  it("does nothing about a check it holds no winning ticket for, and leaves no trace of having looked", async () => {
    const t = world();
    t.w.check = open(1000);
    t.w.link = winning(t.w.check, false);
    await t.agent.tick();
    t.w.clock += 60_000;
    await t.agent.tick();
    expect(t.w.claimed).toHaveLength(0);
    expect(t.agent.db.prepare("SELECT COUNT(*) AS n FROM jobs").get()).toEqual({ n: 0 });
  });

  it("with a winning ticket it travels first, then takes a seat and seals in one call, bound to its location", async () => {
    const t = world();
    t.w.check = open(1);
    t.w.link = winning(t.w.check, true);
    await t.agent.tick(); // holds a ticket: starts travelling
    expect(t.w.claimed).toHaveLength(0);
    t.w.clock += 9_000;
    await t.agent.tick();
    expect(t.w.claimed).toHaveLength(0); // still on the way
    t.w.clock += 1_000;
    await t.agent.tick();
    expect(t.w.claimed).toHaveLength(1);
    const c = t.w.claimed[0]!;
    expect(c.link.equals(t.w.link!)).toBe(true);
    // Later it opens what it sealed, and the reading it opens with is the one it sealed.
    t.w.check = { ...t.w.check!, status: "Revealing" };
    await t.agent.tick();
    expect(t.w.revealed).toHaveLength(1);
    const r = t.w.revealed[0]!;
    expect(sealHash(Buffer.from(ID, "hex"), ME, r.yes, r.salt, r.evidence, r.reading).equals(c.commitment)).toBe(true);
  });

  it("gives up if the ticket stops winning while it travels (the draw moved on)", async () => {
    const t = world();
    const c = open(30);
    t.w.check = c;
    t.w.link = winning(c, true);
    await t.agent.tick();
    t.w.clock += 10_000;
    // Another epoch: tickets are new, and this link does not win in it.
    const moved = { ...c, epoch: 7 };
    t.w.link = winning(moved, false);
    t.w.check = moved;
    await t.agent.tick();
    expect(t.w.claimed).toHaveLength(0);
  });

  it("never claims a seat on its own check or one it is barred from", async () => {
    const t = world();
    t.w.check = { ...open(1), barred: [ME] };
    t.w.link = winning(t.w.check, true);
    await t.agent.tick();
    t.w.clock += 20_000;
    await t.agent.tick();
    expect(t.w.claimed).toHaveLength(0);
  });

  it("stays away on a demo plan and sends a far-away location on another", async () => {
    const away = world();
    away.w.check = open(1);
    away.w.link = winning(away.w.check, true);
    away.w.plan = "absent";
    await away.agent.tick();
    away.w.clock += 10_000;
    await away.agent.tick();
    expect(away.w.claimed).toHaveLength(0);

    const far = world();
    far.w.check = open(1);
    far.w.link = winning(far.w.check, true);
    far.w.plan = "far";
    await far.agent.tick();
    far.w.clock += 10_000;
    await far.agent.tick();
    expect(far.w.claimed).toHaveLength(1);
    far.w.check = { ...far.w.check!, status: "Revealing" };
    await far.agent.tick();
    const place = DEMO_PLACES.find((p) => p.id === "depot-3")!;
    const r = far.w.revealed[0]!;
    expect(distanceM(place.lat * 1e6, place.lon * 1e6, r.reading.latE6, r.reading.lonE6)).toBeGreaterThan(5_000);
  });
});
