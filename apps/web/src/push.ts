// Notifications in the browser: the permission, the subscription, and telling the server about both.
// The server side is services/api/src/notify.ts; the worker that shows them is public/sw.js.
//
// Turning them on has to start from a click (a browser refuses to ask for permission otherwise), so nothing here runs by itself
// except `forget`, which a sign-out calls so that the next person to use this browser does not hear about the last one's checks.

import { api, type Info } from "./api";

export interface PushPrefs {
  /** The answer to a check I asked. */
  asked: boolean;
  /** Checks I was picked for, and what I was paid or charged. */
  work: boolean;
  /** A reminder before a deadline runs out. */
  reminders: boolean;
}
export const DEFAULT_PUSH_PREFS: PushPrefs = { asked: true, work: true, reminders: true };

export type Unsupported = "insecure" | "server" | "ios-install" | "browser";
export type PushState = { kind: "unsupported"; reason: Unsupported } | { kind: "blocked" } | { kind: "off" } | { kind: "on"; prefs: PushPrefs };

/** What the browser and the page offer. Read by `currentEnv`; the tests give their own. */
export interface Env {
  secure: boolean;
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  ios: boolean;
  /** Opened from the Home Screen as an app, rather than in a browser tab. */
  standalone: boolean;
  /** The server says it can push. */
  serverKey: boolean;
}

/** Why this browser cannot get notifications, or null when it can. */
export function whyUnsupported(e: Env): Unsupported | null {
  if (!e.serverKey) return "server";
  if (!e.secure) return "insecure";
  // Safari on an iPhone or iPad delivers web push only to a site added to the Home Screen.
  if (e.ios && !e.standalone) return "ios-install";
  if (!e.serviceWorker || !e.pushManager || !e.notification) return "browser";
  return null;
}

export function currentEnv(info: Info | null): Env {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return {
    secure: window.isSecureContext === true,
    serviceWorker: "serviceWorker" in navigator,
    pushManager: "PushManager" in window,
    notification: "Notification" in window,
    ios,
    standalone: window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as unknown as { standalone?: boolean }).standalone === true,
    serverKey: Boolean(info?.features?.push?.public_key),
  };
}

/** The server's public key arrives as base64url text; `subscribe` wants bytes. */
export function urlBase64ToUint8Array(s: string): Uint8Array {
  const raw = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const sameBytes = (a: ArrayBuffer | null | undefined, b: Uint8Array): boolean => {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

/** A problem a person can read, as opposed to an exception. */
export class PushError extends Error {}

/** What a failed `subscribe` means. */
export function explainSubscribeError(e: unknown): string {
  const name = e instanceof DOMException || e instanceof Error ? e.name : "";
  if (name === "NotAllowedError") return "Notifications are blocked for this site. Allow them in your browser's site settings, then try again.";
  if (name === "AbortError" || name === "InvalidStateError" || /push service/i.test(e instanceof Error ? e.message : "")) {
    return "This browser could not reach its push service, so it cannot receive notifications. Try Chrome, Edge, Firefox or Safari, and check that you are online.";
  }
  return e instanceof Error && e.message ? e.message : "Could not turn notifications on.";
}

const registration = (): Promise<ServiceWorkerRegistration | undefined> => navigator.serviceWorker.getRegistration("/");

/** Where this browser stands for this account. Safe to call at any time: it asks for nothing. */
export async function readState(info: Info | null, account: string): Promise<PushState> {
  const why = whyUnsupported(currentEnv(info));
  if (why) return { kind: "unsupported", reason: why };
  if (Notification.permission === "denied") return { kind: "blocked" };
  try {
    const sub = await (await registration())?.pushManager.getSubscription();
    if (!sub) return { kind: "off" };
    const s = await api.pushState(sub.endpoint);
    // A subscription that belongs to another account on this browser is not this person's to use.
    return s.subscribed && s.account === account ? { kind: "on", prefs: s.prefs } : { kind: "off" };
  } catch {
    return { kind: "off" };
  }
}

/** Ask permission, subscribe, and tell the server. Call it from a click. */
export async function enable(info: Info, account: string, prefs: PushPrefs = DEFAULT_PUSH_PREFS): Promise<PushState> {
  const key = info.features?.push?.public_key;
  if (!key) throw new PushError("This server has notifications turned off.");
  const why = whyUnsupported(currentEnv(info));
  if (why) return { kind: "unsupported", reason: why };
  if (Notification.permission === "default") await Notification.requestPermission();
  if (Notification.permission !== "granted") return { kind: "blocked" };

  let reg: ServiceWorkerRegistration;
  try {
    reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
  } catch {
    throw new PushError("Could not start the notification service in this browser.");
  }
  const bytes = urlBase64ToUint8Array(key);
  let sub = await reg.pushManager.getSubscription();
  // A subscription is tied to the server key it was made with: after the server's key changes, the old one can never be used.
  if (sub && !sameBytes(sub.options.applicationServerKey, bytes)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes as BufferSource });
    } catch (e) {
      throw new PushError(explainSubscribeError(e));
    }
  }
  const r = await api.pushSubscribe({ account, subscription: sub.toJSON(), prefs });
  return { kind: "on", prefs: r.prefs };
}

async function endpoint(): Promise<string> {
  const sub = await (await registration())?.pushManager.getSubscription();
  if (!sub) throw new PushError("Notifications are not on in this browser.");
  return sub.endpoint;
}

export async function setPrefs(prefs: Partial<PushPrefs>): Promise<PushPrefs> {
  return (await api.pushPrefs(await endpoint(), prefs)).prefs;
}

/** One real push, through the real push service. */
export async function sendTest(): Promise<void> {
  await api.pushTest(await endpoint());
}

export async function disable(): Promise<void> {
  const sub = await (await registration())?.pushManager.getSubscription();
  if (!sub) return;
  await api.pushUnsubscribe(sub.endpoint).catch(() => undefined);
  await sub.unsubscribe().catch(() => false);
}

/** For a sign-out or a change of account: quietly stop this browser hearing about the last account. */
export async function forget(): Promise<void> {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    await disable();
  } catch {
    /* nothing to forget, or no way to: the next account that turns notifications on takes the subscription over anyway */
  }
}

/** A click on a notification may ask an open page to move itself (see sw.js). */
export function listenForNavigation(): void {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
    const m = e.data as { type?: string; url?: string } | null;
    if (!m || m.type !== "landed:navigate" || typeof m.url !== "string") return;
    try {
      const u = new URL(m.url, location.origin);
      if (u.origin === location.origin) location.hash = u.hash || "#/";
    } catch {
      /* not a URL: ignore it */
    }
  });
}
