// The ID desk: the part of the API that decides whether to sign "this identity belongs to this account".
//
// Two kinds of desk share one signature, so the contract cannot tell them apart:
//   - the SIMULATED desk checks nothing: any number you type, once.
//   - a PROVIDER desk (Dojah) signs only after an identity provider has confirmed that the ID number exists AND that a
//     live selfie matches the photo on file for it.
// What the contract enforces either way: one identity holds one account, a statement runs out, and the desk can withdraw an
// identity for good.
//
// PERSONAL DATA. The ID number and the selfie live in memory for the length of one call. They are never stored, never logged,
// never put in an error. What is kept is a salted hash of the number (the same one the simulated desk makes).

import { StrKey } from "@stellar/stellar-sdk";
import { normaliseDocument, personIdentity, signAttestation, type KeyPair } from "@landed/shared";
import { cleanText } from "./logic.js";

// ---------------------------------------------------------------- what a desk says about itself

export type Refusal = { ok: false; status: 400 | 403 | 409 | 422 | 429 | 502 | 503; error: string; message: string };
export interface Confirmed {
  ok: true;
  /** The ID number, as the provider confirmed it for this selfie. */
  document: string;
  /** For the server log. Never the number. */
  note: string;
}
const refuse = (status: Refusal["status"], error: string, message: string): Refusal => ({ ok: false, status, error, message });

export interface IdentityProvider {
  id: string;
  /** What the page shows next to the ID number: "Dojah sandbox (mock data)". */
  label: string;
  /** The provider's data is made up, so nobody is really verified. */
  sandbox: boolean;
  /** "NIN". */
  idName: string;
  /** One honest sentence on what is checked. */
  checks: string;
  verify(input: { document: string; selfie: string }): Promise<Confirmed | Refusal>;
}

export interface DeskInfo {
  /** Nothing real is checked: the simulated desk, a provider's sandbox, or a fake. */
  simulated: boolean;
  provider: string | null;
  label: string;
  sandbox: boolean;
  needsSelfie: boolean;
  idName: string;
  checks: string;
}

export const SIMULATED_DESK: DeskInfo = {
  simulated: true,
  provider: null,
  label: "ID desk (no real check)",
  sandbox: false,
  needsSelfie: false,
  idName: "ID number",
  checks: "nothing: it accepts any ID number you type, once. Nothing is read, verified or stored except a salted hash.",
};

export function describeDesk(p: IdentityProvider | null): DeskInfo {
  if (!p) return SIMULATED_DESK;
  return { simulated: p.sandbox, provider: p.id, label: p.label, sandbox: p.sandbox, needsSelfie: true, idName: p.idName, checks: p.checks };
}

// ---------------------------------------------------------------- the selfie

const MIN_SELFIE_BYTES = 1_000;
const MAX_SELFIE_BYTES = 700_000;

/** A selfie as the page sends it (a data URL or bare base64): the base64 without any prefix, or a reason in plain words. */
export function parseSelfie(s: unknown): { base64: string; bytes: number } | string {
  if (typeof s !== "string" || s === "") return "Take a selfie first.";
  const prefix = /^data:image\/(?:jpeg|jpg|png);base64,/i.exec(s);
  const b64 = (prefix ? s.slice(prefix[0].length) : s).replace(/\s+/g, "");
  if (b64.length > Math.ceil((MAX_SELFIE_BYTES * 4) / 3) + 8) return "The selfie picture is too large. Take it again.";
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) return "The selfie picture is damaged. Take it again.";
  const buf = Buffer.from(b64, "base64");
  if (buf.length < MIN_SELFIE_BYTES) return "The selfie picture is too small. Take it again.";
  if (buf.length > MAX_SELFIE_BYTES) return "The selfie picture is too large. Take it again.";
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (!jpeg && !png) return "The selfie must be a JPEG or PNG picture.";
  return { base64: b64, bytes: buf.length };
}

// ---------------------------------------------------------------- Dojah

export const DOJAH_URLS = { sandbox: "https://sandbox.dojah.io", production: "https://api.dojah.io" } as const;

