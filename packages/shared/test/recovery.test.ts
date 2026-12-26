import { Keypair, StrKey, scValToNative } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  HELP_REQUEST_PREFIX,
  MAX_GUARDIANS,
  MAX_PASSKEYS,
  MIN_RECOVERY_DELAY_S,
  RECOVERY_CODE_PREFIX,
  accountFromUserHandle,
  accountUserHandle,
  base32Decode,
  base32Encode,
  deskSignatureScVal,
  formatHelpRequest,
  formatRecoveryCode,
  guardianSetScVal,
  optionalGuardianSetScVal,
  optionalRecoveryScVal,
  parseHelpRequest,
  parseRecoveryCode,
  passkeySignatureV2ScVal,
  recoveryKeypair,
  recoveryPublicKey,
  recoveryScVal,
  recoverySignatureScVal,
  signerScVal,
} from "../src/recovery.js";

const ACCOUNT = StrKey.encodeContract(Buffer.alloc(32, 5));
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 9));
/** A fixed seed, so every case below is the same on every run. */
const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 255);
const point = (): Uint8Array => Uint8Array.from([4, ...Array.from({ length: 64 }, (_, i) => i + 1)]);

describe("base32", () => {
  it("matches RFC 4648's vectors and round-trips", () => {
    const enc = (s: string) => base32Encode(new TextEncoder().encode(s));
    expect([enc(""), enc("f"), enc("fo"), enc("foo"), enc("foob"), enc("fooba"), enc("foobar")]).toEqual(["", "MY", "MZXQ", "MZXW6", "MZXW6YQ", "MZXW6YTB", "MZXW6YTBOI"]);
    for (let n = 0; n < 40; n++) {
      const b = crypto.getRandomValues(new Uint8Array(n));
      expect(Array.from(base32Decode(base32Encode(b))!)).toEqual(Array.from(b));
    }
    expect(base32Decode("MZXW1")).toBeNull(); // 1 is not in the alphabet
    expect(base32Encode(SEED)).toHaveLength(52);
  });
});

