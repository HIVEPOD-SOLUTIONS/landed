import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_PLACES, ONE, testSealHash, type CheckView, type Rules } from "@landed/shared";
import { createExaminer } from "../src/examiner.js";

const RULES: Rules = { minFee: ONE, maxFee: 100n * ONE, stakeMultiple: 5, wrongBps: 5000, noShowBps: 1000, testFailBps: 10000, protocolFeeBps: 1000, sealWindow: 120n, revealWindow: 45n, decideWindow: 90n, holdPeriod: 45n, maxCheckers: 5, maxFailedTests: 3, appealBondMultiple: 3 };
const check = (id: string, o: Partial<CheckView>): CheckView => ({ id, requester: "GR", zone: 1, questionHash: "", seal: "", fee: 2n * ONE, stake: 10n * ONE, rules: RULES, status: "Sealing", deadline: 100n, slots: [], answer: null, held: 0n, createdAt: 0n, decidedAt: 0n, releaseAfter: 0n, stakesReleased: false, testRevealed: false, beneficiary: "GR", privateDraw: false, seed: "0".repeat(64), pool: 0, round: 0, epoch: 0, geo: null, panel: 2, appealOf: null, barred: [], ...o });

function world() {
  const w = {
    drafts: [] as Record<string, unknown>[],
    submitted: [] as string[],
    checks: new Map<string, CheckView>(),
    opened: [] as { id: string; yes: boolean; salt: Buffer }[],
    failDraft: false,
  };
  const dbPath = join(mkdtempSync(join(tmpdir(), "landed-examiner-")), "e.sqlite");
  const make = () =>
    createExaminer({
      dbPath,
      internalToken: "secret",
      fee: 2n * ONE,
      testers: [
        { address: "GTESTER1", sign: (xdr) => `signed-by-1:${xdr}` },
        { address: "GTESTER2", sign: (xdr) => `signed-by-2:${xdr}` },
      ],
      draft: async (body) => {
        if (w.failDraft) throw new Error("This zone does not have two checkers free");
        w.drafts.push(body);
        return { check_id: String(body.check_id) };
      },
      buildTx: async (id, requester) => ({ xdr: `tx:${id.slice(0, 6)}:${requester}`, network_passphrase: "Test" }),
      submit: async (xdr) => {
        w.submitted.push(xdr);
        return { hash: "h".repeat(64) };
      },
      getCheck: async (id) => w.checks.get(id) ?? null,
      revealTest: async (id, yes, salt) => {
        w.opened.push({ id, yes, salt });
        w.checks.set(id, { ...w.checks.get(id)!, testRevealed: true, stakesReleased: true });
        return { hash: "r".repeat(64) };
      },
      pick: () => DEMO_PLACES.find((p) => p.id === "depot-3")!,
      log: () => undefined,
    });
  return { w, examiner: make(), restart: make };
}

describe("the examiner", () => {
  it("asks a hidden test through the public API, with a seal that commits to the known answer", async () => {
    const t = world();
    const { check_id } = await t.examiner.run();
    const d = t.w.drafts[0]!;
    // An ordinary request: a requester, a place, a question, a fee and consent.
    expect(d).toMatchObject({ requester: "GTESTER1", zone: 1, place_id: "depot-3", question: "Has the cement delivery arrived?", fee: String(2n * ONE), consent: true, check_id });
    expect(String(d.seal)).toMatch(/^[0-9a-f]{64}$/);
    // Nothing in the request says "test" or carries the answer.
    // (`private` and `location` are options any requester may choose, so a test sometimes has them too.)
    expect(Object.keys(d).filter((k) => k !== "private" && k !== "location").sort()).toEqual(["check_id", "consent", "fee", "place", "place_id", "question", "requester", "seal", "zone"]);
    expect(t.w.submitted).toEqual([`signed-by-1:tx:${check_id.slice(0, 6)}:GTESTER1`]);

    // Once the check is final, it opens the seal with the truth it kept.
    t.w.checks.set(check_id, check(check_id, { status: "Final" }));
    await t.examiner.tick();
    expect(t.w.opened).toHaveLength(1);
    const o = t.w.opened[0]!;
    expect(o.yes).toBe(false); // the made-up truth for depot-3
    expect(testSealHash(Buffer.from(check_id, "hex"), o.yes, o.salt).toString("hex")).toBe(d.seal);
    await t.examiner.tick();
    expect(t.w.opened).toHaveLength(1); // once
  });

  it("waits while the check is still running", async () => {
    const t = world();
    const { check_id } = await t.examiner.run();
    await t.examiner.tick(); // not on chain yet
    for (const status of ["Sealing", "Revealing", "Deciding"] as const) {
      t.w.checks.set(check_id, check(check_id, { status }));
      await t.examiner.tick();
    }
    expect(t.w.opened).toHaveLength(0);
  });

  it("gives up on a test that was refunded or whose stakes were already released", async () => {
    const t = world();
    const a = (await t.examiner.run()).check_id;
    const b = (await t.examiner.run()).check_id;
    t.w.checks.set(a, check(a, { status: "Refunded" }));
    t.w.checks.set(b, check(b, { status: "Final", stakesReleased: true }));
    await t.examiner.tick();
    await t.examiner.tick();
    expect(t.w.opened).toHaveLength(0);
  });

  it("takes turns between its accounts and uses the place it is asked to", async () => {
    const t = world();
    await t.examiner.run();
    await t.examiner.run({ place_id: "plot-14", scenario: "both_lie" });
    expect(t.w.drafts.map((d) => d.requester)).toEqual(["GTESTER1", "GTESTER2"]);
    expect(t.w.drafts[1]).toMatchObject({ place_id: "plot-14", scenario: "both_lie" });
  });

  it("keeps the answer and the salt across a restart", async () => {
    const t = world();
    const { check_id } = await t.examiner.run();
    const again = t.restart();
    t.w.checks.set(check_id, check(check_id, { status: "Final" }));
    await again.tick();
    expect(t.w.opened).toHaveLength(1);
    expect(testSealHash(Buffer.from(check_id, "hex"), t.w.opened[0]!.yes, t.w.opened[0]!.salt).toString("hex")).toBe(t.w.drafts[0]!.seal);
  });

  it("reports a test that could not be asked and does not try to open it", async () => {
    const t = world();
    t.w.failDraft = true;
    await expect(t.examiner.run()).rejects.toThrow(/two checkers/);
    await t.examiner.tick();
    expect(t.w.opened).toHaveLength(0);
  });

  it("only runs on request from someone with the internal token", async () => {
    const t = world();
    const post = (token: string) => t.examiner.app.request("/run", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: "{}" });
    expect((await post("wrong")).status).toBe(403);
    expect(t.w.drafts).toHaveLength(0);
    const ok = await post("secret");
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { check_id: string }).check_id).toMatch(/^[0-9a-f]{64}$/);
  });
});