/**
 * What Dojah said when it refused, for this server's own log: only its error words, with long numbers and long tokens masked and
 * never more than 120 characters. "Entity not found" and "Invalid AppId" tell whoever runs the server what is wrong, and a bare
 * status cannot (a wrong address is a 404 as well). The NIN and the picture must never come back out through here, and a good
 * answer (which holds a name and a birth date) is never passed to it.
 */
export function refusalWords(text: string): string {
  let said: unknown;
  try {
    const j = JSON.parse(text) as { error?: unknown; message?: unknown; detail?: unknown } | null;
    const pick = j?.error ?? j?.message ?? j?.detail;
    said = typeof pick === "string" ? pick : (pick as { message?: unknown } | null | undefined)?.message;
  } catch {
    return "not JSON";
  }
  if (typeof said !== "string") return "no words";
  // A long run of base64-looking characters is not an error word (a picture, a key); a path such as /api/v1/kyc/nin/verify is, so slashes only count toward the longer limit.
  return said.replace(/[A-Za-z0-9+/=_-]{40,}/g, "…").replace(/[A-Za-z0-9+=_-]{24,}/g, "…").replace(/\d{4,}/g, "#").replace(/\s+/g, " ").trim().slice(0, 120) || "no words";
}

export interface DojahOptions {
  appId: string;
  /** The app's secret key. Sent as the Authorization header exactly as it is, with no "Bearer". */
  secret: string;
  env: "sandbox" | "production";
  /** For a fake Dojah on this computer. Not for real use. */
  baseUrl?: string;
  /** The least match score (50 to 100) that counts as the same person. Dojah's own default is 90. */
  threshold?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  log?: (line: string) => void;
}

/**
 * Dojah's "verify NIN with a selfie": POST /api/v1/kyc/nin/verify with { nin, selfie_image, threshold }.
 * It answers { entity: { ..., selfie_verification: { match, confidence_value } } }. This desk signs only on `match: true`.
 * Anything it cannot read, or any answer it did not expect, is a refusal: it never guesses that someone passed.
 */
