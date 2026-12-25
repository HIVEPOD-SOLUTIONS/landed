import { describe, expect, it } from "vitest";
import { ChainError, ONE, type CheckView, type Rules, type Status } from "@landed/shared";
import { createKeeper, isOver, nextAction, type KeeperAction } from "../src/keeper.js";

const RULES: Rules = { minFee: ONE, maxFee: 100n * ONE, stakeMultiple: 5, wrongBps: 5000, noShowBps: 1000, testFailBps: 10000, protocolFeeBps: 1000, sealWindow: 120n, revealWindow: 45n, decideWindow: 90n, holdPeriod: 45n, maxCheckers: 5, maxFailedTests: 3, appealBondMultiple: 3 };
const check = (o: Partial<CheckView>): CheckView => ({ id: "ab".repeat(32), requester: "GR", zone: 1, questionHash: "", seal: "", fee: 2n * ONE, stake: 10n * ONE, rules: RULES, status: "Sealing", deadline: 100n, slots: [], answer: null, held: 0n, createdAt: 0n, decidedAt: 0n, releaseAfter: 0n, stakesReleased: false, testRevealed: false, beneficiary: "GR", privateDraw: false, seed: "0".repeat(64), pool: 0, round: 0, epoch: 0, geo: null, panel: 2, appealOf: null, barred: [], ...o });

describe("the one call that is due", () => {
  it("advances a live check strictly after its deadline, like the contract", () => {
    for (const status of ["Sealing", "Revealing", "Deciding"] as Status[]) {
      expect(nextAction(check({ status, deadline: 100n }), 100n)).toBeNull();
      expect(nextAction(check({ status, deadline: 100n }), 101n)).toBe("advance");
    }
  });
  it("releases stakes from the end of the hold period, once", () => {
    expect(nextAction(check({ status: "Final", releaseAfter: 200n }), 199n)).toBeNull();
    expect(nextAction(check({ status: "Final", releaseAfter: 200n }), 200n)).toBe("release_stakes");
    expect(nextAction(check({ status: "Final", releaseAfter: 200n, stakesReleased: true }), 999n)).toBeNull();
  });
  it("has nothing to do on a refunded check", () => {
    expect(nextAction(check({ status: "Refunded" }), 999n)).toBeNull();
    expect(isOver(check({ status: "Refunded" }))).toBe(true);
    expect(isOver(check({ status: "Final" }))).toBe(false);
    expect(isOver(check({ status: "Final", stakesReleased: true }))).toBe(true);
  });
});

function world(initial: Record<string, CheckView>) {
  const checks = new Map(Object.entries(initial));
  const calls: { action: KeeperAction; id: string }[] = [];
  const state = { now: 0, opened: Object.keys(initial), closed: [] as string[], fail: null as null | (() => Error) };
  const keeper = createKeeper({
    getCheck: async (id) => checks.get(id) ?? null,
    chainTime: async () => state.now,
    call: async (action, id) => {
      if (state.fail) throw state.fail();
      calls.push({ action, id });
      const c = checks.get(id)!;
      // What the contract would do.
      if (action === "advance") checks.set(id, { ...c, status: "Refunded" });
      else checks.set(id, { ...c, stakesReleased: true });
      return { hash: "h".repeat(64) };
    },
    discover: async () => {
      const out = { opened: state.opened, closed: state.closed };
      state.opened = [];
      state.closed = [];
      return out;
    },
    log: () => undefined,
    marginSeconds: 1,
    now: () => state.now * 1000,
  });
  return { keeper, calls, state, checks };
}

describe("keeper", () => {
  it("waits for the deadline plus a safety margin, then advances once", async () => {
    const w = world({ a: check({ deadline: 100n }) });
    w.state.now = 100;
    await w.keeper.tick();
    w.state.now = 101; // past the deadline, but inside the margin
    await w.keeper.tick();
    expect(w.calls).toEqual([]);
    w.state.now = 102;
    await w.keeper.tick();
    expect(w.calls).toEqual([{ action: "advance", id: "a" }]);
    await w.keeper.tick();
    expect(w.calls).toHaveLength(1);
    expect(w.keeper.open.has("a")).toBe(false); // refunded: nothing more is due
  });

  it("releases the stakes after the hold period and then forgets the check", async () => {
    const w = world({ a: check({ status: "Final", releaseAfter: 200n }) });
    w.state.now = 200;
    await w.keeper.tick();
    expect(w.calls).toEqual([]); // margin
    w.state.now = 201;
    await w.keeper.tick();
    expect(w.calls).toEqual([{ action: "release_stakes", id: "a" }]);
    await w.keeper.tick();
    expect(w.keeper.open.size).toBe(0);
  });

  it("treats a call someone else already made as done (two keepers are safe)", async () => {
    const w = world({ a: check({ deadline: 100n }) });
    w.state.now = 500;
    for (const code of [9, 11, 23]) {
      w.state.fail = () => new ChainError("advance", `HostError: Error(Contract, #${code})`);
      await w.keeper.tick();
    }
    expect(w.calls).toEqual([]);
    expect(w.keeper.done.every((d) => d.hash === null)).toBe(true);
  });

  it("backs off after a real failure and tries again later", async () => {
    const w = world({ a: check({ deadline: 100n }) });
    w.state.now = 500;
    w.state.fail = () => new Error("network down");
    await w.keeper.tick();
    w.state.fail = null;
    await w.keeper.tick(); // still backing off
    expect(w.calls).toEqual([]);
    w.state.now = 600;
    await w.keeper.tick();
    expect(w.calls).toHaveLength(1);
  });

  it("stops watching a check the chain says is closed", async () => {
    const w = world({ a: check({ deadline: 100n }) });
    await w.keeper.tick();
    expect(w.keeper.open.has("a")).toBe(true);
    w.state.closed = ["a"];
    await w.keeper.tick();
    expect(w.keeper.open.has("a")).toBe(false);
  });
});
