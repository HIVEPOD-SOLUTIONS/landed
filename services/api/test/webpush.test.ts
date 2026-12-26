import { createECDH, createPublicKey, createVerify } from "node:crypto";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decrypt } from "./_push.js";
import { MAX_PLAINTEXT, PUSH_HOSTS, encryptPayload, endpointAllowed, loadVapidKeys, sendPush, topicOf, vapidAuthorization, type PushTarget } from "../src/webpush.js";

const b64 = (s: string) => Buffer.from(s, "base64url");

describe("RFC 8291 encryption", () => {
  // Section 5 and Appendix A of RFC 8291, copied from the RFC text.
  const rfc = {
    plaintext: "When I grow up, I want to be a watermelon",
    senderPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
    uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
    uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
    salt: "DGv6ra1nlYgDCS1FRnbzlw",
    header: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    ciphertext: "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ",
    body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  };

  it("the RFC's own numbers agree with each other (header and ciphertext make the body)", () => {
    expect(Buffer.concat([b64(rfc.header), b64(rfc.ciphertext)]).toString("base64url")).toBe(rfc.body);
    expect(b64(rfc.header)).toHaveLength(86);
  });

  it("produces exactly the message the RFC prints, from the RFC's keys and salt", () => {
    const body = encryptPayload(Buffer.from(rfc.plaintext), b64(rfc.uaPublic), b64(rfc.auth), { salt: b64(rfc.salt), senderPrivate: b64(rfc.senderPrivate) });
    expect(body.toString("base64url")).toBe(rfc.body);
  });

  it("the browser's side reads the RFC's message back", () => {
    expect(decrypt(b64(rfc.body), b64(rfc.uaPrivate), b64(rfc.auth)).toString()).toBe(rfc.plaintext);
  });

  it("round-trips messages of every size up to the limit, with fresh keys each time", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = Buffer.alloc(16, 7);
    for (const n of [0, 1, 100, 2000, MAX_PLAINTEXT]) {
      const plain = Buffer.alloc(n, 0x61);
      const body = encryptPayload(plain, ua.getPublicKey(), auth);
      expect(body.length).toBeLessThanOrEqual(4096);
      expect(decrypt(body, ua.getPrivateKey(), auth).equals(plain)).toBe(true);
    }
    const one = encryptPayload(Buffer.from("same"), ua.getPublicKey(), auth);
    const two = encryptPayload(Buffer.from("same"), ua.getPublicKey(), auth);
    expect(one.equals(two)).toBe(false); // a fresh salt and sender key every time
  });

  it("refuses a message that cannot fit in one push, and bad subscription keys", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = Buffer.alloc(16);
    expect(() => encryptPayload(Buffer.alloc(MAX_PLAINTEXT + 1), ua.getPublicKey(), auth)).toThrow(/fit in one push/);
    expect(() => encryptPayload(Buffer.from("x"), ua.getPublicKey().subarray(0, 64), auth)).toThrow(/uncompressed P-256/);
    expect(() => encryptPayload(Buffer.from("x"), Buffer.concat([Buffer.from([3]), ua.getPublicKey().subarray(1)]), auth)).toThrow(/uncompressed P-256/);
    expect(() => encryptPayload(Buffer.from("x"), ua.getPublicKey(), Buffer.alloc(15))).toThrow(/auth must be 16 bytes/);
  });
});

describe("the server's push key (VAPID)", () => {
  const subject = "mailto:ops@example.com";

  it("is made once, kept private, and read back unchanged", () => {
    const dir = mkdtempSync(join(tmpdir(), "landed-vapid-"));
    const first = loadVapidKeys(dir, subject);
    expect(b64(first.publicKey)).toHaveLength(65);
    expect(b64(first.privateKey)).toHaveLength(32);
    expect(statSync(join(dir, "vapid.json")).mode & 0o777).toBe(0o600);
    expect(loadVapidKeys(dir, subject)).toEqual(first);
    expect(loadVapidKeys(dir, "https://landed.example").publicKey).toBe(first.publicKey);
  });

  it("refuses a file that is not a key, rather than replacing it quietly", () => {
    const dir = mkdtempSync(join(tmpdir(), "landed-vapid-"));
    writeFileSync(join(dir, "vapid.json"), '{"publicKey":"x"}');
    expect(() => loadVapidKeys(dir, subject)).toThrow(/not a push key file/);
    writeFileSync(join(dir, "vapid.json"), "not json");
    expect(() => loadVapidKeys(dir, subject)).toThrow(/not a push key file/);
  });

  it("signs a token a push service can check with the public key, naming the service's origin", () => {
    const k = loadVapidKeys(mkdtempSync(join(tmpdir(), "landed-vapid-")), subject);
    const now = 1_800_000_000;
    const header = vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", k, now);
    const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
    expect(m).not.toBeNull();
    const [, h, c, sig, key] = m!;
    expect(key).toBe(k.publicKey);
    expect(JSON.parse(b64(h!).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(b64(c!).toString())).toEqual({ aud: "https://fcm.googleapis.com", exp: now + 12 * 3600, sub: subject });
    const pub = b64(k.publicKey);
    const verifier = createPublicKey({ key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33, 65).toString("base64url") }, format: "jwk" });
    expect(createVerify("SHA256").update(`${h}.${c}`).verify({ key: verifier, dsaEncoding: "ieee-p1363" }, b64(sig!))).toBe(true);
    // A different message does not verify with the same signature.
    expect(createVerify("SHA256").update(`${h}.x${c}`).verify({ key: verifier, dsaEncoding: "ieee-p1363" }, b64(sig!))).toBe(false);
  });

  it("keeps the private key out of the token", () => {
    const k = loadVapidKeys(mkdtempSync(join(tmpdir(), "landed-vapid-")), subject);
    expect(vapidAuthorization("https://web.push.apple.com/x", k)).not.toContain(k.privateKey);
  });
});

