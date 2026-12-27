// The signed-in person: a requester, a checker, or both. They sign in with a passkey and
// every action they take (lock a fee, join as a checker, deposit, seal an answer, answer in
// the open) is signed with that passkey and checked on chain by their passkey account. A
// sponsor pays the network fee, so the account never needs XLM.
//
// Fallback: someone with no passkey on their device can still use a throwaway testnet key
// kept in localStorage (wallet.ts). It is labelled "Demo key" and offered as a small link
// under the passkey buttons, so nobody without a passkey is stuck.

import { useSyncExternalStore } from "react";
import { bytesToHex, formatRecoveryCode, newRecoverySeed, recoveryPublicKey } from "@landed/shared-browser";
import { api, type Action } from "./api";
import { encryptSealed } from "./backup";
import { createPasskey, passkeySupported, signInAssertion, signPayload, takePrf } from "./passkey";
import { markBackedUp, type SealedAnswer } from "./sealed";
import { forget } from "./push";
import { getWallet, importDemoKey, resetWallet } from "./wallet";

export type Session =
  /** `version` 2 is an account with recovery (up to five passkeys and a recovery code). An account made before that is 1, and so is a session saved before the field existed. */
  | { kind: "passkey"; account: string; credentialId: string; name: string; version?: 1 | 2 }
  | { kind: "demo-key"; account: string };

const KEY = "landed.session.v1";
const listeners = new Set<() => void>();
let current: Session | null = read();

function read(): Session | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as Session) : null;
  } catch {
    return null;
  }
}

function write(s: Session | null) {
  // This browser must stop hearing about the account that is leaving (a sign-out, or a different account signing in).
  if (current && current.account !== s?.account) void forget();
  current = s;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* private window: the session lasts for this tab only */
  }
  listeners.forEach((l) => l());
}

export const getSession = (): Session | null => current;

export function useSession(): Session | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export interface NewAccount {
  session: Extract<Session, { kind: "passkey" }>;
  /** The recovery code to show the person, once: it exists only here and on whatever they save it to. Null when the server offers none. */
  recovery: { code: string; delaySeconds: number } | null;
}

/**
 * New account: the device creates a passkey, this browser makes a recovery code, and the sponsor deploys the account the passkey
 * controls with the code's PUBLIC half on it. The person is NOT signed in yet: the caller shows the code first and calls
 * `startSession` once they have saved it, because this is the only moment the code exists.
 */
export async function createAccount(name: string): Promise<NewAccount> {
  const seed = newRecoverySeed();
  const created = await createPasskey(name);
  const r = await api.passkeyRegister(created.credentialId, created.publicKeyHex, bytesToHex(recoveryPublicKey(seed)));
  const session = { kind: "passkey" as const, account: r.account, credentialId: created.credentialId, name: name.trim() || "Landed account", version: r.version ?? 1 };
  return { session, recovery: r.recovery?.enabled ? { code: formatRecoveryCode(r.account, seed), delaySeconds: r.recovery.delay_seconds } : null };
}

/** Sign in as `s`. */
export function startSession(s: Session): void {
  write(s);
}

/** Sign in with a passkey already on this device (or synced to it), or with this one if `credentialId` is given. The server checks the signature against the key held on chain. */
export async function signIn(credentialId?: string): Promise<Session> {
  const { challenge } = await api.passkeyChallenge();
  const assertion = await signInAssertion(challenge, credentialId);
  const r = await api.passkeyLogin({ ...assertion, challenge });
  const s: Session = { kind: "passkey", account: r.account, credentialId: assertion.credential_id, name: "Landed account", version: r.version ?? 1 };
  write(s);
  return s;
}

/** For devices with no passkey: a throwaway testnet key kept in this browser. */
export function startDemoKey(): Session {
  const s: Session = { kind: "demo-key", account: getWallet().public };
  write(s);
  return s;
}

/** Use a saved demo key (see DemoKeyBackup): the same demo account again. */
export function restoreDemoKey(secret: string): Session {
  const s: Session = { kind: "demo-key", account: importDemoKey(secret) };
  write(s);
  return s;
}

export function signOut(): void {
  write(null);
}

/** Replace the throwaway key (demo-key sessions only). */
export function newDemoKey(): void {
  resetWallet();
  write({ kind: "demo-key", account: getWallet().public });
}

