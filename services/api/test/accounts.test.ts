import { StrKey, scValToNative } from "@stellar/stellar-sdk";
import { MAX_PASSKEYS, accountUserHandle, credentialKeyId, toBase64Url } from "@landed/shared";
import { describe, expect, it } from "vitest";
import { accountCall, accountErrorText, keysFor, loginCandidates, parseChange, readAccount, recoveryDelayFromEnv, refuseChange, type AccountView, type Change } from "../src/accounts.js";

const ACCOUNT = StrKey.encodeContract(Buffer.alloc(32, 5));
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 9));
const point = (n: number): Buffer => Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => (i + n) & 255)]);
const credential = (n: number): string => toBase64Url(Buffer.alloc(32, n));
const idOf = (credentialId: string): string => credentialKeyId(credentialId).toString("hex");
const keyIdOf = idOf;

/** A chain whose views answer from a table; a value that is an Error makes that read fail. */
const chainOf = (answers: Record<string, unknown>) => ({
  viewOn: async <T,>(_contract: string, method: string): Promise<T> => {
    const a = answers[method];
    if (a instanceof Error || a === undefined) throw a ?? new Error(`no function ${method}`);
    return a as T;
  },
});

const v2 = (extra: Partial<AccountView> = {}): AccountView => ({
  version: 2,
  passkeys: [{ id: idOf(credential(1)), key: new Uint8Array(point(1)) }],
  recovery: { delaySeconds: 120 },
  pending: null,
  ...extra,
});
const v1: AccountView = { version: 1, passkeys: [{ id: null, key: new Uint8Array(point(1)) }], recovery: null, pending: null };

describe("reading an account from the chain", () => {
  it("reads a version 2 account's passkeys, recovery key and pending recovery from one call", async () => {
    const native = [[{ id: Buffer.alloc(32, 7), key: point(3) }, { id: Buffer.alloc(32, 8), key: point(4) }], { key: Buffer.alloc(32, 2), delay: 120n }, { signer: { id: Buffer.alloc(32, 8), key: point(4) }, ready_at: 1_800_000_120n }];
    const v = await readAccount(chainOf({ status: native }), ACCOUNT);
    expect(v).toEqual({
      version: 2,
      passkeys: [
        { id: "07".repeat(32), key: new Uint8Array(point(3)) },
        { id: "08".repeat(32), key: new Uint8Array(point(4)) },
      ],
      recovery: { delaySeconds: 120 },
      pending: { signer: "08".repeat(32), readyAt: 1_800_000_120 },
    });
  });

  it("reads one with no recovery key and nothing pending", async () => {
    const v = await readAccount(chainOf({ status: [[{ id: Buffer.alloc(32, 7), key: point(3) }], null, null] }), ACCOUNT);
    expect(v).toMatchObject({ version: 2, recovery: null, pending: null });
    expect(v?.passkeys).toHaveLength(1);
  });

  it("falls back to a version 1 account, which has one key and no id", async () => {
    const v = await readAccount(chainOf({ status: new Error("no such function"), public_key: point(1) }), ACCOUNT);
    expect(v).toEqual(v1);
  });

  it("is null for an address that is not a passkey account, for a bad address, and for an answer it cannot read", async () => {
    expect(await readAccount(chainOf({}), ACCOUNT)).toBeNull();
    expect(await readAccount(chainOf({ status: new Error("x"), public_key: new Error("y") }), ACCOUNT)).toBeNull();
    expect(await readAccount(chainOf({ status: [[{ id: Buffer.alloc(32, 7), key: point(3) }], null, null] }), "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H")).toBeNull();
    // A status that is not three things, or holds a passkey without its key, is not a version 2 account.
    expect(await readAccount(chainOf({ status: [[], null], public_key: new Error("y") }), ACCOUNT)).toBeNull();
    expect(await readAccount(chainOf({ status: [[{ id: Buffer.alloc(32, 7) }], null, null], public_key: new Error("y") }), ACCOUNT)).toBeNull();
  });
});

