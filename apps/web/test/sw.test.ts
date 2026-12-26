import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://landed.example";

interface Win {
  url: string;
  focus: () => Promise<unknown>;
  navigate: (u: string) => Promise<unknown>;
  postMessage: (m: unknown) => void;
}
const win = (url: string, over: Partial<Win> = {}): Win => ({ url, focus: vi.fn(async () => undefined), navigate: vi.fn(async () => undefined), postMessage: vi.fn(), ...over });

/** Run public/sw.js against stand-ins for what a browser gives a service worker. */
function worker(o: { windows?: Win[]; fetchImpl?: (url: string, init?: RequestInit) => Promise<unknown> } = {}) {
  const handlers: Record<string, (e: any) => void> = {};
  const shown: { title: string; options: any }[] = [];
  const opened: string[] = [];
  const subscribed: any[] = [];
  const self = {
    addEventListener: (name: string, fn: (e: any) => void) => void (handlers[name] = fn),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => undefined), matchAll: vi.fn(async () => o.windows ?? []), openWindow: vi.fn(async (u: string) => void opened.push(u)) },
    registration: {
      showNotification: vi.fn(async (title: string, options: unknown) => void shown.push({ title, options })),
      pushManager: { subscribe: vi.fn(async (opts: unknown) => (subscribed.push(opts), { toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: { p256dh: "p", auth: "a" } }) })) },
    },
    location: { origin: ORIGIN },
  };
  const fetchMock = vi.fn(o.fetchImpl ?? (async () => ({ json: async () => ({}) })));
  runInNewContext(SOURCE, { self, URL, atob, fetch: fetchMock, console });
  /** Fire an event, and wait for whatever it passed to waitUntil. */
  const fire = async (name: string, event: Record<string, unknown> = {}) => {
    const waits: Promise<unknown>[] = [];
    handlers[name]!({ waitUntil: (p: Promise<unknown>) => waits.push(p), ...event });
    await Promise.all(waits);
  };
  return { self, handlers, shown, opened, subscribed, fetchMock, fire };
}

const pushing = (data: unknown) => ({ data: { json: () => data } });

