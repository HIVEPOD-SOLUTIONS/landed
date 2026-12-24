// Browser side of passkeys (WebAuthn, ES256): the sender's sign-in and signatures, and the recipient's confirmation.
//
// TESTED WITH A VIRTUAL AUTHENTICATOR, NOT YET A PHYSICAL ONE. The conversions
// below (SPKI to the 65-byte point, DER to raw low-s) are unit tested, the contract
// that checks the signature is tested, and `npm run ui-tour` runs this exact code
// in a real Chrome against Chrome's software WebAuthn authenticator, confirming a
// payout on testnet. What has not been run is a physical fingerprint/face sensor.

import { assertionFromWebAuthn, fromBase64Url, passkeySignatureScVal, spkiToUncompressed, toBase64Url } from "@landed/shared-browser";

const KEY = "landed.passkey.v1";

export interface StoredPasskey {
  credentialId: string; // base64url
  account: string; // the passkey smart account, C...
}

export const passkeySupported = (): boolean => typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;

export function loadPasskey(): StoredPasskey | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as StoredPasskey) : null;
  } catch {
    return null;
  }
}

export function savePasskey(p: StoredPasskey): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private window: the passkey still exists on the device, just not remembered here */
  }
}

/** Ask the device for a new passkey. Returns its id and the 65-byte public key (hex). */
export async function createPasskey(who: "sender" | "recipient" = "recipient", name?: string): Promise<{ credentialId: string; publicKeyHex: string }> {
  const label = name?.trim() || (who === "sender" ? "Landed account" : "Landed recipient");
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Landed (testnet demo)", id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: label, displayName: label },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // ES256 / P-256
      // A discoverable passkey, so signing in later needs no username.
      authenticatorSelection: { residentKey: who === "sender" ? "required" : "preferred", userVerification: "preferred" },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("No passkey was created.");
  const resp = cred.response as AuthenticatorAttestationResponse;
  const spki = resp.getPublicKey?.();
  if (!spki) throw new Error("This browser cannot export the passkey's public key.");
  const point = spkiToUncompressed(new Uint8Array(spki));
  return { credentialId: toBase64Url(new Uint8Array(cred.rawId)), publicKeyHex: Array.from(point, (b) => b.toString(16).padStart(2, "0")).join("") };
}

/** Sign in: the device lets the person pick one of their passkeys for this site and signs the server's challenge. */
export async function signInAssertion(challengeB64Url: string): Promise<{ credential_id: string; authenticator_data: string; client_data_json: string; signature: string }> {
  const got = (await navigator.credentials.get({
    publicKey: { challenge: fromBase64Url(challengeB64Url), rpId: location.hostname, userVerification: "preferred", timeout: 60_000 },
  })) as PublicKeyCredential | null;
  if (!got) throw new Error("The sign-in request was cancelled.");
  const r = got.response as AuthenticatorAssertionResponse;
  return {
    credential_id: toBase64Url(new Uint8Array(got.rawId)),
    authenticator_data: toBase64Url(new Uint8Array(r.authenticatorData)),
    client_data_json: toBase64Url(new Uint8Array(r.clientDataJSON)),
    signature: toBase64Url(new Uint8Array(r.signature)),
  };
}

/** Sign an authorisation payload (32 bytes, hex) with the passkey; returns the ScVal XDR the contract expects. */
export async function signPayload(credentialId: string, payloadHex: string): Promise<string> {
  const challenge = Uint8Array.from(payloadHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const got = (await navigator.credentials.get({
    publicKey: { challenge, allowCredentials: [{ type: "public-key", id: fromBase64Url(credentialId) }], rpId: location.hostname, userVerification: "preferred", timeout: 60_000 },
  })) as PublicKeyCredential | null;
  if (!got) throw new Error("The passkey request was cancelled.");
  return passkeySignatureScVal(assertionFromWebAuthn(got.response as AuthenticatorAssertionResponse)).toXDR("base64");
}
