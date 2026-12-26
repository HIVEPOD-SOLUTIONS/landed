// Web Push on node:crypto alone, so it can be read and tested end to end:
//   - VAPID (RFC 8292): a signed token that says which server is sending.
//   - aes128gcm (RFC 8291): the message is encrypted for one browser, so the push service (Google, Mozilla, Apple, Microsoft)
//     carries it and cannot read it.
//   - the delivery request (RFC 8030): one POST to the address the browser gave.
//
// Nothing here knows about Landed. notify.ts decides who hears what.

import { createCipheriv, createECDH, createHash, createPrivateKey, createSign, hkdfSync, randomBytes, type KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------- the server's own key

export interface VapidKeys {
  /** The uncompressed P-256 point (65 bytes), base64url. Browsers get this as `applicationServerKey`. */
  publicKey: string;
  /** The private scalar (32 bytes), base64url. Never leaves the state folder. */
  privateKey: string;
  /** A `mailto:` or `https:` address push services can reach the operator at. */
  subject: string;
}

const fixed = (b: Buffer, n: number): Buffer => {
  const out = Buffer.alloc(n);
  b.copy(out, n - b.length);
  return out;
};

/** A key pair that lives only as long as the process (tests, and an API started with no state folder). */
export function generateVapidKeys(subject: string): VapidKeys {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: fixed(ecdh.getPrivateKey(), 32).toString("base64url"), subject };
}

/**
 * The key pair this server signs its pushes with, kept in the state folder (git-ignored, like every other key here) and made
 * on first use. It is a throwaway app-server key, not a Stellar key. Deleting the file is safe, but every browser then has to
 * turn notifications on again, because a subscription is tied to the key it was made with.
 */
export function loadVapidKeys(dir: string, subject: string): VapidKeys {
  const file = join(dir, "vapid.json");
  if (existsSync(file)) {
    let saved: { publicKey?: string; privateKey?: string } = {};
    try {
      saved = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      /* falls through to the error below */
    }
    if (saved.publicKey && saved.privateKey && Buffer.from(saved.publicKey, "base64url").length === 65 && Buffer.from(saved.privateKey, "base64url").length === 32) {
      return { publicKey: saved.publicKey, privateKey: saved.privateKey, subject };
    }
    throw new Error(`${file} is not a push key file. Delete it to make a new one (every browser then has to turn notifications on again).`);
  }
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const keys = { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: fixed(ecdh.getPrivateKey(), 32).toString("base64url") };
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify({ ...keys, note: "Landed's Web Push (VAPID) key pair. A throwaway app-server key, not a Stellar key. Never commit it." }, null, 2), { mode: 0o600 });
  return { ...keys, subject };
}

const keyObjects = new WeakMap<VapidKeys, KeyObject>();
function signingKey(k: VapidKeys): KeyObject {
  let o = keyObjects.get(k);
  if (!o) {
    const pub = Buffer.from(k.publicKey, "base64url");
    o = createPrivateKey({ key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33, 65).toString("base64url"), d: k.privateKey }, format: "jwk" });
    keyObjects.set(k, o);
  }
  return o;
}

