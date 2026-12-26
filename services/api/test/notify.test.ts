import { createECDH, randomBytes } from "node:crypto";
import { DatabaseSync } from "@landed/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { IndexedEvent } from "../src/logic.js";
import { DEFAULT_PREFS, cleanPrefs, createNotifier, leadOf, messagesFor, mmss, reminderMessage, remindersFor, type Ctx, type Windows } from "../src/notify.js";
import { generateVapidKeys } from "../src/webpush.js";
import { decrypt } from "./_push.js";

const W: Windows = { sealWindow: 300, revealWindow: 120, decideWindow: 240, holdPeriod: 90 };
const acct = () => Keypair.random().publicKey();
const ASKER = acct();
const A = acct();
const B = acct();
const ID = "ab".repeat(32);
const ORIGINAL = "cd".repeat(32);
const T0 = Date.parse("2026-12-26T12:00:00Z");

type Info = NonNullable<ReturnType<Ctx["check"]>>;
const INFO: Info = { asker: ASKER, zone: 1, place: "Plot 14, Lekki", question: "Is the roof on at plot 14?", appealOf: null };

function fakeCtx(o: { info?: Info | null; sealed?: string[]; answerers?: string[]; onDuty?: string[] } = {}): Ctx {
  return {
    code: "tUSDC",
    zoneName: (z) => `Zone ${z}`,
    windows: async () => W,
    check: () => (o.info === undefined ? INFO : o.info),
    sealedNotOpened: () => o.sealed ?? [],
    answerers: () => o.answerers ?? [],
    onDuty: async () => o.onDuty ?? [],
  };
}
const ev = (name: string, data: Record<string, unknown> = {}, over: Partial<IndexedEvent> = {}): IndexedEvent => ({ name, checkId: ID, subject: null, data, ledger: 1, txHash: "t", closedAt: new Date(T0).toISOString(), ...over });