export function dojahProvider(o: DojahOptions): IdentityProvider {
  const custom = o.baseUrl !== undefined && o.baseUrl.replace(/\/+$/, "") !== DOJAH_URLS[o.env];
  const base = (o.baseUrl ?? DOJAH_URLS[o.env]).replace(/\/+$/, "");
  const url = `${base}/api/v1/kyc/nin/verify`;
  const threshold = o.threshold ?? 90;
  const sandbox = o.env === "sandbox" || custom;
  const log = o.log ?? (() => undefined);
  const doFetch = o.fetchImpl ?? fetch;
  const label = custom ? "Fake Dojah (local test server)" : sandbox ? "Dojah sandbox (mock data)" : "Dojah";
  const checks = custom
    ? "A fake Dojah running on this computer, for testing. It checks nothing real."
    : sandbox
      ? "Dojah's sandbox: the call is real, but the data is made up, so it verifies nobody. It takes a NIN and a selfie and keeps only a salted hash."
      : "A NIN and a live selfie, matched by Dojah against the photo on file. Only a salted hash is kept here.";

  return {
    id: "dojah",
    label,
    sandbox,
    idName: "NIN",
    checks,
    async verify({ document, selfie }) {
      const nin = normaliseDocument(cleanText(document));
      if (!/^\d{11}$/.test(nin)) return refuse(400, "bad_id", "A NIN is 11 digits. Check the number.");
      const pic = parseSelfie(selfie);
      if (typeof pic === "string") return refuse(400, "bad_selfie", pic);

      let res: Response;
      try {
        res = await doFetch(url, {
          method: "POST",
          // The secret goes in Authorization as it is: Dojah answers 401 to "Bearer <key>".
          headers: { Authorization: o.secret, AppId: o.appId, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ nin, selfie_image: pic.base64, threshold }),
          redirect: "manual",
          signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
        });
      } catch {
        log("[desk] dojah: no answer");
        return refuse(503, "desk_unavailable", "The ID service did not answer. Try again in a moment.");
      }
      // The body of a good answer holds a name and a birth date. It is read and dropped: never logged, never kept. A refusal's
      // body is logged only as `refusalWords` makes it (a few error words, numbers masked).
      const text = await res.text().catch(() => "");
      const s = res.status;
      if (s === 401 || s === 403) {
        log(`[desk] dojah refused this desk's credentials (${s}: ${refusalWords(text)}). Check DOJAH_APP_ID and DOJAH_SECRET_KEY: the secret goes in the Authorization header with no "Bearer".`);
        return refuse(503, "desk_misconfigured", "The ID desk is not set up correctly: its provider refused its credentials. Tell whoever runs this server.");
      }
      if (s === 402) {
        log(`[desk] dojah: the provider account has no credit (402: ${refusalWords(text)})`);
        return refuse(503, "desk_unfunded", "The ID desk's provider account has no credit left. Tell whoever runs this server.");
      }
      if (s === 404) {
        log(`[desk] dojah: no record (404: ${refusalWords(text)})`);
        return refuse(422, "not_found", "No record was found for that ID number.");
      }
      if (s === 400) {
        log(`[desk] dojah: rejected the request (400: ${refusalWords(text)})`);
        return refuse(422, "id_rejected", "The ID service could not use that number or picture. Check the number, then take the picture again.");
      }
      if (s === 429) {
        log("[desk] dojah: too many requests (429)");
        return refuse(429, "desk_busy", "The ID service is busy. Wait a minute and try again.");
      }
      if (s === 408 || s === 424 || s === 504 || s >= 500) {
        log(`[desk] dojah: unavailable (${s}: ${refusalWords(text)})`);
        return refuse(503, "desk_unavailable", "The ID service could not check that just now. Try again in a moment.");
      }
      if (s !== 200) {
        log(`[desk] dojah: unexpected status ${s} (${refusalWords(text)})`);
        return refuse(502, "desk_error", `The ID service answered with something this desk did not expect (status ${s}), so nothing was signed.`);
      }

      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* handled below */
      }
      const sv = (json as { entity?: { selfie_verification?: { match?: unknown; confidence_value?: unknown } } } | null)?.entity?.selfie_verification;
      if (typeof sv?.match !== "boolean") {
        log("[desk] dojah: the answer had no selfie_verification.match");
        return refuse(502, "desk_error", "The ID service answered in a form this desk does not understand, so nothing was signed.");
      }
      const score = typeof sv.confidence_value === "number" && Number.isFinite(sv.confidence_value) ? sv.confidence_value : null;
      // Hold it to our own threshold too, in case the provider ignored the one we sent.
      if (!sv.match || (score !== null && score < threshold)) {
        log(`[desk] dojah: the selfie did not match (score ${score ?? "unknown"}, needs ${threshold})`);
        return refuse(422, "no_match", "The selfie did not match the photo on that ID. Take it again, facing the camera in good light.");
      }
      return { ok: true, document: nin, note: `match ${score ?? "reported"}, needs ${threshold}` };
    },
  };
}

// ---------------------------------------------------------------- settings

export interface DeskConfig {
  provider: IdentityProvider | null;
  /** Things that stop the API starting: a half-set provider must never fall back to the simulated desk without saying so. */
  problems: string[];
  /** Things to say out loud at start. */
  warnings: string[];
}

/**
 * ID_DESK=simulated (the default) or dojah. With dojah: DOJAH_APP_ID and DOJAH_SECRET_KEY are required; DOJAH_ENV is
 * sandbox (the default) or production; DOJAH_THRESHOLD is 50 to 100 (default 90); DOJAH_BASE_URL is for a fake Dojah in tests.
 * Messages name settings, never their values.
 */
