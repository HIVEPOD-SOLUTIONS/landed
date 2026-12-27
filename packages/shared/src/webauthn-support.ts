// Support for passkeys (WebAuthn), the camera and location on a REAL phone.
//
// Pure and browser-safe: no DOM, no node:*. Every function takes plain values, so it is tested in
// Node (packages/shared/test/webauthn-support.test.ts). The web app reads the page's facts from
// `window` and hands them in (apps/web/src/secure.ts).
//
// NOT YET RUN ON A REAL PHONE. This is checked with Node's crypto and, in the web app, with Chrome's
// software authenticator and fake camera. The error texts, the secure-page rules and the attestation
// fallback follow the specifications (WebAuthn, CTAP2 canonical CBOR, RFC 8152 COSE) and what browsers
// are documented to do. A real device can still surprise us: apps/web/src/PhoneCheck.tsx exists to find out.
//
//   1. Why a feature is unavailable on this page (not a secure page, an IP address, no API).
//   2. Plain-language text for the errors browsers throw.
//   3. Reading a new passkey's public key, with a fallback that reads the attestation data (CBOR).
//   4. Checking a sign-in the way the contract will, in the browser (WebCrypto).
//   5. Small helpers for the phone check page: location text, a blank-picture test, the copied report.

import { derToRaw, lowS, spkiToUncompressed, toBase64Url } from "./passkey.js";

// ---------------------------------------------------------------------------------------------
// 1. Why a feature is unavailable on this page
// ---------------------------------------------------------------------------------------------

/** What the page can see about itself. The web app fills this from `window`; tests fill it by hand. */
export interface WebEnv {
  isSecureContext: boolean;
  /** location.protocol, for example "https:" */
  protocol: string;
  /** location.hostname. An IPv6 address keeps its brackets, as the browser writes it. */
  hostname: string;
  hasPublicKeyCredential: boolean;
  hasCredentials: boolean;
  hasMediaDevices: boolean;
  hasGetUserMedia: boolean;
  hasGeolocation: boolean;
}

/** A problem with the page itself: what is wrong and what to do. */
export interface Problem {
  /** A short word for logs and tests. */
  code: string;
  /** What is wrong, in plain words. */
  message: string;
  /** What to do next. */
  next: string;
  /** `message` and `next` together, ready for a notice. */
  text: string;
}

const problem = (code: string, message: string, next: string): Problem => ({ code, message, next, text: `${message} ${next}` });

/** An IPv4 or IPv6 address (as `location.hostname` writes it), not a name. */
export function isIpAddress(host: string): boolean {
  const h = host.trim();
  if (h.startsWith("[") || h.includes(":")) return true;
  const parts = h.split(".");
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

/** 127.x.x.x or ::1: the computer itself, written as a number. */
export function isLoopbackIp(host: string): boolean {
  const h = host.trim();
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) || h === "[::1]" || h === "::1";
}

/** `localhost` and `*.localhost`: browsers treat these as secure and accept them as a passkey ID. */
export function isLocalhostName(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === "localhost" || h.endsWith(".localhost");
}

const HTTPS_HINT = "Open Landed at its https address. On the computer that runs it, http://localhost:4000 also works. Developers: run ./landed phone.";
const WHERE = (env: WebEnv): string => (env.protocol === "http:" ? `plain http at ${env.hostname}` : `${env.protocol.replace(/:$/, "") || "an unknown scheme"} at ${env.hostname}`);

/** Why passkeys cannot work on this page, or null when nothing in the page itself stops them. */
export function passkeyProblem(env: WebEnv): Problem | null {
  const ip = isIpAddress(env.hostname);
  if (!env.isSecureContext) {
    if (ip) {
      return problem(
        "insecure-ip",
        `Passkeys do not work on this page. It is not secure (${WHERE(env)}), and an IP number cannot be used for passkeys even on a secure page.`,
        "Open Landed at an https address with a name, not a number. Developers: run ./landed phone.",
      );
    }
    return problem("insecure-context", `Passkeys do not work on this page, because it is not secure (${WHERE(env)}).`, HTTPS_HINT);
  }
  if (!env.hasPublicKeyCredential || !env.hasCredentials) {
    return problem(
      "no-passkey-api",
      "This browser does not offer passkeys to web pages.",
      "Use a current Chrome, Safari, Edge or Firefox, and open the link in that browser itself, not inside another app.",
    );
  }
  if (ip) {
    return problem(
      "ip-address",
      `Passkeys cannot be tied to an IP number such as ${env.hostname}.`,
      isLoopbackIp(env.hostname) ? "Open http://localhost:4000 instead." : "Open Landed at an address with a name, for example the https link from ./landed phone.",
    );
  }
  return null;
}

