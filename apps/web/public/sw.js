// Landed's service worker. It does one job: show a notification when the server pushes one, and open the right page when it is
// clicked. It caches nothing and never touches a request, so it cannot make the site stale or break it.
//
// A push message is JSON: { v: 1, kind, title, body, url, tag, at }. Its `url` is a path on this site (for example /#/check/<id>);
// anything else is ignored, so a message can never send a click to another site.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/** A path on this site, or "/". */
function safePath(u) {
  return typeof u === "string" && u.startsWith("/") && !u.startsWith("//") && !u.startsWith("/\\") ? u : "/";
}

const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

/** Kinds a person must act on soon: the notification stays on screen until it is dealt with. */
const STAYS = new Set(["picked", "picked_open", "reveal_open", "seal_deadline", "decide_deadline", "reveal_deadline"]);

self.addEventListener("push", (event) => {
  let m = null;
  try {
    m = event.data ? event.data.json() : null;
  } catch (e) {
    m = null;
  }
  // A browser requires every push to show something, so a message that cannot be read still says that something changed.
  if (!m || typeof m !== "object" || typeof m.title !== "string" || m.title === "") {
    m = { title: "Landed", body: "Something changed on one of your checks.", url: "/", tag: "landed", kind: "unknown" };
  }
  const tag = text(m.tag, 120) || undefined;
  event.waitUntil(
    self.registration.showNotification(text(m.title, 120), {
      body: text(m.body, 300),
      tag,
      // A newer message with the same tag replaces the old one; say so out loud rather than silently.
      renotify: tag !== undefined,
      icon: "/icon.svg",
      badge: "/icon.svg",
      timestamp: Number.isFinite(m.at) ? m.at : Date.now(),
      requireInteraction: STAYS.has(m.kind),
      data: { url: safePath(m.url), kind: text(m.kind, 40) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        try {
          await w.focus();
        } catch (e) {
          /* a browser may refuse to focus; the navigation below still helps */
        }
        try {
          await w.navigate(target);
        } catch (e) {
          // The page is not one this worker controls yet: ask it to move itself (main.tsx listens).
          w.postMessage({ type: "landed:navigate", url: target });
        }
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});

/** Applications give the server's public key as base64url text; the browser wants bytes. */
function keyBytes(s) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// A browser sometimes replaces a subscription by itself. Make the new one, and tell the server so the account and settings move over.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const old = event.oldSubscription;
        if (!old) return; // nothing on the server to move
        let sub = event.newSubscription;
        if (!sub) {
          const info = await (await fetch("/v1/info")).json();
          const key = info && info.features && info.features.push && info.features.push.public_key;
          if (!key) return;
          sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
        }
        await fetch("/v1/push/renew", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ old_endpoint: old.endpoint, subscription: sub.toJSON() }) });
      } catch (e) {
        /* the person can turn notifications on again from the app */
      }
    })(),
  );
});
