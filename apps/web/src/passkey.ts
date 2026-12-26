// Browser side of passkeys (WebAuthn, ES256): sign-in, and the signature on every action a requester or checker takes.
//
// TESTED WITH A VIRTUAL AUTHENTICATOR, NOT YET A PHYSICAL ONE. The conversions
// below (SPKI to the 65-byte point, DER to raw low-s) are unit tested, the contract
// that checks the signature is tested, and `npm run ui-tour` runs this exact code
// in a real Chrome against Chrome's software WebAuthn authenticator, asking and
// answering checks on testnet. What has not been run is a physical fingerprint/face sensor.
// To find out, open #/phone-check on a phone (docs/PHONE-TEST.md).
//
// Every failure leaves here as an Error whose message is plain words with the next step, so a page that
// shows `e.message` shows something a person can act on (the rules and their tests are in
// packages/shared/src/webauthn-support.ts).

import {
  ExplainedError,
  assertionFromWebAuthn,
  bytesToHex,
  explainError,
  extractPasskeyPublicKey,
  fromBase64Url,
  hexToBytes,
  passkeyProblem,
  passkeySignatureScVal,
  passkeySignatureV2ScVal,
  toBase64Url,
  type ErrorContext,
  type KeySource,
} from "@landed/shared-browser";
import { readEnv } from "./secure";

/** Can a passkey work on this page? False on plain http (except localhost), on an IP address, and in a browser without passkeys. */
export const passkeySupported = (): boolean => passkeyProblem(readEnv()) === null;

/** Why passkeys cannot work on this page, in plain words with the next step; null when they can. */
export const passkeyProblemText = (): string | null => passkeyProblem(readEnv())?.text ?? null;

const friendly = (e: unknown, ctx: ErrorContext): ExplainedError => (e instanceof ExplainedError ? e : new ExplainedError(explainError(e, ctx, readEnv())));

/** Where the credential can be reached, as the device told us at creation: a hint for the browser when we ask for it again. */
const TRANSPORT_KEY = "landed.passkey.transports.v1";
const KNOWN_TRANSPORTS: AuthenticatorTransport[] = ["ble", "hybrid", "internal", "nfc", "usb"];
const DEFAULT_TRANSPORTS: AuthenticatorTransport[] = ["internal", "hybrid"];

function readTransports(): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(TRANSPORT_KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function rememberTransports(credentialId: string, transports: string[]): void {
  try {
    localStorage.setItem(TRANSPORT_KEY, JSON.stringify({ ...readTransports(), [credentialId]: transports }));
  } catch {
    /* storage unavailable: the default hint is used instead */
  }
}

/**
 * The transport hint for a credential whose id we know: what the device reported when it made the passkey, or
 * ["internal", "hybrid"] (this phone, or a phone reached by QR code) when we do not know. A passkey kept on a
 * USB or NFC key is only found if we say so, which is why the device's own answer wins.
 */
export function transportsFor(credentialId: string): AuthenticatorTransport[] {
  const saved = readTransports()[credentialId];
  const known = Array.isArray(saved) ? saved.filter((t): t is AuthenticatorTransport => KNOWN_TRANSPORTS.includes(t as AuthenticatorTransport)) : [];
  return known.length > 0 ? known : DEFAULT_TRANSPORTS;
}

export interface CreatedPasskey {
  /** base64url */
  credentialId: string;
  /** The 65-byte public key, hex. */
  publicKeyHex: string;
  // Everything below is for the phone check page. The app itself uses only the two fields above.
  publicKey: Uint8Array;
  /** The COSE algorithm if the browser or the attestation said. -7 is ES256. */
  algorithm: number | undefined;
  /** Where the public key was read from. "attestationObject" means getPublicKey() was missing. */
  keySource: KeySource;
  attestationObject: Uint8Array;
  transports: string[];
  /** "platform" (this device) or "cross-platform" (a security key or another phone), when the browser says. */
  attachment: string | null;
  credentialIdLength: number;
}

/**
 * Ask the device for a new passkey. Returns its id and the 65-byte public key (hex).
 *
 * `userHandle` is what the passkey will say about itself at sign-in: a passkey made as an extra signer of an existing account carries
 * that account's address (accountUserHandle), so signing in finds the account. `exclude` lists passkeys the device must not make a
 * second copy of (the one already in use).
 */
export async function createPasskey(name?: string, opts: { userHandle?: Uint8Array; exclude?: string[] } = {}): Promise<CreatedPasskey> {
  const label = name?.trim() || "Landed account";
  // Nothing is awaited before the request below: Safari wants the passkey prompt to follow the tap straight away.
  const problem = passkeyProblem(readEnv());
  if (problem) throw new ExplainedError(problem);
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        rp: { name: "Landed (testnet demo)", id: location.hostname },
        user: { id: opts.userHandle ?? crypto.getRandomValues(new Uint8Array(16)), name: label, displayName: label },
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        pubKeyCredParams: [{ type: "public-key", alg: -7 }], // ES256 / P-256
        ...(opts.exclude?.length ? { excludeCredentials: opts.exclude.map((id) => ({ type: "public-key" as const, id: fromBase64Url(id), transports: transportsFor(id) })) } : {}),
        // A discoverable passkey, so signing in later needs no username. Older browsers know only requireResidentKey.
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "preferred" },
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw friendly(e, "passkey-create");
  }
  if (!cred) throw new ExplainedError({ code: "no-credential", message: "No passkey was created.", next: "Try again.", text: "No passkey was created. Try again." });
  const resp = cred.response as AuthenticatorAttestationResponse;
  const attestationObject = new Uint8Array(resp.attestationObject);
  const spki = resp.getPublicKey?.();
  // The key must be ES256 (the browser says so when it can). Without getPublicKey() the key is read from the attestation data.
  const key = extractPasskeyPublicKey({ spki: spki ? new Uint8Array(spki) : null, algorithm: resp.getPublicKeyAlgorithm?.(), attestationObject });
  const credentialId = toBase64Url(new Uint8Array(cred.rawId));
  const transports = resp.getTransports?.() ?? [];
  rememberTransports(credentialId, transports);
  return {
    credentialId,
    publicKeyHex: bytesToHex(key.point),
    publicKey: key.point,
    algorithm: key.algorithm,
    keySource: key.source,
    attestationObject,
    transports,
    attachment: cred.authenticatorAttachment ?? null,
    credentialIdLength: cred.rawId.byteLength,
  };
}