/** Why the camera cannot open on this page, or null. */
export function cameraProblem(env: WebEnv): Problem | null {
  if (!env.isSecureContext) return problem("insecure-context", `The camera does not work on this page, because it is not secure (${WHERE(env)}).`, HTTPS_HINT);
  if (!env.hasMediaDevices || !env.hasGetUserMedia) {
    return problem("no-camera-api", "This browser cannot open the camera from a web page.", "Use a current Chrome, Safari or Firefox, and open the link in that browser itself, not inside another app.");
  }
  return null;
}

/** Why location cannot be read on this page, or null. */
export function locationProblem(env: WebEnv): Problem | null {
  if (!env.isSecureContext) return problem("insecure-context", `Location does not work on this page, because it is not secure (${WHERE(env)}).`, HTTPS_HINT);
  if (!env.hasGeolocation) return problem("no-location-api", "This browser cannot give a web page the location.", "Use a current Chrome, Safari or Firefox, and open the link in that browser itself, not inside another app.");
  return null;
}

// ---------------------------------------------------------------------------------------------
// 2. Plain-language errors
// ---------------------------------------------------------------------------------------------

export type ErrorContext = "camera" | "passkey-create" | "passkey-sign" | "location";

/** An error turned into words a person can act on. */
export interface Explained extends Problem {
  /** The browser's own error name, for example NotAllowedError. Empty when there was none. */
  name: string;
  /** The browser's own words, short, for someone who reports the problem. */
  detail: string;
  /** The person said no, or the request timed out. Not a fault. */
  cancelled: boolean;
}

/** An Error whose message is already plain words. Pages that show `e.message` show the right text. */
export class ExplainedError extends Error {
  readonly explained: Explained;
  constructor(p: Problem & Partial<Pick<Explained, "name" | "detail" | "cancelled">>) {
    super(p.text);
    this.name = "ExplainedError";
    this.explained = { code: p.code, message: p.message, next: p.next, text: p.text, name: p.name ?? "", detail: p.detail ?? "", cancelled: p.cancelled ?? false };
  }
}

/** Older and vendor names for the same error. */
const ALIASES: Record<string, string> = {
  PermissionDeniedError: "NotAllowedError",
  DevicesNotFoundError: "NotFoundError",
  TrackStartError: "NotReadableError",
  SourceUnavailableError: "NotReadableError",
  HardwareUnavailableError: "NotReadableError",
  ConstraintNotSatisfiedError: "OverconstrainedError",
};

function nameOf(e: unknown): string {
  const n = e && typeof e === "object" && typeof (e as { name?: unknown }).name === "string" ? (e as { name: string }).name : "";
  return ALIASES[n] ?? n;
}

function messageOf(e: unknown): string {
  if (typeof e === "string") return e;
  return e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string" ? (e as { message: string }).message : "";
}

interface Entry {
  message: string;
  next: string;
  cancelled?: boolean;
}

const TRY_ANOTHER = "Try another phone or browser, or continue with a browser key.";
const IN_THE_BROWSER = "Use a current Chrome, Safari or Firefox, and open the link in that browser itself, not inside another app.";

