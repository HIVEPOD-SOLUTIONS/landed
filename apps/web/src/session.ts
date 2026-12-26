// The signed-in person: a requester, a checker, or both. They sign in with a passkey and
// every action they take (lock a fee, join as a checker, deposit, seal an answer, answer in
// the open) is signed with that passkey and checked on chain by their passkey account. A
// sponsor pays the network fee, so the account never needs XLM.
//
// Fallback: someone with no passkey on their device can still use a throwaway testnet key
// kept in localStorage (wallet.ts). It is labelled "Demo key" and offered as a small link
// under the passkey buttons, so nobody without a passkey is stuck.

import { useSyncExternalStore } from "react";
import { api, type Action } from "./api";
import { createPasskey, passkeySupported, signInAssertion, signPayload } from "./passkey";
import { forget } from "./push";
import { getWallet, resetWallet } from "./wallet";

export type Session =
  | { kind: "passkey"; account: string; credentialId: string; name: string }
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

/** New account: the device creates a passkey and the sponsor deploys the account it controls. */
export async function createAccount(name: string): Promise<Session> {
  const created = await createPasskey(name);
  const r = await api.passkeyRegister(created.credentialId, created.publicKeyHex);
  const s: Session = { kind: "passkey", account: r.account, credentialId: created.credentialId, name: name.trim() || "Landed account" };
  write(s);
  return s;
}

/** Sign in with a passkey already on this device (or synced to it). The server checks the signature against the key held on chain. */
export async function signIn(): Promise<Session> {
  const { challenge } = await api.passkeyChallenge();
  const assertion = await signInAssertion(challenge);
  const r = await api.passkeyLogin({ ...assertion, challenge });
  const s: Session = { kind: "passkey", account: r.account, credentialId: assertion.credential_id, name: "Landed account" };
  write(s);
  return s;
}

/** For devices with no passkey: a throwaway testnet key kept in this browser. */
export function startDemoKey(): Session {
  const s: Session = { kind: "demo-key", account: getWallet().public };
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
export async function authorize(s: Session, a: Action, onStep?: (label: string) => void): Promise<{ hash: string; explorer_url: string; appeal_id?: string }> {
  if (s.kind === "passkey") {
    onStep?.("Preparing…");
    const prep = await api.sponsoredPrepare({ ...a, caller: s.account });
    onStep?.("Waiting for your passkey…");
    const signatures: { index: number; signature_scval: string }[] = [];
    for (const sg of prep.signers) signatures.push({ index: sg.index, signature_scval: await signPayload(s.credentialId, sg.payload) });
    onStep?.("Waiting for Stellar to confirm…");
    const done = await api.sponsoredSubmit(prep.xdr, prep.valid_until, signatures);
    return { ...done, appeal_id: prep.appeal_id };
  }
  const wallet = getWallet();
  onStep?.("Building the transaction…");
  const built = await api.actionTx({ ...a, caller: wallet.public });
  onStep?.("Signing with the demo key…");
  const signed = wallet.sign(built.xdr, built.network_passphrase);
  onStep?.("Waiting for Stellar to confirm…");
  return { ...(await api.submit(signed)), appeal_id: built.appeal_id };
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
