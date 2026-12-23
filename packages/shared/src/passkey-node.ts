// A SOFTWARE authenticator for tests and the testnet scenarios. It produces the
// same bytes a real passkey does (authenticatorData, clientDataJSON, ES256
// signature), so the contract cannot tell the difference. Node only.

import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as nodeSign, type KeyObject } from "node:crypto";
import { lowS, spkiToUncompressed, toBase64Url, type PasskeyAssertion } from "./passkey.js";

export class SoftwarePasskey {
  private readonly priv: KeyObject;
  readonly publicKey: Buffer; // 65-byte uncompressed point
  private counter = 0;

  constructor(privatePem?: string) {
    if (privatePem) {
      this.priv = createPrivateKey(privatePem);
    } else {
      this.priv = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    }
    const spki = createPublicKey(this.priv).export({ type: "spki", format: "der" });
    this.publicKey = Buffer.from(spkiToUncompressed(spki));
  }

  exportPrivate(): string {
    return this.priv.export({ type: "pkcs8", format: "pem" }).toString();
  }

  /** What a WebAuthn `get()` returns for `challenge` (the 32-byte authorisation payload). */
  assert(challenge: Uint8Array, rpId = "landed.example", origin = "https://landed.example"): PasskeyAssertion {
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: toBase64Url(challenge), origin, crossOrigin: false }));
    const authData = Buffer.alloc(37);
    createHash("sha256").update(rpId).digest().copy(authData, 0);
    authData[32] = 0x05; // user present + user verified
    authData.writeUInt32BE(++this.counter, 33);
    const signed = Buffer.concat([authData, createHash("sha256").update(clientData).digest()]);
    const raw = nodeSign("sha256", signed, { key: this.priv, dsaEncoding: "ieee-p1363" });
    return { authenticatorData: authData, clientDataJson: clientData, signature: lowS(raw) };
  }
}
