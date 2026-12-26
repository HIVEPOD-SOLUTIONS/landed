// Passkey sign-in (node side).
//
// Every passkey gets its own smart account (contracts/passkey-account). The account is
// deployed by the sponsor with a salt taken from the passkey's credential id, so its
// address is fixed in advance: signing in on any device that has the passkey finds the
// same account without the server storing anything.
//
// Signing in is a WebAuthn assertion over a one-time challenge from the server. It is
// checked against the public key the account holds ON CHAIN, so a passkey only opens the
// account it controls. It moves no money by itself: every action is still signed
// with the passkey and checked by the account's __check_auth.

import { createHash, createPublicKey, verify as nodeVerify } from "node:crypto";
import { Address, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { fromBase64Url, toBase64Url } from "./passkey.js";

const SALT_PREFIX = "landed.passkey-account.v1:";

/** The deploy salt for a passkey's account: SHA-256 of a fixed prefix and the credential id (base64url). */
export function passkeySalt(credentialId: string): Buffer {
  return createHash("sha256").update(SALT_PREFIX + credentialId).digest();
}

/** The id a v2 passkey account stores for a passkey: SHA-256 of the credential id's raw bytes (what the browser's rawId holds). */
export function credentialKeyId(credentialId: string): Buffer {
  return createHash("sha256").update(fromBase64Url(credentialId)).digest();
}

/** The address a contract deployed by `deployer` with `salt` will have on this network. */
export function contractAddress(deployer: string, salt: Buffer, networkPassphrase: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(networkPassphrase)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

/** The smart account a passkey controls. */
export function passkeyAccountAddress(deployer: string, credentialId: string, networkPassphrase: string): string {
  return contractAddress(deployer, passkeySalt(credentialId), networkPassphrase);
}

export interface LoginAssertion {
  /** base64url, as WebAuthn returns them */
  authenticatorData: string;
  clientDataJson: string;
  /** DER (what browsers return) or raw r||s, base64url */
  signature: string;
}

/**
 * Check a WebAuthn sign-in assertion: right type, the challenge we issued, user present,
 * and an ES256 signature over authenticatorData || SHA-256(clientDataJSON) by `publicKey`
 * (the 65-byte uncompressed point stored in the passkey account).
 */
export function verifyLoginAssertion(publicKey: Uint8Array, a: LoginAssertion, expectedChallenge: string): { ok: true } | { ok: false; reason: string } {
  let authData: Uint8Array;
  let clientData: Uint8Array;
  let sig: Uint8Array;
  try {
    authData = fromBase64Url(a.authenticatorData);
    clientData = fromBase64Url(a.clientDataJson);
    sig = fromBase64Url(a.signature);
  } catch {
    return { ok: false, reason: "The sign-in response is not valid base64url." };
  }
  let parsed: { type?: unknown; challenge?: unknown };
  try {
    parsed = JSON.parse(Buffer.from(clientData).toString("utf8"));
  } catch {
    return { ok: false, reason: "The sign-in response is not valid JSON." };
  }
  if (parsed.type !== "webauthn.get") return { ok: false, reason: "This is not a sign-in response." };
  if (parsed.challenge !== expectedChallenge) return { ok: false, reason: "The sign-in challenge does not match." };
  if (authData.length < 37 || (authData[32]! & 1) === 0) return { ok: false, reason: "The device did not confirm the user was present." };
  if (publicKey.length !== 65 || publicKey[0] !== 4) return { ok: false, reason: "The account holds an unexpected key." };
  const key = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: toBase64Url(publicKey.slice(1, 33)), y: toBase64Url(publicKey.slice(33, 65)) },
    format: "jwk",
  });
  const signed = Buffer.concat([Buffer.from(authData), createHash("sha256").update(clientData).digest()]);
  const good = nodeVerify("sha256", signed, { key, dsaEncoding: sig.length === 64 ? "ieee-p1363" : "der" }, Buffer.from(sig));
  return good ? { ok: true } : { ok: false, reason: "This passkey does not control that account." };
}
