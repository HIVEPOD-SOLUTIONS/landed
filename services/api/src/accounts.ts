// Passkey accounts, as the API sees them: reading one from the chain, which account a passkey may sign in to, and what a change
// to an account needs. Pure and injectable, so it is tested without a chain (test/accounts.test.ts); the routes in app.ts only
// call these. docs/RECOVERY.md explains the account (contracts/passkey-account-v2) and the threat model.
//
// Two kinds of account exist. VERSION 1 (contracts/passkey-account) has one passkey and no way to change it. VERSION 2 holds up
// to five passkeys and an optional recovery key. Both are found the same way: by a passkey's credential id (the address is fixed
// by it) or, for a passkey added later, by the account address its WebAuthn user handle carries.

import { StrKey, type xdr } from "@stellar/stellar-sdk";
import { MAX_PASSKEYS, MIN_RECOVERY_DELAY_S, accountFromUserHandle, bytes, credentialKeyId, fromBase64Url, hex, optionalRecoveryScVal, signerScVal, unhex } from "@landed/shared";

export interface PasskeyRef {
  /** SHA-256 of the credential id, hex. Null for a version 1 account, which does not store one. */
  id: string | null;
  /** The 65-byte uncompressed P-256 point. */
  key: Uint8Array;
}

export interface AccountView {
  version: 1 | 2;
  passkeys: PasskeyRef[];
  /** The recovery key is set, and how long a started recovery waits. Null for none (and always for version 1). */
  recovery: { delaySeconds: number } | null;
  /** A recovery that has been started: this passkey replaces the others at `readyAt` (ledger time, seconds). */
  pending: { signer: string; readyAt: number } | null;
}

export interface ViewChain {
  viewOn<T = unknown>(contractId: string, method: string): Promise<T>;
}

const asBytes = (v: unknown): Uint8Array | null => (v instanceof Uint8Array ? new Uint8Array(v) : null);

/** What `status()` of a version 2 account returns, read back: [signers, recovery or null, pending or null]. */
function fromStatus(native: unknown): AccountView | null {
  if (!Array.isArray(native) || native.length !== 3) return null;
  const [signers, recovery, pending] = native as [unknown, unknown, unknown];
  if (!Array.isArray(signers)) return null;
  const passkeys: PasskeyRef[] = [];
  for (const s of signers as { id?: unknown; key?: unknown }[]) {
    const id = asBytes(s?.id);
    const key = asBytes(s?.key);
    if (!id || !key) return null;
    passkeys.push({ id: hex(id), key });
  }
  const r = recovery as { delay?: unknown } | null;
  const p = pending as { signer?: { id?: unknown }; ready_at?: unknown } | null;
  const pid = p ? asBytes(p.signer?.id) : null;
  return {
    version: 2,
    passkeys,
    recovery: r && (typeof r.delay === "bigint" || typeof r.delay === "number") ? { delaySeconds: Number(r.delay) } : null,
    pending: p && pid && (typeof p.ready_at === "bigint" || typeof p.ready_at === "number") ? { signer: hex(pid), readyAt: Number(p.ready_at) } : null,
  };
}

/**
 * The account at `account`, or null when nothing there is a passkey account (or it cannot be read). A read that fails for a
 * moment looks the same as an account that is not there, as it always has for sign-in; the caller can ask again.
 */
