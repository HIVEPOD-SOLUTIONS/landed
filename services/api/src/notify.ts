// Push notifications: who is subscribed, what each chain event means to whom, reminders before a deadline, and delivery.
//
// A person turns notifications on in one browser; that browser's subscription is kept here, tied to their Landed account.
// The API already indexes the contract's events. Each new event is turned into a short message for the accounts it concerns
// (the requester of a check, the checkers on it) and pushed with webpush.ts. Everything said here is already public on chain.
// Nothing here can move money, and a push that fails changes nothing: the check page is always the source of truth.

import { createECDH } from "node:crypto";
import type { Context, Hono } from "hono";
import { StrKey } from "@stellar/stellar-sdk";
import { formatUnits, type DatabaseSync } from "@landed/shared";
import type { IndexedEvent } from "./logic.js";
import { endpointAllowed, sendPush, topicOf, type Outcome, type PushTarget, type VapidKeys } from "./webpush.js";
import { readBodyCapped } from "./x402.js";

// ---------------------------------------------------------------- what a person can switch on or off

/** `asked`: the answer to a check I asked. `work`: checks I was picked for, and what I was paid or charged. `reminders`: before a deadline runs out. */
export interface Prefs {
  asked: boolean;
  work: boolean;
  reminders: boolean;
}
export type Group = keyof Prefs;
export const DEFAULT_PREFS: Prefs = { asked: true, work: true, reminders: true };

/** `v` on top of `base`; null when it is not an object of booleans named like the preferences. */
export function cleanPrefs(v: unknown, base: Prefs = DEFAULT_PREFS): Prefs | null {
  if (v === undefined) return { ...base };
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Prefs = { ...base };
  for (const [k, x] of Object.entries(v)) {
    if (!(k in DEFAULT_PREFS) || typeof x !== "boolean") return null;
    out[k as Group] = x;
  }
  return out;
}

// ---------------------------------------------------------------- the messages

export interface Message {
  kind: string;
  group: Group;
  title: string;
  body: string;
  /** Where a click goes, relative to the site. */
  url: string;
  /** A newer message with the same tag replaces the older one on the screen and in the push service's queue. */
  tag: string;
  urgency: "low" | "normal" | "high";
  /** How long the push service may hold it for a phone that is off, in seconds. */
  ttlS: number;
}

export interface Windows {
  sealWindow: number;
  revealWindow: number;
  decideWindow: number;
  holdPeriod: number;
}

interface CheckInfo {
  /** Who asked: the beneficiary when one was named (an agent), else the requester. */
  asker: string | null;
  zone: number;
  place: string;
  question: string;
  appealOf: string | null;
}

/** What the rules need to know that is not in the event. The API answers from its own tables and the chain; the tests answer from a script. */
export interface Ctx {
  code: string;
  zoneName: (zone: number) => string;
  windows: () => Promise<Windows>;
  check: (id: string) => CheckInfo | null;
  /** Checkers who sealed an answer on this check and have not opened it or been charged. */
  sealedNotOpened: (id: string) => string[];
  /** Checkers who took part in this check in the sealed round (picked or seated), for keeping them off its appeal panel. */
  answerers: (id: string) => string[];
  /** Accounts that could take a seat in this zone: on duty there. */
  onDuty: (zone: number) => Promise<string[]>;
}

const DAY = 86_400;
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const money = (v: unknown, code: string): string => {
  try {
    return `${formatUnits(BigInt(String(v ?? "0")))} ${code}`;
  } catch {
    return `0.00 ${code}`;
  }
};
const yesNo = (v: unknown): string => (v ? "Yes" : "No");
export const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const checkUrl = (id: string): string => `/#/check/${id}`;
/** How long before a deadline a reminder goes out: a quarter of the window, never under 10 s or over 2 min. */
export const leadOf = (windowS: number): number => Math.min(120, Math.max(10, Math.floor(windowS / 4)));

const subjectOf = (e: IndexedEvent): string => String(e.data.checker ?? e.subject ?? "");

export interface Planned {
  account: string;
  message: Message;
}
export interface Reminder {
  key: string;
  account: string;
  kind: string;
  checkId: string;
  /** Unix milliseconds. */
  dueAt: number;
}

