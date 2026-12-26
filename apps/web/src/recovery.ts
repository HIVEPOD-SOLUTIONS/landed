// What a person can do about the passkeys and the recovery code of their account, without the screens (those are RecoveryCard.tsx,
// RecoveryCodeCard.tsx and RecoverAccount.tsx). Version 2 accounts only: contracts/passkey-account-v2, docs/RECOVERY.md.
//
// A change to the account is signed by a passkey the account already has and paid for by the sponsor, the same way every other action
// is. The one exception is starting a recovery: that is signed by the recovery code, in this browser, with no passkey at all.

import {
  MAX_GUARDIANS,
  RECOVERY_CODE_PREFIX,
  accountUserHandle,
  bytesToHex,
  formatHelpRequest,
  formatRecoveryCode,
  hexToBytes,
  newRecoverySeed,
  recoveryKeypair,
  recoveryPublicKey,
  recoverySignatureScVal,
} from "@landed/shared-browser";
import { StrKey } from "@stellar/stellar-sdk";
import { api, type AccountStatus, type DeskRecoveryCheck } from "./api";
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

// ---------------------------------------------------------------- guardians and the ID check (the owner's side)

/** Name the guardians, and how many must agree. A passkey of the account signs it. */
export async function saveGuardians(s: PasskeySession, guardians: string[], threshold: number, onStep?: Step): Promise<void> {
  await changeAccount(s, { action: "set_guardians", guardians, threshold }, onStep);
}

export async function removeGuardians(s: PasskeySession, onStep?: Step): Promise<void> {
  await changeAccount(s, { action: "clear_guardians" }, onStep);
}

/** Turn recovery by ID check on or off for this account. A passkey of the account signs it. */
export async function setDeskRecovery(s: PasskeySession, enabled: boolean, onStep?: Step): Promise<void> {
  await changeAccount(s, { action: "set_desk", enabled }, onStep);
}

/**
 * The guardians a person typed: one address on each line (commas and spaces work too). Null reason when it is a list the account will take.
 * The server and the contract check again; this saves a round trip and says what is wrong in the person's words.
 */
export function parseGuardianInput(text: string, own: string): { ok: true; addresses: string[] } | { ok: false; reason: string } {
  const addresses = text
    .split(/[\s,;]+/)
    .map((a) => a.trim())
    .filter((a) => a !== "");
  if (addresses.length === 0) return { ok: false, reason: "Paste the address of each guardian, one on each line." };
  const bad = addresses.find((a) => !StrKey.isValidContract(a));
  if (bad) return { ok: false, reason: `${bad.slice(0, 8)}… is not a Landed account address. It starts with C and is 56 characters long: ask your guardian to copy it from Your account.` };
  if (new Set(addresses).size !== addresses.length) return { ok: false, reason: "Each guardian can be named once." };
  if (addresses.includes(own)) return { ok: false, reason: "Your own address is not a guardian: it is the account being recovered." };
  if (addresses.length > MAX_GUARDIANS) return { ok: false, reason: `At most ${MAX_GUARDIANS} guardians.` };
  return { ok: true, addresses };
}

/** What a person keeps about their guardians: the account address they will need, who the guardians are, and what to do. */
export function guardianFileText(account: string, guardians: string[], threshold: number, waitLabel: string, made: Date): string {
  return [
    "LANDED GUARDIANS",
    "================",
    "",
    "This is how your Landed account can be recovered if you lose every passkey AND your recovery code.",
    "",
    `Account:   ${account}`,
    `Saved:     ${made.toISOString().slice(0, 10)}`,
    `Guardians: ${threshold} of ${guardians.length} must agree`,
    ...guardians.map((g, i) => `  ${i + 1}. ${g}`),
    `A recovery they start waits ${waitLabel} before it takes effect. Any passkey of the account can cancel it until then.`,
    "",
    "To use it:",
    `  1. Open Landed, press "Lost your passkey?" on the sign-in page, choose "Ask my guardians" and type the account address above.`,
    "  2. This device makes a new passkey and gives you a help request. Send it to your guardians.",
    '  3. Each guardian opens Landed, signs in, opens "Help a friend", pastes the request and approves it, after speaking to you.',
    "  4. When enough have approved, the recovery starts and waits. Then the new passkey replaces the old ones.",
    "",
    "Your guardians can do nothing else to your account. This is a TESTNET demo account.",
    "",
  ].join("\n");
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

// ---------------------------------------------------------------- losing everything: guardians

/** A passkey made on this device for an account that is being recovered, and the line to send to its guardians. */
export interface HelpRequestMade {
  credentialId: string;
  publicKeyHex: string;
  /** SHA-256 of the credential id, hex: how the account names this passkey. */
  keyId: string;
  /** `LANDED-HELP-1:…`: the account and the new passkey. Nothing in it is secret. */
  request: string;
}

/** Make the new passkey here, for `account`, and the help request that names it. Nothing is sent anywhere yet. */
export async function makeHelpRequest(account: string, deviceName: string): Promise<HelpRequestMade> {
  const made = await createPasskey(deviceName.trim() || "Landed (recovered)", { userHandle: accountUserHandle(account) });
  return { credentialId: made.credentialId, publicKeyHex: made.publicKeyHex, keyId: bytesToHex(await credentialKeyId(made.credentialId)), request: formatHelpRequest(account, made.credentialId, made.publicKeyHex) };
}

/** How many of the guardians needed have approved the passkey `keyId`. */
export function guardianProgress(status: AccountStatus, keyId: string): { approved: number; needed: number } | null {
  if (!status.guardians) return null;
  return { approved: (status.approvals ?? []).filter((a) => a.signer === keyId).length, needed: status.guardians.threshold };
}

/** A guardian approves the recovery in `request`. The GUARDIAN's passkey signs; the sponsor pays. Refused, in words, when it is not allowed. */
export async function approveRecovery(guardian: PasskeySession, request: { account: string; credentialId: string; publicKey: string }, onStep?: Step): Promise<{ hash: string; explorer_url: string }> {
  onStep?.("Preparing…");
  const prep = await api.accountApprove(request.account, { guardian: guardian.account, credential_id: request.credentialId, public_key: request.publicKey });
  onStep?.("Waiting for your passkey…");
  const signatures: { index: number; signature_scval: string }[] = [];
  for (const sg of prep.signers) signatures.push({ index: sg.index, signature_scval: await signPayload(guardian.credentialId, sg.payload, guardian.version ?? 1) });
  onStep?.("Waiting for Stellar to confirm…");
  return api.sponsoredSubmit(prep.xdr, prep.valid_until, signatures);
}

// ---------------------------------------------------------------- losing everything: the ID check

/** Step one: the ID number and a live selfie. The server checks them with its ID provider and answers with the account and a token. */
export async function checkIdForRecovery(document: string, selfie: string): Promise<DeskRecoveryCheck> {
  return api.deskRecoverVerify({ document, selfie });
}

/** Step two: make the new passkey here and have the ID desk start the recovery. */
export async function startDeskRecovery(check: DeskRecoveryCheck, deviceName: string): Promise<{ account: string; credentialId: string; keyId: string }> {
  const made = await createPasskey(deviceName.trim() || "Landed (recovered)", { userHandle: accountUserHandle(check.account) });
  await api.deskRecoverStart({ token: check.token, credential_id: made.credentialId, public_key: made.publicKeyHex });
  return { account: check.account, credentialId: made.credentialId, keyId: bytesToHex(await credentialKeyId(made.credentialId)) };
}