export function deskFromEnv(env: Record<string, string | undefined>, o: { fetchImpl?: typeof fetch; log?: (line: string) => void } = {}): DeskConfig {
  const problems: string[] = [];
  const warnings: string[] = [];
  const which = (env.ID_DESK ?? "").trim().toLowerCase() || "simulated";
  if (which === "simulated") {
    for (const k of ["DOJAH_APP_ID", "DOJAH_SECRET_KEY"]) if ((env[k] ?? "").trim() !== "") warnings.push(`${k} is set but ID_DESK is not "dojah", so it is ignored and the ID desk is simulated.`);
    return { provider: null, problems, warnings };
  }
  if (which !== "dojah") return { provider: null, problems: [`ID_DESK must be "simulated" or "dojah".`], warnings };

  const appId = (env.DOJAH_APP_ID ?? "").trim();
  const secret = (env.DOJAH_SECRET_KEY ?? "").trim();
  if (!appId) problems.push("DOJAH_APP_ID is missing. ID_DESK=dojah needs the app's ID from the Dojah dashboard.");
  if (!secret) problems.push("DOJAH_SECRET_KEY is missing. ID_DESK=dojah needs the app's secret key from the Dojah dashboard.");
  if (/\s/.test(appId) || /\s/.test(secret)) problems.push("DOJAH_APP_ID and DOJAH_SECRET_KEY must not contain spaces or line breaks.");
  const envName = (env.DOJAH_ENV ?? "").trim().toLowerCase() || "sandbox";
  if (envName !== "sandbox" && envName !== "production") problems.push(`DOJAH_ENV must be "sandbox" or "production".`);
  const rawThreshold = (env.DOJAH_THRESHOLD ?? "").trim();
  const threshold = rawThreshold === "" ? 90 : Number(rawThreshold);
  if (!Number.isInteger(threshold) || threshold < 50 || threshold > 100) problems.push("DOJAH_THRESHOLD must be a whole number from 50 to 100.");
  const rawBase = (env.DOJAH_BASE_URL ?? "").trim();
  let baseUrl: string | undefined;
  if (rawBase !== "") {
    try {
      const u = new URL(rawBase);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("scheme");
      baseUrl = rawBase;
    } catch {
      problems.push("DOJAH_BASE_URL must be an http or https address. It is only for a fake Dojah in tests.");
    }
  }
  if (problems.length > 0) return { provider: null, problems, warnings };

  if (envName === "production") {
    warnings.push("DOJAH_ENV=production: real people's ID numbers and selfies will be sent to Dojah. That needs their consent, a paid Dojah account and data-protection handling. This build is a testnet demo.");
  }
  const provider = dojahProvider({ appId, secret, env: envName as "sandbox" | "production", baseUrl, threshold, fetchImpl: o.fetchImpl, log: o.log });
  return { provider, problems, warnings };
}

// ---------------------------------------------------------------- limits

/** At most `max` calls per key in any window of `windowMs`. A provider call can cost money, so the desk asks before it makes one. */
export function slidingLimiter(max: number, windowMs: number, now: () => number = Date.now): (key: string) => boolean {
  const hits = new Map<string, number[]>();
  return (key) => {
    const t = now();
    const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(t);
    hits.set(key, recent);
    if (hits.size > 5000) for (const k of [...hits.keys()].slice(0, 1000)) hits.delete(k);
    return true;
  };
}

// ---------------------------------------------------------------- the decision

export interface DeskChain {
  getIdentity(hex: string): Promise<{ owner: string | null; revoked: boolean } | null>;
  getChecker(account: string): Promise<{ identity: string | null } | null>;
  chainTime(): Promise<number>;
}

export interface DeskDeps {
  provider: IdentityProvider | null;
  deskSalt: string;
  desk: KeyPair;
  /** The desk's public key as hex, for the answer. */
  deskHex: string;
  contractId: string;
  chain: DeskChain;
  /** How long a statement lasts. */
  identitySeconds: number;
  /** The simulated checkers of this server: with the server's own token they always get the simulated desk, because they are not people. */
  simulatedAccounts: ReadonlySet<string>;
  /** Keeps the fingerprint, the account and the dates. Nothing else about the person. */
  record: (r: { identity: string; account: string; issuedAt: number; expiresAt: number }) => void;
  limit?: { perAccount: (key: string) => boolean; perAddress: (key: string) => boolean };
  now?: () => number;
  log?: (line: string) => void;
}