const CAMERA: Record<string, Entry> = {
  NotAllowedError: { message: "The camera is blocked for this page.", next: "Allow the camera for this site in your browser's settings, then tap Open the camera again." },
  NotFoundError: { message: "No camera was found on this device.", next: "Plug one in, or use the test picture." },
  NotReadableError: { message: "The camera is busy or could not start.", next: "Close other apps and tabs that use the camera, then try again." },
  OverconstrainedError: { message: "This camera cannot do what Landed asked for.", next: "Try again. If it keeps failing, use the test picture." },
  AbortError: { message: "The camera stopped before it started.", next: "Try again." },
  InvalidStateError: { message: "The browser would not start the camera right now.", next: "Keep this page open in front, then try again." },
  TypeError: { message: "The browser could not use the camera settings.", next: "Update your browser and try again." },
  NotSupportedError: { message: "This browser cannot open the camera from a web page.", next: IN_THE_BROWSER },
  "*": { message: "The camera could not be started.", next: "Try again. If it keeps failing, use the test picture." },
};

const PASSKEY_CANCELLED = "The passkey request was cancelled or timed out.";
const APPROVE = "Try again, and approve with your fingerprint, face or PIN.";

const PASSKEY_CREATE: Record<string, Entry> = {
  NotAllowedError: { message: PASSKEY_CANCELLED, next: APPROVE, cancelled: true },
  InvalidStateError: { message: "This device already has a passkey for this account.", next: "Sign in with it instead of making a new one." },
  NotSupportedError: { message: "This device cannot make the kind of passkey Landed needs (ES256).", next: TRY_ANOTHER },
  ConstraintError: { message: "This device cannot keep a passkey that works without a user name.", next: TRY_ANOTHER },
  AbortError: { message: "The passkey request was stopped.", next: "Try again." },
  NotReadableError: { message: "The device could not make a passkey.", next: "Try again. If it keeps failing, restart the browser." },
  UnknownError: { message: "The device could not make a passkey.", next: "Try again. If it keeps failing, restart the browser." },
  TypeError: { message: "The browser rejected the passkey request.", next: "Update your browser and try again." },
  "*": { message: "The passkey could not be made.", next: "Try again." },
};

const PASSKEY_SIGN: Record<string, Entry> = {
  NotAllowedError: {
    message: `${PASSKEY_CANCELLED} Or this device has no passkey for this account.`,
    next: "Try again, and approve with your fingerprint, face or PIN. A passkey made at another address or on another device will not work here.",
    cancelled: true,
  },
  InvalidStateError: { message: "The passkey is not available right now.", next: "Try again." },
  NotSupportedError: { message: "This device cannot use that passkey.", next: "Sign in with another passkey, or continue with a browser key." },
  ConstraintError: { message: "This device cannot use that passkey.", next: "Sign in with another passkey, or continue with a browser key." },
  AbortError: { message: "The passkey request was stopped.", next: "Try again." },
  NotReadableError: { message: "The device could not use the passkey.", next: "Try again. If it keeps failing, restart the browser." },
  UnknownError: { message: "The device could not use the passkey.", next: "Try again. If it keeps failing, restart the browser." },
  TypeError: { message: "The browser rejected the passkey request.", next: "Update your browser and try again." },
  "*": { message: "The passkey could not be used.", next: "Try again." },
};

// GeolocationPositionError has a code, not a name: 1 denied, 2 unavailable, 3 timeout.
const LOCATION: Record<string, Entry> = {
  PermissionDenied: { message: "Location is blocked for this page.", next: "Allow location for this site in your browser's settings (and in the phone's settings for the browser), then try again." },
  PositionUnavailable: { message: "The phone could not work out where it is.", next: "Turn on location (GPS) on the phone, go near a window or outside, and try again." },
  Timeout: { message: "Finding the location took too long.", next: "Turn on location (GPS) on the phone, go near a window or outside, and try again." },
  "*": { message: "The location could not be read.", next: "Try again." },
};

function securityEntry(ctx: ErrorContext, env?: Pick<WebEnv, "hostname" | "isSecureContext">): Entry {
  const what = ctx === "camera" ? "the camera" : ctx === "location" ? "location" : "a passkey";
  let next = `Open Landed at its https address, in the browser itself and not inside another app, then try again.`;
  if (env && isIpAddress(env.hostname)) next = `Open Landed at an address with a name, not the number ${env.hostname}. Developers: run ./landed phone.`;
  else if (env && !env.isSecureContext) next = HTTPS_HINT;
  return { message: `The browser refused ${what} for this page, for security reasons.`, next };
}