describe("preferences", () => {
  it("start with everything on, and take only booleans with the right names", () => {
    expect(cleanPrefs(undefined)).toEqual(DEFAULT_PREFS);
    expect(cleanPrefs({ work: false })).toEqual({ asked: true, work: false, reminders: true });
    expect(cleanPrefs({ work: false }, { asked: false, work: true, reminders: true })).toEqual({ asked: false, work: false, reminders: true });
    for (const bad of [null, "yes", 1, [], { work: "no" }, { sound: true }, { work: 1 }]) expect(cleanPrefs(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe("what each event says, and to whom", () => {
  it("tells the person who asked the answer, once, when the check is final", async () => {
    const r = await messagesFor(ev("final", { yes: true }), fakeCtx());
    expect(r).toHaveLength(1);
    expect(r[0]!.account).toBe(ASKER);
    expect(r[0]!.message).toMatchObject({ kind: "final", group: "asked", title: "Answer: Yes", url: `/#/check/${ID}`, tag: `final:${ID}`, urgency: "normal" });
    expect(r[0]!.message.body).toContain("Is the roof on at plot 14?");
    expect((await messagesFor(ev("final", { yes: false }), fakeCtx()))[0]!.message.title).toBe("Answer: No");
  });

  it("does not tell the asker about an appeal panel's own check, or a check this API has no record of", async () => {
    expect(await messagesFor(ev("final", { yes: true }), fakeCtx({ info: { ...INFO, appealOf: ORIGINAL } }))).toEqual([]);
    expect(await messagesFor(ev("final", { yes: true, appeal_of: ORIGINAL }), fakeCtx())).toEqual([]);
    expect(await messagesFor(ev("final", { yes: true }), fakeCtx({ info: null }))).toEqual([]);
    expect(await messagesFor(ev("final", { yes: true }, { checkId: null }), fakeCtx())).toEqual([]);
  });

  it("says a refund and each way an appeal can end", async () => {
    const refunded = (await messagesFor(ev("refunded", { amount: "20000000" }), fakeCtx()))[0]!.message;
    expect(refunded).toMatchObject({ title: "No answer was reached", body: "You were repaid 2.00 tUSDC." });
    const settled = async (data: Record<string, unknown>) => (await messagesFor(ev("appeal_settled", data), fakeCtx()))[0]!.message;
    expect(await settled({ state: 1 })).toMatchObject({ title: "The panel agreed with the answer", body: "The first answer stands. Your bond was returned." });
    expect(await settled({ state: 2, answer: 1 })).toMatchObject({ title: "A panel overturned the answer", body: "It is now Yes. Your bond was returned." });
    expect(await settled({ state: 2, answer: 0 })).toMatchObject({ body: "It is now No. Your bond was returned." });
    expect(await settled({ state: 3 })).toMatchObject({ title: "The panel could not decide" });
  });

  it("tells a checker it was picked, with how long it has, and that more is needed in the open", async () => {
    const picked = (await messagesFor(ev("assigned", { checker: A, sealed_round: true }, { subject: A }), fakeCtx()))[0]!;
    expect(picked.account).toBe(A);
    expect(picked.message).toMatchObject({ kind: "picked", group: "work", title: "You were picked for a check", urgency: "high", ttlS: 300 });
    expect(picked.message.body).toBe("Zone 1: Plot 14, Lekki. Go there, take a live photo and seal your answer.");
    const open = (await messagesFor(ev("assigned", { checker: A, sealed_round: false }), fakeCtx()))[0]!;
    expect(open.message).toMatchObject({ kind: "picked_open", title: "One more answer is needed", ttlS: 240 });
    // No record of the question: the sentence still reads well.
    expect((await messagesFor(ev("assigned", { checker: A, sealed_round: true }), fakeCtx({ info: null })))[0]!.message.body).toBe("Go there, take a live photo and seal your answer.");
  });

  it("tells every checker on duty that a private seat is open, except the asker and anyone who answered the first time", async () => {
    const duty = [A, B, ASKER];
    const created = await messagesFor(ev("created", { private_draw: true }), fakeCtx({ onDuty: duty }));
    expect(created.map((p) => p.account).sort()).toEqual([A, B].sort());
    expect(created[0]!.message).toMatchObject({ kind: "seat_open", group: "work", tag: `seat_open:${ID}`, title: "A private check is open in Zone 1" });
    expect(await messagesFor(ev("created", { private_draw: false }), fakeCtx({ onDuty: duty }))).toEqual([]);
    expect(await messagesFor(ev("claims_open", { epoch: 0 }), fakeCtx({ onDuty: duty }))).toEqual([]);
    expect((await messagesFor(ev("claims_open", { epoch: 2 }), fakeCtx({ onDuty: duty }))).map((p) => p.account).sort()).toEqual([A, B].sort());
    // An appeal panel: those who answered the first check may not sit on it.
    const panel = await messagesFor(ev("created", { private_draw: true, appeal_of: ORIGINAL }), fakeCtx({ info: { ...INFO, appealOf: ORIGINAL }, onDuty: duty, answerers: [A] }));
    expect(panel.map((p) => p.account)).toEqual([B]);
  });

  it("tells each checker who sealed to open the answer", async () => {
    const r = await messagesFor(ev("reveal_open"), fakeCtx({ sealed: [A, B] }));
    expect(r.map((p) => p.account)).toEqual([A, B]);
    expect(r[0]!.message).toMatchObject({ kind: "reveal_open", title: "Open your answer now", urgency: "high", ttlS: 120 });
  });

  it("says what a checker was charged for, or paid", async () => {
    const one = async (name: string, data: Record<string, unknown>) => (await messagesFor(ev(name, { checker: A, ...data }), fakeCtx()))[0]!;
    expect((await one("no_show", { penalty: "50000000", off_duty: true })).message).toMatchObject({ title: "You were charged and taken off duty", body: expect.stringContaining("5.00 tUSDC for a check you did not answer") });
    expect((await one("no_show", { penalty: "50000000", hid_answer: true })).message.body).toContain("an answer you sealed and never opened");
    expect((await one("slashed", { reason: 1, amount: "100000000" })).message).toMatchObject({ title: "A hidden test caught your answer", body: "You were charged 10.00 tUSDC." });
    expect((await one("slashed", { reason: 2, amount: "50000000" })).message.title).toBe("A panel overturned your answer");
    expect((await one("slashed", { reason: 0, amount: "50000000" })).message.title).toBe("Your answer lost");
    expect((await one("paid", { amount: "9000000" })).message).toMatchObject({ title: "You were paid 0.90 tUSDC", body: "Zone 1: Plot 14, Lekki" });
    expect((await one("repaid", { amount: "50000000" })).message.title).toBe("You were repaid 5.00 tUSDC");
    expect((await one("paid", { amount: "9000000" })).account).toBe(A);
  });

  it("says nothing for events nobody needs to hear about", async () => {
    for (const name of ["sealed", "revealed", "stakes_released", "test_revealed", "draw_widened", "availability", "checker_registered", "appeal_opened"]) {
      expect(await messagesFor(ev(name, { checker: A }), fakeCtx()), name).toEqual([]);
    }
  });

  it("never lets long text push a message past a few hundred bytes", async () => {
    const long = "x".repeat(500);
    const r = await messagesFor(ev("final", { yes: true }), fakeCtx({ info: { ...INFO, place: long, question: long } }));
    expect(JSON.stringify(r[0]!.message).length).toBeLessThan(500);
    const p = await messagesFor(ev("assigned", { checker: A, sealed_round: true }), fakeCtx({ info: { ...INFO, place: long, question: long } }));
    expect(JSON.stringify(p[0]!.message).length).toBeLessThan(500);
  });
});

describe("reminders", () => {
  it("come a quarter of a window before it ends, never under 10 s or over 2 min", () => {
    expect([20, 40, 100, 300, 4000].map(leadOf)).toEqual([10, 10, 25, 75, 120]);
    expect(mmss(75)).toBe("1:15");
    expect(mmss(5)).toBe("0:05");
  });

  it("are set when a checker is picked, and withdrawn when it acts or is charged", async () => {
    const picked = await remindersFor(ev("assigned", { checker: A, sealed_round: true }), fakeCtx());
    expect(picked.add).toEqual([{ key: `seal:${ID}:${A}`, account: A, kind: "seal_deadline", checkId: ID, dueAt: T0 + 225_000 }]);
    const open = await remindersFor(ev("assigned", { checker: A, sealed_round: false }), fakeCtx());
    expect(open.add).toEqual([{ key: `decide:${ID}:${A}`, account: A, kind: "decide_deadline", checkId: ID, dueAt: T0 + 180_000 }]);
    expect((await remindersFor(ev("sealed", { checker: A }), fakeCtx())).cancel).toEqual([`seal:${ID}:${A}`]);
    expect((await remindersFor(ev("revealed", { checker: A }), fakeCtx())).cancel).toEqual([`reveal:${ID}:${A}`, `decide:${ID}:${A}`]);
    expect((await remindersFor(ev("no_show", { checker: A }), fakeCtx())).cancel).toEqual([`seal:${ID}:${A}`, `reveal:${ID}:${A}`, `decide:${ID}:${A}`]);
  });

  it("are set for each checker who must open an answer", async () => {
    const r = await remindersFor(ev("reveal_open"), fakeCtx({ sealed: [A, B] }));
    expect(r.add.map((x) => [x.account, x.kind, x.dueAt])).toEqual([[A, "reveal_deadline", T0 + 90_000], [B, "reveal_deadline", T0 + 90_000]]);
  });

  it("warn the asker before the appeal window closes, unless there is none to close", async () => {
    const final = await remindersFor(ev("final", { yes: true }), fakeCtx());
    expect(final.add).toEqual([{ key: `appeal:${ID}`, account: ASKER, kind: "appeal_closing", checkId: ID, dueAt: T0 + 68_000 }]);
    expect((await remindersFor(ev("final", { yes: true }), fakeCtx({ info: { ...INFO, appealOf: ORIGINAL } }))).add).toEqual([]);
    expect((await remindersFor(ev("final", { yes: true }), fakeCtx({ info: null }))).add).toEqual([]);
    for (const name of ["appeal_opened", "stakes_released"]) expect((await remindersFor(ev(name), fakeCtx())).cancel, name).toEqual([`appeal:${ID}`]);
  });

  it("read as what is left to do", () => {
    const r = (kind: string) => reminderMessage({ key: "k", account: A, kind, checkId: ID, dueAt: 0 }, INFO, fakeCtx(), W);
    expect(r("seal_deadline")).toMatchObject({ title: "Seal your answer soon", group: "reminders", urgency: "high", ttlS: 75 });
    expect(r("seal_deadline").body).toBe("Zone 1: Plot 14, Lekki. About 1:15 left before you are charged.");
    expect(r("reveal_deadline").body).toBe("About 0:30 left before it counts as hidden.");
    expect(r("decide_deadline").title).toBe("Answer soon");
    expect(r("appeal_closing")).toMatchObject({ title: "The appeal window is closing", body: "You can appeal this answer for about 0:22 more." });
  });
});

// ---------------------------------------------------------------- the notifier, with a real database and a fake push service

type Answer = number | [number, string];

function harness(o: { rateLimit?: number; inboxRateLimit?: number; ignore?: (account: string) => boolean } = {}) {
  const db = new DatabaseSync(":memory:");
  // The same columns as the API's own tables (services/api/src/app.ts).
  db.exec(`
    CREATE TABLE checks (check_id TEXT PRIMARY KEY, requester TEXT NOT NULL, zone INTEGER NOT NULL, question_json TEXT NOT NULL, question_hash TEXT NOT NULL,
      fee TEXT NOT NULL, seal TEXT NOT NULL, scenario TEXT, created_at INTEGER NOT NULL, private INTEGER NOT NULL DEFAULT 0, appeal_of TEXT, beneficiary TEXT);
    CREATE TABLE events (n INTEGER PRIMARY KEY AUTOINCREMENT, dedupe TEXT UNIQUE NOT NULL, check_id TEXT, subject TEXT, name TEXT NOT NULL,
      data TEXT NOT NULL, ledger INTEGER NOT NULL, tx_hash TEXT NOT NULL, closed_at TEXT NOT NULL);
  `);
  const clock = { t: T0 };
  const sent: { endpoint: string; headers: Record<string, string>; body: Buffer }[] = [];
  const answers = new Map<string, Answer[]>();
  const timers: { fn: () => void; ms: number }[] = [];
  const duty = { list: [] as string[] };
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push({ endpoint: url, headers: init.headers as Record<string, string>, body: init.body as Buffer });
    const next = answers.get(url)?.shift() ?? 201;
    const [status, retryAfter] = typeof next === "number" ? [next, undefined] : next;
    return new Response("", { status, headers: retryAfter ? { "retry-after": retryAfter } : {} });
  }) as unknown as typeof fetch;
  const notifier = createNotifier({
    db,
    vapid: generateVapidKeys("mailto:test@example.com"),
    ctx: { code: "tUSDC", zoneName: (z) => `Zone ${z}`, windows: async () => W, onDuty: async () => duty.list },
    fetchImpl,
    now: () => clock.t,
    schedule: (fn, ms) => void timers.push({ fn, ms }),
    rateLimit: o.rateLimit ?? 1000,
    inboxRateLimit: o.inboxRateLimit ?? 1000,
    ignore: o.ignore,
  });
  const app = new Hono();
  notifier.register(app);
  /** The bell's route: what an account was told, newest first. */
  const bell = async (account: string, query = "") => {
    const res = await app.request(`/v1/notifications/${account}${query}`);
    return { status: res.status, cache: res.headers.get("cache-control"), json: (await res.json()) as any };
  };
  const post = async (path: string, body: unknown) => {
    const res = await app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as any };
  };

  /** A browser: its keys, and the subscription it would send. */
  function browser() {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = randomBytes(16);
    const endpoint = `https://fcm.googleapis.com/fcm/send/${randomBytes(12).toString("hex")}`;
    return { endpoint, ua, auth, subscription: { endpoint, keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } } };
  }
  type Browser = ReturnType<typeof browser>;
  const subscribe = async (b: Browser, account: string, prefs?: unknown) => post("/v1/push/subscribe", { account, subscription: b.subscription, ...(prefs === undefined ? {} : { prefs }) });
  const received = (b: Browser) => sent.filter((s) => s.endpoint === b.endpoint).map((s) => ({ ...JSON.parse(decrypt(s.body, b.ua.getPrivateKey(), b.auth).toString()), headers: s.headers }));
  const row = (endpoint: string) => db.prepare("SELECT * FROM push_subscriptions WHERE endpoint = ?").get(endpoint) as any;
  const addCheck = (id = ID, over: Partial<{ requester: string; beneficiary: string | null; appeal_of: string | null; zone: number }> = {}) =>
    db.prepare("INSERT INTO checks (check_id, requester, zone, question_json, question_hash, fee, seal, created_at, appeal_of, beneficiary) VALUES (?,?,?,?,?,?,?,?,?,?)").run(
      id, over.requester ?? ASKER, over.zone ?? 1, JSON.stringify({ place: INFO.place, question: INFO.question }), "h", "20000000", "s", 0, over.appeal_of ?? null, over.beneficiary ?? null);
  let n = 0;
  const addEvent = (name: string, checkId: string, data: Record<string, unknown>) =>
    db.prepare("INSERT INTO events (dedupe, check_id, subject, name, data, ledger, tx_hash, closed_at) VALUES (?,?,?,?,?,?,?,?)").run(`d${n++}`, checkId, String(data.checker ?? ""), name, JSON.stringify(data), 1, "t", new Date(clock.t).toISOString());
  const at = (name: string, data: Record<string, unknown> = {}, over: Partial<IndexedEvent> = {}) => ev(name, data, { closedAt: new Date(clock.t).toISOString(), ...over });
  const runTimers = async () => {
    const due = timers.splice(0);
    for (const t of due) t.fn();
    await notifier.flush();
    return due.map((t) => t.ms);
  };
  return { db, notifier, app, post, bell, clock, sent, answers, timers, duty, browser, subscribe, received, row, addCheck, addEvent, at, runTimers };
}

describe("the subscription routes", () => {
  it("keep a browser's subscription for an account, and say what it is subscribed to", async () => {
    const h = harness();
    const b = h.browser();
    const r = await h.subscribe(b, A);
    expect(r).toMatchObject({ status: 200, json: { ok: true, prefs: DEFAULT_PREFS } });
    expect(h.notifier.count()).toBe(1);
    expect((await h.post("/v1/push/state", { endpoint: b.endpoint })).json).toEqual({ subscribed: true, account: A, prefs: DEFAULT_PREFS });
    expect((await h.post("/v1/push/state", { endpoint: "https://fcm.googleapis.com/other" })).json).toEqual({ subscribed: false });
  });

  it("refuse what cannot work, with a reason a person can read", async () => {
    const h = harness();
    const b = h.browser();
    const bad = async (body: unknown, status: number, message: RegExp) => {
      const r = await h.post("/v1/push/subscribe", body);
      expect(r.status, JSON.stringify(body).slice(0, 80)).toBe(status);
      expect(r.json.message).toMatch(message);
    };
    await bad({ account: "nope", subscription: b.subscription }, 400, /Stellar account address/);
    await bad({ account: A, subscription: { ...b.subscription, endpoint: "https://evil.example/push" } }, 400, /not one this server sends to/);
    await bad({ account: A, subscription: { ...b.subscription, endpoint: "http://fcm.googleapis.com/fcm/send/x" } }, 400, /not one this server sends to/);
    await bad({ account: A }, 400, /subscription is missing/);
    await bad({ account: A, subscription: { endpoint: b.endpoint } }, 400, /keys are missing/);
    await bad({ account: A, subscription: { endpoint: b.endpoint, keys: { p256dh: b.subscription.keys.p256dh, auth: "AAAA" } } }, 400, /auth secret is not 16 bytes/);
    await bad({ account: A, subscription: { endpoint: b.endpoint, keys: { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString("base64url"), auth: b.subscription.keys.auth } } }, 400, /not a valid P-256 key/);
    await bad({ account: A, subscription: b.subscription, prefs: { work: "yes" } }, 400, /prefs must be/);
    await bad("not json", 400, /JSON object/);
    await bad(`{"pad":"${"x".repeat(5000)}"}`, 413, /too large/);
    expect(h.notifier.count()).toBe(0);
  });

  it("change what a browser wants, and forget it when it leaves", async () => {
    const h = harness();
    const b = h.browser();
    await h.subscribe(b, A);
    expect((await h.post("/v1/push/prefs", { endpoint: b.endpoint, prefs: { reminders: false } })).json).toEqual({ ok: true, prefs: { asked: true, work: true, reminders: false } });
    expect((await h.post("/v1/push/prefs", { endpoint: b.endpoint, prefs: { work: false } })).json.prefs).toEqual({ asked: true, work: false, reminders: false });
    expect((await h.post("/v1/push/prefs", { endpoint: b.endpoint })).status).toBe(400);
    expect((await h.post("/v1/push/prefs", { endpoint: b.endpoint, prefs: { sound: true } })).status).toBe(400);
    expect((await h.post("/v1/push/prefs", { endpoint: "https://fcm.googleapis.com/unknown", prefs: {} })).status).toBe(404);
    expect((await h.post("/v1/push/unsubscribe", { endpoint: b.endpoint })).json).toEqual({ ok: true, removed: 1 });
    expect((await h.post("/v1/push/unsubscribe", { endpoint: b.endpoint })).json).toEqual({ ok: true, removed: 0 });
    expect(h.notifier.count()).toBe(0);
  });

  it("hand a browser to a new account when it is subscribed again under one, and keep one row", async () => {
    const h = harness();
    const b = h.browser();
    await h.subscribe(b, A);
    await h.subscribe(b, B, { work: false });
    expect(h.notifier.count()).toBe(1);
    expect((await h.post("/v1/push/state", { endpoint: b.endpoint })).json).toMatchObject({ account: B, prefs: { work: false } });
  });

  it("keep five browsers for an account, and the sixth replaces the oldest", async () => {
    const h = harness();
    const bs = Array.from({ length: 6 }, () => h.browser());
    for (const b of bs) {
      await h.subscribe(b, A);
      h.clock.t += 1000;
    }
    expect(h.notifier.count()).toBe(5);
    expect((await h.post("/v1/push/state", { endpoint: bs[0]!.endpoint })).json.subscribed).toBe(false);
    expect((await h.post("/v1/push/state", { endpoint: bs[5]!.endpoint })).json.subscribed).toBe(true);
  });

  it("move a subscription to a new address when the browser renews it", async () => {
    const h = harness();
    const old = h.browser();
    const next = h.browser();
    await h.subscribe(old, A, { reminders: false });
    expect((await h.post("/v1/push/renew", { old_endpoint: old.endpoint, subscription: next.subscription })).json).toEqual({ ok: true, prefs: { asked: true, work: true, reminders: false } });
    expect((await h.post("/v1/push/state", { endpoint: old.endpoint })).json.subscribed).toBe(false);
    expect((await h.post("/v1/push/state", { endpoint: next.endpoint })).json).toMatchObject({ subscribed: true, account: A, prefs: { reminders: false } });
    expect((await h.post("/v1/push/renew", { old_endpoint: "https://fcm.googleapis.com/unknown", subscription: next.subscription })).status).toBe(404);
    expect((await h.post("/v1/push/renew", { old_endpoint: next.endpoint, subscription: { endpoint: "https://evil.example/x" } })).status).toBe(400);
  });

  it("slow down a caller that asks too often", async () => {
    const h = harness({ rateLimit: 3 });
    const b = h.browser();
    for (let i = 0; i < 3; i++) expect((await h.post("/v1/push/state", { endpoint: b.endpoint })).status).toBe(200);
    expect((await h.post("/v1/push/state", { endpoint: b.endpoint })).status).toBe(429);
    h.clock.t += 61_000;
    expect((await h.post("/v1/push/state", { endpoint: b.endpoint })).status).toBe(200);
  });

  it("send a real test push, no more than one every ten seconds, and say how it went", async () => {
    const h = harness();
    const b = h.browser();
    await h.subscribe(b, A);
    expect((await h.post("/v1/push/test", { endpoint: b.endpoint })).json).toEqual({ ok: true, status: 201 });
    expect(h.received(b)[0]).toMatchObject({ v: 1, kind: "test", title: "Landed notifications are on", url: "/#/" });
    expect((await h.post("/v1/push/test", { endpoint: b.endpoint })).status).toBe(429);
    h.clock.t += 11_000;
    h.answers.set(b.endpoint, [500]);
    const failed = await h.post("/v1/push/test", { endpoint: b.endpoint });
    expect(failed.status).toBe(502);
    expect(failed.json.message).toMatch(/did not take it \(500\)/);
    h.clock.t += 11_000;
    h.answers.set(b.endpoint, [410]);
    const gone = await h.post("/v1/push/test", { endpoint: b.endpoint });
    expect(gone.status).toBe(410);
    expect(gone.json.message).toMatch(/subscription has ended/);
    expect(h.notifier.count()).toBe(0);
    expect((await h.post("/v1/push/test", { endpoint: b.endpoint })).status).toBe(404);
  });
});

describe("delivery", () => {
  const final = (h: ReturnType<typeof harness>) => h.at("final", { yes: true });

  it("sends the asker the answer, encrypted for their browser, with the headers that make it timely", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    const [m] = h.received(b);
    expect(m).toMatchObject({ v: 1, kind: "final", title: "Answer: Yes", url: `/#/check/${ID}`, tag: `final:${ID}`, at: T0 });
    expect(m.headers).toMatchObject({ ttl: "86400", urgency: "normal", "content-encoding": "aes128gcm" });
    expect(m.headers.topic).toHaveLength(22);
    expect(h.row(b.endpoint)).toMatchObject({ last_ok: T0, fail_count: 0 });
  });

  it("goes to every browser an account has, and only to browsers that want that kind", async () => {
    const h = harness();
    const [phone, laptop, quiet] = [h.browser(), h.browser(), h.browser()];
    h.addCheck();
    await h.subscribe(phone, ASKER);
    await h.subscribe(laptop, ASKER);
    await h.subscribe(quiet, ASKER, { asked: false });
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    expect([phone, laptop, quiet].map((b) => h.received(b).length)).toEqual([1, 1, 0]);
  });

  it("uses the beneficiary, not the requester, as the person who asked (an agent's check)", async () => {
    const h = harness();
    const agent = acct();
    const b = h.browser();
    const gateway = h.browser();
    h.addCheck(ID, { requester: A, beneficiary: agent });
    await h.subscribe(b, agent);
    await h.subscribe(gateway, A);
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    expect([b, gateway].map((x) => h.received(x).length)).toEqual([1, 0]);
  });

  it("sends nothing when nobody is subscribed, though the bell still keeps the message", async () => {
    const h = harness();
    h.addCheck();
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    expect(h.sent).toHaveLength(0);
    expect((await h.bell(ASKER)).json.items.map((i: any) => i.kind)).toEqual(["final"]);
  });

  it("ignores events that are history, so catching up after a restart does not notify anyone", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    await h.notifier.onEvents([ev("final", { yes: true }, { closedAt: new Date(T0 - 16 * 60_000).toISOString() })]);
    await h.notifier.flush();
    expect(h.sent).toHaveLength(0);
    await h.notifier.onEvents([ev("final", { yes: true }, { closedAt: new Date(T0 - 14 * 60_000).toISOString() })]);
    await h.notifier.flush();
    expect(h.sent).toHaveLength(1);
  });

  it("forgets a browser the push service says is gone", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    h.answers.set(b.endpoint, [410]);
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    expect(h.notifier.count()).toBe(0);
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    expect(h.sent).toHaveLength(1);
  });

  it("tries again later when the push service is busy, as late as it asks", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    h.answers.set(b.endpoint, [[429, "7"]]);
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    expect(h.sent).toHaveLength(1);
    expect(h.row(b.endpoint).fail_count).toBe(0); // being asked to wait is not a failure
    expect(await h.runTimers()).toEqual([7000]);
    expect(h.sent).toHaveLength(2);
    expect(h.row(b.endpoint)).toMatchObject({ last_ok: T0, fail_count: 0 });
  });

  it("gives up after three more tries, and counts that as one failure", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    h.answers.set(b.endpoint, [500, 500, 500, 500, 500]);
    await h.notifier.onEvents([final(h)]);
    await h.notifier.flush();
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) waits.push(...(await h.runTimers()));
    expect(waits).toEqual([5000, 30_000, 300_000]);
    expect(h.sent).toHaveLength(4);
    expect(h.row(b.endpoint).fail_count).toBe(1);
  });

  it("drops a browser that keeps refusing", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    h.answers.set(b.endpoint, Array(8).fill(400));
    for (let i = 0; i < 8; i++) {
      await h.notifier.onEvents([final(h)]);
      await h.notifier.flush();
    }
    expect(h.notifier.count()).toBe(0);
  });
});

