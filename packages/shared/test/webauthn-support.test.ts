import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  describeFetchError,
  detectTools,
  findOnPath,
  installHelp,
  landedIsRunning,
  parseArgs,
  parseCloudflaredUrl,
  parseLocalhostRunUrl,
  parseTunnelUrl,
  phoneCheckUrl,
  planTunnel,
  stripAnsi,
  terminalQr,
  tunnelWarning,
  waitForHealth,
} from "../../../scripts/phone.js";
import { derToRaw, lowS, toBase64Url } from "../src/passkey.js";
import {
  ExplainedError,
  analyseAssertion,
  bytesToHex,
  cameraProblem,
  decodeCbor,
  explainError,
  extractPasskeyPublicKey,
  formatReport,
  hexToBytes,
  isIpAddress,
  isLocalhostName,
  isLoopbackIp,
  isOnP256Curve,
  locationProblem,
  looksBlank,
  p256PointFromSpki,
  parseAuthenticatorData,
  passkeyProblem,
  publicKeyFromAttestation,
  sectionVerdict,
  summariseLocation,
  verifyEs256,
  type ErrorContext,
  type WebEnv,
} from "../src/webauthn-support.js";

const tmpDirs: string[] = [];
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

// ----- helpers: a tiny CBOR writer, real P-256 keys and made-up authenticator output -----------------

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const big = (b: Uint8Array): bigint => b.reduce((a, x) => (a << 8n) | BigInt(x), 0n);
const be32 = (v: bigint): Uint8Array => Uint8Array.from({ length: 32 }, (_, i) => Number((v >> BigInt(8 * (31 - i))) & 0xffn));

function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n];
  if (n < 256) return [(major << 5) | 24, n];
  if (n < 65536) return [(major << 5) | 25, n >> 8, n & 255];
  return [(major << 5) | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function cbor(v: unknown): number[] {
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") {
    const b = [...new TextEncoder().encode(v)];
    return [...head(3, b.length), ...b];
  }
  if (v instanceof Uint8Array) return [...head(2, v.length), ...v];
  if (Array.isArray(v)) return [...head(4, v.length), ...v.flatMap(cbor)];
  if (v instanceof Map) return [...head(5, v.size), ...[...v].flatMap(([k, x]) => [...cbor(k), ...cbor(x)])];
  throw new Error("the test writer does not do that");
}
const unhexed = (s: string): Uint8Array => hexToBytes(s.replace(/\s+/g, ""));

function newKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const x = new Uint8Array(Buffer.from(jwk.x!, "base64url"));
  const y = new Uint8Array(Buffer.from(jwk.y!, "base64url"));
  return { privateKey, x, y, point: Uint8Array.from([4, ...x, ...y]), spki: new Uint8Array(publicKey.export({ type: "spki", format: "der" })) };
}

const sha256 = (s: string | Uint8Array): Uint8Array => new Uint8Array(createHash("sha256").update(s).digest());

function authData(rpId: string, flags: number, counter = 0, attested?: { credentialId: Uint8Array; cose: Map<number, unknown> }): Uint8Array {
  const base = [...sha256(rpId), flags, (counter >>> 24) & 255, (counter >>> 16) & 255, (counter >>> 8) & 255, counter & 255];
  if (!attested) return Uint8Array.from(base);
  const id = attested.credentialId;
  return Uint8Array.from([...base, ...new Uint8Array(16), id.length >> 8, id.length & 255, ...id, ...cbor(attested.cose)]);
}

const cose = (k: { x: Uint8Array; y: Uint8Array }, over: Record<number, unknown> = {}): Map<number, unknown> =>
  new Map<number, unknown>(Object.entries({ 1: 2, 3: -7, [-1]: 1, [-2]: k.x, [-3]: k.y, ...over }).map(([a, b]) => [Number(a), b] as [number, unknown]));

function attestationObject(auth: Uint8Array, fmt = "none", attStmt: Map<string, unknown> = new Map()): Uint8Array {
  return Uint8Array.from(cbor(new Map<string, unknown>([["fmt", fmt], ["attStmt", attStmt], ["authData", auth]])));
}

