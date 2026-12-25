import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { ONE, questionHash, sealHash, type CheckView, type QuestionRecord, type Rules, type SlotView } from "@landed/shared";
import { createChecker, type Behaviour } from "../src/agent.js";

const ME = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const ID = "ab".repeat(32);
const ZERO = "0".repeat(64);
const RULES: Rules = { minFee: ONE, maxFee: 100n * ONE, stakeMultiple: 5, wrongBps: 5000, noShowBps: 1000, testFailBps: 10000, protocolFeeBps: 1000, sealWindow: 120n, revealWindow: 45n, decideWindow: 90n, holdPeriod: 45n, maxCheckers: 5, maxFailedTests: 3 };
// A made-up place whose made-up truth is NO.
const QUESTION: QuestionRecord = { v: 1, zone: 1, place: "Depot 3, Free Zone road, Lekki (made up)", place_id: "depot-3", question: "Has the cement delivery arrived?" };

const slot = (o: Partial<SlotView>): SlotView => ({ checker: ME, state: "Assigned", sealedRound: true, commitment: ZERO, answer: null, evidence: ZERO, lost: 0n, stakeHeld: true, ...o });
const check = (o: Partial<CheckView>): CheckView => ({ id: ID, requester: "GR", zone: 1, questionHash: questionHash(QUESTION).toString("hex"), seal: ZERO, fee: 2n * ONE, stake: 10n * ONE, rules: RULES, status: "Sealing", deadline: 1_000n, slots: [slot({}), slot({ checker: OTHER })], answer: null, held: 0n, createdAt: 0n, decidedAt: 0n, releaseAfter: 0n, stakesReleased: false, testRevealed: false, ...o });

function world(start: CheckView = check({})) {
  const w = {
    check: start as CheckView | null,
    question: QUESTION as QuestionRecord | null,
    plan: "honest" as Behaviour,
    clock: 0,
    chainNow: 100,
    available: true,
    created: 3,
    sealed: [] as Buffer[],
    revealed: [] as { yes: boolean; salt: Buffer; evidence: Buffer }[],
    decided: [] as { yes: boolean; evidence: Buffer }[],
    uploads: [] as string[],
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
      reveal: async (_id, yes, salt, evidence) => {
        w.revealed.push({ yes, salt, evidence });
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
      setAvailable: async (on) => {
        w.available = on;
        w.duty.push(on);
        return { hash: "4".repeat(64) };
      },
      isAvailable: async () => w.available,
      createdCount: async () => w.created,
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
    expect(sealHash(Buffer.from(ID, "hex"), ME, r.yes, r.salt, r.evidence).equals(t.w.sealed[0]!)).toBe(true);
    // And the picture it stored is the one the evidence hash commits to.
    expect(t.w.uploads).toHaveLength(1);
    expect(createHash("sha256").update(t.w.uploads[0]!, "utf8").digest().equals(r.evidence)).toBe(true);
    expect(t.w.uploads[0]).toContain("SIMULATED PHOTO");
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
    expect(sealHash(Buffer.from(ID, "hex"), ME, r.yes, r.salt, r.evidence).equals(t.w.sealed[0]!)).toBe(true);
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
    expect(t.w.uploads[0]).toContain("cannot see a real place");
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
    expect(t.w.uploads[0]).toContain("SIMULATED PHOTO");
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

  it("does not send a transaction when it is already in that state", async () => {
    const t = world();
    await post(t.agent, { on: true });
    expect(t.w.duty).toEqual([]);
    const health = await (await t.agent.app.request("/health")).json();
    expect(health).toMatchObject({ ok: true, simulated: true, address: ME });
  });
});