export interface AttestResult {
  status: number;
  body: Record<string, unknown>;
}

const isAccount = (v: unknown): v is string => typeof v === "string" && (StrKey.isValidEd25519PublicKey(v) || StrKey.isValidContract(v));

/**
 * The desk signs that an ID number belongs to this account, unless it already belongs to another account or was withdrawn.
 * A provider desk checks the person first; the simulated desk checks nothing. A chain read that fails is thrown for the caller.
 */
export async function attest(deps: DeskDeps, body: unknown, ctx: { who: string; internal: boolean }): Promise<AttestResult> {
  const b = (body ?? null) as { account?: unknown; document?: unknown; selfie?: unknown } | null;
  if (!b || !isAccount(b.account)) return { status: 400, body: { error: "bad_request", message: "account is required" } };
  const account = b.account;
  const log = deps.log ?? (() => undefined);
  const provider = deps.provider && !(ctx.internal && deps.simulatedAccounts.has(account)) ? deps.provider : null;
  const info = describeDesk(provider);

  let document: string;
  if (provider) {
    if (typeof b.selfie !== "string" || b.selfie === "") return { status: 400, body: { error: "bad_request", message: `The ID desk needs a selfie as well as your ${provider.idName}.` } };
    if (deps.limit && !(deps.limit.perAccount(account) && deps.limit.perAddress(ctx.who))) {
      return { status: 429, body: { error: "rate_limited", message: "Too many ID checks. Wait a while and try again." } };
    }
    const r = await provider.verify({ document: typeof b.document === "string" ? b.document : "", selfie: b.selfie });
    if (!r.ok) return { status: r.status, body: { error: r.error, message: r.message } };
    document = r.document;
    log(`[desk] ${provider.id} confirmed an ID for one account (${r.note})`);
  } else {
    document = typeof b.document === "string" ? normaliseDocument(cleanText(b.document)) : "";
    if (document.length < 4 || document.length > 40) return { status: 400, body: { error: "bad_request", message: "Type an ID number of 4 to 40 characters. Make one up: nothing is checked." } };
  }

  // Only now, once the person is confirmed, is anything said about who already holds this number.
  const identity = personIdentity(deps.deskSalt, document);
  const identityHex = identity.toString("hex");
  const held = await deps.chain.getIdentity(identityHex);
  if (held?.revoked) return { status: 403, body: { error: "identity_revoked", message: "The ID desk withdrew this ID number, so it cannot be used again." } };
  if (held?.owner && held.owner !== account) return { status: 409, body: { error: "identity_taken", message: "This ID number already belongs to another checker account. One person, one checker account." } };
  const mine = await deps.chain.getChecker(account);
  if (mine?.identity && mine.identity !== identityHex) return { status: 409, body: { error: "identity_taken", message: "This account is already tied to another ID number." } };

  const expiresAt = BigInt(await deps.chain.chainTime()) + BigInt(deps.identitySeconds);
  const signed = signAttestation(deps.desk, deps.contractId, account, identity, expiresAt);
  deps.record({ identity: identityHex, account, issuedAt: Math.floor((deps.now?.() ?? Date.now()) / 1000), expiresAt: Number(expiresAt) });
  return {
    status: 200,
    body: {
      identity: identityHex,
      expires_at: expiresAt,
      attestation: signed.attestation.toString("hex"),
      desk: deps.deskHex,
      simulated: info.simulated,
      provider: info.provider,
      label: info.label,
      sandbox: info.sandbox,
      note: !provider
        ? "No real check was made: this desk accepts any number once. A real deployment would put a real identity check here."
        : provider.sandbox
          ? "This provider is a sandbox or a fake: its data is made up, so nobody was really verified."
          : "Verified by the provider: the number exists and the selfie matched the photo on file. Only a salted hash is kept.",
    },
  };
}