function locationName(e: unknown): string {
  const code = e && typeof e === "object" ? (e as { code?: unknown }).code : undefined;
  if (code === 1) return "PermissionDenied";
  if (code === 2) return "PositionUnavailable";
  if (code === 3) return "Timeout";
  return "";
}

/** Turn something a browser threw into words a person can act on, with the next step. */
export function explainError(e: unknown, ctx: ErrorContext, env?: Pick<WebEnv, "hostname" | "isSecureContext">): Explained {
  if (e instanceof ExplainedError) return e.explained;
  const name = ctx === "location" ? locationName(e) || nameOf(e) : nameOf(e);
  const table = ctx === "camera" ? CAMERA : ctx === "passkey-create" ? PASSKEY_CREATE : ctx === "passkey-sign" ? PASSKEY_SIGN : LOCATION;
  const entry: Entry = name === "SecurityError" ? securityEntry(ctx, env) : (table[name] ?? table["*"]!);
  const raw = [nameOf(e) || (ctx === "location" && locationName(e) ? `code ${(e as { code: number }).code}` : ""), messageOf(e)].filter(Boolean).join(": ");
  return {
    code: name || "unknown",
    message: entry.message,
    next: entry.next,
    text: `${entry.message} ${entry.next}`,
    name: nameOf(e),
    detail: raw.length > 240 ? `${raw.slice(0, 237)}...` : raw,
    cancelled: entry.cancelled === true,
  };
}

// ---------------------------------------------------------------------------------------------
// 3. A new passkey's public key
// ---------------------------------------------------------------------------------------------

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export const bytesToHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function hexToBytes(s: string): Uint8Array {
  const clean = s.startsWith("0x") ? s.slice(2) : s;
  if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2 !== 0) throw new Error("not hex");
  return Uint8Array.from(clean.match(/../g) ?? [], (h) => parseInt(h, 16));
}

/**
 * A small CBOR reader: enough for the attestation object and the COSE key a passkey returns.
 * Authenticators use CTAP2 canonical CBOR, which has no indefinite lengths, so those are refused.
 * Returns the value and the offset just after it, so a caller can read what follows.
 * Maps come back as Map (keys are numbers or text), byte strings as Uint8Array.
 */
export function decodeCbor(bytes: Uint8Array, start = 0): { value: unknown; end: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = start;
  const need = (n: number): void => {
    if (n < 0 || pos + n > bytes.length) throw new Error("CBOR data ends too early");
  };
  const length = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      need(1);
      return bytes[pos++]!;
    }
    if (info === 25) {
      need(2);
      const v = view.getUint16(pos);
      pos += 2;
      return v;
    }
    if (info === 26) {
      need(4);
      const v = view.getUint32(pos);
      pos += 4;
      return v;
    }
    if (info === 27) {
      need(8);
      const v = view.getBigUint64(pos);
      pos += 8;
      if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("CBOR number is too large");
      return Number(v);
    }
    throw new Error("CBOR indefinite lengths are not supported");
  };
  const half = (h: number): number => {
    const sign = h & 0x8000 ? -1 : 1;
    const exp = (h >> 10) & 0x1f;
    const frac = h & 0x3ff;
    if (exp === 0) return sign * 2 ** -14 * (frac / 1024);
    if (exp === 31) return frac ? NaN : sign * Infinity;
    return sign * 2 ** (exp - 15) * (1 + frac / 1024);
  };
  const item = (depth: number): unknown => {
    if (depth > 8) throw new Error("CBOR is nested too deeply");
    need(1);
    const first = bytes[pos++]!;
    const major = first >> 5;
    const info = first & 31;
    switch (major) {
      case 0:
        return length(info);
      case 1:
        return -1 - length(info);
      case 2: {
        const n = length(info);
        need(n);
        const out = bytes.slice(pos, pos + n);
        pos += n;
        return out;
      }
      case 3: {
        const n = length(info);
        need(n);
        const out = new TextDecoder().decode(bytes.subarray(pos, pos + n));
        pos += n;
        return out;
      }
      case 4: {
        const n = length(info);
        if (n > bytes.length - pos) throw new Error("CBOR array is longer than the data");
        const out: unknown[] = [];
        for (let i = 0; i < n; i++) out.push(item(depth + 1));
        return out;
      }
      case 5: {
        const n = length(info);
        if (n > bytes.length - pos) throw new Error("CBOR map is longer than the data");
        const out = new Map<string | number, unknown>();
        for (let i = 0; i < n; i++) {
          const k = item(depth + 1);
          if (typeof k !== "number" && typeof k !== "string") throw new Error("CBOR map key is not a number or text");
          out.set(k, item(depth + 1));
        }
        return out;
      }
      case 6:
        length(info); // a tag: skip it, keep the value
        return item(depth + 1);
      default:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        if (info === 23) return undefined;
        if (info === 25) {
          need(2);
          const v = half(view.getUint16(pos));
          pos += 2;
          return v;
        }
        if (info === 26) {
          need(4);
          const v = view.getFloat32(pos);
          pos += 4;
          return v;
        }
        if (info === 27) {
          need(8);
          const v = view.getFloat64(pos);
          pos += 8;
          return v;
        }
        throw new Error("CBOR value type is not supported");
    }
  };
  const value = item(0);
  return { value, end: pos };
}