describe("which endpoints this server will call", () => {
  it.each([
    ["https://fcm.googleapis.com/fcm/send/abc", true],
    ["https://fcm.googleapis.com/wp/abc", true],
    ["https://updates.push.services.mozilla.com/wpush/v2/abc", true],
    ["https://web.push.apple.com/abc", true],
    ["https://wns2-par02p.notify.windows.com/w/?token=abc", true],
    ["http://fcm.googleapis.com/fcm/send/abc", false],
    ["https://fcm.googleapis.com:8443/fcm/send/abc", false],
    ["https://user:pw@fcm.googleapis.com/x", false],
    ["https://evil.example/fcm.googleapis.com", false],
    ["https://notfcm.googleapis.com.evil.example/x", false],
    ["https://googleapis.com/x", false],
    ["https://storage.googleapis.com/x", false],
    ["https://localhost/x", false],
    ["https://127.0.0.1/x", false],
    ["https://169.254.169.254/latest/meta-data", false],
    ["https://[::1]/x", false],
    ["ftp://web.push.apple.com/x", false],
    ["not a url", false],
    ["", false],
  ])("%s -> %s", (url, ok) => {
    expect(endpointAllowed(url)).toBe(ok);
  });

  it("takes extra hosts from the operator, and nothing longer than 1000 characters", () => {
    expect(endpointAllowed("https://push.example.org/abc")).toBe(false);
    expect(endpointAllowed("https://push.example.org/abc", ["push.example.org"])).toBe(true);
    expect(endpointAllowed("https://a.push.example.org/abc", [" Push.Example.org "])).toBe(true);
    expect(endpointAllowed(`https://fcm.googleapis.com/${"a".repeat(1000)}`)).toBe(false);
    expect(PUSH_HOSTS).toContain("push.apple.com");
  });
});

describe("sending a push", () => {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = Buffer.alloc(16, 9);
  const target: PushTarget = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") };
  const vapid = loadVapidKeys(mkdtempSync(join(tmpdir(), "landed-vapid-")), "mailto:ops@example.com");

  /** A fetch that answers with `status` and remembers the request. */
  function answering(status: number, headers: Record<string, string> = {}) {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response("", { status, headers });
    }) as unknown as typeof fetch;
    return { seen, fetchImpl };
  }
  const send = (f: ReturnType<typeof answering>, extra: Partial<Parameters<typeof sendPush>[2]> = {}) => sendPush(target, Buffer.from('{"title":"hi"}'), { vapid, ttlS: 3600, fetchImpl: f.fetchImpl, ...extra });

  it("posts an encrypted message with the headers a push service needs", async () => {
    const f = answering(201);
    const out = await send(f, { urgency: "high", topic: topicOf("check:abc") });
    expect(out).toEqual({ kind: "sent", status: 201 });
    const { url, init } = f.seen[0]!;
    const h = init.headers as Record<string, string>;
    expect(url).toBe(target.endpoint);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(h["content-encoding"]).toBe("aes128gcm");
    expect(h.ttl).toBe("3600");
    expect(h.urgency).toBe("high");
    expect(h.topic).toHaveLength(22);
    expect(h.authorization).toMatch(/^vapid t=.+, k=.+$/);
    expect(decrypt(init.body as Buffer, ua.getPrivateKey(), auth).toString()).toBe('{"title":"hi"}');
  });

  it.each<[number, string, Record<string, string>, unknown]>([
    [200, "sent", {}, undefined],
    [202, "sent", {}, undefined],
    [404, "gone", {}, undefined],
    [410, "gone", {}, undefined],
    [429, "retry", { "retry-after": "120" }, 120],
    [429, "retry", {}, undefined],
    [500, "retry", {}, undefined],
    [503, "retry", { "retry-after": "999999" }, 3600],
    [400, "rejected", {}, undefined],
    [401, "rejected", {}, undefined],
    [403, "rejected", {}, undefined],
    [413, "rejected", {}, undefined],
    [302, "rejected", {}, undefined],
  ])("an answer of %i is %s", async (status, kind, headers, retryAfterS) => {
    const out = await send(answering(status, headers));
    expect(out.kind).toBe(kind);
    expect(out.status).toBe(status);
    expect("retryAfterS" in out ? out.retryAfterS : undefined).toBe(retryAfterS);
  });

  it("tries again later when the push service cannot be reached", async () => {
    const out = await sendPush(target, Buffer.from("x"), { vapid, ttlS: 60, fetchImpl: (async () => { throw new Error("socket hang up"); }) as unknown as typeof fetch });
    expect(out).toEqual({ kind: "retry", status: 0 });
  });

  it("gives a topic of at most 32 URL-safe characters, the same every time", () => {
    expect(topicOf("check:abc:final")).toMatch(/^[\w-]{1,32}$/);
    expect(topicOf("check:abc:final")).toBe(topicOf("check:abc:final"));
    expect(topicOf("check:abc:final")).not.toBe(topicOf("check:abd:final"));
  });
});