describe("public/sw.js", () => {
  it("takes control at once and never touches a request", async () => {
    const w = worker();
    expect(Object.keys(w.handlers).sort()).toEqual(["activate", "install", "notificationclick", "push", "pushsubscriptionchange"]); // no "fetch": it cannot get in the way of a page load
    await w.fire("install");
    expect(w.self.skipWaiting).toHaveBeenCalled();
    await w.fire("activate");
    expect(w.self.clients.claim).toHaveBeenCalled();
  });

  describe("a push", () => {
    it("shows what the server sent, and keeps the link and the kind for the click", async () => {
      const w = worker();
      await w.fire("push", pushing({ v: 1, kind: "picked", title: "You were picked for a check", body: "Zone 1: Plot 14. Go there.", url: "/#/check/abc", tag: "picked:abc", at: 1_800_000_000_000 }));
      expect(w.shown).toHaveLength(1);
      expect(w.shown[0]!.title).toBe("You were picked for a check");
      expect(w.shown[0]!.options).toMatchObject({ body: "Zone 1: Plot 14. Go there.", tag: "picked:abc", renotify: true, timestamp: 1_800_000_000_000, icon: "/icon.svg", badge: "/icon.svg", requireInteraction: true, data: { url: "/#/check/abc", kind: "picked" } });
    });

    it("lets a result go by on its own, and one that needs action stay until it is dealt with", async () => {
      const w = worker();
      await w.fire("push", pushing({ kind: "final", title: "Answer: Yes", body: "x", url: "/#/check/abc", tag: "final:abc" }));
      await w.fire("push", pushing({ kind: "seal_deadline", title: "Seal your answer soon", body: "x", url: "/#/check/abc", tag: "seal_deadline:abc" }));
      expect(w.shown.map((s) => s.options.requireInteraction)).toEqual([false, true]);
    });

    it("sends a click only to a path on this site", async () => {
      const w = worker();
      for (const url of ["https://evil.example/", "//evil.example/x", "javascript:alert(1)", "/\\evil.example", 42, null, undefined, "check/abc"]) {
        await w.fire("push", pushing({ kind: "final", title: "t", body: "b", url }));
      }
      expect(w.shown.map((s) => s.options.data.url)).toEqual(Array(8).fill("/"));
      await w.fire("push", pushing({ kind: "final", title: "t", body: "b", url: "/#/check/abc" }));
      expect(w.shown[8]!.options.data.url).toBe("/#/check/abc");
    });

    it("cuts text to a size a notification can show, and does not renotify without a tag", async () => {
      const w = worker();
      await w.fire("push", pushing({ title: "t".repeat(500), body: "b".repeat(1000), url: "/" }));
      const s = w.shown[0]!;
      expect(s.title).toHaveLength(120);
      expect(s.options.body).toHaveLength(300);
      expect(s.options.tag).toBeUndefined();
      expect(s.options.renotify).toBe(false);
    });

    it("still shows something when the message cannot be read, because a browser requires it", async () => {
      for (const event of [{ data: { json: () => { throw new SyntaxError("bad json"); } } }, { data: null }, pushing("a string"), pushing({ body: "no title" }), pushing({ title: "" }), pushing(null)]) {
        const w = worker();
        await w.fire("push", event);
        expect(w.shown, JSON.stringify(event)).toHaveLength(1);
        expect(w.shown[0]).toMatchObject({ title: "Landed", options: { body: "Something changed on one of your checks.", data: { url: "/" } } });
      }
    });
  });

  describe("a click on a notification", () => {
    const click = (url: string | undefined, kind = "final") => ({ notification: { close: vi.fn(), data: url === undefined ? undefined : { url, kind } } });

    it("closes it and opens the check in a window if none is open", async () => {
      const w = worker();
      const e = click("/#/check/abc");
      await w.fire("notificationclick", e);
      expect(e.notification.close).toHaveBeenCalled();
      expect(w.opened).toEqual([`${ORIGIN}/#/check/abc`]);
    });

    it("moves a window that is already open to the check, and brings it forward", async () => {
      const other = win("https://other.example/");
      const mine = win(`${ORIGIN}/#/ask`);
      const w = worker({ windows: [other, mine] });
      await w.fire("notificationclick", click("/#/check/abc"));
      expect(other.focus).not.toHaveBeenCalled();
      expect(mine.focus).toHaveBeenCalled();
      expect(mine.navigate).toHaveBeenCalledWith(`${ORIGIN}/#/check/abc`);
      expect(w.opened).toEqual([]);
    });

    it("asks the page to move itself when the browser will not navigate it", async () => {
      const mine = win(`${ORIGIN}/`, { navigate: async () => { throw new TypeError("not controlled"); } });
      const w = worker({ windows: [mine] });
      await w.fire("notificationclick", click("/#/check/abc"));
      expect(mine.postMessage).toHaveBeenCalledWith({ type: "landed:navigate", url: `${ORIGIN}/#/check/abc` });
    });

    it("still opens something when focus is refused", async () => {
      const mine = win(`${ORIGIN}/`, { focus: async () => { throw new Error("refused"); } });
      const w = worker({ windows: [mine] });
      await w.fire("notificationclick", click("/#/check/abc"));
      expect(mine.navigate).toHaveBeenCalled();
    });

    it("goes home for a notification with no link, or a link to somewhere else", async () => {
      for (const url of [undefined, "https://evil.example/", "//evil.example"]) {
        const w = worker();
        await w.fire("notificationclick", click(url));
        expect(w.opened, String(url)).toEqual([`${ORIGIN}/`]);
      }
    });
  });

  describe("when the browser replaces a subscription", () => {
    const old = { endpoint: "https://fcm.googleapis.com/fcm/send/old" };
    const renewBody = (w: ReturnType<typeof worker>) => {
      const call = w.fetchMock.mock.calls.find((c) => c[0] === "/v1/push/renew");
      return call ? { init: call[1] as RequestInit, body: JSON.parse(String((call[1] as RequestInit).body)) } : null;
    };

    it("tells the server, so the account and settings move to the new address", async () => {
      const w = worker();
      const next = { endpoint: "https://fcm.googleapis.com/fcm/send/new", toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: { p256dh: "p", auth: "a" } }) };
      await w.fire("pushsubscriptionchange", { oldSubscription: old, newSubscription: next });
      const r = renewBody(w)!;
      expect(r.init.method).toBe("POST");
      expect(r.body).toEqual({ old_endpoint: old.endpoint, subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/new", keys: { p256dh: "p", auth: "a" } } });
      expect(w.subscribed).toHaveLength(0);
    });

    it("makes a new subscription itself with the server's key when the browser did not", async () => {
      const key = Buffer.from(Array.from({ length: 65 }, (_, i) => (i * 7 + 200) % 256));
      const w = worker({ fetchImpl: async (url) => ({ json: async () => (url === "/v1/info" ? { features: { push: { public_key: key.toString("base64url") } } } : {}) }) });
      await w.fire("pushsubscriptionchange", { oldSubscription: old });
      expect(w.subscribed).toHaveLength(1);
      expect(w.subscribed[0].userVisibleOnly).toBe(true);
      expect(Buffer.from(w.subscribed[0].applicationServerKey).equals(key)).toBe(true);
      expect(renewBody(w)!.body.old_endpoint).toBe(old.endpoint);
    });

    it("does nothing when there was no old subscription, or when it cannot reach the server", async () => {
      const none = worker();
      await none.fire("pushsubscriptionchange", {});
      expect(none.fetchMock).not.toHaveBeenCalled();
      const down = worker({ fetchImpl: async () => { throw new Error("offline"); } });
      await expect(down.fire("pushsubscriptionchange", { oldSubscription: old })).resolves.toBeUndefined();
    });
  });
});
