import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SoftwarePasskey, derToRaw, fromBase64Url, lowS, spkiToUncompressed, toBase64Url } from "../src/index.js";

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const sBig = (raw: Uint8Array) => BigInt("0x" + Buffer.from(raw.slice(32)).toString("hex"));

describe("passkey helpers", () => {
  it("converts a DER signature to raw r||s that still verifies", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    for (let i = 0; i < 40; i++) {
      const msg = Buffer.from(`message ${i}`);
      const der = sign("sha256", msg, privateKey); // DER, like WebAuthn returns (randomised per call)
      const raw = derToRaw(der);
      expect(raw).toHaveLength(64);
      expect(verify("sha256", msg, { key: publicKey, dsaEncoding: "ieee-p1363" }, raw)).toBe(true);
      // and low-s normalisation keeps it valid
      expect(verify("sha256", msg, { key: publicKey, dsaEncoding: "ieee-p1363" }, lowS(raw))).toBe(true);
    }
  });

  it("extracts the 65-byte point from an SPKI key", () => {
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const spki = publicKey.export({ type: "spki", format: "der" });
    const point = spkiToUncompressed(spki);
    expect(point).toHaveLength(65);
    expect(point[0]).toBe(4);
    expect(() => spkiToUncompressed(new Uint8Array(10))).toThrow();
  });

  it("forces a low s without changing r, and leaves a low s alone", () => {
    const raw = new Uint8Array(64);
    raw.fill(1, 0, 32);
    const high = N - 5n; // a high s
    const hex = high.toString(16).padStart(64, "0");
    raw.set(Buffer.from(hex, "hex"), 32);
    const fixed = lowS(raw);
    expect(sBig(fixed)).toBe(5n);
    expect(Buffer.from(fixed.slice(0, 32)).equals(Buffer.from(raw.slice(0, 32)))).toBe(true);
    expect(lowS(fixed)).toEqual(fixed);
  });

  it("round-trips base64url", () => {
    const b = Buffer.from([251, 255, 254, 0, 1, 2]);
    expect(toBase64Url(b)).toBe("-__-AAEC");
    expect(Buffer.from(fromBase64Url("-__-AAEC")).equals(b)).toBe(true);
  });

  it("the software authenticator makes assertions a standard verifier accepts", () => {
    const pk = new SoftwarePasskey();
    const challenge = createHash("sha256").update("payload").digest();
    const a = pk.assert(challenge);
    expect(JSON.parse(Buffer.from(a.clientDataJson).toString()).challenge).toBe(toBase64Url(challenge));
    expect(a.authenticatorData[32]! & 1).toBe(1); // user present
    const signed = Buffer.concat([a.authenticatorData, createHash("sha256").update(a.clientDataJson).digest()]);
    const key = createPublicKey({ key: Buffer.concat([Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex"), pk.publicKey]), format: "der", type: "spki" });
    expect(verify("sha256", signed, { key, dsaEncoding: "ieee-p1363" }, a.signature), "signature must verify under the 65-byte key").toBe(true);
    expect(sBig(a.signature) <= N >> 1n).toBe(true);
  });
});
