// The bell's data: what this account was told (GET /v1/notifications/<account>), and which of it this browser has read.
//
// What was told is kept by the server. What has been READ is kept here, in this browser, per account: it needs no login and nobody
// else can mark a person's notifications read. The cost is that a phone and a laptop each keep their own count.
//
// One store per account polls while something is showing it. It stops when nothing is, and when the tab is hidden.

import { useSyncExternalStore } from "react";
import { api } from "./api";

export interface InboxItem {
  id: number;
  kind: string;
  group: "asked" | "work" | "reminders";
  title: string;
  body: string;
  /** A path on this site, for example /#/check/<id>. */
  url: string;
  tag: string;
  /** When it happened (milliseconds). */
  at: number;
}

export interface ReadState {
  /** Everything up to and including this id counts as read ("mark all as read"). */
  upTo: number;
  /** Ones read one by one after that. */
  read: number[];
}
export const EMPTY_READ: ReadState = { upTo: 0, read: [] };

/** Newest first, and no more than this many are kept in the page. */
export const KEEP = 50;
const READ_KEEP = 200;
const STORAGE_KEY = "landed.bell.v1";

export const isUnread = (id: number, s: ReadState): boolean => id > s.upTo && !s.read.includes(id);
export const unreadCount = (items: InboxItem[], s: ReadState): number => items.filter((i) => isUnread(i.id, s)).length;

export function markRead(s: ReadState, id: number): ReadState {
  if (!isUnread(id, s)) return s;
  return { upTo: s.upTo, read: [...s.read, id].slice(-READ_KEEP) };
}

export function markAllRead(s: ReadState, items: InboxItem[]): ReadState {
  const newest = items.reduce((m, i) => Math.max(m, i.id), s.upTo);
  return { upTo: newest, read: [] };
}

/** `incoming` on top of `have`: one entry per id, newest first, at most `keep`. */
export function mergeItems(have: InboxItem[], incoming: InboxItem[], keep = KEEP): InboxItem[] {
  const byId = new Map<number, InboxItem>();
  for (const i of [...have, ...incoming]) byId.set(i.id, i);
  return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, keep);
}

/** "just now", "5 min ago", "3 h ago", "yesterday", then a date. */
export function relativeTime(at: number, now: number, o: { locale?: string; timeZone?: string } = {}): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(s / 3600);
  if (h < 24) return `${h} h ago`;
  if (s < 48 * 3600) return "yesterday";
  return new Intl.DateTimeFormat(o.locale, { day: "numeric", month: "short", timeZone: o.timeZone }).format(at);
}

type Store = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadRead(account: string, storage: Store | null = browserStorage()): ReadState {
  try {
    const raw = storage?.getItem(`${STORAGE_KEY}:${account}`);
    if (!raw) return EMPTY_READ;
    const v = JSON.parse(raw) as Partial<ReadState>;
    if (typeof v.upTo === "number" && Array.isArray(v.read) && v.read.every((n) => typeof n === "number")) return { upTo: v.upTo, read: v.read.slice(-READ_KEEP) };
  } catch {
    /* unreadable: start again with everything unread */
  }
  return EMPTY_READ;
}

function saveRead(account: string, s: ReadState, storage: Store | null): void {
  try {
    storage?.setItem(`${STORAGE_KEY}:${account}`, JSON.stringify(s));
  } catch {
    /* private window: the count lasts for this tab only */
  }
}

// ---------------------------------------------------------------- the store

export interface InboxSnapshot {
  items: InboxItem[];
  unread: number;
  /** True after the first answer, so the page can tell "nothing yet" from "not loaded yet". */
  loaded: boolean;
  error: string | null;
  read: ReadState;
}

export interface InboxStoreOptions {
  account: string;
  load: (after: number) => Promise<{ items: InboxItem[]; latest: number }>;
  storage?: Store | null;
  intervalMs?: number;
  /** Polling waits while this is false (the tab is in the background). */
  visible?: () => boolean;
  /** Calls the function when the tab comes back; returns a way to stop listening. */
  onVisible?: (fn: () => void) => () => void;
  timers?: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
}

