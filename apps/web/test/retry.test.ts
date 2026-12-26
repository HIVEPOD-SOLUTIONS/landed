import { describe, expect, it } from "vitest";
import { RETRY_DELAYS_MS, loadUntilItWorks } from "../src/retry";

/** A scheduler the test drives by hand: nothing waits. */
function scheduler() {
  const queue: { id: number; fn: () => void; ms: number }[] = [];
  let next = 1;
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      queue.push({ id, fn, ms });
      return id;
    },
    clearTimer: (id: unknown) => {
      const i = queue.findIndex((q) => q.id === id);
      if (i >= 0) queue.splice(i, 1);
    },
    waits: () => queue.map((q) => q.ms),
    fire: () => queue.shift()?.fn(),
  };
}

/** Let promise callbacks run. */
const settle = () => new Promise<void>((r) => setImmediate(r));

describe("loadUntilItWorks", () => {
  it("returns at once when the first try works, and never sets a timer", async () => {
    const s = scheduler();
    const seen: string[] = [];
    loadUntilItWorks({ load: async () => "info", onValue: (v) => seen.push(v), onFail: () => seen.push("fail"), ...s });
    await settle();
    expect(seen).toEqual(["info"]);
    expect(s.waits()).toEqual([]);
  });

  it("tries again after each failure, waiting 2 s, 4 s, 8 s and then 15 s, until it works", async () => {
    const s = scheduler();
    let calls = 0;
    const fails: number[] = [];
    const values: string[] = [];
    loadUntilItWorks({
      load: async () => {
        calls += 1;
        if (calls <= 5) throw new Error("down");
        return "info";
      },
      onValue: (v) => values.push(v),
      onFail: (n) => fails.push(n),
      ...s,
    });
    const waited: number[] = [];
    for (let i = 0; i < 5; i++) {
      await settle();
      waited.push(...s.waits());
      s.fire();
    }
    await settle();
    expect(waited).toEqual([2000, 4000, 8000, 15000, 15000]);
    expect(RETRY_DELAYS_MS).toEqual([2000, 4000, 8000, 15000]);
    expect(fails).toEqual([1, 2, 3, 4, 5]);
    expect(values).toEqual(["info"]);
    expect(calls).toBe(6);
    expect(s.waits()).toEqual([]); // nothing is left to fire once it has worked
  });

  it("never has two loads in flight, and retryNow while one is running does nothing", async () => {
    const s = scheduler();
    let calls = 0;
    let finish!: (v: string) => void;
    const loader = loadUntilItWorks({
      load: () => {
        calls += 1;
        return new Promise<string>((r) => (finish = r));
      },
      onValue: () => {},
      onFail: () => {},
      ...s,
    });
    loader.retryNow();
    loader.retryNow();
    expect(calls).toBe(1);
    finish("info");
    await settle();
    loader.retryNow(); // it has worked: nothing more to ask
    expect(calls).toBe(1);
  });

  it("retryNow after a failure asks at once and drops the waiting timer", async () => {
    const s = scheduler();
    let calls = 0;
    const values: string[] = [];
    const loader = loadUntilItWorks({
      load: async () => {
        calls += 1;
        if (calls === 1) throw new Error("down");
        return "info";
      },
      onValue: (v) => values.push(v),
      onFail: () => {},
      ...s,
    });
    await settle();
    expect(s.waits()).toEqual([2000]);
    loader.retryNow(); // the tab came back
    await settle();
    expect(values).toEqual(["info"]);
    expect(s.waits()).toEqual([]);
  });

  it("stop ends it: no more tries, and an answer that arrives late is ignored", async () => {
    const s = scheduler();
    let finish!: (v: string) => void;
    const values: string[] = [];
    const loader = loadUntilItWorks({ load: () => new Promise<string>((r) => (finish = r)), onValue: (v) => values.push(v), onFail: () => {}, ...s });
    loader.stop();
    finish("late");
    await settle();
    expect(values).toEqual([]);

    const s2 = scheduler();
    let calls = 0;
    const l2 = loadUntilItWorks({ load: async () => (calls++, Promise.reject(new Error("down"))), onValue: () => {}, onFail: () => {}, ...s2 });
    await settle();
    expect(s2.waits()).toEqual([2000]);
    l2.stop();
    expect(s2.waits()).toEqual([]);
    l2.retryNow();
    await settle();
    expect(calls).toBe(1);
  });
});