describe("a check's life, from the checker's phone", () => {
  it("picks, reminds, and goes quiet once the checker has sealed", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, A);

    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    await h.notifier.flush();
    expect(h.received(b).map((m) => m.kind)).toEqual(["picked"]);

    // Not due yet.
    h.clock.t += 200_000;
    await h.notifier.tick();
    await h.notifier.flush();
    expect(h.received(b)).toHaveLength(1);

    // Due: 225 s after it was picked.
    h.clock.t += 30_000;
    await h.notifier.tick();
    await h.notifier.flush();
    expect(h.received(b).map((m) => m.kind)).toEqual(["picked", "seal_deadline"]);
    expect(h.received(b)[1]).toMatchObject({ title: "Seal your answer soon", body: "Zone 1: Plot 14, Lekki. About 1:15 left before you are charged." });

    // Only once.
    await h.notifier.tick();
    await h.notifier.flush();
    expect(h.received(b)).toHaveLength(2);
  });

  it("does not remind a checker who has already sealed", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, A);
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    h.clock.t += 60_000;
    await h.notifier.onEvents([h.at("sealed", { checker: A }, { subject: A })]);
    h.clock.t += 200_000;
    await h.notifier.tick();
    await h.notifier.flush();
    expect(h.received(b).map((m) => m.kind)).toEqual(["picked"]);
  });

  it("drops a reminder that is long overdue (the server was down), rather than sending it late", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, A);
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    h.clock.t += 225_000 + 6 * 60_000;
    await h.notifier.tick();
    await h.notifier.flush();
    expect(h.received(b).map((m) => m.kind)).toEqual(["picked"]);
    expect(h.db.prepare("SELECT done FROM push_reminders").get()).toEqual({ done: 1 });
  });

  it("sets a reminder even for someone with push off, so the bell can show it, but none for an account that is ignored", async () => {
    const h = harness({ ignore: (a) => a === B });
    h.addCheck();
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    await h.notifier.onEvents([h.at("assigned", { checker: B, sealed_round: true }, { subject: B })]);
    expect(h.db.prepare("SELECT account FROM push_reminders").all()).toEqual([{ account: A }]);
  });

  it("tells the checkers who sealed, and only them, to open their answers", async () => {
    const h = harness();
    const [a, b] = [h.browser(), h.browser()];
    h.addCheck();
    await h.subscribe(a, A);
    await h.subscribe(b, B);
    h.addEvent("sealed", ID, { checker: A });
    h.addEvent("sealed", ID, { checker: B });
    h.addEvent("no_show", ID, { checker: B });
    await h.notifier.onEvents([h.at("reveal_open")]);
    await h.notifier.flush();
    expect(h.received(a).map((m) => m.kind)).toEqual(["reveal_open"]);
    expect(h.received(b)).toHaveLength(0);
    expect(h.db.prepare("SELECT key FROM push_reminders").all()).toEqual([{ key: `reveal:${ID}:${A}` }]);
  });

  it("tells every subscribed checker on duty about a private seat, and not the person who asked", async () => {
    const h = harness();
    const [a, asker] = [h.browser(), h.browser()];
    h.addCheck();
    await h.subscribe(a, A);
    await h.subscribe(asker, ASKER);
    h.duty.list = [A, B, ASKER];
    await h.notifier.onEvents([h.at("created", { private_draw: true })]);
    await h.notifier.flush();
    expect(h.received(a).map((m) => m.kind)).toEqual(["seat_open"]);
    expect(h.received(asker)).toHaveLength(0);
  });

  it("warns the asker that the appeal window is closing, unless an appeal is made first", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    await h.notifier.onEvents([h.at("final", { yes: true })]);
    h.clock.t += 70_000;
    await h.notifier.tick();
    await h.notifier.flush();
    expect(h.received(b).map((m) => m.kind)).toEqual(["final", "appeal_closing"]);

    const h2 = harness();
    const b2 = h2.browser();
    h2.addCheck();
    await h2.subscribe(b2, ASKER);
    await h2.notifier.onEvents([h2.at("final", { yes: true })]);
    h2.clock.t += 30_000;
    await h2.notifier.onEvents([h2.at("appeal_opened", { bond: "60000000" })]);
    h2.clock.t += 40_000;
    await h2.notifier.tick();
    await h2.notifier.flush();
    expect(h2.received(b2).map((m) => m.kind)).toEqual(["final"]);
  });

  it("turns off reminders for a browser that does not want them, and keeps the rest", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, A, { reminders: false });
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    h.clock.t += 230_000;
    await h.notifier.tick();
    await h.notifier.flush();
    expect(h.received(b).map((m) => m.kind)).toEqual(["picked"]);
  });
});

