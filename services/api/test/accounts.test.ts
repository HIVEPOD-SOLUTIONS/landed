import { Keypair, StrKey, scValToNative } from "@stellar/stellar-sdk";
import { MAX_PASSKEYS, accountUserHandle, credentialKeyId, toBase64Url } from "@landed/shared";
import { describe, expect, it } from "vitest";
import { accountCall, accountErrorText, keysFor, loginCandidates, parseChange, readAccount, recoveryDelayFromEnv, refuseApproval, refuseChange, type AccountView, type Change } from "../src/accounts.js";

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
  extended: true,
  guardians: null,
  approvals: [],
  desk: null,
  ...extra,
});
const v1: AccountView = { version: 1, passkeys: [{ id: null, key: new Uint8Array(point(1)) }], recovery: null, pending: null, extended: false, guardians: null, approvals: [], desk: null };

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
      // An account made before guardians existed has no status_ext.
      extended: false,
      guardians: null,
      approvals: [],
      desk: null,
    });
  });

  it("reads a newer account's guardians, their open approvals and the ID desk from status_ext", async () => {
    const g1 = StrKey.encodeContract(Buffer.alloc(32, 11));
    const g2 = StrKey.encodeContract(Buffer.alloc(32, 12));
    const signer = { id: Buffer.alloc(32, 8), key: point(4) };
    const native = [
      [{ id: Buffer.alloc(32, 7), key: point(3) }],
      { key: Buffer.alloc(32, 2), delay: 120n },
      null,
      { guardians: [g1, g2], threshold: 2, delay: 7200n },
      [{ guardian: g1, signer, at: 1_800_000_000n }],
      { key: Buffer.alloc(32, 9), delay: 300n },
    ];
    const v = await readAccount(chainOf({ status_ext: native }), ACCOUNT);
    expect(v).toMatchObject({
      version: 2,
      extended: true,
      recovery: { delaySeconds: 120 },
      pending: null,
      guardians: { addresses: [g1, g2], threshold: 2, delaySeconds: 7200 },
      approvals: [{ guardian: g1, signer: "08".repeat(32), at: 1_800_000_000 }],
      desk: { key: "09".repeat(32), delaySeconds: 300 },
    });
    // Nothing set: all of it is null or empty.
    const bare = await readAccount(chainOf({ status_ext: [[{ id: Buffer.alloc(32, 7), key: point(3) }], null, null, null, [], null] }), ACCOUNT);
    expect(bare).toMatchObject({ extended: true, guardians: null, approvals: [], desk: null });
    // A status_ext that is not six things, or has an approval it cannot read, is not trusted: the older status is tried.
    const older = await readAccount(chainOf({ status_ext: [[], null, null], status: [[{ id: Buffer.alloc(32, 7), key: point(3) }], null, null] }), ACCOUNT);
    expect(older).toMatchObject({ extended: false });
    const garbled = await readAccount(chainOf({ status_ext: [[{ id: Buffer.alloc(32, 7), key: point(3) }], null, null, null, [{ guardian: 5 }], null], status: new Error("no") }), ACCOUNT);
    expect(garbled).toBeNull();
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
    const g = [OTHER, StrKey.encodeContract(Buffer.alloc(32, 12))];
    expect(parseChange({ action: "set_guardians", guardians: [` ${g[0]} `, g[1]], threshold: 2 })).toEqual({ action: "set_guardians", guardians: g, threshold: 2 });
    expect(parseChange({ action: "clear_guardians" })).toEqual({ action: "clear_guardians" });
    expect(parseChange({ action: "set_desk", enabled: true })).toEqual({ action: "set_desk", enabled: true });
    expect(parseChange({ action: "set_desk", enabled: false })).toEqual({ action: "set_desk", enabled: false });
    for (const bad of [{ action: "set_guardians" }, { action: "set_guardians", guardians: [], threshold: 1 }, { action: "set_guardians", guardians: ["nope"], threshold: 1 }, { action: "set_guardians", guardians: [Keypair.random().publicKey()], threshold: 1 }, { action: "set_guardians", guardians: g, threshold: 1.5 }, { action: "set_guardians", guardians: g, threshold: "2" }, { action: "set_guardians", guardians: Array.from({ length: 6 }, (_, i) => StrKey.encodeContract(Buffer.alloc(32, 20 + i))), threshold: 1 }, { action: "set_desk" }, { action: "set_desk", enabled: "yes" }]) {
      expect(typeof parseChange(bad), JSON.stringify(bad)).toBe("string");
    }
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

describe("guardians and the ID desk", () => {
  const G = (n: number): string => StrKey.encodeContract(Buffer.alloc(32, 30 + n));
  const set = (guardians: string[], threshold: number): Change => ({ action: "set_guardians", guardians, threshold });
  const withGuardians = (extra: Partial<AccountView> = {}): AccountView => v2({ guardians: { addresses: [G(1), G(2), G(3)], threshold: 2, delaySeconds: 120 }, ...extra });

  it("refuses, in plain words, a set of guardians the contract would refuse", () => {
    expect(refuseChange(v2(), set([G(1), G(2)], 2), keyIdOf, { account: ACCOUNT })).toBeNull();
    expect(refuseChange(v1, set([G(1)], 1), keyIdOf)).toMatch(/before recovery existed/);
    expect(refuseChange(v2({ extended: false }), set([G(1)], 1), keyIdOf)).toMatch(/before guardians and ID-check recovery existed/);
    expect(refuseChange(v2(), set([], 1), keyIdOf)).toMatch(/one to 5 guardians/);
    expect(refuseChange(v2(), set(Array.from({ length: 6 }, (_, i) => G(i)), 2), keyIdOf)).toMatch(/one to 5 guardians/);
    expect(refuseChange(v2(), set([G(1), G(1)], 1), keyIdOf)).toMatch(/named once/);
    expect(refuseChange(v2(), set([G(1), ACCOUNT], 1), keyIdOf, { account: ACCOUNT })).toMatch(/its own guardian/);
    expect(refuseChange(v2(), set([G(1), G(2)], 0), keyIdOf)).toMatch(/from 1 to 2/);
    expect(refuseChange(v2(), set([G(1), G(2)], 3), keyIdOf)).toMatch(/from 1 to 2/);
  });

  it("lets guardians be removed only when there are some", () => {
    expect(refuseChange(withGuardians(), { action: "clear_guardians" }, keyIdOf)).toBeNull();
    expect(refuseChange(v2(), { action: "clear_guardians" }, keyIdOf)).toMatch(/no guardians to remove/);
    expect(refuseChange(v2({ extended: false }), { action: "clear_guardians" }, keyIdOf)).toMatch(/before guardians/);
  });

  it("offers ID-check recovery only on a server that has a real ID provider, and turns it off only when it is on", () => {
    expect(refuseChange(v2(), { action: "set_desk", enabled: true }, keyIdOf, { deskOffered: true })).toBeNull();
    expect(refuseChange(v2(), { action: "set_desk", enabled: true }, keyIdOf, { deskOffered: false })).toMatch(/does not offer recovery by ID check/);
    expect(refuseChange(v2(), { action: "set_desk", enabled: true }, keyIdOf)).toMatch(/does not offer recovery by ID check/);
    expect(refuseChange(v2({ desk: { key: "09".repeat(32), delaySeconds: 120 } }), { action: "set_desk", enabled: false }, keyIdOf)).toBeNull();
    expect(refuseChange(v2(), { action: "set_desk", enabled: false }, keyIdOf)).toMatch(/not turned on/);
    expect(refuseChange(v2({ extended: false }), { action: "set_desk", enabled: true }, keyIdOf, { deskOffered: true })).toMatch(/before guardians/);
  });

  it("lets a passkey cancel guardian approvals that have not yet started a recovery", () => {
    expect(refuseChange(v2(), { action: "cancel_recovery" }, keyIdOf)).toMatch(/No recovery has been started/);
    expect(refuseChange(withGuardians({ approvals: [{ guardian: G(1), signer: "bb".repeat(32), at: 1 }] }), { action: "cancel_recovery" }, keyIdOf)).toBeNull();
  });

  it("turns them into the calls the account has", () => {
    const call = accountCall(set([G(1), G(2)], 2), 7200);
    expect(call.fn).toBe("set_guardians");
    expect(scValToNative(call.args[0]!)).toEqual({ guardians: [G(1), G(2)], threshold: 2, delay: 7200n });
    const clear = accountCall({ action: "clear_guardians" }, 7200);
    expect(clear.fn).toBe("set_guardians");
    expect(scValToNative(clear.args[0]!)).toBeNull();
    const desk = Buffer.alloc(32, 9);
    const on = accountCall({ action: "set_desk", enabled: true }, 300, new Uint8Array(desk));
    expect(on.fn).toBe("set_desk");
    expect(scValToNative(on.args[0]!)).toEqual({ key: desk, delay: 300n });
    expect(scValToNative(accountCall({ action: "set_desk", enabled: false }, 300).args[0]!)).toBeNull();
    expect(() => accountCall({ action: "set_desk", enabled: true }, 300)).toThrow(/desk's key/);
  });

  it("checks that a guardian may approve a passkey before a signature is asked for", () => {
    const newId = idOf(credential(5));
    const newKey = point(5).toString("hex");
    const view = withGuardians();
    expect(refuseApproval(view, G(1), newId, newKey)).toBeNull();
    expect(refuseApproval(v2(), G(1), newId, newKey)).toMatch(/no guardians/);
    expect(refuseApproval(v2({ extended: false }), G(1), newId, newKey)).toMatch(/no guardians/);
    expect(refuseApproval(v1, G(1), newId, newKey)).toMatch(/no guardians/);
    expect(refuseApproval(view, G(9), newId, newKey)).toMatch(/not one of this account's guardians/);
    // The passkey is already on the account, by id or by key.
    expect(refuseApproval(view, G(1), view.passkeys[0]!.id!, newKey)).toMatch(/already on the account/);
    expect(refuseApproval(view, G(1), newId, Buffer.from(view.passkeys[0]!.key).toString("hex"))).toMatch(/already on the account/);
    // This guardian already approved this passkey; another guardian, or this one for another passkey, may.
    const approved = withGuardians({ approvals: [{ guardian: G(1), signer: newId, at: 1 }] });
    expect(refuseApproval(approved, G(1), newId, newKey)).toMatch(/already approved/);
    expect(refuseApproval(approved, G(2), newId, newKey)).toBeNull();
    expect(refuseApproval(approved, G(1), idOf(credential(6)), point(6).toString("hex"))).toBeNull();
  });

  it("explains the contract's new error numbers", () => {
    for (const code of [14, 15, 16, 17, 18, 19]) expect(accountErrorText(code, "x"), String(code)).not.toBe("x");
  });
});
