import { ChainError, ContractError, type PayoutView } from "@fallbackpay/shared";
import { describe, expect, it } from "vitest";
import { createKeeper, nextAction } from "../src/keeper.js";
import { ID, payout } from "../../../packages/shared/test/fixtures.js";

// DEMO_RULES: proof grace 15, deadline 1045 => end = 1060
describe("nextAction mirrors the contract's time rules exactly", () => {
  it("primary: nothing at or before end, fail_over one second after", () => {
    expect(nextAction(payout(), 1_060n)).toBeNull();
    expect(nextAction(payout(), 1_061n)).toBe("fail_over");
  });
  it("backup: refund_expired only after end", () => {
    const p = payout({ status: "ActiveBackup", attempt: 1, currentDeadline: 1_100n });
    expect(nextAction(p, 1_115n)).toBeNull();
    expect(nextAction(p, 1_116n)).toBe("refund_expired");
  });
  it("proof submitted: finalize only after the dispute deadline", () => {
    const p = payout({ status: "ProofSubmitted", disputeDeadline: 2_000n });
    expect(nextAction(p, 2_000n)).toBeNull();
    expect(nextAction(p, 2_001n)).toBe("finalize");
  });
  it("disputed: resolve_timeout only after the arbiter deadline", () => {
    const p = payout({ status: "Disputed", arbiterDeadline: 3_000n });
    expect(nextAction(p, 3_000n)).toBeNull();
    expect(nextAction(p, 3_001n)).toBe("resolve_timeout");
  });
  it("deposit payouts: cancel only after the funding window or the quotes end", () => {
    const p = payout({ status: "AwaitingFunds", depositId: 5n, fundingDeadline: 2_000n, quotesValidUntil: 3_000n });
    expect(nextAction(p, 2_000n)).toBeNull();
    expect(nextAction(p, 2_001n)).toBe("cancel_unfunded");
    const quotesFirst = payout({ status: "AwaitingFunds", depositId: 5n, fundingDeadline: 2_000n, quotesValidUntil: 1_500n });
    expect(nextAction(quotesFirst, 1_499n)).toBeNull();
    expect(nextAction(quotesFirst, 1_500n)).toBe("cancel_unfunded");
  });
  it("never acts on final states", () => {
    expect(nextAction(payout({ status: "Settled" }), 99_999n)).toBeNull();
    expect(nextAction(payout({ status: "Refunded" }), 99_999n)).toBeNull();
  });
});

function harness() {
  const chain = { p: payout() as PayoutView, now: 1_000 };
  const calls: string[] = [];
  let discovered = false;
  const mkKeeper = (name: string, call?: (a: string) => Promise<{ hash: string }>) =>
    createKeeper({
      getPayout: async () => chain.p,
      chainTime: async () => chain.now,
      discover: async () => (discovered ? { opened: [], closed: [] } : ((discovered = true), { opened: [ID], closed: [] })),
      call: call ?? (async (a) => (calls.push(`${name}:${a}`), { hash: "h" })),
      log: () => undefined,
      marginSeconds: 0,
      now: () => Date.now(),
    });
  return { chain, calls, mkKeeper };
}

describe("keeper", () => {
  it("waits, then fails over once the deadline plus grace has passed", async () => {
    const h = harness();
    const k = h.mkKeeper("k1");
    await k.tick();
    expect(h.calls).toEqual([]);
    h.chain.now = 1_061;
    await k.tick();
    expect(h.calls).toEqual(["k1:fail_over"]);
  });

  it("treats 'already done' contract errors as success (two keepers racing)", async () => {
    const h = harness();
    h.chain.now = 1_061;
    const k2 = h.mkKeeper("k2", async () => {
      throw new ChainError("fail_over", `simulation failed: Error(Contract, #${ContractError.WrongStatus})`);
    });
    await k2.tick();
    expect(k2.done).toEqual([{ action: "fail_over", id: ID, hash: null }]);
  });

  it("treats a call that ended FAILED on chain as success when the payout already moved on", async () => {
    const h = harness();
    h.chain.now = 1_061;
    const k = h.mkKeeper("k", async () => {
      h.chain.p = payout({ status: "ActiveBackup", attempt: 1, currentDeadline: 1_121n }); // the other keeper won
      throw new ChainError("fail_over", "transaction abc ended FAILED");
    });
    await k.tick();
    expect(k.done[0]?.hash).toBeNull();
  });

  it("backs off after a real failure and retries later", async () => {
    const h = harness();
    h.chain.now = 1_061;
    let n = 0;
    let clock = 0;
    const k = createKeeper({
      getPayout: async () => h.chain.p,
      chainTime: async () => h.chain.now,
      discover: async () => (n === 0 ? { opened: [ID], closed: [] } : { opened: [], closed: [] }),
      call: async () => {
        n++;
        throw new Error("rpc down");
      },
      log: () => undefined,
      marginSeconds: 0,
      now: () => clock,
    });
    await k.tick();
    await k.tick(); // still inside the backoff window
    expect(n).toBe(1);
    clock += 10_000;
    await k.tick();
    expect(n).toBe(2);
  });

  it("funds a deposit payout once the attestor has a deposit, and keeps waiting until then", async () => {
    const h = harness();
    h.chain.p = payout({ status: "AwaitingFunds", depositId: 5n, fundingDeadline: 2_000n, quotesValidUntil: 3_000n });
    h.chain.now = 1_000;
    let deposits = 0;
    const funded: string[] = [];
    const k = createKeeper({
      getPayout: async () => h.chain.p,
      chainTime: async () => h.chain.now,
      discover: async () => ({ opened: deposits === 0 ? [ID] : [], closed: [] }),
      call: async () => ({ hash: "x" }),
      fund: async (id) => (deposits > 0 ? (funded.push(id), { hash: "f" }) : null),
      log: () => undefined,
      marginSeconds: 0,
    });
    await k.tick();
    expect(funded).toEqual([]);
    deposits = 1;
    await k.tick();
    expect(funded).toEqual([ID]);
  });

  it("sweeps stray deposits on an interval", async () => {
    const h = harness();
    let swept = 0;
    let clock = 0;
    const k = createKeeper({
      getPayout: async () => h.chain.p,
      chainTime: async () => h.chain.now,
      discover: async () => ({ opened: [], closed: [] }),
      call: async () => ({ hash: "x" }),
      sweepStrays: async () => (swept++, 1),
      log: () => undefined,
      now: () => clock,
    });
    clock = 20_000;
    await k.tick();
    await k.tick(); // within 15s: no second sweep
    expect(swept).toBe(1);
    clock = 40_000;
    await k.tick();
    expect(swept).toBe(2);
  });

  it("forgets payouts that reach a final state", async () => {
    const h = harness();
    const k = h.mkKeeper("k");
    await k.tick();
    h.chain.p = payout({ status: "Settled" });
    await k.tick();
    expect(k.openIds()).toEqual([]);
  });
});
