// Browser side of passkey confirmation (WebAuthn, ES256).
//
// TESTED WITH A VIRTUAL AUTHENTICATOR, NOT YET A PHYSICAL ONE. The conversions
// below (SPKI to the 65-byte point, DER to raw low-s) are unit tested, the contract
// that checks the signature is tested, and `npm run ui-tour` runs this exact code
// in a real Chrome against Chrome's software WebAuthn authenticator, confirming a
// payout on testnet. What has not been run is a physical fingerprint/face sensor.

import { assertionFromWebAuthn, fromBase64Url, passkeySignatureScVal, spkiToUncompressed, toBase64Url } from "@fallbackpay/shared-browser";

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
export async function createPasskey(): Promise<{ credentialId: string; publicKeyHex: string }> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "Fallback Pay (testnet demo)", id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "recipient@fallbackpay.demo", displayName: "Fallback Pay recipient" },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // ES256 / P-256
      authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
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

/** Sign an authorisation payload (32 bytes, hex) with the passkey; returns the ScVal XDR the contract expects. */
export async function signPayload(credentialId: string, payloadHex: string): Promise<string> {
  const challenge = Uint8Array.from(payloadHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const got = (await navigator.credentials.get({
    publicKey: { challenge, allowCredentials: [{ type: "public-key", id: fromBase64Url(credentialId) }], rpId: location.hostname, userVerification: "preferred", timeout: 60_000 },
  })) as PublicKeyCredential | null;
  if (!got) throw new Error("The passkey request was cancelled.");
  return passkeySignatureScVal(assertionFromWebAuthn(got.response as AuthenticatorAssertionResponse)).toXDR("base64");
}
