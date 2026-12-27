# Notifications: the bell, and push

**Status.** The **bell** (an in-app list of what happened, with an unread count) is built, tested, and was seen working in a browser on testnet. **Push** (a notification when the page is closed) is built and unit-tested, but delivery to a real browser or phone has not been checked by the author. The last section says exactly what was and was not verified.

Stellar **testnet** only. Nothing here touches money.

## The bell

A bell sits in the top bar of the signed-in app. A number on it counts what you have not read; the same count shows on **Notifications** in the sidebar and in the browser tab's title, `(2) Landed`. Press it for the latest eight, each a link to its check, with **Mark all as read**. **See all** opens `#/notifications`, which lists the last 50 and holds the push switches below.

It needs no permission and works in any browser, an iPhone tab included. It is the same message as a push, kept: every message below goes into the bell first, then out as a push to browsers that turned push on. So the bell is what is waiting when you open the page, and push is what reaches you when it is closed.

- **The server keeps it.** Each message is stored per account (`inbox` table): the newest 100 for 30 days. The server also takes what happened while it was away, up to a day back, which push never sends (see the limits). Reminders are stamped with the time they came due.
- **This browser remembers what you have read**, per account (`localStorage`, key `landed.bell.v1:<account>`). That needs no login and nobody else can mark your notifications read. The cost: a phone and a laptop each keep their own unread count.
- **It looks every 8 seconds while the page is showing**, and not at all while the tab is hidden; coming back to the tab looks at once. After a failure it waits longer (16, 32, then 64 seconds) and keeps what it has.
- **Not for everyone.** The simulated checkers and this server's own accounts (owner, examiner, keepers, sponsor, gateway, the accounts hidden tests are asked from) get nothing recorded.
- **Public, like the chain.** `GET /v1/notifications/<account>?after=<id>&limit=<n>` returns that account's messages, newest first, with no login: they say nothing the check's own page does not. A separate rate limit (240 a minute per address) applies, because the bell polls and people share an address.

## What a person gets

Turn push on from **Notifications** (`#/notifications`) or from **Your account** (the panel on the Ask and Be a checker pages). One browser is told, and the message is encrypted for that browser, so the push service that carries it (Google, Mozilla, Apple or Microsoft) cannot read it.

Three switches, all on by default:

| Switch | The person hears |
|---|---|
| **The answer to a check I asked** | The answer is final (`Answer: Yes`), the check was refunded, or an appeal panel decided. |
| **Checks I am picked for** | They were picked, or one more answer is needed in the open; a private seat is open in their zone; both answers are sealed so it is time to open theirs; they were paid, charged, taken off duty, or repaid. |
| **Reminders before a deadline** | A quarter of a window before the time to seal, to open an answer, or to answer in the open runs out (never under 10 s or over 2 minutes before); and before the requester's appeal window closes. |

A click opens the check (`#/check/<id>`). A message that needs action soon (picked, open your answer, a deadline) stays on screen until it is dealt with; a result goes by on its own.

Every message says only what is already public on chain. A **hidden test looks like any other check** to a checker, so it gets the same notifications: nothing here tells a checker which checks are tests.

## How it works

```
chain events ──> API indexer (events table) ──> notify.ts ──┬──> inbox table ──> GET /v1/notifications ──> the bell
                                                            └──> webpush.ts ──> push service ──> sw.js ──> notification
        browser: Notifications panel ──subscribe──>  push_subscriptions (account, endpoint, keys, switches)
```