export interface RawAssertion {
  credentialId: Uint8Array;
  authenticatorData: Uint8Array;
  clientDataJson: Uint8Array;
  /** DER, as the device returns it. */
  signature: Uint8Array;
  attachment: string | null;
  /** The browser's own object, for the conversion the contract needs (assertionFromWebAuthn). */
  response: AuthenticatorAssertionResponse;
}

/**
 * Ask the device to sign `challenge`. With a credential id it asks for that passkey (and says how it is reached);
 * without one the person picks any passkey for this site.
 */
export async function getAssertion(opts: { challenge: Uint8Array; credentialId?: string }): Promise<RawAssertion> {
  const problem = passkeyProblem(readEnv());
  if (problem) throw new ExplainedError(problem);
  let got: PublicKeyCredential | null;
  try {
    got = (await navigator.credentials.get({
      publicKey: {
        challenge: opts.challenge,
        rpId: location.hostname,
        userVerification: "preferred",
        timeout: 60_000,
        ...(opts.credentialId ? { allowCredentials: [{ type: "public-key" as const, id: fromBase64Url(opts.credentialId), transports: transportsFor(opts.credentialId) }] } : {}),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    throw friendly(e, "passkey-sign");
  }
  if (!got) throw new ExplainedError({ code: "no-credential", message: "No passkey was used.", next: "Try again.", text: "No passkey was used. Try again.", cancelled: true });
  const r = got.response as AuthenticatorAssertionResponse;
  return {
    credentialId: new Uint8Array(got.rawId),
    authenticatorData: new Uint8Array(r.authenticatorData),
    clientDataJson: new Uint8Array(r.clientDataJSON),
    signature: new Uint8Array(r.signature),
    attachment: got.authenticatorAttachment ?? null,
    response: r,
  };
}

/**
 * Sign in: the device lets the person pick one of their passkeys for this site and signs the server's challenge. With `credentialId`
 * it asks for that passkey only (a recovery knows which one it just made; a device that tried twice holds a stale one as well).
 */
export async function signInAssertion(challengeB64Url: string, credentialId?: string): Promise<{ credential_id: string; authenticator_data: string; client_data_json: string; signature: string; user_handle?: string }> {
  const a = await getAssertion({ challenge: fromBase64Url(challengeB64Url), ...(credentialId ? { credentialId } : {}) });
  // A passkey added to an account later says which account it belongs to (see createPasskey), so the server can find it.
  const handle = a.response.userHandle && a.response.userHandle.byteLength > 0 ? toBase64Url(new Uint8Array(a.response.userHandle)) : undefined;
  return {
    credential_id: toBase64Url(a.credentialId),
    authenticator_data: toBase64Url(a.authenticatorData),
    client_data_json: toBase64Url(a.clientDataJson),
    signature: toBase64Url(a.signature),
    ...(handle ? { user_handle: handle } : {}),
  };
}

/** What a version 2 account stores for a passkey: SHA-256 of the credential id's raw bytes. */
export async function credentialKeyId(credentialId: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", fromBase64Url(credentialId) as BufferSource));
}

/**
 * Sign an authorisation payload (32 bytes, hex) with the passkey; returns the ScVal XDR the contract expects. A version 2 account
 * (recovery) wants to be told which of its passkeys signed; a version 1 account has only one and does not.
 */
export async function signPayload(credentialId: string, payloadHex: string, version: 1 | 2 = 1): Promise<string> {
  let challenge: Uint8Array;
  try {
    challenge = hexToBytes(payloadHex);
  } catch {
    throw new Error("The payload to sign is not valid hex, so the passkey was not asked.");
  }
  const a = await getAssertion({ challenge, credentialId });
  const assertion = assertionFromWebAuthn(a.response);
  if (version === 2) return passkeySignatureV2ScVal(await credentialKeyId(credentialId), assertion).toXDR("base64");
  return passkeySignatureScVal(assertion).toXDR("base64");
}