describe("which account a passkey signs in to", () => {
  const derived = ACCOUNT;
  const handle = (account: string): string => toBase64Url(accountUserHandle(account));

  it("tries the account the user handle names first, then the one the credential id fixes", () => {
    expect(loginCandidates({ derived, userHandleB64: handle(OTHER) })).toEqual([OTHER, ACCOUNT]);
    expect(loginCandidates({ derived })).toEqual([ACCOUNT]);
    expect(loginCandidates({ derived, userHandleB64: handle(ACCOUNT) })).toEqual([ACCOUNT]);
  });

  it("ignores a user handle that names no account: random bytes, garbage, nothing, or too much", () => {
    for (const h of [toBase64Url(crypto.getRandomValues(new Uint8Array(16))), "!!!not base64!!!", "", undefined, null, 42, "A".repeat(500)]) {
      expect(loginCandidates({ derived, userHandleB64: h }), String(h).slice(0, 20)).toEqual([ACCOUNT]);
    }
  });

  it("picks the key by the passkey's id on a version 2 account, and tries the only key of a version 1 account", () => {
    const a = v2({ passkeys: [{ id: "aa".repeat(32), key: new Uint8Array(point(1)) }, { id: "bb".repeat(32), key: new Uint8Array(point(2)) }] });
    expect(keysFor(a, "bb".repeat(32))).toEqual([new Uint8Array(point(2))]);
    expect(keysFor(a, "cc".repeat(32))).toEqual([]);
    expect(keysFor(v1, "cc".repeat(32))).toEqual([new Uint8Array(point(1))]);
  });
});

describe("a request to change an account", () => {
  it("reads each kind and rejects what it cannot use", () => {
    const cid = credential(2);
    const pk = point(2).toString("hex").toUpperCase();
    expect(parseChange({ action: "add_passkey", credential_id: cid, public_key: pk })).toEqual({ action: "add_passkey", credentialId: cid, publicKey: pk.toLowerCase() });
    expect(parseChange({ action: "start_recovery", credential_id: cid, public_key: pk })).toMatchObject({ action: "start_recovery" });
    expect(parseChange({ action: "remove_passkey", passkey_id: "AB".repeat(32) })).toEqual({ action: "remove_passkey", passkeyId: "ab".repeat(32) });
    expect(parseChange({ action: "set_recovery", recovery_key: "cd".repeat(32) })).toEqual({ action: "set_recovery", recoveryKey: "cd".repeat(32) });
    expect(parseChange({ action: "set_recovery", recovery_key: null })).toEqual({ action: "set_recovery", recoveryKey: null });
    expect(parseChange({ action: "cancel_recovery" })).toEqual({ action: "cancel_recovery" });
    for (const bad of [null, "x", {}, { action: "drain" }, { action: "add_passkey" }, { action: "add_passkey", credential_id: "short", public_key: pk }, { action: "add_passkey", credential_id: cid, public_key: "04" + "ab" }, { action: "remove_passkey", passkey_id: "xyz" }, { action: "set_recovery" }, { action: "set_recovery", recovery_key: "nope" }]) {
      expect(typeof parseChange(bad), JSON.stringify(bad)).toBe("string");
    }
  });

  it("refuses, in plain words, what the contract would refuse", () => {
    const add = (n: number): Change => ({ action: "add_passkey", credentialId: credential(n), publicKey: point(n).toString("hex") });
    // Version 1 cannot be changed at all.
    expect(refuseChange(v1, add(2), keyIdOf)).toMatch(/before recovery existed/);
    expect(refuseChange(v1, { action: "cancel_recovery" }, keyIdOf)).toMatch(/before recovery existed/);
    // Adding: a new passkey is fine; the same id or the same key again is not; a sixth is not.
    expect(refuseChange(v2(), add(2), keyIdOf)).toBeNull();
    expect(refuseChange(v2(), add(1), keyIdOf)).toMatch(/already on the account/);
    expect(refuseChange(v2(), { action: "add_passkey", credentialId: credential(2), publicKey: point(1).toString("hex") }, keyIdOf)).toMatch(/already on the account/);
    const full = v2({ passkeys: Array.from({ length: MAX_PASSKEYS }, (_, i) => ({ id: `${i}`.repeat(64).slice(0, 64), key: new Uint8Array(point(10 + i)) })) });
    expect(refuseChange(full, add(2), keyIdOf)).toMatch(/can hold 5 passkeys/);
    // Removing: one that is there, but not the last.
    const two = v2({ passkeys: [...v2().passkeys, { id: "bb".repeat(32), key: new Uint8Array(point(2)) }] });
    expect(refuseChange(two, { action: "remove_passkey", passkeyId: "bb".repeat(32) }, keyIdOf)).toBeNull();
    expect(refuseChange(two, { action: "remove_passkey", passkeyId: "cc".repeat(32) }, keyIdOf)).toMatch(/not on this account/);
    expect(refuseChange(v2(), { action: "remove_passkey", passkeyId: v2().passkeys[0]!.id! }, keyIdOf)).toMatch(/only passkey/);
    // Recovery: starting needs a recovery code; cancelling needs something to cancel; setting one is always allowed.
    expect(refuseChange(v2({ recovery: null }), { action: "start_recovery", credentialId: credential(2), publicKey: point(2).toString("hex") }, keyIdOf)).toMatch(/no recovery code/);
    expect(refuseChange(v2(), { action: "start_recovery", credentialId: credential(2), publicKey: point(2).toString("hex") }, keyIdOf)).toBeNull();
    expect(refuseChange(v2(), { action: "cancel_recovery" }, keyIdOf)).toMatch(/No recovery has been started/);
    expect(refuseChange(v2({ pending: { signer: "bb".repeat(32), readyAt: 5 } }), { action: "cancel_recovery" }, keyIdOf)).toBeNull();
    expect(refuseChange(v2({ recovery: null }), { action: "set_recovery", recoveryKey: "cd".repeat(32) }, keyIdOf)).toBeNull();
  });

  it("turns each change into the call the account has, with the arguments it takes", () => {
    const cid = credential(2);
    const add = accountCall({ action: "add_passkey", credentialId: cid, publicKey: point(2).toString("hex") }, 120);
    expect(add.fn).toBe("add_signer");
    const signer = scValToNative(add.args[0]!) as { id: Uint8Array; key: Uint8Array };
    expect(Buffer.from(signer.id).toString("hex")).toBe(idOf(cid));
    expect(Buffer.from(signer.key).equals(point(2))).toBe(true);
    expect(accountCall({ action: "start_recovery", credentialId: cid, publicKey: point(2).toString("hex") }, 120).fn).toBe("start_recovery");
    const rm = accountCall({ action: "remove_passkey", passkeyId: "ab".repeat(32) }, 120);
    expect(rm.fn).toBe("remove_signer");
    expect(Buffer.from(scValToNative(rm.args[0]!) as Uint8Array).toString("hex")).toBe("ab".repeat(32));
    const set = accountCall({ action: "set_recovery", recoveryKey: "cd".repeat(32) }, 90);
    expect(set.fn).toBe("set_recovery");
    expect(scValToNative(set.args[0]!)).toMatchObject({ delay: 90n });
    expect(scValToNative(accountCall({ action: "set_recovery", recoveryKey: null }, 90).args[0]!)).toBeNull();
    expect(accountCall({ action: "cancel_recovery" }, 90)).toEqual({ fn: "cancel_recovery", args: [] });
  });
});