export function createInboxStore(o: InboxStoreOptions) {
  const storage = o.storage === undefined ? browserStorage() : o.storage;
  const interval = o.intervalMs ?? 8000;
  const visible = o.visible ?? (() => typeof document === "undefined" || document.visibilityState === "visible");
  const onVisible =
    o.onVisible ??
    ((fn) => {
      if (typeof document === "undefined") return () => undefined;
      const h = () => document.visibilityState === "visible" && fn();
      document.addEventListener("visibilitychange", h);
      return () => document.removeEventListener("visibilitychange", h);
    });
  const timers = o.timers ?? { set: (fn: () => void, ms: number) => setTimeout(fn, ms), clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };

  let snap: InboxSnapshot = { items: [], unread: 0, loaded: false, error: null, read: loadRead(o.account, storage) };
  const listeners = new Set<() => void>();
  let timer: unknown = null;
  let stopWatching: (() => void) | null = null;
  let running = false;
  let busy = false;
  let failures = 0;

  function set(patch: Partial<Omit<InboxSnapshot, "unread">>): void {
    const next = { ...snap, ...patch };
    snap = { ...next, unread: unreadCount(next.items, next.read) };
    listeners.forEach((l) => l());
  }

  async function refresh(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const after = snap.items[0]?.id ?? 0;
      let r = await o.load(after);
      // The server's numbering went backwards (its database was reset): what is held here is for another history. Start again.
      if (r.latest < after) {
        r = await o.load(0);
        snap = { ...snap, items: [], read: EMPTY_READ };
        saveRead(o.account, EMPTY_READ, storage);
      }
      failures = 0;
      set({ items: mergeItems(snap.items, r.items), loaded: true, error: null });
    } catch (e) {
      failures++;
      set({ loaded: true, error: e instanceof Error ? e.message : "Notifications could not be loaded." });
    } finally {
      busy = false;
    }
  }

  function schedule(): void {
    if (!running) return;
    // After failures, wait longer: 8 s, 16 s, 32 s, then 64 s at most.
    const wait = interval * 2 ** Math.min(failures, 3);
    timer = timers.set(async () => {
      if (!running) return;
      if (visible()) await refresh();
      schedule();
    }, wait);
  }

  function start(): void {
    running = true;
    stopWatching = onVisible(() => void refresh());
    void refresh().then(schedule);
  }

  function stop(): void {
    running = false;
    if (timer !== null) timers.clear(timer);
    timer = null;
    stopWatching?.();
    stopWatching = null;
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      if (listeners.size === 1) start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stop();
      };
    },
    getSnapshot: (): InboxSnapshot => snap,
    refresh,
    markRead(id: number): void {
      const read = markRead(snap.read, id);
      if (read === snap.read) return;
      saveRead(o.account, read, storage);
      set({ read });
    },
    markAllRead(): void {
      const read = markAllRead(snap.read, snap.items);
      saveRead(o.account, read, storage);
      set({ read });
    },
  };
}
export type InboxStore = ReturnType<typeof createInboxStore>;

// ---------------------------------------------------------------- for React

const stores = new Map<string, InboxStore>();
function storeFor(account: string): InboxStore {
  let s = stores.get(account);
  if (!s) {
    s = createInboxStore({ account, load: (after) => api.notifications(account, after) });
    stores.set(account, s);
  }
  return s;
}

const NOTHING: InboxSnapshot = { items: [], unread: 0, loaded: false, error: null, read: EMPTY_READ };
const noSubscribe = () => () => undefined;

export interface InboxView extends InboxSnapshot {
  markRead: (id: number) => void;
  markAllRead: () => void;
  refresh: () => Promise<void>;
}

/** The bell's data for this account (none when signed out). Every part of the page that calls it shares one poller. */
export function useInbox(account: string | null): InboxView {
  const store = account ? storeFor(account) : null;
  const snap = useSyncExternalStore(store ? store.subscribe : noSubscribe, store ? store.getSnapshot : () => NOTHING);
  return { ...snap, markRead: store?.markRead ?? (() => undefined), markAllRead: store?.markAllRead ?? (() => undefined), refresh: store?.refresh ?? (async () => undefined) };
}