export interface AuthData {
  rpIdHash: Uint8Array;
  flags: number;
  userPresent: boolean;
  userVerified: boolean;
  /** The passkey can be copied to other devices (for example iCloud Keychain or Google Password Manager). */
  backupEligible: boolean;
  /** It has been copied. */
  backedUp: boolean;
  hasAttestedCredential: boolean;
  hasExtensions: boolean;
  signCount: number;
  /** Only in a new passkey's data. `publicKey` is the COSE key. */
  attested?: { aaguid: Uint8Array; credentialId: Uint8Array; publicKey: Map<string | number, unknown> };
}

/** Parse authenticator data: rpIdHash(32) flags(1) counter(4), then the new credential when the AT flag is set. */
export function parseAuthenticatorData(authData: Uint8Array): AuthData {
  if (authData.length < 37) throw new Error("authenticator data is too short");
  const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
  const flags = authData[32]!;
  const out: AuthData = {
    rpIdHash: authData.slice(0, 32),
    flags,
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0,
    backupEligible: (flags & 0x08) !== 0,
    backedUp: (flags & 0x10) !== 0,
    hasAttestedCredential: (flags & 0x40) !== 0,
    hasExtensions: (flags & 0x80) !== 0,
    signCount: view.getUint32(33),
  };
  if (out.hasAttestedCredential) {
    if (authData.length < 55) throw new Error("authenticator data is cut short");
    const idLength = view.getUint16(53);
    if (authData.length < 55 + idLength) throw new Error("authenticator data is cut short");
    const { value } = decodeCbor(authData, 55 + idLength);
    if (!(value instanceof Map)) throw new Error("the passkey's public key is not a COSE map");
    out.attested = { aaguid: authData.slice(37, 53), credentialId: authData.slice(55, 55 + idLength), publicKey: value };
  }
  return out;
}

/** What a read of the attestation object found. Nothing is judged here: the caller checks type, curve and algorithm. */
export interface AttestedKey {
  /** "none", "packed", "apple", ... */
  format: string;
  credentialId: Uint8Array;
  /** 0x04 || x || y */
  point: Uint8Array;
  /** COSE key type: 2 is a P-256 style (EC2) key. */
  keyType: unknown;
  /** COSE curve: 1 is P-256. */
  curve: unknown;
  /** COSE algorithm: -7 is ES256. */
  algorithm: number | undefined;
  authData: AuthData;
}

