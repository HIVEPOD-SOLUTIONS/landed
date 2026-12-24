import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { SoftwarePasskey, contractAddress, passkeyAccountAddress, passkeySalt, spkiToUncompressed, toBase64Url, verifyLoginAssertion } from "../src/index.js";

const PASS = "Test SDF Network ; September 2015";
const challenge = toBase64Url(new Uint8Array(32).fill(7));

function login(pk: SoftwarePasskey, ch = new Uint8Array(32).fill(7)) {
  const a = pk.assert(ch);
  return { authenticatorData: toBase64Url(a.authenticatorData), clientDataJson: toBase64Url(a.clientDataJson), signature: toBase64Url(a.signature) };
}

describe("passkey sign-in", () => {
  it("derives one fixed account address per passkey", () => {
    const deployer = Keypair.random().publicKey();
    const a = passkeyAccountAddress(deployer, "cred-1", PASS);
    expect(StrKey.isValidContract(a)).toBe(true);
    expect(passkeyAccountAddress(deployer, "cred-1", PASS)).toBe(a);
    expect(passkeyAccountAddress(deployer, "cred-2", PASS)).not.toBe(a);
    expect(passkeyAccountAddress(Keypair.random().publicKey(), "cred-1", PASS)).not.toBe(a);
    expect(passkeyAccountAddress(deployer, "cred-1", "Public Global Stellar Network ; September 2015")).not.toBe(a);
    expect(contractAddress(deployer, passkeySalt("cred-1"), PASS)).toBe(a);
  });

  it("accepts a real assertion over the issued challenge", () => {
    const pk = new SoftwarePasskey();
    expect(verifyLoginAssertion(pk.publicKey, login(pk), challenge)).toEqual({ ok: true });
  });

  it("accepts the DER signature browsers return", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const point = spkiToUncompressed(publicKey.export({ type: "spki", format: "der" }));
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: "http://localhost:4000" }));
    const authData = Buffer.alloc(37);
    authData[32] = 0x05;
    const der = sign("sha256", Buffer.concat([authData, createHash("sha256").update(clientData).digest()]), privateKey);
    const r = verifyLoginAssertion(point, { authenticatorData: toBase64Url(authData), clientDataJson: toBase64Url(clientData), signature: toBase64Url(der) }, challenge);
    expect(r).toEqual({ ok: true });
  });

  it("refuses another passkey, another challenge, or a tampered response", () => {
    const pk = new SoftwarePasskey();
    const other = new SoftwarePasskey();
    expect(verifyLoginAssertion(other.publicKey, login(pk), challenge).ok).toBe(false);
    expect(verifyLoginAssertion(pk.publicKey, login(pk, new Uint8Array(32).fill(8)), challenge).ok).toBe(false);
    const a = login(pk);
    const data = JSON.parse(Buffer.from(a.clientDataJson, "base64url").toString());
    const forged = { ...a, clientDataJson: toBase64Url(Buffer.from(JSON.stringify({ ...data, origin: "https://evil.example" }))) };
    expect(verifyLoginAssertion(pk.publicKey, forged, challenge).ok).toBe(false);
  });

  it("refuses a response without user presence or of the wrong type", () => {
    const pk = new SoftwarePasskey();
    const a = login(pk);
    const auth = Buffer.from(a.authenticatorData, "base64url");
    auth[32] = 0;
    expect(verifyLoginAssertion(pk.publicKey, { ...a, authenticatorData: toBase64Url(auth) }, challenge)).toMatchObject({ ok: false });
    const create = toBase64Url(Buffer.from(JSON.stringify({ type: "webauthn.create", challenge })));
    expect(verifyLoginAssertion(pk.publicKey, { ...a, clientDataJson: create }, challenge)).toMatchObject({ ok: false, reason: "This is not a sign-in response." });
  });
});