- **`services/api/src/webpush.ts`** is Web Push on `node:crypto` alone, with no dependency: VAPID (RFC 8292), `aes128gcm` encryption (RFC 8291) and the delivery request (RFC 8030). The server's key pair is made on first start and kept in `vapid.json` in the state folder (`.landed-checks/`, or `/data` in Docker). It is a throwaway app-server key, not a Stellar key. **Never commit it.** Deleting it is safe, but every browser then has to turn notifications on again.
- **`services/api/src/notify.ts`** keeps the subscriptions (SQLite, in the API's own database), turns each new event into messages for the accounts it concerns, sets and cancels reminders, and delivers with a small queue (6 at a time, retries after 5 s, 30 s and 5 min, or as late as the push service asks).
- **`apps/web/public/sw.js`** is the service worker. It shows a push and opens the page on a click. It has no `fetch` handler: it caches nothing and cannot get in the way of a page load.
- **`apps/web/src/push.ts`** and **`Notifications.tsx`** are the permission, the subscription and the panel. Turning on has to start from a click, because a browser refuses to ask otherwise.
- **`apps/web/src/inbox.ts`**, **`Bell.tsx`** and **`NotificationsPage.tsx`** are the bell: one store per account that polls while something shows it, the read state, the panel and the page.

Who hears about what comes from the API's own tables: the person who asked is the check's **beneficiary** if one was named (an agent), otherwise the requester; the checkers are the accounts on the check's own events. An appeal panel is a check of its own, so its checkers are told as any checkers are, and the person who asked hears about it once, when the panel has decided.

## Limits and safety

- **Only recent events push.** An event older than 15 minutes is history, so the indexer catching up after a restart does not push anyone. (The bell still takes it, up to a day old.) A reminder more than 5 minutes late is dropped, not sent after the moment it was for.
- **At most once, best effort.** A crash between indexing an event and sending its push loses that push. The check page is always the source of truth.
- **Five browsers per account.** The sixth replaces the oldest. 20,000 subscriptions in total.
- **A subscription is not proof of who you are.** The server does not know a person's browser belongs to their account: anyone can subscribe their own browser to any account's notifications. What they would hear is already public on chain, so this leaks nothing, but it is not a login. Rate limit: 30 requests a minute per address.
- **The server only calls push services.** An endpoint comes from whoever subscribes and this server POSTs to it, so only `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com` and `*.notify.windows.com` over https are accepted, with no redirects. `PUSH_EXTRA_HOSTS` adds a host.
- **Signing out, or signing in as another account, removes this browser's subscription**, so the next person to use it does not hear about the last one's checks.
- **iPhone and iPad** deliver web push only to a site added to the Home Screen (Safari: Share, then Add to Home Screen, then open Landed from the icon). The panel says so.
- **Needs https.** `localhost` counts as secure, a plain `http://` address does not.

## Settings (all optional)

In `.env.vm` on the VM (see `deploy/vm.env.example`; `deploy/check-env.sh` checks them):

| Setting | What it is |
|---|---|
| `PUSH_SUBJECT` | `mailto:you@example.com` or an `https://` address push services can reach the operator at. Left out, `PUBLIC_URL` is used, then a placeholder (Apple may refuse the placeholder). |
| `PUSH_EXTRA_HOSTS` | Comma-separated host names of a push service the code does not know. |

## Routes

The bell: `GET /v1/notifications/<account>` (see above). Push: all `POST`, JSON, body at most 4 KB, under `/v1/push/`: `subscribe` (account, a browser's `PushSubscription`, switches), `state`, `prefs`, `unsubscribe`, `renew` (the browser replaced its subscription), `test` (one real push, at most one every 10 s). `GET /v1/info` has `features.push.public_key`.

## What was verified, and what was not

**Verified by tests** (`services/api/test/webpush.test.ts`, `notify.test.ts`, `apps/web/test/sw.test.ts`, `push.test.ts`, `inbox.test.ts`):

- The bell: a message is kept for the account it concerns and for nobody else, with or without push; newest first, `after` and `limit`; a replayed event lands once; the newest 100 and 30 days are kept; a day of history is taken but only the last 15 minutes push; ignored accounts get nothing; a reminder appears when it comes due; what the bell keeps is what the push said; its rate limit is separate. On the page: unread and read-state arithmetic, what is remembered per account, merging, "5 min ago" wording, polling that waits while the tab is hidden, backs off after a failure and starts again from nothing if the server's numbering goes backwards.

- The encryption produces **exactly the message RFC 8291 prints** for its own keys and salt, and a browser's side, written separately from the RFC, reads back messages of every size up to the limit.
- The VAPID token verifies with the server's public key, names the push service's origin and does not contain the private key.
- Which endpoints are accepted and refused, including internal addresses and look-alike host names.
- How each push service answer is treated: sent, gone (the subscription is deleted), busy (retry, as late as `Retry-After` says), refused (counted, and dropped after 8).
- Every event's message and recipients, the reminders and their cancellation, the switches, the 15 minute and 5 minute limits, the five-browser cap, renewal, the rate limit.
- The service worker's handlers, run in a sandbox: what a push shows, that a click can only go to a path on this site, that an unreadable push still shows something, and renewal.

**Seen working on 26 December 2026, on the running stack** (the built-in browser pane, a throwaway browser key, real testnet transactions): the account became a checker, deposited a stake and asked a practice check, then did nothing. With no push permission at all, the bell lit up with **1** about 20 seconds later: *You were picked for a check*, with the place. The count rose to **2** when the reminder (*Seal your answer soon, about 0:30 left*) came due, and to **3** with *You were charged and taken off duty* when the seal window ran out; the tab title followed, `(3) Landed`. Pressing an item opened its check, closed the panel and marked it read; **Mark all as read** cleared the count, and a reload kept it. `#/notifications` listed all three with the push panel under them. At 375 px the bell overflowed the top bar by 51 px (the pill and logo already filled it); that was fixed by hiding the word "Landed" beside the logo on phones, and the page was then exactly 375 px wide.

**Seen working on 26 December 2026**, earlier, against a second, throwaway API started for the purpose (same testnet state, its own database, key and web build, port 4010):

- `GET /v1/info` carries `features.push.public_key`; `/sw.js` is served as JavaScript with `Cache-Control: no-cache`; `/manifest.webmanifest` as `application/manifest+json`; `vapid.json` was created with mode `0600`.
- The Notifications panel renders in the Ask page's **Your account** and, in a browser where notifications are denied, shows **Blocked** with what to do.
- Over real HTTP: a subscription for a made-up browser was accepted, and `state` reported it. A **test push went out to Google's push service** (`fcm.googleapis.com`) for that made-up address, which answered that the address does not exist (404 or 410, which the server treats as "gone"), and the server deleted the subscription. So the request reached a real push service and its answer was handled. This does **not** prove Google accepts the VAPID signature: a push service may look the address up first.
- An endpoint at an internal address (`169.254.169.254`) was refused.

**Not verified**

- **A push reaching a real browser or phone.** Nobody has subscribed a real browser to this server and received a notification. The panel's "turn on" path, the service worker's registration, and a click on a notification were not run in a browser at all: the built-in browser pane the author develops in has notifications denied and **refuses to register any service worker** (a two-line control worker failed the same way), so only the service worker's code was tested, in a sandbox.
- **Any real push service accepting this server's signature**, including whether Apple accepts the default `PUSH_SUBJECT`.
- **iPhone and Android.** No phone was used.
- Push on a deployment over the internet: only `localhost` was tried for push. (The deployed server at `landed.hivepoddigitalsolutions.tech` has the push code, and it is https, so it is the place to try a real browser.)
- The bell on a real phone, and in Safari or Firefox: only the built-in browser pane (Chromium) was used, at desktop width and at a 375 px emulation. The full browser tour (`npm run ui-tour`) was not re-run after the bell was added.
- A person with two browsers: each keeps its own read state, by design.

To check push yourself: open the site over https (or `http://localhost:4000`) in Chrome, Edge, Firefox or Safari, sign in, press **Turn on notifications** in **Your account**, allow it, press **Send a test**. A notification should appear within seconds. Then ask a practice check from **Be a checker** and watch for "You were picked for a check".