describe("the recovery code", () => {
  const code = formatRecoveryCode(ACCOUNT, SEED);

  it("is one line with the prefix, the account, the secret in groups of four and a check", () => {
    expect(code.startsWith(`${RECOVERY_CODE_PREFIX}:${ACCOUNT}:`)).toBe(true);
    const [, , secret, check] = code.split(":") as [string, string, string, string];
    expect(secret.split("-")).toHaveLength(13);
    expect(secret.split("-").every((g) => /^[A-Z2-7]{4}$/.test(g))).toBe(true);
    expect(check).toMatch(/^[A-Z2-7]{4}$/);
    expect(formatRecoveryCode(ACCOUNT, SEED)).toBe(code);
    expect(formatRecoveryCode(OTHER, SEED)).not.toBe(code);
  });

  it("reads back to the account and the 32 secret bytes", () => {
    const r = parseRecoveryCode(code);
    expect(r).toMatchObject({ ok: true, account: ACCOUNT });
    expect(r.ok && Array.from(r.seed)).toEqual(Array.from(SEED));
  });

  it("does not mind case, spaces, line breaks, quotes, missing dashes, or a whole saved file around it", () => {
    const messy = [
      code.toLowerCase(),
      ` ${code} `,
      code.replace(/-/g, ""),
      code.replace(/:/g, ": "),
      `"${code}"`,
      code.replace(/-/g, "\n"),
      `LANDED RECOVERY CODE\nKeep this safe.\n\nAccount: ${ACCOUNT}\n\nPaste this line:\n${code}\n\nMade 2026-12-26.\n`,
    ];
    for (const m of messy) {
      const r = parseRecoveryCode(m);
      expect(r.ok, m.slice(0, 40)).toBe(true);
      expect(r.ok && r.account).toBe(ACCOUNT);
      expect(r.ok && Array.from(r.seed)).toEqual(Array.from(SEED));
    }
  });

  it("catches a mistyped secret instead of guessing", () => {
    const [prefix, account, secret, check] = code.split(":") as [string, string, string, string];
    const chars = secret.replace(/-/g, "");
    let caught = 0;
    for (let i = 0; i < chars.length; i++) {
      for (const sub of ["A", "7", chars[i] === "Q" ? "R" : "Q"]) {
        if (sub === chars[i]) continue;
        const typo = chars.slice(0, i) + sub + chars.slice(i + 1);
        const r = parseRecoveryCode([prefix, account, typo, check].join(":"));
        if (!r.ok) caught++;
        else expect(Array.from(r.seed)).not.toEqual(Array.from(SEED)); // never the right answer, whatever else
      }
    }
    // Every one of these single-character slips is caught.
    expect(caught).toBe(chars.length * 3 - chars.split("").filter((c) => c === "A").length - chars.split("").filter((c) => c === "7").length);
    const r = parseRecoveryCode([prefix, account, chars, check === "AAAA" ? "BBBB" : "AAAA"].join(":"));
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.reason).toMatch(/typo/);
  });

  it("says what is wrong when it is not a code", () => {
    const why = (t: string) => {
      const r = parseRecoveryCode(t);
      return r.ok ? "ok" : r.reason;
    };
    expect(why("")).toMatch(/not a Landed recovery code/);
    expect(why("hello")).toMatch(/not a Landed recovery code/);
    expect(why(`${RECOVERY_CODE_PREFIX}:${ACCOUNT}`)).toMatch(/cut short/);
    expect(why(code.replace(ACCOUNT, "CNOTANADDRESS"))).toMatch(/account address/);
    expect(why(code.replace(ACCOUNT, "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H"))).toMatch(/account address/); // a G… account is not a contract
    expect(why(code.split(":").slice(0, 2).concat(["ABCD-EFGH", "AAAA"]).join(":"))).toMatch(/wrong length/);
    expect(why(code.replace(/^(.*?:.*?:.)./, "$11"))).toMatch(/cannot have/);
  });

  it("refuses to make a code for the wrong things", () => {
    expect(() => formatRecoveryCode("GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H", SEED)).toThrow(/contract account/);
    expect(() => formatRecoveryCode(ACCOUNT, new Uint8Array(31))).toThrow(/32 bytes/);
  });

  it("makes a key whose public half the account can verify", () => {
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const pub = recoveryPublicKey(seed);
    expect(pub).toHaveLength(32);
    const message = Buffer.from("a 32 byte authorisation payload!");
    const sig = recoveryKeypair(seed).sign(message);
    expect(Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(pub))).verify(message, sig)).toBe(true);
    expect(() => recoveryKeypair(new Uint8Array(16))).toThrow(/32 bytes/);
  });
});

describe("the passkey's user handle", () => {
  it("carries the account, fits WebAuthn's 64 bytes, and differs each time", () => {
    const a = accountUserHandle(ACCOUNT);
    const b = accountUserHandle(ACCOUNT);
    expect(a.length).toBeLessThanOrEqual(64);
    expect(a).toHaveLength(64);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false); // so two passkeys on one device do not replace each other
    expect(accountFromUserHandle(a)).toBe(ACCOUNT);
    expect(accountFromUserHandle(accountUserHandle(OTHER))).toBe(OTHER);
    expect(accountFromUserHandle(accountUserHandle(ACCOUNT, new Uint8Array(7)))).toBe(ACCOUNT);
  });

  it("ignores a handle that is anything else, such as the random bytes older passkeys carry", () => {
    expect(accountFromUserHandle(crypto.getRandomValues(new Uint8Array(16)))).toBeNull();
    expect(accountFromUserHandle(crypto.getRandomValues(new Uint8Array(64)))).toBeNull();
    expect(accountFromUserHandle(new TextEncoder().encode("C".repeat(56)))).toBeNull(); // right shape, bad checksum
    expect(accountFromUserHandle(null)).toBeNull();
    expect(accountFromUserHandle(undefined)).toBeNull();
    expect(accountFromUserHandle(new Uint8Array(0))).toBeNull();
    expect(() => accountUserHandle("GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H")).toThrow(/contract account/);
  });
});