/** The messages one new event leads to, and for whom. */
export async function messagesFor(e: IndexedEvent, ctx: Ctx): Promise<Planned[]> {
  const id = e.checkId;
  if (!id) return [];
  const info = ctx.check(id);
  const where = info ? `${ctx.zoneName(info.zone)}: ${clip(info.place, 70)}` : "";
  /** The place and zone as the start of a sentence, or nothing when this API has no record of the question. */
  const lead = where ? `${where}. ` : "";
  const out: Planned[] = [];
  const to = (account: string, message: Omit<Message, "url" | "tag"> & Partial<Pick<Message, "url" | "tag">>) => {
    if (account) out.push({ account, message: { url: checkUrl(id), tag: `${message.kind}:${id}`, ...message } });
  };
  const checker = subjectOf(e);
  // The appeal panel is a check of its own; the person who asked hears about it once, when the panel has decided.
  const isPanel = info?.appealOf != null || Boolean(e.data.appeal_of);

  switch (e.name) {
    case "final":
      if (info?.asker && !isPanel) {
        to(info.asker, { kind: "final", group: "asked", title: `Answer: ${yesNo(e.data.yes)}`, body: `${clip(info.question, 110)} Saved on Stellar.`, urgency: "normal", ttlS: DAY });
      }
      break;
    case "refunded":
      if (info?.asker && !isPanel) {
        to(info.asker, { kind: "refunded", group: "asked", title: "No answer was reached", body: `You were repaid ${money(e.data.amount, ctx.code)}.`, urgency: "normal", ttlS: DAY });
      }
      break;
    case "appeal_settled": {
      if (!info?.asker) break;
      const state = Number(e.data.state);
      const title = state === 2 ? "A panel overturned the answer" : state === 1 ? "The panel agreed with the answer" : "The panel could not decide";
      const body = state === 2 ? `It is now ${yesNo(Number(e.data.answer) === 1)}. Your bond was returned.` : "The first answer stands. Your bond was returned.";
      to(info.asker, { kind: "appeal_settled", group: "asked", title, body, urgency: "normal", ttlS: DAY });
      break;
    }
    case "assigned": {
      const w = await ctx.windows();
      if (e.data.sealed_round) {
        to(checker, { kind: "picked", group: "work", title: "You were picked for a check", body: `${lead}Go there, take a live photo and seal your answer.`, urgency: "high", ttlS: Math.min(DAY, Math.max(60, w.sealWindow)) });
      } else {
        to(checker, { kind: "picked_open", group: "work", title: "One more answer is needed", body: `${lead}You were picked to answer in the open.`, urgency: "high", ttlS: Math.min(DAY, Math.max(60, w.decideWindow)) });
      }
      break;
    }
    case "created":
    case "claims_open": {
      // A private draw picks nobody: every checker on duty in the zone may hold a winning ticket, so they all hear that a seat is open.
      const isOpening = e.name === "created" ? Boolean(e.data.private_draw) : Number(e.data.epoch) > 0;
      if (!isOpening || !info) break;
      const w = await ctx.windows();
      const skip = new Set([info.asker ?? "", ...(info.appealOf ? ctx.answerers(info.appealOf) : [])]);
      for (const a of await ctx.onDuty(info.zone)) {
        if (skip.has(a)) continue;
        to(a, {
          kind: "seat_open",
          group: "work",
          title: `A private check is open in ${ctx.zoneName(info.zone)}`,
          body: `${clip(info.place, 80)}. If you hold a winning ticket, take a seat after you have been there.`,
          urgency: "normal",
          ttlS: Math.min(DAY, Math.max(60, w.sealWindow)),
          tag: `seat_open:${id}`,
        });
      }
      break;
    }
    case "reveal_open":
      for (const a of ctx.sealedNotOpened(id)) {
        to(a, { kind: "reveal_open", group: "work", title: "Open your answer now", body: `${lead}Both answers are sealed. Open yours to get paid.`, urgency: "high", ttlS: Math.min(DAY, Math.max(60, (await ctx.windows()).revealWindow)) });
      }
      break;
    case "no_show":
      to(checker, {
        kind: "no_show",
        group: "work",
        title: "You were charged and taken off duty",
        body: `${money(e.data.penalty, ctx.code)}${e.data.hid_answer ? " for an answer you sealed and never opened" : " for a check you did not answer"}. Go back on duty in the app when you can answer again.`,
        urgency: "normal",
        ttlS: DAY,
      });
      break;
    case "slashed": {
      const reason = Number(e.data.reason);
      const title = reason === 1 ? "A hidden test caught your answer" : reason === 2 ? "A panel overturned your answer" : "Your answer lost";
      to(checker, { kind: "slashed", group: "work", title, body: `You were charged ${money(e.data.amount, ctx.code)}.`, urgency: "normal", ttlS: DAY });
      break;
    }
    case "paid":
      to(checker, { kind: "paid", group: "work", title: `You were paid ${money(e.data.amount, ctx.code)}`, body: where || "For a check you answered.", urgency: "normal", ttlS: DAY });
      break;
    case "repaid":
      to(checker, { kind: "repaid", group: "work", title: `You were repaid ${money(e.data.amount, ctx.code)}`, body: "A panel agreed your answer was right.", urgency: "normal", ttlS: DAY });
      break;
  }
  return out;
}