/** Read the public key out of an attestationObject (CBOR): the COSE key holds x at -2 and y at -3. */
export function publicKeyFromAttestation(attestationObject: Uint8Array): AttestedKey {
  const { value } = decodeCbor(attestationObject);
  if (!(value instanceof Map)) throw new Error("the attestation object is not a CBOR map");
  const format = value.get("fmt");
  const authBytes = value.get("authData");
  if (typeof format !== "string" || !(authBytes instanceof Uint8Array)) throw new Error("the attestation object has no format or authenticator data");
  const authData = parseAuthenticatorData(authBytes);
  if (!authData.attested) throw new Error("the attestation object holds no new credential");
  const cose = authData.attested.publicKey;
  const x = cose.get(-2);
  const y = cose.get(-3);
  if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array)) throw new Error("the COSE key has no x and y");
  if (x.length > 32 || y.length > 32) throw new Error("the COSE key coordinates are longer than 32 bytes");
  const point = new Uint8Array(65);
  point[0] = 4;
  point.set(x, 33 - x.length); // a coordinate shorter than 32 bytes lost leading zeros: put them back
  point.set(y, 65 - y.length);
  const alg = cose.get(3);
  return { format, credentialId: authData.attested.credentialId, point, keyType: cose.get(1), curve: cose.get(-1), algorithm: typeof alg === "number" ? alg : undefined, authData };
}

/** DER header of a P-256 SubjectPublicKeyInfo, up to the point. */
const SPKI_P256_PREFIX = hexToBytes("3059301306072a8648ce3d020106082a8648ce3d030107034200");

/** The 65-byte point from the SPKI a browser's getPublicKey() returns, refusing anything that is not a P-256 key. */
export function p256PointFromSpki(spki: Uint8Array): Uint8Array {
  if (spki.length !== SPKI_P256_PREFIX.length + 65 || !bytesEqual(spki.subarray(0, SPKI_P256_PREFIX.length), SPKI_P256_PREFIX)) throw new Error("not a P-256 SPKI key");
  return spkiToUncompressed(spki);
}

const P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const toBig = (b: Uint8Array): bigint => b.reduce((a, x) => (a << 8n) | BigInt(x), 0n);

/** Is this 65-byte point really on the P-256 curve? A garbage key would deploy an account nobody can use. */
export function isOnP256Curve(point: Uint8Array): boolean {
  if (point.length !== 65 || point[0] !== 4) return false;
  const x = toBig(point.subarray(1, 33));
  const y = toBig(point.subarray(33, 65));
  if (x >= P256_P || y >= P256_P) return false;
  const left = (y * y) % P256_P;
  const right = (((x * x) % P256_P) * x - 3n * x + P256_B) % P256_P;
  return left === ((right % P256_P) + P256_P) % P256_P;
}

export type KeySource = "getPublicKey" | "attestationObject";

export interface ExtractedKey {
  /** 0x04 || x || y: what the passkey-account contract wants. */
  point: Uint8Array;
  source: KeySource;
  /** The COSE algorithm when the browser or the attestation said. -7 is ES256. */
  algorithm: number | undefined;
}

function keyError(code: string, message: string, next: string, detail = ""): ExplainedError {
  return new ExplainedError({ code, message, next, text: `${message} ${next}`, detail });
}

const wrongAlgorithm = (alg: unknown): ExplainedError =>
  keyError("wrong-algorithm", `This device made a passkey of a type Landed cannot use (algorithm ${String(alg)}; Landed needs ES256, which is -7).`, TRY_ANOTHER);

/**
 * The public key of a new passkey, as the 65-byte point the contract wants.
 * Takes the SPKI from `getPublicKey()` when the browser has it, and otherwise (or if that is unusable)
 * reads the COSE key in the attestation object. If the browser says which algorithm it used, it must be ES256.
 */