describe("the bell", () => {
  const tx = (n: number) => ({ txHash: `tx${n}` });
  const kinds = (r: { json: { items: { kind: string }[] } }) => r.json.items.map((i) => i.kind);

  it("keeps what an account was told, newest first, whether or not it turned push on", async () => {
    const h = harness();
    h.addCheck();
    await h.notifier.onEvents([h.at("final", { yes: true }, tx(1))]);
    h.clock.t += 5000;
    await h.notifier.onEvents([h.at("refunded", { amount: "20000000" }, tx(2))]);
    const r = await h.bell(ASKER);
    expect(r.status).toBe(200);
    expect(r.cache).toBe("no-store");
    expect(kinds(r)).toEqual(["refunded", "final"]);
    expect(r.json.items[1]).toMatchObject({ group: "asked", title: "Answer: Yes", url: `/#/check/${ID}`, tag: `final:${ID}`, at: T0 });
    expect(r.json.items[0].at).toBe(T0 + 5000);
    expect(r.json.latest).toBe(r.json.items[0].id);
    expect(h.sent).toHaveLength(0);
  });

  it("is about the account asked for, and nobody else's", async () => {
    const h = harness();
    h.addCheck();
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    expect(kinds(await h.bell(A))).toEqual(["picked"]);
    expect(kinds(await h.bell(B))).toEqual([]);
    expect(kinds(await h.bell(ASKER))).toEqual([]);
    expect((await h.bell(B)).json).toEqual({ items: [], latest: 0 });
  });

  it("returns only what is newer than an id the page has, and honours a limit", async () => {
    const h = harness();
    h.addCheck();
    for (let n = 1; n <= 5; n++) await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A, ...tx(n) })]);
    const all = (await h.bell(A)).json;
    expect(all.items).toHaveLength(5);
    const ids = all.items.map((i: { id: number }) => i.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids); // newest first
    expect((await h.bell(A, "?limit=2")).json.items.map((i: { id: number }) => i.id)).toEqual(ids.slice(0, 2));
    expect((await h.bell(A, `?after=${ids[2]}`)).json.items.map((i: { id: number }) => i.id)).toEqual(ids.slice(0, 2));
    const none = (await h.bell(A, `?after=${ids[0]}`)).json;
    expect(none).toEqual({ items: [], latest: ids[0] });
  });

  it("records a replayed event once", async () => {
    const h = harness();
    h.addCheck();
    const e = h.at("final", { yes: true }, tx(1));
    await h.notifier.onEvents([e]);
    await h.notifier.onEvents([e]);
    expect(kinds(await h.bell(ASKER))).toEqual(["final"]);
  });

  it("refuses a bad account, a bad after and a bad limit, with a reason", async () => {
    const h = harness();
    expect(await h.bell("nope")).toMatchObject({ status: 400, json: { message: expect.stringMatching(/Stellar account address/) } });
    expect(await h.bell(A, "?after=-1")).toMatchObject({ status: 400, json: { message: expect.stringMatching(/after must be/) } });
    expect(await h.bell(A, "?after=x")).toMatchObject({ status: 400 });
    expect(await h.bell(A, "?limit=0")).toMatchObject({ status: 400, json: { message: expect.stringMatching(/limit must be/) } });
    expect((await h.bell(A, "?limit=500")).status).toBe(200); // capped, not refused
  });

  it("keeps nothing for an account that is ignored (a simulated checker, or the server's own)", async () => {
    const h = harness({ ignore: (a) => a === B });
    h.addCheck();
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A, ...tx(1) }), h.at("assigned", { checker: B, sealed_round: true }, { subject: B, ...tx(2) })]);
    expect(kinds(await h.bell(A))).toEqual(["picked"]);
    expect(kinds(await h.bell(B))).toEqual([]);
  });

  it("keeps the newest hundred for an account and lets the rest go", async () => {
    const h = harness();
    h.addCheck();
    for (let n = 0; n < 105; n++) {
      h.clock.t += 1;
      await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A, ...tx(n) })]);
    }
    expect(h.db.prepare("SELECT COUNT(*) AS n, MIN(at) AS first FROM inbox WHERE account = ?").get(A)).toEqual({ n: 100, first: T0 + 6 });
    const page = await h.bell(A, "?limit=50");
    expect(page.json.items).toHaveLength(50);
    expect(page.json.items[0].at).toBe(T0 + 105);
  });

  it("takes up to a day of history, but only pushes what is recent", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, ASKER);
    const old = (hours: number, n: number) => ev("final", { yes: true }, { closedAt: new Date(T0 - hours * 3600_000).toISOString(), ...tx(n) });
    await h.notifier.onEvents([old(25, 1)]);
    expect(kinds(await h.bell(ASKER))).toEqual([]); // more than a day old: not even the bell
    await h.notifier.onEvents([old(2, 2)]);
    await h.notifier.flush();
    expect(kinds(await h.bell(ASKER))).toEqual(["final"]);
    expect(h.sent).toHaveLength(0); // two hours old: history, so no push
    await h.notifier.onEvents([old(0.08, 3)]);
    await h.notifier.flush();
    expect(h.sent).toHaveLength(1); // five minutes old: news
    expect((await h.bell(ASKER)).json.items[0].at).toBe(T0 - 0.08 * 3600_000);
  });

  it("shows a reminder in the bell when it comes due, stamped with when it was due", async () => {
    const h = harness();
    h.addCheck();
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    expect(kinds(await h.bell(A))).toEqual(["picked"]);
    h.clock.t += 230_000;
    await h.notifier.tick();
    const r = await h.bell(A);
    expect(kinds(r)).toEqual(["seal_deadline", "picked"]);
    expect(r.json.items[0]).toMatchObject({ group: "reminders", title: "Seal your answer soon", at: T0 + 225_000 });
    await h.notifier.tick();
    expect(kinds(await h.bell(A))).toEqual(["seal_deadline", "picked"]); // once
  });

  it("is also what a push says, so the two never disagree", async () => {
    const h = harness();
    const b = h.browser();
    h.addCheck();
    await h.subscribe(b, A);
    await h.notifier.onEvents([h.at("assigned", { checker: A, sealed_round: true }, { subject: A })]);
    await h.notifier.flush();
    const pushed = h.received(b)[0];
    const kept = (await h.bell(A)).json.items[0];
    expect(kept).toMatchObject({ kind: pushed.kind, title: pushed.title, body: pushed.body, url: pushed.url, tag: pushed.tag });
  });

  it("has a limit of its own, apart from the subscription routes", async () => {
    const h = harness({ inboxRateLimit: 3, rateLimit: 1 });
    for (let i = 0; i < 3; i++) expect((await h.bell(A)).status).toBe(200);
    expect((await h.bell(A)).status).toBe(429);
    expect((await h.post("/v1/push/state", { endpoint: "https://fcm.googleapis.com/x" })).status).toBe(200); // its own bucket
    h.clock.t += 61_000;
    expect((await h.bell(A)).status).toBe(200);
  });

  it("forgets history after thirty days", async () => {
    const h = harness();
    h.addCheck();
    await h.notifier.onEvents([h.at("final", { yes: true }, tx(1))]);
    expect(kinds(await h.bell(ASKER))).toEqual(["final"]);
    h.clock.t += 31 * 86_400_000;
    await h.notifier.tick();
    expect(kinds(await h.bell(ASKER))).toEqual([]);
  });
});