describe("what the v2 account is given", () => {
  const assertion = { authenticatorData: Uint8Array.from([1, 2, 3]), clientDataJson: Uint8Array.from([4, 5]), signature: new Uint8Array(64).fill(7) };

  it("writes a passkey signature as the contract's enum: Passkey(struct with the key id)", () => {
    const keyId = new Uint8Array(32).fill(9);
    const native = scValToNative(passkeySignatureV2ScVal(keyId, assertion)) as [string, Record<string, Uint8Array>];
    expect(native[0]).toBe("Passkey");
    expect(Object.keys(native[1])).toEqual(["authenticator_data", "client_data_json", "key_id", "signature"]); // sorted, as Soroban wants
    expect(Buffer.from(native[1].key_id!).equals(Buffer.from(keyId))).toBe(true);
    expect(Array.from(native[1].authenticator_data!)).toEqual([1, 2, 3]);
  });

  it("writes a recovery signature as Recovery(64 bytes)", () => {
    const native = scValToNative(recoverySignatureScVal(new Uint8Array(64).fill(3))) as [string, Uint8Array];
    expect(native[0]).toBe("Recovery");
    expect(native[1]).toHaveLength(64);
    expect(() => recoverySignatureScVal(new Uint8Array(63))).toThrow(/64 bytes/);
  });

  it("writes a passkey and a recovery config as the structs the constructor takes, and checks their sizes", () => {
    const s = scValToNative(signerScVal(new Uint8Array(32).fill(1), point())) as { id: Uint8Array; key: Uint8Array };
    expect(Object.keys(s)).toEqual(["id", "key"]);
    expect(s.key).toHaveLength(65);
    const r = scValToNative(recoveryScVal(new Uint8Array(32).fill(2), 120)) as { delay: bigint; key: Uint8Array };
    expect(Object.keys(r)).toEqual(["delay", "key"]);
    expect(r.delay).toBe(120n);
    expect(() => signerScVal(new Uint8Array(31), point())).toThrow(/32 bytes/);
    expect(() => signerScVal(new Uint8Array(32), new Uint8Array(65))).toThrow(/uncompressed/);
    expect(() => recoveryScVal(new Uint8Array(32), MIN_RECOVERY_DELAY_S - 1)).toThrow(/at least 60/);
    expect(() => recoveryScVal(new Uint8Array(32), 90.5)).toThrow();
    expect(() => recoveryScVal(new Uint8Array(31), 120)).toThrow(/32 bytes/);
  });

  it("writes 'no recovery key' as an empty Option", () => {
    expect(scValToNative(optionalRecoveryScVal(null, 120))).toBeNull();
    expect(scValToNative(optionalRecoveryScVal(new Uint8Array(32).fill(2), 120))).toMatchObject({ delay: 120n });
  });

  it("keeps its limits next to the contract's", () => {
    expect(MAX_PASSKEYS).toBe(5);
    expect(MIN_RECOVERY_DELAY_S).toBe(60);
  });
});

describe("guardians and the ID desk, as the account is given them", () => {
  const G = (n: number): string => StrKey.encodeContract(Buffer.alloc(32, 40 + n));

  it("writes the guardian set the contract reads: addresses, a threshold, a delay", () => {
    const native = scValToNative(guardianSetScVal([G(1), G(2), G(3)], 2, 7200)) as { guardians: string[]; threshold: number; delay: bigint };
    expect(native).toEqual({ guardians: [G(1), G(2), G(3)], threshold: 2, delay: 7200n });
    expect(scValToNative(optionalGuardianSetScVal(null, 7200))).toBeNull();
    expect(scValToNative(optionalGuardianSetScVal({ guardians: [G(1)], threshold: 1 }, 7200))).toMatchObject({ threshold: 1 });
  });

  it("makes the same checks as the contract before a signature is asked for", () => {
    expect(() => guardianSetScVal([], 1, 7200)).toThrow(/one to 5 guardians/);
    expect(() => guardianSetScVal(Array.from({ length: MAX_GUARDIANS + 1 }, (_, i) => G(i)), 2, 7200)).toThrow(/one to 5 guardians/);
    expect(() => guardianSetScVal([G(1), G(1)], 1, 7200)).toThrow(/once/);
    expect(() => guardianSetScVal([G(1), Keypair.random().publicKey()], 1, 7200)).toThrow(/contract account/);
    expect(() => guardianSetScVal([G(1), G(2)], 0, 7200)).toThrow(/threshold/);
    expect(() => guardianSetScVal([G(1), G(2)], 3, 7200)).toThrow(/threshold/);
    expect(() => guardianSetScVal([G(1)], 1, MIN_RECOVERY_DELAY_S - 1)).toThrow(/at least 60 seconds/);
    expect(() => guardianSetScVal([G(1)], 1.5, 7200)).toThrow(/threshold/);
  });

  it("writes the ID desk's signature the way the contract's Signature::Desk reads it", () => {
    const sig = new Uint8Array(64).fill(7);
    expect(scValToNative(deskSignatureScVal(sig))).toEqual(["Desk", Buffer.from(sig)]);
    expect(() => deskSignatureScVal(new Uint8Array(63))).toThrow(/64 bytes/);
    // And it is not the recovery code's signature: the contract tells them apart by the name.
    expect(scValToNative(recoverySignatureScVal(sig))[0]).toBe("Recovery");
  });
});