/** The reminders an event sets up, and the keys of the ones it makes pointless. */
export async function remindersFor(e: IndexedEvent, ctx: Ctx): Promise<{ add: Reminder[]; cancel: string[] }> {
  const add: Reminder[] = [];
  const cancel: string[] = [];
  const id = e.checkId;
  if (!id) return { add, cancel };
  const at = Number.isFinite(Date.parse(e.closedAt)) ? Date.parse(e.closedAt) : Date.now();
  const checker = subjectOf(e);
  const info = ctx.check(id);
  const w = await ctx.windows();
  const due = (windowS: number): number => at + (windowS - leadOf(windowS)) * 1000;

  switch (e.name) {
    case "assigned":
      if (checker && e.data.sealed_round) add.push({ key: `seal:${id}:${checker}`, account: checker, kind: "seal_deadline", checkId: id, dueAt: due(w.sealWindow) });
      if (checker && !e.data.sealed_round) add.push({ key: `decide:${id}:${checker}`, account: checker, kind: "decide_deadline", checkId: id, dueAt: due(w.decideWindow) });
      break;
    case "sealed":
      cancel.push(`seal:${id}:${checker}`);
      break;
    case "reveal_open":
      for (const a of ctx.sealedNotOpened(id)) add.push({ key: `reveal:${id}:${a}`, account: a, kind: "reveal_deadline", checkId: id, dueAt: due(w.revealWindow) });
      break;
    case "revealed":
      cancel.push(`reveal:${id}:${checker}`, `decide:${id}:${checker}`);
      break;
    case "no_show":
      cancel.push(`seal:${id}:${checker}`, `reveal:${id}:${checker}`, `decide:${id}:${checker}`);
      break;
    case "final":
      // Only a check with a hold period can be appealed, and not a panel's own check.
      if (info?.asker && info.appealOf == null && !e.data.appeal_of && w.holdPeriod >= 30) add.push({ key: `appeal:${id}`, account: info.asker, kind: "appeal_closing", checkId: id, dueAt: due(w.holdPeriod) });
      break;
    case "appeal_opened":
    case "stakes_released":
      cancel.push(`appeal:${id}`);
      break;
  }
  return { add, cancel };
}

/** The message for a reminder that has come due. */
export function reminderMessage(r: Reminder, info: CheckInfo | null, ctx: Ctx, w: Windows): Message {
  const where = info ? `${ctx.zoneName(info.zone)}: ${clip(info.place, 70)}` : "";
  const base = { group: "reminders" as const, url: checkUrl(r.checkId), tag: `${r.kind}:${r.checkId}`, urgency: "high" as const };
  switch (r.kind) {
    case "seal_deadline":
      return { ...base, kind: r.kind, title: "Seal your answer soon", body: `${where ? `${where}. ` : ""}About ${mmss(leadOf(w.sealWindow))} left before you are charged.`, ttlS: leadOf(w.sealWindow) };
    case "decide_deadline":
      return { ...base, kind: r.kind, title: "Answer soon", body: `${where ? `${where}. ` : ""}About ${mmss(leadOf(w.decideWindow))} left before you are charged.`, ttlS: leadOf(w.decideWindow) };
    case "reveal_deadline":
      return { ...base, kind: r.kind, title: "Open your answer soon", body: `About ${mmss(leadOf(w.revealWindow))} left before it counts as hidden.`, ttlS: leadOf(w.revealWindow) };
    default:
      return { ...base, kind: "appeal_closing", title: "The appeal window is closing", body: `You can appeal this answer for about ${mmss(leadOf(w.holdPeriod))} more.`, ttlS: leadOf(w.holdPeriod) };
  }
}

// ---------------------------------------------------------------- the notifier