function derInt(b: Uint8Array): number[] {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  let v = Array.from(b.slice(i));
  if (v[0]! & 0x80) v = [0, ...v];
  return [0x02, v.length, ...v];
}
const rawToDer = (raw: Uint8Array): Uint8Array => {
  const body = [...derInt(raw.slice(0, 32)), ...derInt(raw.slice(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
};

/** A made-up sign-in by `privateKey`. `high` forces a high s (the signature is still valid: (r, n - s) verifies too). */
function signIn(privateKey: KeyObject, o: { rpId: string; origin: string; challenge: Uint8Array; flags?: number; counter?: number; high?: boolean }) {
  const auth = authData(o.rpId, o.flags ?? 0x05, o.counter ?? 0);
  const clientData = new TextEncoder().encode(JSON.stringify({ type: "webauthn.get", challenge: toBase64Url(o.challenge), origin: o.origin, crossOrigin: false }));
  const data = Uint8Array.from([...auth, ...sha256(clientData)]);
  let raw = derToRaw(new Uint8Array(sign("sha256", data, { key: privateKey, dsaEncoding: "der" })));
  raw = lowS(raw);
  if (o.high) raw = Uint8Array.from([...raw.slice(0, 32), ...be32(N - big(raw.slice(32)))]);
  return { authenticatorData: auth, clientDataJson: clientData, signature: rawToDer(raw), raw };
}

const ENV_OK: WebEnv = {
  isSecureContext: true,
  protocol: "https:",
  hostname: "quiet-river-lamp.trycloudflare.com",
  hasPublicKeyCredential: true,
  hasCredentials: true,
  hasMediaDevices: true,
  hasGetUserMedia: true,
  hasGeolocation: true,
};

// ----- 1. secure page and capability messages --------------------------------------------------------

describe("addresses", () => {
  it("tells a name from an IP number", () => {
    for (const ip of ["192.168.1.20", "127.0.0.1", "10.0.0.1", "[::1]", "[fe80::1]", "::1"]) expect(isIpAddress(ip), ip).toBe(true);
    for (const name of ["localhost", "app.localhost", "laptop.local", "abc.trycloudflare.com", "a1b2c3.lhr.life", "999.1.1.1", "1.2.3"]) expect(isIpAddress(name), name).toBe(false);
  });
  it("knows the computer itself", () => {
    expect(isLoopbackIp("127.0.0.1")).toBe(true);
    expect(isLoopbackIp("[::1]")).toBe(true);
    expect(isLoopbackIp("192.168.1.20")).toBe(false);
    expect(isLocalhostName("localhost")).toBe(true);
    expect(isLocalhostName("demo.localhost")).toBe(true);
    expect(isLocalhostName("notlocalhost")).toBe(false);
  });
});

describe("why passkeys, the camera and location are unavailable", () => {
  it("finds nothing wrong on an https page with a name, or on http://localhost", () => {
    expect(passkeyProblem(ENV_OK)).toBeNull();
    expect(passkeyProblem({ ...ENV_OK, protocol: "http:", hostname: "localhost" })).toBeNull();
    expect(cameraProblem(ENV_OK)).toBeNull();
    expect(locationProblem(ENV_OK)).toBeNull();
  });

  it("names the phone-over-Wi-Fi case: plain http at a LAN IP number", () => {
    const lan: WebEnv = { ...ENV_OK, isSecureContext: false, protocol: "http:", hostname: "192.168.1.20", hasPublicKeyCredential: false, hasCredentials: false, hasMediaDevices: false, hasGetUserMedia: false };
    const p = passkeyProblem(lan)!;
    expect(p.code).toBe("insecure-ip");
    expect(p.text).toContain("plain http at 192.168.1.20");
    expect(p.text).toContain("IP number");
    expect(p.text).toContain("./landed phone");
    const c = cameraProblem(lan)!;
    expect(c.code).toBe("insecure-context");
    expect(c.text).toContain("not secure");
    expect(c.text).toContain("https");
    expect(locationProblem(lan)!.code).toBe("insecure-context");
  });

  it("names plain http at a host name", () => {
    const p = passkeyProblem({ ...ENV_OK, isSecureContext: false, protocol: "http:", hostname: "laptop.local" })!;
    expect(p.code).toBe("insecure-context");
    expect(p.message).toContain("plain http at laptop.local");
    expect(p.next).toContain("http://localhost:4000");
  });

  it("refuses an IP number as the passkey ID even on a secure page", () => {
    const loop = passkeyProblem({ ...ENV_OK, protocol: "http:", hostname: "127.0.0.1" })!;
    expect(loop.code).toBe("ip-address");
    expect(loop.next).toContain("http://localhost:4000");
    expect(passkeyProblem({ ...ENV_OK, protocol: "http:", hostname: "[::1]" })!.code).toBe("ip-address");
    const lan = passkeyProblem({ ...ENV_OK, hostname: "192.168.1.20" })!;
    expect(lan.code).toBe("ip-address");
    expect(lan.next).toContain("with a name");
    // The camera has no such rule: it works on 127.0.0.1.
    expect(cameraProblem({ ...ENV_OK, protocol: "http:", hostname: "127.0.0.1" })).toBeNull();
  });

  it("names a browser with no passkey API, no camera API or no location API", () => {
    expect(passkeyProblem({ ...ENV_OK, hasPublicKeyCredential: false })!.code).toBe("no-passkey-api");
    expect(passkeyProblem({ ...ENV_OK, hasCredentials: false })!.code).toBe("no-passkey-api");
    expect(passkeyProblem({ ...ENV_OK, hasPublicKeyCredential: false })!.next).toContain("not inside another app");
    expect(cameraProblem({ ...ENV_OK, hasMediaDevices: false })!.code).toBe("no-camera-api");
    expect(cameraProblem({ ...ENV_OK, hasGetUserMedia: false })!.code).toBe("no-camera-api");
    expect(locationProblem({ ...ENV_OK, hasGeolocation: false })!.code).toBe("no-location-api");
  });
});

// ----- 2. plain-language errors ----------------------------------------------------------------------

describe("error text", () => {
  const dom = (name: string, message = "the browser's own words") => new DOMException(message, name);

  it("explains each camera error with a next step", () => {
    const text = (n: string) => explainError(dom(n), "camera").text;
    expect(text("NotAllowedError")).toMatch(/blocked.*Allow the camera/);
    expect(text("NotFoundError")).toContain("No camera was found");
    expect(text("NotReadableError")).toMatch(/busy.*Close other apps/);
    expect(text("OverconstrainedError")).toContain("cannot do what Landed asked for");
    expect(text("SecurityError")).toContain("https");
    expect(text("AbortError")).toContain("stopped before it started");
    expect(text("InvalidStateError")).toContain("Keep this page open");
    expect(text("TypeError")).toContain("Update your browser");
    expect(text("SomethingNew")).toContain("could not be started");
  });

  it("no longer calls a blocked or busy camera 'no camera found'", () => {
    for (const n of ["NotAllowedError", "NotReadableError", "SecurityError", "OverconstrainedError", "AbortError"]) {
      expect(explainError(dom(n), "camera").text, n).not.toContain("No camera was found");
    }
  });

  it("understands the older names for the same errors", () => {
    expect(explainError({ name: "PermissionDeniedError" }, "camera").code).toBe("NotAllowedError");
    expect(explainError({ name: "DevicesNotFoundError" }, "camera").code).toBe("NotFoundError");
    expect(explainError({ name: "TrackStartError" }, "camera").code).toBe("NotReadableError");
    expect(explainError({ name: "ConstraintNotSatisfiedError" }, "camera").code).toBe("OverconstrainedError");
  });

  it("explains a cancelled or timed-out passkey as not a fault", () => {
    const made = explainError(dom("NotAllowedError"), "passkey-create");
    expect(made.cancelled).toBe(true);
    expect(made.text).toContain("cancelled or timed out");
    expect(made.text).toContain("fingerprint, face or PIN");
    const signed = explainError(dom("NotAllowedError"), "passkey-sign");
    expect(signed.cancelled).toBe(true);
    expect(signed.text).toContain("no passkey for this account");
    expect(signed.text).toContain("another address");
    expect(explainError(dom("AbortError"), "passkey-create").cancelled).toBe(false);
  });

  it("explains the other passkey errors", () => {
    const c = (n: string) => explainError(dom(n), "passkey-create").text;
    expect(c("InvalidStateError")).toContain("already has a passkey");
    expect(c("NotSupportedError")).toContain("ES256");
    expect(c("ConstraintError")).toContain("without a user name");
    expect(c("TypeError")).toContain("Update your browser");
    expect(c("UnknownError")).toContain("could not make a passkey");
    expect(explainError(dom("NotSupportedError"), "passkey-sign").text).toContain("cannot use that passkey");
  });

  it("gives a SecurityError the fix that fits the page", () => {
    const ip = explainError(dom("SecurityError"), "passkey-create", { hostname: "192.168.1.20", isSecureContext: true });
    expect(ip.text).toContain("192.168.1.20");
    expect(ip.text).toContain("with a name");
    const http = explainError(dom("SecurityError"), "camera", { hostname: "laptop.local", isSecureContext: false });
    expect(http.text).toContain("localhost:4000");
    expect(explainError(dom("SecurityError"), "camera").text).toContain("https address");
  });

  it("reads the code of a location error, which has no name", () => {
    expect(explainError({ code: 1, message: "User denied Geolocation" }, "location").text).toContain("blocked");
    expect(explainError({ code: 2, message: "unavailable" }, "location").text).toContain("could not work out where it is");
    expect(explainError({ code: 3, message: "Timeout expired" }, "location").text).toContain("took too long");
    expect(explainError({ code: 1, message: "User denied Geolocation" }, "location").detail).toBe("code 1: User denied Geolocation");
    expect(explainError(new Error("x"), "location").text).toContain("could not be read");
  });

  it("keeps the browser's own words as detail", () => {
    const e = explainError(dom("NotAllowedError", "The operation either timed out or was not allowed."), "passkey-sign");
    expect(e.name).toBe("NotAllowedError");
    expect(e.detail).toBe("NotAllowedError: The operation either timed out or was not allowed.");
    expect(explainError(dom("AbortError", "x".repeat(500)), "camera").detail.length).toBeLessThanOrEqual(240);
  });

  it("copes with things that are not errors", () => {
    for (const v of [undefined, null, "boom", 7, {}, []]) {
      const e = explainError(v, "passkey-create");
      expect(e.message).toBeTruthy();
      expect(e.next).toBeTruthy();
    }
    expect(explainError("boom", "camera").detail).toBe("boom");
  });

  it("passes an ExplainedError through, and shows its text as the message", () => {
    const first = explainError(dom("NotFoundError"), "camera");
    const err = new ExplainedError(first);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe(first.text);
    expect(explainError(err, "passkey-sign")).toEqual(first);
  });

  it("keeps every sentence short and finished", () => {
    const contexts: ErrorContext[] = ["camera", "passkey-create", "passkey-sign", "location"];
    const names = ["NotAllowedError", "NotFoundError", "NotReadableError", "OverconstrainedError", "SecurityError", "InvalidStateError", "AbortError", "TypeError", "NotSupportedError", "ConstraintError", "UnknownError", "Nothing"];
    for (const ctx of contexts) {
      for (const n of [...names, "code1", "code2", "code3"]) {
        const e = explainError(n.startsWith("code") ? { code: Number(n.slice(4)) } : dom(n), ctx);
        for (const part of [e.message, e.next]) {
          expect(part, `${ctx} ${n}`).toMatch(/[.]$/);
          expect(part.length, `${ctx} ${n}`).toBeLessThanOrEqual(170);
          expect(part).not.toContain("  ");
        }
      }
    }
  });
});

// ----- 3. a new passkey's public key -----------------------------------------------------------------

describe("CBOR reader (RFC 8949 appendix A vectors)", () => {
  const cases: [string, unknown][] = [
    ["00", 0], ["01", 1], ["0a", 10], ["17", 23], ["1818", 24], ["1819", 25], ["1864", 100], ["1903e8", 1000], ["1a000f4240", 1000000],
    ["20", -1], ["29", -10], ["3863", -100], ["3903e7", -1000],
    ["f93e00", 1.5], ["f97bff", 65504], ["fa47c35000", 100000], ["fb3ff199999999999a", 1.1],
    ["f4", false], ["f5", true], ["f6", null], ["f7", undefined],
    ["60", ""], ["6161", "a"], ["6449455446", "IETF"], ["62c3bc", "ü"],
    ["80", []], ["83010203", [1, 2, 3]], ["8301820203820405", [1, [2, 3], [4, 5]]],
    ["c11a514b67b0", 1363896240],
  ];
  for (const [hex, want] of cases) {
    it(`decodes ${hex}`, () => {
      const r = decodeCbor(unhexed(hex));
      expect(r.value).toEqual(want);
      expect(r.end).toBe(hex.length / 2);
    });
  }

  it("decodes byte strings and maps", () => {
    expect(decodeCbor(unhexed("40")).value).toEqual(new Uint8Array());
    expect(decodeCbor(unhexed("4401020304")).value).toEqual(Uint8Array.from([1, 2, 3, 4]));
    expect(decodeCbor(unhexed("a0")).value).toEqual(new Map());
    expect(decodeCbor(unhexed("a201020304")).value).toEqual(new Map([[1, 2], [3, 4]]));
    expect(decodeCbor(unhexed("a26161016162820203")).value).toEqual(new Map<string, unknown>([["a", 1], ["b", [2, 3]]]));
  });

  it("says where the value ended, so what follows can be read", () => {
    const two = Uint8Array.from([0x01, 0x18, 0x2a, 0xff]);
    const first = decodeCbor(two, 0);
    expect(first).toEqual({ value: 1, end: 1 });
    expect(decodeCbor(two, first.end)).toEqual({ value: 42, end: 3 });
  });

  it("refuses data it cannot trust", () => {
    expect(() => decodeCbor(unhexed("1a00"))).toThrow(/ends too early/);
    expect(() => decodeCbor(unhexed("4401"))).toThrow(/ends too early/);
    expect(() => decodeCbor(new Uint8Array())).toThrow(/ends too early/);
    expect(() => decodeCbor(unhexed("9f01ff"))).toThrow(/indefinite/);
    expect(() => decodeCbor(unhexed("9affffffff00"))).toThrow(/longer than the data/);
    expect(() => decodeCbor(unhexed("a181010 1".replace(" ", "")))).toThrow(/map key/);
    expect(() => decodeCbor(unhexed("1bffffffffffffffff"))).toThrow(/too large/);
    expect(() => decodeCbor(Uint8Array.from([...new Array(12).fill(0x81), 0x00]))).toThrow(/too deeply/);
  });
});

describe("authenticator data", () => {
  it("reads the flags and the counter", () => {
    const a = parseAuthenticatorData(authData("localhost", 0x1d, 258));
    expect(a).toMatchObject({ userPresent: true, userVerified: true, backupEligible: true, backedUp: true, hasAttestedCredential: false, signCount: 258 });
    expect(Buffer.from(a.rpIdHash).equals(Buffer.from(sha256("localhost")))).toBe(true);
    const b = parseAuthenticatorData(authData("localhost", 0x01));
    expect(b).toMatchObject({ userPresent: true, userVerified: false, backupEligible: false, backedUp: false, signCount: 0 });
  });

  it("reads a new credential's id and COSE key", () => {
    const k = newKey();
    const id = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
    const a = parseAuthenticatorData(authData("localhost", 0x45, 0, { credentialId: id, cose: cose(k) }));
    expect(a.hasAttestedCredential).toBe(true);
    expect(a.attested!.credentialId).toEqual(id);
    expect(a.attested!.publicKey.get(-2)).toEqual(k.x);
  });

  it("refuses data that is cut short", () => {
    expect(() => parseAuthenticatorData(new Uint8Array(36))).toThrow(/too short/);
    const k = newKey();
    const full = authData("localhost", 0x45, 0, { credentialId: new Uint8Array(16), cose: cose(k) });
    expect(() => parseAuthenticatorData(full.slice(0, 50))).toThrow(/cut short/);
    expect(() => parseAuthenticatorData(full.slice(0, 60))).toThrow(/cut short/);
    expect(() => parseAuthenticatorData(full.slice(0, 80))).toThrow(/ends too early/);
  });
});

describe("attestation object fallback", () => {
  const id = Uint8Array.from({ length: 32 }, (_, i) => 200 - i);

  it("finds the public key a browser would have exported, for the common formats", () => {
    for (const [fmt, stmt] of [
      ["none", new Map()],
      ["packed", new Map<string, unknown>([["alg", -7], ["sig", new Uint8Array(71).fill(9)], ["x5c", [new Uint8Array(600).fill(3)]]])],
      ["apple", new Map<string, unknown>([["x5c", [new Uint8Array(400).fill(1), new Uint8Array(300).fill(2)]]])],
    ] as [string, Map<string, unknown>][]) {
      const k = newKey();
      const got = publicKeyFromAttestation(attestationObject(authData("localhost", 0x45, 0, { credentialId: id, cose: cose(k) }), fmt, stmt));
      expect(got.format).toBe(fmt);
      expect(got.point, fmt).toEqual(k.point);
      expect(got.credentialId).toEqual(id);
      expect(got.algorithm).toBe(-7);
      expect(got.keyType).toBe(2);
      expect(got.curve).toBe(1);
      // the same key as getPublicKey()'s SPKI gives
      expect(p256PointFromSpki(k.spki)).toEqual(k.point);
    }
  });

  it("puts back leading zeros a coordinate lost", () => {
    const x = new Uint8Array(31).fill(7);
    const y = new Uint8Array(32).fill(9);
    const got = publicKeyFromAttestation(attestationObject(authData("localhost", 0x45, 0, { credentialId: id, cose: cose({ x, y }) })));
    expect(got.point).toEqual(Uint8Array.from([4, 0, ...x, ...y]));
  });

  it("refuses an attestation it cannot read", () => {
    const k = newKey();
    expect(() => publicKeyFromAttestation(Uint8Array.from(cbor([1, 2])))).toThrow(/not a CBOR map/);
    expect(() => publicKeyFromAttestation(Uint8Array.from(cbor(new Map([["fmt", "none"]]))))).toThrow(/no format or authenticator data/);
    expect(() => publicKeyFromAttestation(attestationObject(authData("localhost", 0x01)))).toThrow(/no new credential/);
    const noXy = new Map<number, unknown>([[1, 2], [3, -7], [-1, 1]]);
    expect(() => publicKeyFromAttestation(attestationObject(authData("localhost", 0x45, 0, { credentialId: id, cose: noXy })))).toThrow(/no x and y/);
    expect(() => publicKeyFromAttestation(attestationObject(authData("localhost", 0x45, 0, { credentialId: id, cose: cose({ x: new Uint8Array(33), y: k.y }) })))).toThrow(/longer than 32/);
  });
});

describe("the public key as the contract wants it", () => {
  it("takes the P-256 point out of an SPKI and refuses other keys", () => {
    const k = newKey();
    expect(p256PointFromSpki(k.spki)).toEqual(k.point);
    expect(() => p256PointFromSpki(k.spki.slice(1))).toThrow(/not a P-256/);
    expect(() => p256PointFromSpki(new Uint8Array(91))).toThrow(/not a P-256/);
    const rsa = new Uint8Array(new Uint8Array(generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey.export({ type: "spki", format: "der" })));
    expect(() => p256PointFromSpki(rsa)).toThrow(/not a P-256/);
    const compressed = Uint8Array.from([...k.spki.slice(0, 26), 0x02, ...k.x]);
    expect(() => p256PointFromSpki(compressed)).toThrow(/not a P-256/);
  });

  it("knows a point on the curve from one that is not", () => {
    for (let i = 0; i < 20; i++) expect(isOnP256Curve(newKey().point)).toBe(true);
    const k = newKey();
    const off = Uint8Array.from(k.point);
    off[64] = off[64]! ^ 1;
    expect(isOnP256Curve(off)).toBe(false);
    expect(isOnP256Curve(k.point.slice(0, 64))).toBe(false);
    expect(isOnP256Curve(Uint8Array.from([2, ...k.point.slice(1)]))).toBe(false);
    expect(isOnP256Curve(new Uint8Array(65).fill(0xff))).toBe(false);
  });

  it("reads the key from getPublicKey() when the browser has it", () => {
    const k = newKey();
    const got = extractPasskeyPublicKey({ spki: k.spki, algorithm: -7 });
    expect(got).toEqual({ point: k.point, source: "getPublicKey", algorithm: -7 });
    expect(extractPasskeyPublicKey({ spki: k.spki }).algorithm).toBeUndefined();
  });

  it("falls back to the attestation object when getPublicKey() is missing, and agrees with it", () => {
    const k = newKey();
    const att = attestationObject(authData("localhost", 0x45, 0, { credentialId: new Uint8Array(20), cose: cose(k) }));
    const fallback = extractPasskeyPublicKey({ attestationObject: att });
    expect(fallback).toEqual({ point: k.point, source: "attestationObject", algorithm: -7 });
    expect(fallback.point).toEqual(extractPasskeyPublicKey({ spki: k.spki }).point);
  });

  it("falls back when getPublicKey() gives something unusable", () => {
    const k = newKey();
    const att = attestationObject(authData("localhost", 0x45, 0, { credentialId: new Uint8Array(20), cose: cose(k) }));
    const got = extractPasskeyPublicKey({ spki: new Uint8Array(91), attestationObject: att });
    expect(got.source).toBe("attestationObject");
    expect(got.point).toEqual(k.point);
  });

  it("requires ES256 when the browser says which algorithm it used", () => {
    const k = newKey();
    expect(() => extractPasskeyPublicKey({ spki: k.spki, algorithm: -257 })).toThrow(ExplainedError);
    try {
      extractPasskeyPublicKey({ spki: k.spki, algorithm: -257 });
    } catch (e) {
      const x = (e as ExplainedError).explained;
      expect(x.code).toBe("wrong-algorithm");
      expect(x.message).toContain("-257");
      expect(x.message).toContain("ES256");
    }
    const rsaCose = attestationObject(authData("localhost", 0x45, 0, { credentialId: new Uint8Array(20), cose: cose(k, { 3: -257 }) }));
    expect(() => extractPasskeyPublicKey({ attestationObject: rsaCose })).toThrow(/ES256/);
  });

  it("refuses a key that is not P-256, or not on the curve", () => {
    const k = newKey();
    const rsaType = attestationObject(authData("localhost", 0x45, 0, { credentialId: new Uint8Array(20), cose: cose(k, { 1: 3 }) }));
    expect(() => extractPasskeyPublicKey({ attestationObject: rsaType })).toThrow(/could not be read/);
    const y = Uint8Array.from(k.y);
    y[31] = y[31]! ^ 1;
    const off = attestationObject(authData("localhost", 0x45, 0, { credentialId: new Uint8Array(20), cose: cose({ x: k.x, y }) }));
    try {
      extractPasskeyPublicKey({ attestationObject: off });
      throw new Error("should have refused");
    } catch (e) {
      expect((e as ExplainedError).explained.code).toBe("bad-public-key");
      expect((e as ExplainedError).explained.detail).toContain("not on the P-256 curve");
    }
    expect(() => extractPasskeyPublicKey({ attestationObject: Uint8Array.from([0xff]) })).toThrow(/could not be read/);
  });

  it("says so when the browser gave no key at all", () => {
    try {
      extractPasskeyPublicKey({});
      throw new Error("should have refused");
    } catch (e) {
      expect((e as ExplainedError).explained.code).toBe("no-public-key");
      expect((e as ExplainedError).message).toContain("cannot export the passkey's public key");
    }
  });

  it("converts hex both ways", () => {
    expect(bytesToHex(Uint8Array.from([0, 1, 254, 255]))).toBe("0001feff");
    expect(hexToBytes("0x0001feff")).toEqual(Uint8Array.from([0, 1, 254, 255]));
    expect(() => hexToBytes("abc")).toThrow();
    expect(() => hexToBytes("zz")).toThrow();
  });
});

// ----- 4. checking a sign-in -------------------------------------------------------------------------

describe("checking a sign-in in the browser", () => {
  const rpId = "quiet-river-lamp.trycloudflare.com";
  const origin = `https://${rpId}`;
  const challenge = Uint8Array.from({ length: 32 }, (_, i) => i * 7);
  const input = (k: ReturnType<typeof newKey>, s: ReturnType<typeof signIn>) => ({ ...s, publicKey: k.point, challenge, rpId, origin });

  it("accepts a low-s signature and sees nothing to flip", async () => {
    const k = newKey();
    const r = await analyseAssertion(input(k, signIn(k.privateKey, { rpId, origin, challenge, flags: 0x01 })));
    expect(r).toMatchObject({ userPresent: true, userVerified: false, highS: false, originalVerifies: true, normalisedVerifies: true, rpIdHashMatches: true });
    const verified = await analyseAssertion(input(k, signIn(k.privateKey, { rpId, origin, challenge, flags: 0x05 })));
    expect(verified).toMatchObject({ userPresent: true, userVerified: true });
    expect(r.clientData).toEqual({ typeOk: true, challengeOk: true, originOk: true, origin });
  });

  it("sees a high-s signature, flips it with lowS(), and the flipped one still verifies", async () => {
    const k = newKey();
    const s = signIn(k.privateKey, { rpId, origin, challenge, flags: 0x1d, counter: 3, high: true });
    expect(big(s.raw.slice(32)) > N >> 1n).toBe(true); // the test really made a high s
    const r = await analyseAssertion(input(k, s));
    expect(r.highS).toBe(true);
    expect(r.originalVerifies).toBe(true);
    expect(r.normalisedVerifies).toBe(true);
    expect(r).toMatchObject({ userVerified: true, backupEligible: true, backedUp: true, signCount: 3 });
  });

  it("reports both outcomes across many real signatures (about half are high-s)", async () => {
    const k = newKey();
    let high = 0;
    for (let i = 0; i < 24; i++) {
      // sign() picks a fresh random nonce each time, as a real authenticator does; use the DER as it comes, no forcing
      const auth = authData(rpId, 0x05);
      const cd = new TextEncoder().encode(JSON.stringify({ type: "webauthn.get", challenge: toBase64Url(challenge), origin }));
      const der = new Uint8Array(sign("sha256", Uint8Array.from([...auth, ...sha256(cd)]), { key: k.privateKey, dsaEncoding: "der" }));
      const r = await analyseAssertion({ authenticatorData: auth, clientDataJson: cd, signature: der, publicKey: k.point, challenge, rpId, origin });
      expect(r.originalVerifies && r.normalisedVerifies).toBe(true);
      if (r.highS) high++;
    }
    expect(high).toBeGreaterThan(0);
    expect(high).toBeLessThan(24);
  });

  it("fails a signature made for different data, or by another key", async () => {
    const k = newKey();
    const s = signIn(k.privateKey, { rpId, origin, challenge });
    const tampered = Uint8Array.from(s.authenticatorData);
    tampered[33] = 9;
    const a = await analyseAssertion({ ...input(k, s), authenticatorData: tampered });
    expect(a.originalVerifies).toBe(false);
    expect(a.normalisedVerifies).toBe(false);
    const other = await analyseAssertion(input(newKey(), s));
    expect(other.originalVerifies).toBe(false);
    expect(await verifyEs256({ publicKey: k.point, authenticatorData: s.authenticatorData, clientDataJson: s.clientDataJson, signature: s.raw })).toBe(true);
  });

  it("flags a wrong passkey ID, origin or challenge", async () => {
    const k = newKey();
    const s = signIn(k.privateKey, { rpId, origin, challenge });
    expect((await analyseAssertion({ ...input(k, s), rpId: "localhost" })).rpIdHashMatches).toBe(false);
    expect((await analyseAssertion({ ...input(k, s), origin: "https://elsewhere.example" })).clientData.originOk).toBe(false);
    const wrongChallenge = await analyseAssertion({ ...input(k, s), challenge: new Uint8Array(32) });
    expect(wrongChallenge.clientData.challengeOk).toBe(false);
    expect(wrongChallenge.originalVerifies).toBe(true); // the signature itself is fine
    const junk = await analyseAssertion({ ...input(k, s), clientDataJson: new TextEncoder().encode("not json") });
    expect(junk.clientData).toEqual({ typeOk: false, challengeOk: false, originOk: false, origin: undefined });
    expect(junk.originalVerifies).toBe(false);
  });

  it("refuses a signature that is not DER", async () => {
    const k = newKey();
    const s = signIn(k.privateKey, { rpId, origin, challenge });
    await expect(analyseAssertion({ ...input(k, s), signature: Uint8Array.from([1, 2, 3]) })).rejects.toThrow(/bad DER/);
  });
});

// ----- 5. the phone check page -----------------------------------------------------------------------

describe("location text", () => {
  it("rounds to 3 decimals and never prints a negative zero", () => {
    const s = summariseLocation({ latitude: 6.52437, longitude: -0.0004, accuracy: 12.4 }, 1234);
    expect(s).toMatchObject({ latitude: "6.524", longitude: "0.000", accuracyText: "12 m", accuracyMeters: 12, seconds: "1.2", quality: "good" });
    expect(summariseLocation({ latitude: -33.8688, longitude: 151.2093, accuracy: 5 }, 0)).toMatchObject({ latitude: "-33.869", longitude: "151.209", seconds: "0.0" });
  });
  it("grades the accuracy as a rough guide", () => {
    const q = (m: number) => summariseLocation({ latitude: 0, longitude: 0, accuracy: m }, 0).quality;
    expect([q(5), q(30), q(31), q(100), q(101), q(2500)]).toEqual(["good", "good", "fair", "fair", "poor", "poor"]);
    const none = summariseLocation({ latitude: 0, longitude: 0, accuracy: NaN }, 0);
    expect(none).toMatchObject({ accuracyMeters: null, accuracyText: "not reported", quality: "poor" });
    expect(summariseLocation({ latitude: 0, longitude: 0, accuracy: 900 }, 0).note).toContain("not GPS");
  });
});

describe("blank picture test", () => {
  const frame = (n: number, rgb: [number, number, number]) => Uint8ClampedArray.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 255 : rgb[i % 4]!));
  it("calls an all-black frame blank and a dark or bright one not blank", () => {
    expect(looksBlank(frame(100, [0, 0, 0]))).toEqual({ blank: true, averageBrightness: 0, brightest: 0 });
    expect(looksBlank(frame(100, [3, 4, 5])).blank).toBe(true);
    expect(looksBlank(frame(100, [20, 22, 25])).blank).toBe(false);
    expect(looksBlank(frame(100, [0, 255, 0]))).toMatchObject({ blank: false, averageBrightness: 150, brightest: 255 });
    expect(looksBlank(new Uint8ClampedArray(0)).blank).toBe(true);
  });
  it("can sample every n-th pixel", () => {
    const px = frame(100, [0, 0, 0]);
    px[4 * 50] = 255; // one lit pixel, number 50
    expect(looksBlank(px, 1).blank).toBe(false);
    expect(looksBlank(px, 7).blank).toBe(true); // 50 is not a multiple of 7: skipped
    expect(looksBlank(px, 10).blank).toBe(false);
  });
});

describe("the copied report", () => {
  it("gives a section one word", () => {
    expect(sectionVerdict(null)).toBe("not-run");
    expect(sectionVerdict([])).toBe("pass");
    expect(sectionVerdict([{ verdict: "pass", label: "a" }, { verdict: "info", label: "b" }])).toBe("pass");
    expect(sectionVerdict([{ verdict: "pass", label: "a" }, { verdict: "warn", label: "b" }])).toBe("warn");
    expect(sectionVerdict([{ verdict: "warn", label: "a" }, { verdict: "fail", label: "b" }, { verdict: "pass", label: "c" }])).toBe("fail");
  });

  it("writes plain text a person can paste", () => {
    const text = formatReport(
      [
        { title: "This page", lines: [{ verdict: "pass", label: "Secure page", value: "yes" }, { verdict: "info", label: "Browser", value: "Safari" }] },
        { title: "Passkey", lines: [{ verdict: "fail", label: "Passkey made", note: "The passkey request was cancelled or timed out.", detail: "NotAllowedError: nope" }] },
        { title: "Camera", lines: null },
      ],
      { when: "2026-12-25 15:00 UTC", page: "https://x.trycloudflare.com/#/phone-check" },
    );
    expect(text).toBe(
      [
        "Landed phone check",
        "2026-12-25 15:00 UTC",
        "https://x.trycloudflare.com/#/phone-check",
        "",
        "== This page ==",
        "[PASS] Secure page: yes",
        "[INFO] Browser: Safari",
        "",
        "== Passkey ==",
        "[FAIL] Passkey made",
        "       The passkey request was cancelled or timed out.",
        "       Browser said: NotAllowedError: nope",
        "",
        "== Camera ==",
        "Not run.",
        "",
      ].join("\n"),
    );
  });
});

// ----- the tunnel for a real phone: scripts/phone.ts ---------------------------------------------------
// These sit in this file because vitest only looks under packages/ and services/. They use sample text written
// from what the tools are documented to print, NOT output captured from a real run, and they open nothing.

describe("scripts/phone.ts: reading a tunnel tool's output", () => {
  const CLOUDFLARED = [
    "2026-12-25T16:00:00Z INF Thank you for trying Cloudflare Tunnel. Doing so, without a Cloudflare account, is a quick way to experiment and try it out. However, be aware that these account-less Tunnels have no uptime guarantee, are subject to the Cloudflare Online Services Terms of Use (https://www.cloudflare.com/website-terms/), and Cloudflare reserves the right to investigate your use of Tunnels for violations of such terms. If you intend to use Tunnels in production you should use a pre-created named tunnel by following: https://developers.cloudflare.com/cloudflare-one/connections/connect-apps",
    "2026-12-25T16:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...",
    "2026-12-25T16:00:02Z INF +--------------------------------------------------------------------------------------------+",
    "2026-12-25T16:00:02Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |",
    "2026-12-25T16:00:02Z INF |  https://quiet-river-lamp-sunset.trycloudflare.com                                         |",
    "2026-12-25T16:00:02Z INF +--------------------------------------------------------------------------------------------+",
    "2026-12-25T16:00:02Z INF Version 2026.9.0",
  ].join("\n");

  it("finds the cloudflared address and nothing else on cloudflare.com", () => {
    expect(parseCloudflaredUrl(CLOUDFLARED)).toBe("https://quiet-river-lamp-sunset.trycloudflare.com");
    expect(parseTunnelUrl("cloudflared", CLOUDFLARED)).toBe("https://quiet-river-lamp-sunset.trycloudflare.com");
  });
  it("is not fooled by the terms link, the docs link, or cloudflared naming its own API", () => {
    const before = CLOUDFLARED.split("\n").slice(0, 2).join("\n");
    expect(parseCloudflaredUrl(before)).toBeNull();
    const err = `ERR failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com: no such host`;
    expect(parseCloudflaredUrl(err)).toBeNull();
    expect(parseCloudflaredUrl(`${err}\n${CLOUDFLARED}`)).toBe("https://quiet-river-lamp-sunset.trycloudflare.com");
  });
  it("copes with colour codes, capitals, a trailing slash and a half-printed line", () => {
    expect(parseCloudflaredUrl("\u001b[32mINF\u001b[0m |  HTTPS://Quiet-River.TryCloudflare.com/  |")).toBe("https://quiet-river.trycloudflare.com");
    expect(parseCloudflaredUrl("INF |  https://quiet-river-lamp")).toBeNull(); // the rest has not arrived yet
    expect(parseCloudflaredUrl("INF |  https://quiet-river-lamp.trycloudflare.com")).toBe("https://quiet-river-lamp.trycloudflare.com");
    expect(parseCloudflaredUrl("")).toBeNull();
  });

  const LHR_SAME_LINE = [
    "Pseudo-terminal will not be allocated because stdin is not a terminal.",
    "",
    "===============================================================================",
    "Welcome to localhost.run!",
    "",
    "Follow your tunnel at https://admin.localhost.run/#/7f3a-0001 and read the docs at https://localhost.run/docs/.",
    "===============================================================================",
    "",
    "a1b2c3d4e5f6.lhr.life tunneled with tls termination, https://a1b2c3d4e5f6.lhr.life",
    "create an account and add your key for a custom domain",
  ].join("\n");

  it("finds the localhost.run address and skips its admin and docs pages", () => {
    expect(parseLocalhostRunUrl(LHR_SAME_LINE)).toBe("https://a1b2c3d4e5f6.lhr.life");
    expect(parseTunnelUrl("ssh", LHR_SAME_LINE)).toBe("https://a1b2c3d4e5f6.lhr.life");
  });
  it("finds it when the address is on the next line, as on the site's own example", () => {
    const text = "Welcome to localhost.run! \n\na1b2c3d4e5f6.lhr.life tunneled with tls termination, \nhttps://a1b2c3d4e5f6.lhr.life\n\nGET  /  200  12ms";
    expect(parseLocalhostRunUrl(text)).toBe("https://a1b2c3d4e5f6.lhr.life");
  });
  it("finds the older wording, and an address on the older domain", () => {
    expect(parseLocalhostRunUrl("Connect to http://abc123.localhost.run or https://abc123.localhost.run")).toBe("https://abc123.localhost.run");
    expect(parseLocalhostRunUrl("\u001b[1mConnect to http://x1.lhr.life or https://x1.lhr.life\u001b[0m\r\n")).toBe("https://x1.lhr.life");
  });
  it("falls back to any lhr.life address, and never takes localhost.run's own pages", () => {
    expect(parseLocalhostRunUrl("your url is https://zz9.lhr.life now")).toBe("https://zz9.lhr.life");
    expect(parseLocalhostRunUrl("tunneled with tls termination, https://admin.localhost.run/x")).toBeNull();
    expect(parseLocalhostRunUrl("see https://localhost.run/docs/ and https://admin.localhost.run/ and https://nextfe.localhost.run/docs/")).toBeNull();
    expect(parseLocalhostRunUrl("Welcome to localhost.run!")).toBeNull();
    expect(parseLocalhostRunUrl("")).toBeNull();
  });
  it("strips colour codes", () => {
    expect(stripAnsi("\u001b[47m\u001b[30mhi\u001b[0m \u001b]0;title\u0007there")).toBe("hi there");
  });
});

describe("scripts/phone.ts: choosing the tool", () => {
  it("prefers cloudflared, with the command the task names", () => {
    const p = planTunnel({ cloudflared: true, ssh: true }, 4000)!;
    expect(p.tool).toBe("cloudflared");
    expect([p.command, ...p.args]).toEqual(["cloudflared", "tunnel", "--url", "http://localhost:4000", "--no-autoupdate"]);
  });
  it("falls back to ssh to localhost.run, with the same options plus batch mode and keep-alive", () => {
    const p = planTunnel({ cloudflared: false, ssh: true }, 4000)!;
    expect(p.tool).toBe("ssh");
    expect(p.command).toBe("ssh");
    expect(p.args).toEqual(["-o", "StrictHostKeyChecking=accept-new", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=30", "-R", "80:localhost:4000", "nokey@localhost.run"]);
  });
  it("uses the port it is given, and gives nothing when there is no tool", () => {
    expect(planTunnel({ ssh: true }, 4321)!.args).toContain("80:localhost:4321");
    expect(planTunnel({ cloudflared: true }, 4321)!.args).toContain("http://localhost:4321");
    expect(planTunnel({ cloudflared: false, ssh: false })).toBeNull();
    expect(planTunnel({})).toBeNull();
  });
  it("finds a tool on the PATH only if it is an executable file, and the first one wins", () => {
    const a = mkdtempSync(join(tmpdir(), "landed-phone-a-"));
    const b = mkdtempSync(join(tmpdir(), "landed-phone-b-"));
    tmpDirs.push(a, b);
    writeFileSync(join(a, "cloudflared"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(b, "cloudflared"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(a, "ssh"), "not executable", { mode: 0o644 });
    mkdirSync(join(b, "ssh"));
    expect(findOnPath("cloudflared", `${a}${delimiter}${b}`)).toBe(join(a, "cloudflared"));
    expect(findOnPath("cloudflared", `${b}${delimiter}${a}`)).toBe(join(b, "cloudflared"));
    expect(findOnPath("ssh", `${a}${delimiter}${b}`)).toBeNull(); // a file that cannot run, and a folder
    expect(findOnPath("cloudflared", "")).toBeNull();
    expect(findOnPath("cloudflared", undefined)).toBeNull();
    expect(detectTools(a)).toEqual({ cloudflared: true, ssh: false });
    expect(detectTools(join(a, "nowhere"))).toEqual({ cloudflared: false, ssh: false });
  });
});

describe("scripts/phone.ts: arguments and text", () => {
  it("reads the options", () => {
    expect(parseArgs([])).toEqual({ yes: false, port: 4000, waitSeconds: 60, help: false });
    expect(parseArgs(["--yes"]).yes).toBe(true);
    expect(parseArgs(["-y"]).yes).toBe(true);
    expect(parseArgs(["--port", "4010"]).port).toBe(4010);
    expect(parseArgs(["--port=4011"]).port).toBe(4011);
    expect(parseArgs(["--wait", "5"]).waitSeconds).toBe(5);
    expect(parseArgs(["--wait=0"]).waitSeconds).toBe(0);
    expect(parseArgs(["--no-wait"]).waitSeconds).toBe(0);
    expect(parseArgs(["-h"]).help).toBe(true);
    expect(parseArgs(["--yes", "--no-wait", "--port", "4999"])).toEqual({ yes: true, port: 4999, waitSeconds: 0, help: false });
  });
  it("refuses what it cannot read", () => {
    expect(parseArgs(["--port", "abc"]).error).toMatch(/--port/);
    expect(parseArgs(["--port", "70000"]).error).toMatch(/--port/);
    expect(parseArgs(["--port"]).error).toMatch(/--port/);
    expect(parseArgs(["--wait", "-3"]).error).toMatch(/--wait/);
    expect(parseArgs(["--wait", "soon"]).error).toMatch(/--wait/);
    expect(parseArgs(["--bogus"]).error).toContain("--bogus");
  });
  it("warns before anything is opened", () => {
    const text = tunnelWarning(planTunnel({ cloudflared: true }, 4000)!, 4000);
    expect(text).toMatch(/Anyone who has the link/);
    expect(text).toMatch(/Ctrl-C/);
    expect(text).toMatch(/TESTNET/);
    expect(text).toMatch(/simulated/);
    expect(text).toMatch(/can see the traffic/);
    expect(text).toMatch(/Passkeys belong to the address/);
    expect(text).not.toContain("known_hosts");
    expect(tunnelWarning(planTunnel({ ssh: true }, 4000)!, 4000)).toContain("known_hosts");
  });
  it("says how to install a tool, and says nothing is installed for you", () => {
    const h = installHelp();
    expect(h).toContain("cloudflared");
    expect(h).toContain("ssh");
    expect(h).toContain("never installs");
  });
  it("builds the phone check address", () => {
    expect(phoneCheckUrl("https://x.trycloudflare.com")).toBe("https://x.trycloudflare.com/#/phone-check");
    expect(phoneCheckUrl("https://x.trycloudflare.com/")).toBe("https://x.trycloudflare.com/#/phone-check");
  });
  it("draws a QR code in black on white, whatever the terminal's colours", async () => {
    const qr = (await terminalQr("https://quiet-river-lamp.trycloudflare.com/#/phone-check"))!;
    expect(qr, "needs the qrcode package: run npm install").toBeTruthy();
    expect(qr.split("\n").length).toBeGreaterThan(15);
    expect(qr).toContain("\u001b[47m"); // a white background
    expect(qr).toContain("\u001b[30m"); // black modules
    expect(qr).toMatch(/[▀▄█]/);
  });
});

describe("scripts/phone.ts: waiting for the new address", () => {
  const ok = () => new Response("{}", { status: 200 });
  const sleepNow = async () => undefined;
  const dns = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });

  it("keeps asking until /health answers", async () => {
    const urls: string[] = [];
    let n = 0;
    const fetchFn = (async (u: string) => {
      urls.push(u);
      if (++n < 3) throw dns();
      return ok();
    }) as unknown as typeof fetch;
    const waited: number[] = [];
    const r = await waitForHealth("https://x.trycloudflare.com/", { timeoutMs: 10_000, intervalMs: 7, fetchFn, sleepFn: async (ms) => void waited.push(ms) });
    expect(r).toEqual({ ok: true, tries: 3 });
    expect(urls).toEqual(Array(3).fill("https://x.trycloudflare.com/health"));
    expect(waited).toEqual([7, 7]);
  });
  it("is not satisfied by an error page, only by a good answer", async () => {
    let n = 0;
    const fetchFn = (async () => (++n < 3 ? new Response("bad gateway", { status: 502 }) : ok())) as unknown as typeof fetch;
    expect(await waitForHealth("https://x.lhr.life", { timeoutMs: 10_000, intervalMs: 1, fetchFn, sleepFn: sleepNow })).toEqual({ ok: true, tries: 3 });
  });
  it("gives up after the time, and says why", async () => {
    const r = await waitForHealth("https://x.trycloudflare.com", { timeoutMs: 40, intervalMs: 8, fetchFn: (async () => { throw dns(); }) as unknown as typeof fetch });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.tries).toBeGreaterThan(1);
      expect(r.last).toContain("ENOTFOUND");
      expect(r.last).toContain("DNS");
    }
    const bad = await waitForHealth("https://x.lhr.life", { timeoutMs: 20, intervalMs: 5, fetchFn: (async () => new Response("", { status: 530 })) as unknown as typeof fetch });
    expect(bad).toMatchObject({ ok: false, last: "the address answered with HTTP 530" });
  });
  it("stops at once when the person pressed Ctrl-C", async () => {
    let calls = 0;
    const r = await waitForHealth("https://x.lhr.life", { timeoutMs: 60_000, intervalMs: 5, fetchFn: (async () => { calls++; throw dns(); }) as unknown as typeof fetch, sleepFn: sleepNow, cancelled: () => calls >= 2 });
    expect(r).toMatchObject({ ok: false, last: "cancelled" });
    expect(calls).toBe(2);
  });
  it("describes request failures in words", () => {
    expect(describeFetchError(dns())).toContain("DNS");
    expect(describeFetchError(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }))).toContain("refused");
    expect(describeFetchError(Object.assign(new Error("x"), { name: "TimeoutError" }))).toContain("5 seconds");
    expect(describeFetchError(new Error("boom"))).toBe("boom");
    expect(describeFetchError("odd")).toBe("odd");
  });
  it("asks the demo's own /health the way ./landed status does", async () => {
    const seen: string[] = [];
    const up = (async (u: string) => (seen.push(u), ok())) as unknown as typeof fetch;
    expect(await landedIsRunning(4000, up)).toBe(true);
    expect(seen).toEqual(["http://localhost:4000/health"]);
    expect(await landedIsRunning(4000, (async () => new Response("", { status: 500 })) as unknown as typeof fetch)).toBe(false);
    expect(await landedIsRunning(4000, (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch)).toBe(false);
  });
});