describe("the help request a guardian is sent", () => {
  const credentialId = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";
  const key = Buffer.from(point()).toString("hex");
  const line = formatHelpRequest(ACCOUNT, credentialId, key);

  it("is one line with the account, the new passkey and a check", () => {
    expect(line.startsWith(`${HELP_REQUEST_PREFIX}:${ACCOUNT}:${credentialId}:${key}:`)).toBe(true);
    expect(line).not.toMatch(/\s/);
    expect(parseHelpRequest(line)).toEqual({ ok: true, account: ACCOUNT, credentialId, publicKey: key });
  });

  it("is read out of a message around it, with spaces and line breaks the chat put in", () => {
    const wrapped = `Hi, it's me. Please approve this:\n\n${line.slice(0, 60)}\n${line.slice(60, 150)} ${line.slice(150)}\n\nThanks!`;
    expect(parseHelpRequest(wrapped)).toEqual({ ok: true, account: ACCOUNT, credentialId, publicKey: key });
    expect(parseHelpRequest(line.toLowerCase().replace(HELP_REQUEST_PREFIX.toLowerCase(), HELP_REQUEST_PREFIX))).toMatchObject({ ok: false });
  });

  it("is refused, with a reason, when it is damaged or not a help request", () => {
    const bad = (text: string): string => {
      const r = parseHelpRequest(text);
      if (r.ok) throw new Error("should not parse");
      return r.reason;
    };
    expect(bad("hello")).toMatch(/not a Landed help request/);
    expect(bad(`${HELP_REQUEST_PREFIX}:${ACCOUNT}`)).toMatch(/cut short/);
    expect(bad(line.replace(ACCOUNT, "CNOPE"))).toMatch(/account address/);
    expect(bad(line.replace(credentialId, "short"))).toMatch(/passkey id/);
    expect(bad(line.replace(key, `04${"zz".repeat(64)}`))).toMatch(/passkey key/);
    // One character changed anywhere, or the check missing, or a different passkey under the same check.
    expect(bad(line.replace(credentialId, `${credentialId.slice(0, -1)}${credentialId.endsWith("A") ? "B" : "A"}`))).toMatch(/check does not match/);
    expect(bad(line.slice(0, -4) + (line.endsWith("AAAA") ? "BBBB" : "AAAA"))).toMatch(/check does not match/);
    expect(bad(line.slice(0, -5))).toMatch(/cut short|check does not match/);
    // A different account under the same check.
    expect(bad(line.replace(ACCOUNT, OTHER))).toMatch(/check does not match/);
  });

  it("refuses to be made from something that is not an account, a credential id or a P-256 point", () => {
    expect(() => formatHelpRequest("GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H", credentialId, key)).toThrow(/contract account/);
    expect(() => formatHelpRequest(ACCOUNT, "short", key)).toThrow(/base64url/);
    expect(() => formatHelpRequest(ACCOUNT, credentialId, "04ab")).toThrow(/130 hex/);
  });
});