export interface NotifierDeps {
  db: DatabaseSync;
  vapid: VapidKeys;
  ctx: Omit<Ctx, "check" | "sealedNotOpened" | "answerers">;
  /** For the operator to add a push service this code does not know (PUSH_EXTRA_HOSTS). */
  extraHosts?: string[];
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Runs `fn` after `ms`. The default is a timer that does not keep the process alive; the tests step it by hand. */
  schedule?: (fn: () => void, ms: number) => void;
  /** Requests per minute one address may make to the subscription routes. */
  rateLimit?: number;
  /** Requests per minute one address may make to read notifications (the bell polls, and people share an address). */
  inboxRateLimit?: number;
  /** Accounts that never read a bell or a push: the simulated checkers and this server's own accounts. They get nothing recorded or sent. */
  ignore?: (account: string) => boolean;
  log?: (line: string) => void;
}

const MAX_PER_ACCOUNT = 5;
const MAX_TOTAL = 20_000;
const MAX_FAILURES = 8;
const RETRY_DELAYS_S = [5, 30, 300];
const CONCURRENCY = 6;
/** An event older than this is history (the indexer catching up after a restart), not news: it is not pushed. */
const FRESH_MS = 15 * 60_000;
/** The bell is a log, so it still takes what happened while the server was away, up to a day back. */
const INBOX_FRESH_MS = 24 * 3600_000;
/** What the bell keeps for one account, and for how long. */
const INBOX_KEEP = 100;
const INBOX_DAYS_MS = 30 * 86_400_000;
/** A reminder more than this late is dropped: the moment it was for has gone. */
const STALE_REMINDER_MS = 5 * 60_000;

interface SubRow {
  endpoint: string;
  account: string;
  p256dh: string;
  auth: string;
  prefs: string;
  created_at: number;
  last_ok: number | null;
  fail_count: number;
  last_test: number | null;
}

const isAccount = (v: unknown): v is string => typeof v === "string" && (StrKey.isValidEd25519PublicKey(v) || StrKey.isValidContract(v));

/** Is this a point on the curve? A browser's key that is not one cannot be encrypted to. */
function validPoint(pub: Buffer): boolean {
  if (pub.length !== 65 || pub[0] !== 4) return false;
  try {
    const e = createECDH("prime256v1");
    e.generateKeys();
    e.computeSecret(pub);
    return true;
  } catch {
    return false;
  }
}