export { passkeySupported };

/**
 * Do one action as the signed-in account. With a passkey: the API prepares the call, the passkey
 * signs the authorisation, the sponsor submits and pays. With the demo key: the key signs the whole
 * transaction and pays its own fee.
 */
export async function authorize(
  s: Session,
  a: Action,
  onStep?: (label: string) => void,
  /** `backup`: a sealed answer to keep an encrypted copy of, with the seal (backup.ts). Only a passkey that can make the secret gives one. */
  opts: { backup?: { checkId: string; record: SealedAnswer } } = {},
): Promise<{ hash: string; explorer_url: string; appeal_id?: string; backed_up?: boolean }> {
  if (s.kind === "passkey") {
    onStep?.("Preparing…");
    const prep = await api.sponsoredPrepare({ ...a, caller: s.account });
    onStep?.("Waiting for your passkey…");
    const signatures: { index: number; signature_scval: string }[] = [];
    for (const sg of prep.signers) signatures.push({ index: sg.index, signature_scval: await signPayload(s.credentialId, sg.payload, s.version ?? 1) });
    // The tap that signed also returned the passkey's secret, when the device can make one: an encrypted copy of the answer goes with the seal.
    let backup: { check_id: string; blob: string } | undefined;
    if (opts.backup) {
      const secret = takePrf(s.credentialId);
      if (secret) {
        try {
          backup = { check_id: opts.backup.checkId, blob: await encryptSealed(secret, s.account, opts.backup.checkId, opts.backup.record) };
        } catch {
          backup = undefined; // no copy; the seal itself goes ahead
        }
      }
    }
    onStep?.("Waiting for Stellar to confirm…");
    const done = await api.sponsoredSubmit(prep.xdr, prep.valid_until, signatures, backup);
    if (opts.backup && done.backed_up) markBackedUp(s.account, opts.backup.checkId);
    return { ...done, appeal_id: prep.appeal_id, backed_up: done.backed_up === true };
  }
  const wallet = getWallet();
  onStep?.("Building the transaction…");
  const built = await api.actionTx({ ...a, caller: wallet.public });
  onStep?.("Signing with the browser key…");
  const signed = wallet.sign(built.xdr, built.network_passphrase);
  onStep?.("Waiting for Stellar to confirm…");
  return { ...(await api.submit(signed)), appeal_id: built.appeal_id };
}

/**
 * Send tokens to another wallet address. A passkey account signs with its passkey and the sponsor pays the fee; a demo key signs the
 * whole transaction and pays its own. Nothing is sent that the person did not sign for.
 */
export async function sendTokens(s: Session, to: string, amount: string, onStep?: (label: string) => void): Promise<{ hash: string; explorer_url: string }> {
  onStep?.("Preparing…");
  const prep = await api.transfer({ from: s.account, to, amount });
  if (prep.kind === "classic") {
    onStep?.("Signing with the browser key…");
    const signed = getWallet().sign(prep.xdr, prep.network_passphrase);
    onStep?.("Waiting for Stellar to confirm…");
    return api.submit(signed);
  }
  if (s.kind !== "passkey") throw new Error("This account cannot sign that transfer.");
  onStep?.("Waiting for your passkey…");
  const signatures: { index: number; signature_scval: string }[] = [];
  for (const sg of prep.signers) signatures.push({ index: sg.index, signature_scval: await signPayload(s.credentialId, sg.payload, s.version ?? 1) });
  onStep?.("Waiting for Stellar to confirm…");
  return api.sponsoredSubmit(prep.xdr, prep.valid_until, signatures);
}

/** Give this account test tokens (demo only). A classic demo key first needs test XLM and a trustline. */
export async function getTestTokens(s: Session, onStep?: (label: string) => void): Promise<boolean> {
  if (s.kind === "demo-key") {
    const wallet = getWallet();
    onStep?.("Preparing your account…");
    const prep = await api.walletPrepare(wallet.public);
    if (prep.needs_trustline && prep.xdr && prep.network_passphrase) {
      onStep?.("Adding the test token…");
      await api.submit(wallet.sign(prep.xdr, prep.network_passphrase));
    }
  }
  onStep?.("Receiving test tokens…");
  return (await api.walletFund(s.account)).funded;
}
