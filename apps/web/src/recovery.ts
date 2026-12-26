// What a person can do about the passkeys and the recovery code of their account, without the screens (those are RecoveryCard.tsx,
// RecoveryCodeCard.tsx and RecoverAccount.tsx). Version 2 accounts only: contracts/passkey-account-v2, docs/RECOVERY.md.
//
// A change to the account is signed by a passkey the account already has and paid for by the sponsor, the same way every other action
// is. The one exception is starting a recovery: that is signed by the recovery code, in this browser, with no passkey at all.

import {
  RECOVERY_CODE_PREFIX,
  accountUserHandle,
  bytesToHex,
  formatRecoveryCode,
  hexToBytes,
  newRecoverySeed,
  recoveryKeypair,
  recoveryPublicKey,
  recoverySignatureScVal,
} from "@landed/shared-browser";
import { api, type AccountStatus } from "./api";
import { createPasskey, credentialKeyId, signPayload } from "./passkey";
import type { Session } from "./session";

export type PasskeySession = Extract<Session, { kind: "passkey" }>;
type Step = (label: string) => void;

/** One change to the account, signed by the passkey in use (the one this session was signed in with) and sent by the sponsor. */
export async function changeAccount(s: PasskeySession, body: Record<string, unknown>, onStep?: Step): Promise<{ hash: string; explorer_url: string }> {
  onStep?.("Preparing…");
  const prep = await api.accountPrepare(s.account, body);
  onStep?.("Waiting for your passkey…");
  const signatures: { index: number; signature_scval: string }[] = [];
  for (const sg of prep.signers) signatures.push({ index: sg.index, signature_scval: await signPayload(s.credentialId, sg.payload, s.version ?? 1) });
  onStep?.("Waiting for Stellar to confirm…");
  return api.sponsoredSubmit(prep.xdr, prep.valid_until, signatures);
}

/** Make a new recovery code and put its key on the account (this replaces the old code, which stops working). Returns the code to show. */
export async function makeRecoveryCode(s: PasskeySession, onStep?: Step): Promise<string> {
  const seed = newRecoverySeed();
  await changeAccount(s, { action: "set_recovery", recovery_key: bytesToHex(recoveryPublicKey(seed)) }, onStep);
  return formatRecoveryCode(s.account, seed);
}

export async function removePasskey(s: PasskeySession, passkeyId: string, onStep?: Step): Promise<void> {
  await changeAccount(s, { action: "remove_passkey", passkey_id: passkeyId }, onStep);
}

export async function cancelRecovery(s: PasskeySession, onStep?: Step): Promise<void> {
  await changeAccount(s, { action: "cancel_recovery" }, onStep);
}

/** A passkey made on this device to be added to the account, waiting for the current passkey to confirm it. */
export interface BackupPasskey {
  credentialId: string;
  publicKeyHex: string;
}

/**
 * Step one of a backup passkey: the device makes it (a phone, a security key or this device: the browser asks which). It carries the
 * account's address so signing in finds the account. It is not on the account yet: `addBackupPasskey` does that. They are two steps so
 * each starts with a tap (a browser may refuse a second passkey prompt that does not).
 *
 * The passkey in use is deliberately NOT excluded. Excluding it would make the browser refuse to save the backup on this device, which
 * is right for a real backup but would stop the demo working on one laptop, and the refusal reads as "this device already has a
 * passkey", which does not say what to do. The card says where a backup is worth keeping instead.
 */
export async function createBackupPasskey(s: PasskeySession, name?: string): Promise<BackupPasskey> {
  const made = await createPasskey(name?.trim() || "Landed backup", { userHandle: accountUserHandle(s.account) });
  return { credentialId: made.credentialId, publicKeyHex: made.publicKeyHex };
}

/** Step two: the passkey in use adds the new one to the account. */
export async function addBackupPasskey(s: PasskeySession, b: BackupPasskey, onStep?: Step): Promise<void> {
  await changeAccount(s, { action: "add_passkey", credential_id: b.credentialId, public_key: b.publicKeyHex }, onStep);
}

// ---------------------------------------------------------------- losing every passkey

/** What a pasted recovery code says about its account, read from the chain, before anything is made or changed. */
export type CodeCheck = { ok: true; account: string; seed: Uint8Array; status: AccountStatus } | { ok: false; reason: string };