export function createNotifier(deps: NotifierDeps) {
  const { db, vapid } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => undefined);
  const schedule = deps.schedule ?? ((fn: () => void, ms: number) => void setTimeout(fn, ms).unref());

  db.exec(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY, account TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, prefs TEXT NOT NULL,
      created_at INTEGER NOT NULL, last_ok INTEGER, fail_count INTEGER NOT NULL DEFAULT 0, last_test INTEGER);
    CREATE INDEX IF NOT EXISTS push_subscriptions_account ON push_subscriptions (account);
    CREATE TABLE IF NOT EXISTS push_reminders (
      key TEXT PRIMARY KEY, account TEXT NOT NULL, kind TEXT NOT NULL, check_id TEXT NOT NULL, due_at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS push_reminders_due ON push_reminders (done, due_at);
    -- What the bell shows: everything an account was told, whether or not it turned push on.
    CREATE TABLE IF NOT EXISTS inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, dedupe TEXT NOT NULL,
      kind TEXT NOT NULL, grp TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT NOT NULL, tag TEXT NOT NULL,
      at INTEGER NOT NULL, UNIQUE (account, dedupe));
    CREATE INDEX IF NOT EXISTS inbox_account ON inbox (account, id);
  `);

  const total = (): number => (db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions").get() as { n: number }).n;
  const subsOf = (account: string): SubRow[] => db.prepare("SELECT * FROM push_subscriptions WHERE account = ?").all(account) as unknown as SubRow[];
  const subByEndpoint = (endpoint: string): SubRow | undefined => db.prepare("SELECT * FROM push_subscriptions WHERE endpoint = ?").get(endpoint) as unknown as SubRow | undefined;
  const wants = (s: SubRow, g: Group): boolean => {
    try {
      return (JSON.parse(s.prefs) as Partial<Prefs>)[g] !== false;
    } catch {
      return true;
    }
  };

  // ---- what the rules read from the API's own tables

  const ctx: Ctx = {
    ...deps.ctx,
    check(id) {
      const r = db.prepare("SELECT requester, beneficiary, zone, question_json, appeal_of FROM checks WHERE check_id = ?").get(id) as { requester: string; beneficiary: string | null; zone: number; question_json: string; appeal_of: string | null } | undefined;
      if (!r) return null;
      let q: { place?: string; question?: string } = {};
      try {
        q = JSON.parse(r.question_json);
      } catch {
        /* a row without readable text still has a zone and an asker */
      }
      return { asker: r.beneficiary ?? r.requester, zone: r.zone, place: String(q.place ?? ""), question: String(q.question ?? ""), appealOf: r.appeal_of };
    },
    sealedNotOpened(id) {
      const rows = db
        .prepare(
          `SELECT DISTINCT COALESCE(json_extract(data, '$.checker'), subject) AS c FROM events WHERE check_id = ? AND name = 'sealed'
           AND COALESCE(json_extract(data, '$.checker'), subject) NOT IN (SELECT COALESCE(json_extract(data, '$.checker'), subject) FROM events WHERE check_id = ? AND name IN ('revealed', 'no_show') AND COALESCE(json_extract(data, '$.checker'), subject) IS NOT NULL)`,
        )
        .all(id, id) as { c: string }[];
      return rows.map((r) => r.c).filter(Boolean);
    },
    answerers(id) {
      const rows = db.prepare("SELECT DISTINCT COALESCE(json_extract(data, '$.checker'), subject) AS c FROM events WHERE check_id = ? AND name IN ('assigned', 'claimed')").all(id) as { c: string }[];
      return rows.map((r) => r.c).filter(Boolean);
    },
  };

  // ---- delivery

  const inflight = new Set<Promise<void>>();
  const waiting: (() => Promise<void>)[] = [];
  let active = 0;
  function pump(): void {
    while (active < CONCURRENCY && waiting.length > 0) {
      const job = waiting.shift()!;
      active++;
      const p: Promise<void> = job()
        .catch((e) => log(`[push] ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => {
          active--;
          inflight.delete(p);
          pump();
        });
      inflight.add(p);
    }
  }
  /** Resolves when everything queued so far has been tried (and any retry scheduled by hand has run). */
  async function flush(): Promise<void> {
    while (waiting.length > 0 || inflight.size > 0) await Promise.allSettled([...inflight, new Promise((r) => setImmediate(r))]);
  }

  /** What a push outcome means for the stored subscription. */
  function settle(endpoint: string, out: Outcome): void {
    if (out.kind === "sent") db.prepare("UPDATE push_subscriptions SET last_ok = ?, fail_count = 0 WHERE endpoint = ?").run(now(), endpoint);
    else if (out.kind === "gone") db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
    else {
      db.prepare("UPDATE push_subscriptions SET fail_count = fail_count + 1 WHERE endpoint = ?").run(endpoint);
      const s = subByEndpoint(endpoint);
      if (s && s.fail_count >= MAX_FAILURES) db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
    }
  }

  const payloadOf = (m: Message): Buffer => Buffer.from(JSON.stringify({ v: 1, kind: m.kind, title: m.title, body: m.body, url: m.url, tag: m.tag, at: now() }));
  const target = (s: SubRow): PushTarget => ({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth });
  const attempt = (s: SubRow, m: Message): Promise<Outcome> =>
    sendPush(target(s), payloadOf(m), { vapid, ttlS: m.ttlS, urgency: m.urgency, topic: topicOf(m.tag), fetchImpl: deps.fetchImpl });

  /** Send now and again later if the push service is busy. Resolves with the last outcome. */
  function send(s: SubRow, m: Message, tries = 0): Promise<Outcome> {
    return attempt(s, m).then((out) => {
      if (out.kind === "retry" && tries < RETRY_DELAYS_S.length) {
        const delay = out.retryAfterS ?? RETRY_DELAYS_S[tries]!;
        schedule(() => {
          waiting.push(async () => void (await send(s, m, tries + 1)));
          pump();
        }, delay * 1000);
        return out;
      }
      settle(s.endpoint, out);
      return out;
    });
  }

  /** Queue one message for every browser of this account that wants this group. Returns how many it was queued for. */
  function deliver(account: string, m: Message, always = false): number {
    const subs = subsOf(account).filter((s) => always || wants(s, m.group));
    for (const s of subs) {
      waiting.push(async () => void (await send(s, m)));
    }
    pump();
    return subs.length;
  }

  // ---- the bell: what an account was told, kept so it can be read later

  const ignored = (account: string): boolean => deps.ignore?.(account) === true;

  /** Keep one message in the account's inbox. `dedupe` makes a replayed event or reminder land once. */
  function record(account: string, m: Message, dedupe: string, at: number): void {
    db.prepare("INSERT OR IGNORE INTO inbox (account, dedupe, kind, grp, title, body, url, tag, at) VALUES (?,?,?,?,?,?,?,?,?)").run(account, dedupe, m.kind, m.group, m.title, m.body, m.url, m.tag, at);
    // Only the newest INBOX_KEEP stay: delete everything at or below the id of the one just past them.
    db.prepare("DELETE FROM inbox WHERE account = ? AND id <= COALESCE((SELECT id FROM inbox WHERE account = ? ORDER BY id DESC LIMIT 1 OFFSET ?), 0)").run(account, account, INBOX_KEEP);
  }

  /** Tell one account: into its bell always, and out as a push when it is news (not history) and the account has browsers subscribed. */
  function announce(account: string, m: Message, o: { dedupe: string; at: number; push: boolean; always?: boolean }): void {
    if (ignored(account)) return;
    record(account, m, o.dedupe, o.at);
    if (o.push) deliver(account, m, o.always === true);
  }

  // ---- events and reminders

  async function onEvents(events: IndexedEvent[]): Promise<void> {
    for (const e of events) {
      const at = Date.parse(e.closedAt);
      const age = Number.isFinite(at) ? now() - at : 0;
      if (age > INBOX_FRESH_MS) continue;
      const push = age <= FRESH_MS;
      try {
        for (const p of await messagesFor(e, ctx)) announce(p.account, p.message, { dedupe: `${e.txHash}|${e.name}|${p.message.kind}`, at: Number.isFinite(at) ? at : now(), push });
        // A reminder is only worth setting for a moment that has not passed.
        if (!push) continue;
        const r = await remindersFor(e, ctx);
        for (const k of r.cancel) db.prepare("UPDATE push_reminders SET done = 1 WHERE key = ?").run(k);
        for (const x of r.add) {
          if (ignored(x.account)) continue;
          db.prepare("INSERT INTO push_reminders (key, account, kind, check_id, due_at) VALUES (?,?,?,?,?) ON CONFLICT(key) DO NOTHING").run(x.key, x.account, x.kind, x.checkId, x.dueAt);
        }
      } catch (err) {
        log(`[push] could not handle ${e.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  let lastPrune = 0;
  /** Sends the reminders that have come due. Called often (the indexer's heartbeat); cheap when there is nothing to do. */
  async function tick(): Promise<void> {
    const t = now();
    if (t - lastPrune > 3600_000) {
      lastPrune = t;
      db.prepare("DELETE FROM inbox WHERE at < ?").run(t - INBOX_DAYS_MS);
    }
    const due = db.prepare("SELECT key, account, kind, check_id, due_at FROM push_reminders WHERE done = 0 AND due_at <= ? ORDER BY due_at LIMIT 50").all(t) as { key: string; account: string; kind: string; check_id: string; due_at: number }[];
    if (due.length === 0) return;
    const w = await ctx.windows();
    for (const d of due) {
      db.prepare("UPDATE push_reminders SET done = 1 WHERE key = ?").run(d.key);
      if (t - d.due_at > STALE_REMINDER_MS) continue;
      const r: Reminder = { key: d.key, account: d.account, kind: d.kind, checkId: d.check_id, dueAt: d.due_at };
      announce(r.account, reminderMessage(r, ctx.check(r.checkId), ctx, w), { dedupe: `reminder|${d.key}`, at: d.due_at, push: true });
    }
    // Finished ones are only kept long enough to stop a replayed event from making them again.
    db.prepare("DELETE FROM push_reminders WHERE done = 1 AND due_at < ?").run(t - 24 * 3600_000);
  }

  // ---- the routes

  const hits = new Map<string, number[]>();
  const limit = deps.rateLimit ?? 30;
  function allowed(key: string, max = limit): boolean {
    const t = now();
    const recent = (hits.get(key) ?? []).filter((x) => t - x < 60_000);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(t);
    hits.set(key, recent);
    if (hits.size > 5000) for (const k of [...hits.keys()].slice(0, 1000)) hits.delete(k);
    return true;
  }
  const who = (c: Context): string => c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress || "unknown";

  type Body = { ok: true; value: Record<string, unknown> } | { ok: false; status: 400 | 413 | 429; message: string };
  async function body(c: Context): Promise<Body> {
    if (!allowed(who(c))) return { ok: false, status: 429, message: "Too many requests. Try again in a minute." };
    const r = await readBodyCapped(c.req.raw, 4096);
    if (!r.ok) return { ok: false, status: r.reason === "too_large" ? 413 : 400, message: r.reason === "too_large" ? "That request is too large." : "The request could not be read." };
    try {
      const v = JSON.parse(r.text || "{}");
      if (v && typeof v === "object" && !Array.isArray(v)) return { ok: true, value: v as Record<string, unknown> };
    } catch {
      /* falls through */
    }
    return { ok: false, status: 400, message: "The request must be a JSON object." };
  }

  /** A browser's subscription as `PushSubscription.toJSON()` gives it; a string says what is wrong. */
  function cleanSubscription(v: unknown): PushTarget | string {
    if (!v || typeof v !== "object") return "subscription is missing";
    const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    if (typeof s.endpoint !== "string" || !endpointAllowed(s.endpoint, deps.extraHosts)) return "This browser's push service is not one this server sends to.";
    const p256dh = s.keys?.p256dh;
    const auth = s.keys?.auth;
    if (typeof p256dh !== "string" || typeof auth !== "string" || !/^[\w-]+$/.test(p256dh) || !/^[\w-]+$/.test(auth)) return "subscription keys are missing";
    if (Buffer.from(auth, "base64url").length !== 16) return "the subscription's auth secret is not 16 bytes";
    if (!validPoint(Buffer.from(p256dh, "base64url"))) return "the subscription's public key is not a valid P-256 key";
    return { endpoint: s.endpoint, p256dh, auth };
  }

  function store(account: string, t: PushTarget, prefs: Prefs): "ok" | "full" {
    const existing = subByEndpoint(t.endpoint);
    if (!existing && total() >= MAX_TOTAL) return "full";
    db.prepare(
      `INSERT INTO push_subscriptions (endpoint, account, p256dh, auth, prefs, created_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(endpoint) DO UPDATE SET account = excluded.account, p256dh = excluded.p256dh, auth = excluded.auth, prefs = excluded.prefs, created_at = excluded.created_at, fail_count = 0`,
    ).run(t.endpoint, account, t.p256dh, t.auth, JSON.stringify(prefs), now());
    // A person with a new phone and an old laptop keeps both; the sixth device replaces the oldest.
    db.prepare("DELETE FROM push_subscriptions WHERE account = ? AND endpoint NOT IN (SELECT endpoint FROM push_subscriptions WHERE account = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)").run(account, account, MAX_PER_ACCOUNT);
    return "ok";
  }

  function register(app: Hono): void {
    const fail = (c: Context, b: Extract<Body, { ok: false }>) => c.json({ error: b.status === 429 ? "rate_limited" : "bad_request", message: b.message }, b.status);

    // The bell: what this account was told, newest first. `after` returns only what is newer than an id the page already has.
    // Public and read-only, like the chain events it is made from: it says nothing the check's own page does not.
    app.get("/v1/notifications/:account", (c) => {
      if (!allowed(`inbox:${who(c)}`, deps.inboxRateLimit ?? 240)) return c.json({ error: "rate_limited", message: "Too many requests. Try again in a minute." }, 429);
      const account = c.req.param("account");
      if (!isAccount(account)) return c.json({ error: "bad_request", message: "account must be a Stellar account address." }, 400);
      const after = c.req.query("after") === undefined ? 0 : Number(c.req.query("after"));
      if (!Number.isInteger(after) || after < 0) return c.json({ error: "bad_request", message: "after must be a whole number." }, 400);
      const asked = c.req.query("limit") === undefined ? 30 : Number(c.req.query("limit"));
      if (!Number.isInteger(asked) || asked < 1) return c.json({ error: "bad_request", message: "limit must be a whole number, 1 or more." }, 400);
      const rows = db.prepare("SELECT id, kind, grp, title, body, url, tag, at FROM inbox WHERE account = ? AND id > ? ORDER BY id DESC LIMIT ?").all(account, after, Math.min(asked, 50)) as unknown as { id: number; kind: string; grp: string; title: string; body: string; url: string; tag: string; at: number }[];
      const latest = (db.prepare("SELECT MAX(id) AS m FROM inbox WHERE account = ?").get(account) as { m: number | null }).m ?? 0;
      c.header("cache-control", "no-store");
      return c.json({ items: rows.map((r) => ({ id: r.id, kind: r.kind, group: r.grp, title: r.title, body: r.body, url: r.url, tag: r.tag, at: r.at })), latest });
    });

    app.post("/v1/push/subscribe", async (c) => {
      const b = await body(c);
      if (!b.ok) return fail(c, b);
      const { account, subscription, prefs } = b.value;
      if (!isAccount(account)) return c.json({ error: "bad_request", message: "account must be a Stellar account address." }, 400);
      const sub = cleanSubscription(subscription);
      if (typeof sub === "string") return c.json({ error: "bad_request", message: sub }, 400);
      const p = cleanPrefs(prefs);
      if (!p) return c.json({ error: "bad_request", message: "prefs must be { asked, work, reminders } as true or false." }, 400);
      if (store(account, sub, p) === "full") return c.json({ error: "unavailable", message: "This server cannot take more notification subscriptions." }, 503);
      return c.json({ ok: true, prefs: p });
    });

    app.post("/v1/push/state", async (c) => {
      const b = await body(c);
      if (!b.ok) return fail(c, b);
      const s = typeof b.value.endpoint === "string" ? subByEndpoint(b.value.endpoint) : undefined;
      return c.json(s ? { subscribed: true, account: s.account, prefs: cleanPrefs(JSON.parse(s.prefs)) ?? DEFAULT_PREFS } : { subscribed: false });
    });

    app.post("/v1/push/prefs", async (c) => {
      const b = await body(c);
      if (!b.ok) return fail(c, b);
      const s = typeof b.value.endpoint === "string" ? subByEndpoint(b.value.endpoint) : undefined;
      if (!s) return c.json({ error: "not_found", message: "This browser is not subscribed. Turn notifications on again." }, 404);
      let current: Prefs = DEFAULT_PREFS;
      try {
        current = cleanPrefs(JSON.parse(s.prefs)) ?? DEFAULT_PREFS;
      } catch {
        /* keep the defaults */
      }
      const p = cleanPrefs(b.value.prefs, current);
      if (!p || b.value.prefs === undefined) return c.json({ error: "bad_request", message: "prefs must be { asked, work, reminders } as true or false." }, 400);
      db.prepare("UPDATE push_subscriptions SET prefs = ? WHERE endpoint = ?").run(JSON.stringify(p), s.endpoint);
      return c.json({ ok: true, prefs: p });
    });

    app.post("/v1/push/unsubscribe", async (c) => {
      const b = await body(c);
      if (!b.ok) return fail(c, b);
      const removed = typeof b.value.endpoint === "string" ? Number(db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(b.value.endpoint).changes) : 0;
      return c.json({ ok: true, removed });
    });

    // A browser changed its subscription by itself (the service worker is told). The new one inherits the old one's account and settings.
    app.post("/v1/push/renew", async (c) => {
      const b = await body(c);
      if (!b.ok) return fail(c, b);
      const old = typeof b.value.old_endpoint === "string" ? subByEndpoint(b.value.old_endpoint) : undefined;
      if (!old) return c.json({ error: "not_found", message: "The old subscription is not known here." }, 404);
      const sub = cleanSubscription(b.value.subscription);
      if (typeof sub === "string") return c.json({ error: "bad_request", message: sub }, 400);
      let prefs: Prefs = DEFAULT_PREFS;
      try {
        prefs = cleanPrefs(JSON.parse(old.prefs)) ?? DEFAULT_PREFS;
      } catch {
        /* defaults */
      }
      db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(old.endpoint);
      if (store(old.account, sub, prefs) === "full") return c.json({ error: "unavailable", message: "This server cannot take more notification subscriptions." }, 503);
      return c.json({ ok: true, prefs });
    });

    // Sends one real push through the real push service and says how it went, so the person can see that it works.
    app.post("/v1/push/test", async (c) => {
      const b = await body(c);
      if (!b.ok) return fail(c, b);
      const s = typeof b.value.endpoint === "string" ? subByEndpoint(b.value.endpoint) : undefined;
      if (!s) return c.json({ error: "not_found", message: "This browser is not subscribed. Turn notifications on again." }, 404);
      if (s.last_test !== null && now() - s.last_test < 10_000) return c.json({ error: "rate_limited", message: "Wait a few seconds between tests." }, 429);
      db.prepare("UPDATE push_subscriptions SET last_test = ? WHERE endpoint = ?").run(now(), s.endpoint);
      const m: Message = { kind: "test", group: "work", title: "Landed notifications are on", body: "This is a test. You will hear about your checks here.", url: "/#/", tag: "test", urgency: "high", ttlS: 120 };
      const out = await attempt(s, m);
      settle(s.endpoint, out);
      if (out.kind === "sent") return c.json({ ok: true, status: out.status });
      if (out.kind === "gone") return c.json({ error: "gone", message: "The browser says this subscription has ended. Turn notifications off and on again." }, 410);
      return c.json({ error: "push_failed", message: `The browser's push service did not take it (${out.status || "no answer"}). Try again in a moment.` }, 502);
    });
  }

  /** For a message that is not about a check (a security alert on the account). `always` pushes it whichever switches the person has off. */
  return { register, onEvents, tick, flush, tell: announce, publicKey: vapid.publicKey, count: total };
}

export type Notifier = ReturnType<typeof createNotifier>;
