import { describe, expect, it, vi } from "vitest";
import { EMPTY_READ, KEEP, createInboxStore, isUnread, loadRead, markAllRead, markRead, mergeItems, relativeTime, unreadCount, type InboxItem } from "../src/inbox";

const item = (id: number, over: Partial<InboxItem> = {}): InboxItem => ({ id, kind: "picked", group: "work", title: `Title ${id}`, body: `Body ${id}`, url: `/#/check/${"ab".repeat(32)}`, tag: `picked:${id}`, at: 1_800_000_000_000 + id * 1000, ...over });

describe("what has been read", () => {
  it("counts an item unread until it is read one by one, or everything up to it is marked read", () => {
    const items = [item(5), item(4), item(3)];
    expect(unreadCount(items, EMPTY_READ)).toBe(3);
    const one = markRead(EMPTY_READ, 4);
    expect(isUnread(4, one)).toBe(false);
    expect(unreadCount(items, one)).toBe(2);
    const all = markAllRead(one, items);
    expect(all).toEqual({ upTo: 5, read: [] });
    expect(unreadCount(items, all)).toBe(0);
    // A newer one that arrives afterwards is unread again.
    expect(unreadCount([item(6), ...items], all)).toBe(1);
  });

  it("changes nothing when an item is already read, and never moves 'read up to' backwards", () => {
    const s = markRead(EMPTY_READ, 2);
    expect(markRead(s, 2)).toBe(s);
    expect(markRead({ upTo: 9, read: [] }, 3)).toEqual({ upTo: 9, read: [] });
    expect(markAllRead({ upTo: 9, read: [] }, [item(3)])).toEqual({ upTo: 9, read: [] });
  });

  it("keeps a bounded list of the ones read one by one", () => {
    let s = EMPTY_READ;
    for (let i = 1; i <= 300; i++) s = markRead(s, i);
    expect(s.read).toHaveLength(200);
    expect(s.read.at(-1)).toBe(300);
  });

  it("is remembered per account in this browser, and a damaged note is ignored", () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadRead("GA", storage)).toEqual(EMPTY_READ);
    mem.set("landed.bell.v1:GA", JSON.stringify({ upTo: 7, read: [9] }));
    expect(loadRead("GA", storage)).toEqual({ upTo: 7, read: [9] });
    expect(loadRead("GB", storage)).toEqual(EMPTY_READ);
    for (const bad of ["not json", "{}", '{"upTo":"x","read":[]}', '{"upTo":1,"read":["a"]}', "null"]) {
      mem.set("landed.bell.v1:GA", bad);
      expect(loadRead("GA", storage), bad).toEqual(EMPTY_READ);
    }
    expect(loadRead("GA", null)).toEqual(EMPTY_READ);
    expect(loadRead("GA", { getItem: () => { throw new Error("blocked"); }, setItem: () => undefined })).toEqual(EMPTY_READ);
  });
});

describe("merging what the server sends", () => {
  it("puts the newest first, one per id, and keeps a bounded number", () => {
    expect(mergeItems([item(2), item(1)], [item(4), item(3), item(2, { title: "changed" })]).map((i) => [i.id, i.title])).toEqual([[4, "Title 4"], [3, "Title 3"], [2, "changed"], [1, "Title 1"]]);
    const many = Array.from({ length: KEEP + 20 }, (_, n) => item(n + 1));
    const kept = mergeItems([], many);
    expect(kept).toHaveLength(KEEP);
    expect(kept[0]!.id).toBe(KEEP + 20);
  });
});

describe("how long ago", () => {
  const now = Date.UTC(2026, 11, 26, 12, 0, 0);
  const ago = (ms: number) => relativeTime(now - ms, now, { locale: "en-GB", timeZone: "UTC" });
  it("says it in the unit a person would", () => {
    expect([0, 10_000, 44_000].map(ago)).toEqual(["just now", "just now", "just now"]);
    expect([45_000, 5 * 60_000, 59 * 60_000].map(ago)).toEqual(["1 min ago", "5 min ago", "59 min ago"]);
    expect([60 * 60_000, 3 * 3600_000, 23 * 3600_000].map(ago)).toEqual(["1 h ago", "3 h ago", "23 h ago"]);
    expect([24 * 3600_000, 47 * 3600_000].map(ago)).toEqual(["yesterday", "yesterday"]);
    expect([3 * 86_400_000, 40 * 86_400_000].map(ago)).toEqual(["23 Dec", "16 Nov"]);
  });
  it("does not say 'in the future' when a clock is a little ahead", () => {
    expect(ago(-30_000)).toBe("just now");
  });
});