export async function checkRecoveryCode(text: string, parse: (t: string) => { ok: true; account: string; seed: Uint8Array } | { ok: false; reason: string }): Promise<CodeCheck> {
  const parsed = parse(text);
  if (!parsed.ok) return parsed;
  let status: AccountStatus;
  try {
    status = await api.account(parsed.account);
  } catch {
    return { ok: false, reason: "That account was not found. Check the recovery code, and that you are on the same Landed site you made the account on." };
  }
  if (status.version !== 2) return { ok: false, reason: "That account was made before recovery existed, so it cannot be recovered." };
  if (!status.recovery.enabled) return { ok: false, reason: "That account has no recovery code on it any more. A recovery code stops working once it has been used or replaced." };
  // The recovery key on the account must be the one this code makes: the account stores only the public half, so ask it to.
  return { ok: true, account: parsed.account, seed: parsed.seed, status };
}

/**
 * Lost every passkey: make a new passkey on this device and start a recovery of the account with the code. The code signs here, in this
 * browser; nothing else is asked of the person. The recovery takes effect after the account's waiting time unless one of its passkeys cancels it.
 */
export async function startRecovery(code: { account: string; seed: Uint8Array }, deviceName: string): Promise<{ credentialId: string; keyId: string }> {
  // The passkey first, with nothing awaited before it: some browsers want the prompt to follow the tap straight away.
  const made = await createPasskey(deviceName.trim() || "Landed (recovered)", { userHandle: accountUserHandle(code.account) });
  const prep = await api.accountPrepare(code.account, { action: "start_recovery", credential_id: made.credentialId, public_key: made.publicKeyHex });
  const pair = recoveryKeypair(code.seed);
  const signatures = prep.signers.map((sg) => ({ index: sg.index, signature_scval: recoverySignatureScVal(new Uint8Array(pair.sign(Buffer.from(hexToBytes(sg.payload))))).toXDR("base64") }));
  await api.sponsoredSubmit(prep.xdr, prep.valid_until, signatures);
  return { credentialId: made.credentialId, keyId: bytesToHex(await credentialKeyId(made.credentialId)) };
}

/** What a recovery looks like right now: waiting (with a countdown), ready to finish, or done. Pure, so it is tested. */
export type RecoveryProgress =
  | { state: "none" }
  | { state: "waiting"; secondsLeft: number; readyAt: number }
  | { state: "ready"; readyAt: number }
  | { state: "done" };

/**
 * `keyId` is the id of the passkey the recovery is for. Done means that passkey is on the account and nothing is pending. A different
 * passkey pending (someone else's recovery, or an older try) counts as "none" for this one.
 */
export function recoveryProgress(status: AccountStatus, keyId: string, serverClockOffsetS = 0, nowMs = Date.now()): RecoveryProgress {
  if (status.passkeys.some((p) => p.id === keyId) && !status.pending) return { state: "done" };
  if (!status.pending || status.pending.signer !== keyId) return { state: "none" };
  const now = nowMs / 1000 + serverClockOffsetS;
  const left = Math.ceil(status.pending.ready_at - now);
  return left > 0 ? { state: "waiting", secondsLeft: left, readyAt: status.pending.ready_at } : { state: "ready", readyAt: status.pending.ready_at };
}

// ---------------------------------------------------------------- the file a person keeps

/** The text a person saves or prints: the code, which account it is for, and what it does. */
export function recoveryFileText(code: string, account: string, waitLabel: string, made: Date): string {
  return [
    "LANDED RECOVERY CODE",
    "====================",
    "",
    "This gets your Landed account back if you lose every passkey on it.",
    "Keep it private and safe: print it, or put it in a password manager.",
    "Anyone who has it can start taking over the account. While a recovery is waiting, a passkey of the account can cancel it;",
    "once the waiting time is over, nothing can.",
    "",
    `Account:   ${account}`,
    `Made:      ${made.toISOString().slice(0, 10)}`,
    `Waiting time before a recovery takes effect: ${waitLabel}`,
    "",
    `To use it: open Landed, press "Lost your passkey?" on the sign-in page and paste the line below (it starts with ${RECOVERY_CODE_PREFIX}).`,
    "",
    code,
    "",
    "This is a TESTNET demo account. The code is not a Stellar key and works nowhere else.",
    "",
  ].join("\n");
}

/** Hand the person a file to keep. */
export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