/** The `Authorization` header for a push to this endpoint: `vapid t=<token>, k=<public key>`. The token names the push service's origin. */
export function vapidAuthorization(endpoint: string, k: VapidKeys, nowS = Math.floor(Date.now() / 1000), lifeS = 12 * 3600): string {
  const head = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowS + lifeS, sub: k.subject })).toString("base64url");
  const sig = createSign("SHA256").update(`${head}.${claims}`).sign({ key: signingKey(k), dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${claims}.${sig.toString("base64url")}, k=${k.publicKey}`;
}

// ---------------------------------------------------------------- encryption (RFC 8291, one record)

/** One record of 4096 bytes: the most a push service must accept. */
const RECORD_SIZE = 4096;
/** 16 salt + 4 record size + 1 key id length + 65 sender key. */
const HEADER_SIZE = 86;
/** What is left of 4096 bytes after the header, the delimiter byte and the 16-byte tag. */
export const MAX_PLAINTEXT = RECORD_SIZE - HEADER_SIZE - 1 - 16;

/**
 * Encrypt `plain` for one browser, from its subscription keys: `uaPublic` is `p256dh` (65 bytes) and `authSecret` is `auth` (16 bytes).
 * The result is the whole request body. `salt` and `senderPrivate` are only for tests: a real message gets fresh ones.
 */
export function encryptPayload(plain: Uint8Array, uaPublic: Buffer, authSecret: Buffer, o: { salt?: Buffer; senderPrivate?: Buffer } = {}): Buffer {
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("p256dh must be an uncompressed P-256 point (65 bytes)");
  if (authSecret.length !== 16) throw new Error("auth must be 16 bytes");
  if (plain.length > MAX_PLAINTEXT) throw new Error(`the message is ${plain.length} bytes and at most ${MAX_PLAINTEXT} fit in one push`);
  const sender = createECDH("prime256v1");
  if (o.senderPrivate) sender.setPrivateKey(o.senderPrivate);
  else sender.generateKeys();
  const senderPublic = sender.getPublicKey();
  const shared = sender.computeSecret(uaPublic);
  const salt = o.salt ?? randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, senderPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // The 0x02 after the message marks the last record; there is only ever one.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plain), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([salt, rs, Buffer.from([senderPublic.length]), senderPublic, sealed]);
}

// ---------------------------------------------------------------- where a push may be sent

/**
 * The push services browsers use. An endpoint comes from whoever subscribes, and this server POSTs to it, so only these hosts
 * (and their subdomains) are accepted: otherwise anyone could make the server call any address it can reach. `extra` adds hosts
 * for a push service not listed here (PUSH_EXTRA_HOSTS).
 */
export const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

export function endpointAllowed(endpoint: string, extra: string[] = []): boolean {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  const host = u.hostname.toLowerCase();
  return [...PUSH_HOSTS, ...extra.map((h) => h.trim().toLowerCase()).filter(Boolean)].some((h) => host === h || host.endsWith(`.${h}`));
}

// ---------------------------------------------------------------- sending

export interface PushTarget {
  endpoint: string;
  /** The browser's public key (`keys.p256dh`), base64url. */
  p256dh: string;
  /** The browser's secret (`keys.auth`), base64url. */
  auth: string;
}

export type Outcome =
  /** The push service took it. */
  | { kind: "sent"; status: number }
  /** The subscription is over (the person turned notifications off, or the browser dropped it): delete it. */
  | { kind: "gone"; status: number }
  /** Try again later: the service is busy or unreachable. */
  | { kind: "retry"; status: number; retryAfterS?: number }
  /** The service refused this message and trying again will not help. */
  | { kind: "rejected"; status: number };

/** A push service wants a topic of at most 32 URL-safe characters: messages with the same one replace each other while queued. */
export const topicOf = (tag: string): string => createHash("sha256").update(tag).digest("base64url").slice(0, 22);

export async function sendPush(
  to: PushTarget,
  payload: Uint8Array,
  o: { vapid: VapidKeys; ttlS: number; urgency?: "very-low" | "low" | "normal" | "high"; topic?: string; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<Outcome> {
  const body = encryptPayload(payload, Buffer.from(to.p256dh, "base64url"), Buffer.from(to.auth, "base64url"));
  const headers: Record<string, string> = {
    authorization: vapidAuthorization(to.endpoint, o.vapid),
    "content-encoding": "aes128gcm",
    "content-type": "application/octet-stream",
    ttl: String(Math.max(0, Math.floor(o.ttlS))),
    urgency: o.urgency ?? "normal",
  };
  if (o.topic) headers.topic = o.topic;
  let res: Response;
  try {
    // No redirects: an endpoint that answers with one is not a push service.
    res = await (o.fetchImpl ?? fetch)(to.endpoint, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(o.timeoutMs ?? 8000) });
  } catch {
    return { kind: "retry", status: 0 };
  }
  await res.arrayBuffer().catch(() => undefined);
  const s = res.status;
  if (s >= 200 && s < 300) return { kind: "sent", status: s };
  if (s === 404 || s === 410) return { kind: "gone", status: s };
  if (s === 429 || s >= 500) {
    const ra = Number(res.headers.get("retry-after"));
    return { kind: "retry", status: s, ...(Number.isFinite(ra) && ra > 0 ? { retryAfterS: Math.min(ra, 3600) } : {}) };
  }
  return { kind: "rejected", status: s };
}