// ---------------------------------------------------------------- the store

type Reply = { items: InboxItem[]; latest: number } | Error;

function harness(replies: Reply[] | ((after: number) => Reply), account = "GA") {
  const calls: number[] = [];
  const queue = Array.isArray(replies) ? [...replies] : null;
  const timers: { fn: () => void | Promise<void>; ms: number; cleared: boolean; fired: boolean }[] = [];
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  const env = { visible: true, watching: 0, wake: null as null | (() => void) };
  const make = () =>
    createInboxStore({
      account,
      storage,
      load: async (after) => {
        calls.push(after);
        const r = queue ? (queue.length > 1 ? queue.shift()! : queue[0]!) : (replies as (a: number) => Reply)(after);
        if (r instanceof Error) throw r;
        return r;
      },
      visible: () => env.visible,
      onVisible: (fn) => {
        env.watching++;
        env.wake = fn;
        return () => {
          env.watching--;
          env.wake = null;
        };
      },
      timers: {
        set: (fn, ms) => {
          const t = { fn, ms, cleared: false, fired: false };
          timers.push(t);
          return t;
        },
        clear: (h) => void ((h as { cleared: boolean }).cleared = true),
      },
    });
  const store = make();
  const live = () => timers.filter((t) => !t.cleared && !t.fired);
  /** Let the next timer fire, and everything it starts finish. */
  const tick = async () => {
    const t = live()[0]!;
    t.fired = true;
    await t.fn();
  };
  const loaded = () => vi.waitFor(() => expect(store.getSnapshot().loaded).toBe(true));
  return { store, calls, timers, live, tick, loaded, env, mem, make };
}