export function extractPasskeyPublicKey(input: { spki?: Uint8Array | null; algorithm?: number | null; attestationObject?: Uint8Array | null }): ExtractedKey {
  const alg = typeof input.algorithm === "number" ? input.algorithm : undefined;
  if (alg !== undefined && alg !== -7) throw wrongAlgorithm(alg);
  const why: string[] = [];
  const checked = (point: Uint8Array, source: KeySource, algorithm: number | undefined): ExtractedKey => {
    if (!isOnP256Curve(point)) throw new Error("the point is not on the P-256 curve");
    return { point, source, algorithm };
  };
  if (input.spki) {
    try {
      return checked(p256PointFromSpki(input.spki), "getPublicKey", alg);
    } catch (e) {
      why.push(`getPublicKey: ${messageOf(e)}`);
    }
  }
  if (input.attestationObject) {
    try {
      const a = publicKeyFromAttestation(input.attestationObject);
      if (a.keyType !== 2 || a.curve !== 1) throw new Error(`the key is type ${String(a.keyType)} on curve ${String(a.curve)}, not P-256`);
      if (a.algorithm !== undefined && a.algorithm !== -7) throw wrongAlgorithm(a.algorithm);
      return checked(a.point, "attestationObject", alg ?? a.algorithm);
    } catch (e) {
      if (e instanceof ExplainedError) throw e;
      why.push(`attestationObject: ${messageOf(e)}`);
    }
  }
  if (why.length === 0) return failNoKey();
  throw keyError("bad-public-key", "The passkey's public key could not be read.", "Try again. If it keeps failing, continue with a browser key.", why.join("; "));
}

function failNoKey(): never {
  throw keyError("no-public-key", "This browser cannot export the passkey's public key.", "Update your browser, or continue with a browser key.");
}

// ---------------------------------------------------------------------------------------------
// 4. Checking a sign-in in the browser
// ---------------------------------------------------------------------------------------------

/** ECDSA P-256 / SHA-256 over authenticatorData || SHA-256(clientDataJSON), signature as raw r || s. Needs WebCrypto. */
export async function verifyEs256(a: { publicKey: Uint8Array; authenticatorData: Uint8Array; clientDataJson: Uint8Array; signature: Uint8Array }): Promise<boolean> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("WebCrypto is not available on this page");
  const key = await subtle.importKey("raw", a.publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const clientHash = new Uint8Array(await subtle.digest("SHA-256", a.clientDataJson));
  return subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, a.signature, concatBytes(a.authenticatorData, clientHash));
}

export interface AssertionInput {
  authenticatorData: Uint8Array;
  clientDataJson: Uint8Array;
  /** DER, as the browser returns it. */
  signature: Uint8Array;
  /** The 65-byte point of the passkey. */
  publicKey: Uint8Array;
  /** The challenge we asked the device to sign. */
  challenge: Uint8Array;
  /** The passkey ID the page used (location.hostname). */
  rpId: string;
  /** The page's origin (location.origin). */
  origin: string;
}

export interface AssertionReport {
  userPresent: boolean;
  userVerified: boolean;
  backupEligible: boolean;
  backedUp: boolean;
  signCount: number;
  rpIdHashMatches: boolean;
  clientData: { typeOk: boolean; challengeOk: boolean; originOk: boolean; origin: string | undefined };
  /** The device returned s above half the curve order, which the contract refuses. */
  highS: boolean;
  /** The signature exactly as the device made it, checked against the public key. */
  originalVerifies: boolean;
  /** After our lowS(): what the contract receives. */
  normalisedVerifies: boolean;
}

/** Look at one sign-in the way the contract will, using the app's own derToRaw and lowS. */
export async function analyseAssertion(i: AssertionInput): Promise<AssertionReport> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("WebCrypto is not available on this page");
  const auth = parseAuthenticatorData(i.authenticatorData);
  const rpIdHash = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(i.rpId)));
  let client: { type?: unknown; challenge?: unknown; origin?: unknown } = {};
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(i.clientDataJson));
    if (parsed && typeof parsed === "object") client = parsed as typeof client;
  } catch {
    /* reported as three failed checks below */
  }
  const raw = derToRaw(i.signature);
  const flipped = lowS(raw);
  const highS = !bytesEqual(raw, flipped);
  const common = { publicKey: i.publicKey, authenticatorData: i.authenticatorData, clientDataJson: i.clientDataJson };
  const originalVerifies = await verifyEs256({ ...common, signature: raw });
  const normalisedVerifies = highS ? await verifyEs256({ ...common, signature: flipped }) : originalVerifies;
  return {
    userPresent: auth.userPresent,
    userVerified: auth.userVerified,
    backupEligible: auth.backupEligible,
    backedUp: auth.backedUp,
    signCount: auth.signCount,
    rpIdHashMatches: bytesEqual(auth.rpIdHash, rpIdHash),
    clientData: {
      typeOk: client.type === "webauthn.get",
      challengeOk: client.challenge === toBase64Url(i.challenge),
      originOk: client.origin === i.origin,
      origin: typeof client.origin === "string" ? client.origin : undefined,
    },
    highS,
    originalVerifies,
    normalisedVerifies,
  };
}