describe("the contract's error numbers and the settings", () => {
  it("says what each of the account contract's errors means, and falls back for any other", () => {
    for (let code = 1; code <= 13; code++) expect(accountErrorText(code, "x"), String(code)).not.toBe("x");
    expect(accountErrorText(6, "x")).toMatch(/only start a recovery/);
    expect(accountErrorText(12, "x")).toMatch(/not ready/);
    expect(accountErrorText(99, "fallback")).toBe("fallback");
    expect(accountErrorText(null, "fallback")).toBe("fallback");
  });

  it("waits 120 s on the demo and two days otherwise, takes RECOVERY_DELAY_S when it is usable, and says when it is not", () => {
    expect(recoveryDelayFromEnv({}, true)).toEqual({ seconds: 120, problem: null });
    expect(recoveryDelayFromEnv({}, false)).toEqual({ seconds: 172_800, problem: null });
    expect(recoveryDelayFromEnv({ RECOVERY_DELAY_S: "60" }, false)).toEqual({ seconds: 60, problem: null });
    expect(recoveryDelayFromEnv({ RECOVERY_DELAY_S: " 3600 " }, true)).toEqual({ seconds: 3600, problem: null });
    for (const bad of ["59", "0", "-5", "1.5", "soon", "2592001"]) {
      expect(recoveryDelayFromEnv({ RECOVERY_DELAY_S: bad }, true).problem, bad).toMatch(/RECOVERY_DELAY_S must be a whole number/);
    }
  });
});