export async function readAccount(chain: ViewChain, account: string): Promise<AccountView | null> {
  if (!StrKey.isValidContract(account)) return null;
  try {
    const v2 = fromStatus(await chain.viewOn<unknown>(account, "status"));
    if (v2) return v2;
  } catch {
    /* not a version 2 account: try version 1 */
  }
  try {
    const key = asBytes(await chain.viewOn<unknown>(account, "public_key"));
    return key ? { version: 1, passkeys: [{ id: null, key }], recovery: null, pending: null } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- signing in

/** The accounts a passkey might belong to, most likely first: the one its user handle names, then the one its id fixes. */
export function loginCandidates(o: { derived: string; userHandleB64?: unknown }): string[] {
  let named: string | null = null;
  if (typeof o.userHandleB64 === "string" && o.userHandleB64.length > 0 && o.userHandleB64.length <= 200) {
    try {
      named = accountFromUserHandle(fromBase64Url(o.userHandleB64));
    } catch {
      named = null;
    }
  }
  return named && named !== o.derived ? [named, o.derived] : [o.derived];
}

/**
 * The public keys in `view` that the passkey `keyIdHex` could be signing with. A version 2 account names its passkeys, so it is
 * the one with that id. A version 1 account has one key and no id, so its key is the only one worth trying. Either way the
 * signature is what decides: this only says which key to check it against.
 */
export function keysFor(view: AccountView, keyIdHex: string): Uint8Array[] {
  return view.version === 2 ? view.passkeys.filter((p) => p.id === keyIdHex).map((p) => p.key) : view.passkeys.map((p) => p.key);
}

// ---------------------------------------------------------------- changing an account

export type Change =
  | { action: "add_passkey"; credentialId: string; publicKey: string }
  | { action: "remove_passkey"; passkeyId: string }
  | { action: "set_recovery"; recoveryKey: string | null }
  | { action: "cancel_recovery" }
  | { action: "start_recovery"; credentialId: string; publicKey: string };

const validCredential = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{16,1400}$/.test(v);
const validPoint = (v: unknown): v is string => typeof v === "string" && /^04[0-9a-f]{128}$/i.test(v);
const hex32 = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/i.test(v);

/** The change a request asks for, or the reason it cannot be one. */
export function parseChange(body: unknown): Change | string {
  const b = (body ?? null) as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return "The request must be a JSON object.";
  switch (b.action) {
    case "add_passkey":
    case "start_recovery":
      if (!validCredential(b.credential_id) || !validPoint(b.public_key)) return "credential_id (base64url) and public_key (130 hex characters) are required.";
      return { action: b.action, credentialId: b.credential_id, publicKey: b.public_key.toLowerCase() };
    case "remove_passkey":
      return hex32(b.passkey_id) ? { action: "remove_passkey", passkeyId: b.passkey_id.toLowerCase() } : "passkey_id (64 hex characters) is required.";
    case "set_recovery":
      if (b.recovery_key === null) return { action: "set_recovery", recoveryKey: null };
      return hex32(b.recovery_key) ? { action: "set_recovery", recoveryKey: b.recovery_key.toLowerCase() } : "recovery_key (64 hex characters) or null is required.";
    case "cancel_recovery":
      return { action: "cancel_recovery" };
    default:
      return "action must be add_passkey, remove_passkey, set_recovery, cancel_recovery or start_recovery.";
  }
}

/** The call on the account that makes `c`, with its arguments. `delaySeconds` is how long a recovery started with the new recovery key waits. */
export function accountCall(c: Change, delaySeconds: number): { fn: string; args: xdr.ScVal[] } {
  switch (c.action) {
    case "add_passkey":
      return { fn: "add_signer", args: [signerScVal(credentialKeyId(c.credentialId), unhex(c.publicKey))] };
    case "start_recovery":
      return { fn: "start_recovery", args: [signerScVal(credentialKeyId(c.credentialId), unhex(c.publicKey))] };
    case "remove_passkey":
      return { fn: "remove_signer", args: [bytes(unhex(c.passkeyId))] };
    case "set_recovery":
      return { fn: "set_recovery", args: [optionalRecoveryScVal(c.recoveryKey ? unhex(c.recoveryKey) : null, delaySeconds)] };
    case "cancel_recovery":
      return { fn: "cancel_recovery", args: [] };
  }
}

/** Why `change` cannot be made to this account, in plain words; null when it can. The contract enforces every one of these too. */
export function refuseChange(view: AccountView, c: Change, keyIdOf: (credentialId: string) => string): string | null {
  if (view.version !== 2) return "This account was made before recovery existed, so it has one passkey and cannot be changed. Make a new account to get recovery.";
  switch (c.action) {
    case "add_passkey": {
      if (view.passkeys.length >= MAX_PASSKEYS) return `An account can hold ${MAX_PASSKEYS} passkeys. Remove one first.`;
      const id = keyIdOf(c.credentialId);
      if (view.passkeys.some((p) => p.id === id || hex(p.key) === c.publicKey)) return "This passkey is already on the account.";
      return null;
    }
    case "remove_passkey":
      if (!view.passkeys.some((p) => p.id === c.passkeyId)) return "That passkey is not on this account.";
      if (view.passkeys.length <= 1) return "The only passkey cannot be removed: the account would have none.";
      return null;
    case "set_recovery":
      return null;
    case "cancel_recovery":
      return view.pending ? null : "No recovery has been started on this account.";
    case "start_recovery":
      return view.recovery ? null : "This account has no recovery code, so a recovery cannot be started.";
  }
}

/** What the contract's own error numbers (contracts/passkey-account-v2) mean, for a call that failed there. */
const ACCOUNT_ERRORS: Record<number, string> = {
  1: "The passkey's signature was for something else.",
  2: "The device did not confirm you were there.",
  3: "The passkey's answer was cut short.",
  4: "That passkey is not on this account (it may have been removed or replaced).",
  5: "This account has no recovery code.",
  6: "That recovery code can only start a recovery.",
  7: "This passkey is already on the account.",
  8: `An account can hold ${MAX_PASSKEYS} passkeys.`,
  9: "The only passkey cannot be removed.",
  10: "That passkey is not on this account.",
  11: "No recovery has been started.",
  12: "The recovery is not ready yet: its waiting time has not passed.",
  13: `A recovery waits at least ${MIN_RECOVERY_DELAY_S} seconds.`,
};

export function accountErrorText(code: number | null | undefined, fallback: string): string {
  return (code != null && ACCOUNT_ERRORS[code]) || fallback;
}

// ---------------------------------------------------------------- settings

/** RECOVERY_DELAY_S: how long a started recovery waits. A short wait on the demo so it can be seen; two days otherwise. */
export function recoveryDelayFromEnv(env: Record<string, string | undefined>, demoMode: boolean): { seconds: number; problem: string | null } {
  const raw = (env.RECOVERY_DELAY_S ?? "").trim();
  if (raw === "") return { seconds: demoMode ? 120 : 172_800, problem: null };
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < MIN_RECOVERY_DELAY_S || n > 30 * 86_400) {
    return { seconds: demoMode ? 120 : 172_800, problem: `RECOVERY_DELAY_S must be a whole number of seconds from ${MIN_RECOVERY_DELAY_S} to ${30 * 86_400}.` };
  }
  return { seconds: n, problem: null };
}