// ---------------------------------------------------------------------------------------------
// 5. The phone check page
// ---------------------------------------------------------------------------------------------

export interface LocationSummary {
  /** Rounded to 3 decimals: about 100 metres. */
  latitude: string;
  longitude: string;
  accuracyMeters: number | null;
  accuracyText: string;
  seconds: string;
  quality: "good" | "fair" | "poor";
  note: string;
}

const round3 = (n: number): string => {
  const s = n.toFixed(3);
  return s === "-0.000" ? "0.000" : s;
};

/** One location reading as short text. The accuracy bands are a rough guide, not a rule. */
export function summariseLocation(p: { latitude: number; longitude: number; accuracy: number }, elapsedMs: number): LocationSummary {
  const known = Number.isFinite(p.accuracy);
  const quality = !known || p.accuracy > 100 ? "poor" : p.accuracy > 30 ? "fair" : "good";
  const note = quality === "good" ? "A GPS fix outdoors is usually within about 30 metres." : quality === "fair" ? "Between 30 and 100 metres. Outdoors with a clear sky is usually better." : "100 metres or worse usually means Wi-Fi or mobile-tower location only, not GPS.";
  return {
    latitude: round3(p.latitude),
    longitude: round3(p.longitude),
    accuracyMeters: known ? Math.round(p.accuracy) : null,
    accuracyText: known ? `${Math.round(p.accuracy)} m` : "not reported",
    seconds: (elapsedMs / 1000).toFixed(1),
    quality,
    note,
  };
}

/** Is a captured picture empty? Pass RGBA pixel data. `every` samples every n-th pixel. A blank frame is a camera that is paused or not decoded. */
export function looksBlank(rgba: ArrayLike<number>, every = 1): { blank: boolean; averageBrightness: number; brightest: number } {
  let sum = 0;
  let count = 0;
  let brightest = 0;
  const step = Math.max(1, Math.floor(every)) * 4;
  for (let i = 0; i + 2 < rgba.length; i += step) {
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    sum += (r * 299 + g * 587 + b * 114) / 1000;
    brightest = Math.max(brightest, r, g, b);
    count++;
  }
  return { blank: count === 0 || brightest <= 6, averageBrightness: count ? Math.round(sum / count) : 0, brightest };
}

export type CheckVerdict = "pass" | "fail" | "warn" | "info";

export interface ReportLine {
  verdict: CheckVerdict;
  label: string;
  value?: string;
  note?: string;
  /** The browser's own words, for someone who reports the problem. */
  detail?: string;
}

export interface ReportSection {
  title: string;
  /** null: not run yet. */
  lines: ReportLine[] | null;
}

/** One word for a section: any fail is a fail, otherwise any warning, otherwise a pass. */
export function sectionVerdict(lines: ReportLine[] | null): "pass" | "fail" | "warn" | "not-run" {
  if (!lines) return "not-run";
  if (lines.some((l) => l.verdict === "fail")) return "fail";
  if (lines.some((l) => l.verdict === "warn")) return "warn";
  return "pass";
}

const TAG: Record<CheckVerdict, string> = { pass: "[PASS]", fail: "[FAIL]", warn: "[WARN]", info: "[INFO]" };

/** The text the Copy results button puts on the clipboard. */
export function formatReport(sections: ReportSection[], meta: { when: string; page: string }): string {
  const out = ["Landed phone check", meta.when, meta.page, ""];
  for (const s of sections) {
    out.push(`== ${s.title} ==`);
    if (!s.lines) {
      out.push("Not run.", "");
      continue;
    }
    for (const l of s.lines) {
      out.push(`${TAG[l.verdict]} ${l.label}${l.value !== undefined ? `: ${l.value}` : ""}`);
      if (l.note) out.push(`       ${l.note}`);
      if (l.detail) out.push(`       Browser said: ${l.detail}`);
    }
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}