describe("the bell's store", () => {
  it("loads when something starts showing it, and counts what is unread", async () => {
    const h = harness([{ items: [item(3), item(2), item(1)], latest: 3 }]);
    expect(h.store.getSnapshot()).toMatchObject({ loaded: false, unread: 0, items: [] });
    const stop = h.store.subscribe(() => undefined);
    await h.loaded();
    expect(h.store.getSnapshot()).toMatchObject({ loaded: true, unread: 3, error: null });
    expect(h.store.getSnapshot().items.map((i) => i.id)).toEqual([3, 2, 1]);
    expect(h.calls).toEqual([0]);
    stop();
  });

  it("asks only for what is newer, and adds it on top", async () => {
    const h = harness([{ items: [item(2), item(1)], latest: 2 }, { items: [item(4), item(3)], latest: 4 }, { items: [], latest: 4 }]);
    h.store.subscribe(() => undefined);
    await h.loaded();
    await vi.waitFor(() => expect(h.live()).toHaveLength(1));
    await h.tick();
    expect(h.calls).toEqual([0, 2]);
    expect(h.store.getSnapshot().items.map((i) => i.id)).toEqual([4, 3, 2, 1]);
    expect(h.store.getSnapshot().unread).toBe(4);
    await vi.waitFor(() => expect(h.live()).toHaveLength(1));
    await h.tick();
    expect(h.calls).toEqual([0, 2, 4]);
  });

  it("remembers what was read, and a new store for the same account starts from it", async () => {
    const h = harness([{ items: [item(3), item(2), item(1)], latest: 3 }]);
    h.store.subscribe(() => undefined);
    await h.loaded();
    h.store.markRead(2);
    expect(h.store.getSnapshot().unread).toBe(2);
    h.store.markAllRead();
    expect(h.store.getSnapshot().unread).toBe(0);
    expect(h.store.getSnapshot().read).toEqual({ upTo: 3, read: [] });
    const again = h.make();
    expect(again.getSnapshot().read).toEqual({ upTo: 3, read: [] });
  });

  it("tells its listeners about each change, and hands back the same snapshot when nothing changed", async () => {
    const h = harness([{ items: [item(1)], latest: 1 }]);
    const heard = vi.fn();
    h.store.subscribe(heard);
    await h.loaded();
    const a = h.store.getSnapshot();
    expect(h.store.getSnapshot()).toBe(a);
    const before = heard.mock.calls.length;
    h.store.markRead(1);
    expect(heard.mock.calls.length).toBe(before + 1);
    expect(h.store.getSnapshot()).not.toBe(a);
    h.store.markRead(1); // already read: no change, no notice
    expect(heard.mock.calls.length).toBe(before + 1);
  });

  it("waits while the tab is hidden, and looks again at once when it comes back", async () => {
    const h = harness([{ items: [item(1)], latest: 1 }, { items: [item(2)], latest: 2 }]);
    h.store.subscribe(() => undefined);
    await h.loaded();
    await vi.waitFor(() => expect(h.live()).toHaveLength(1));
    h.env.visible = false;
    await h.tick();
    expect(h.calls).toEqual([0]); // hidden: it did not ask
    expect(h.live()).toHaveLength(1); // but it will look again later
    h.env.visible = true;
    h.env.wake!();
    await vi.waitFor(() => expect(h.store.getSnapshot().items.map((i) => i.id)).toEqual([2, 1]));
    expect(h.calls).toEqual([0, 1]);
  });

  it("slows down after a failure, says so, keeps what it had, and recovers", async () => {
    const h = harness([{ items: [item(1)], latest: 1 }, new Error("down"), new Error("down"), new Error("down"), new Error("down"), { items: [item(2)], latest: 2 }]);
    h.store.subscribe(() => undefined);
    await h.loaded();
    const waits: number[] = [];
    const next = async () => {
      await vi.waitFor(() => expect(h.live()).toHaveLength(1));
      waits.push(h.live()[0]!.ms);
      await h.tick();
    };
    for (let i = 0; i < 5; i++) await next();
    expect(waits).toEqual([8000, 16000, 32000, 64000, 64000]);
    expect(h.store.getSnapshot()).toMatchObject({ error: null, unread: 2 }); // the fifth try worked
    expect(h.store.getSnapshot().items.map((i) => i.id)).toEqual([2, 1]);
    await vi.waitFor(() => expect(h.live()).toHaveLength(1));
    expect(h.live()[0]!.ms).toBe(8000); // back to the normal pace
  });

  it("shows the problem but keeps the notifications it already has", async () => {
    const h = harness([{ items: [item(1)], latest: 1 }, new Error("The Landed API is not reachable right now.")]);
    h.store.subscribe(() => undefined);
    await h.loaded();
    await vi.waitFor(() => expect(h.live()).toHaveLength(1));
    await h.tick();
    expect(h.store.getSnapshot()).toMatchObject({ error: "The Landed API is not reachable right now.", loaded: true });
    expect(h.store.getSnapshot().items).toHaveLength(1);
  });

  it("starts again from nothing when the server's numbering has gone backwards (its database was reset)", async () => {
    const h = harness([{ items: [item(40), item(39)], latest: 40 }, { items: [], latest: 2 }, { items: [item(2), item(1)], latest: 2 }]);
    h.store.subscribe(() => undefined);
    await h.loaded();
    h.store.markAllRead();
    await vi.waitFor(() => expect(h.live()).toHaveLength(1));
    await h.tick();
    expect(h.store.getSnapshot().items.map((i) => i.id)).toEqual([2, 1]);
    expect(h.store.getSnapshot().unread).toBe(2);
    expect(h.store.getSnapshot().read).toEqual(EMPTY_READ);
    expect(h.calls).toEqual([0, 40, 0]);
  });

  it("stops polling and listening when nothing is showing it any more, and starts again when something is", async () => {
    const h = harness([{ items: [item(1)], latest: 1 }]);
    const stop = h.store.subscribe(() => undefined);
    await h.loaded();
    await vi.waitFor(() => expect(h.live()).toHaveLength(1));
    expect(h.env.watching).toBe(1);
    stop();
    expect(h.live()).toHaveLength(0);
    expect(h.env.watching).toBe(0);
    const calls = h.calls.length;
    h.store.subscribe(() => undefined);
    await vi.waitFor(() => expect(h.calls.length).toBe(calls + 1));
    expect(h.env.watching).toBe(1);
  });

  it("shares one poller between everything that shows it", async () => {
    const h = harness([{ items: [item(1)], latest: 1 }]);
    const a = h.store.subscribe(() => undefined);
    const b = h.store.subscribe(() => undefined);
    await h.loaded();
    expect(h.calls).toEqual([0]);
    expect(h.env.watching).toBe(1);
    a();
    expect(h.env.watching).toBe(1); // still showing in one place
    b();
    expect(h.env.watching).toBe(0);
  });
});
