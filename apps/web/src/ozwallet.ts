// Recipient wallet built with Smart Account Kit (OpenZeppelin smart accounts, WebAuthn
// passkeys). It is an alternative to this project's own small passkey account:
// the contract accepts either as the receipt confirmer, because both are just a C... address.
//
// Fees are paid by a relayer (OpenZeppelin Channels through a proxy), so the recipient
// holds no XLM. The kit and its relayer proxy are run by others; see DECISIONS.md.
// Not independently audited; testnet only.

import type { SmartAccountKit } from "smart-account-kit";
import { api, type DemoInfo } from "./api";

const KEY = "landed.ozwallet.v1";

export interface StoredOzWallet {
  credentialId: string;
  account: string; // the smart account, C...
}

export function loadOzWallet(): StoredOzWallet | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as StoredOzWallet) : null;
  } catch {
    return null;
  }
}

function saveOzWallet(w: StoredOzWallet): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(w));
  } catch {
    /* private window: the passkey exists on the device, just not remembered here */
  }
}

/** The kit is large, so it is only loaded when a person actually uses it. */
async function makeKit(info: DemoInfo): Promise<SmartAccountKit> {
  const sa = info.smart_account;
  if (!sa) throw new Error("This server has no smart account settings.");
  const { SmartAccountKit } = await import("smart-account-kit");
  return new SmartAccountKit({
    rpcUrl: info.rpc,
    networkPassphrase: info.passphrase,
    accountWasmHash: sa.account_wasm_hash,
    webauthnVerifierAddress: sa.webauthn_verifier,
    relayerUrl: sa.relayer_url,
    rpName: "Landed (testnet demo)",
    rpId: location.hostname,
  });
}

export async function createOzWallet(info: DemoInfo): Promise<StoredOzWallet> {
  const kit = await makeKit(info);
  const r = await kit.createWallet("Landed", "recipient", { autoSubmit: true });
  const w = { credentialId: r.credentialId, account: r.contractId };
  saveOzWallet(w);
  return w;
}

/** Confirm receipt with the OpenZeppelin wallet: sign the authorisation entry with the passkey, a relayer pays. */
export async function confirmWithOzWallet(info: DemoInfo, payoutId: string, w: StoredOzWallet): Promise<{ hash: string; explorer_url: string }> {
  const kit = await makeKit(info);
  await kit.connectWallet({ credentialId: w.credentialId, contractId: w.account });
  const prep = await api.relayedPrepare(payoutId, w.account);
  const auth = [...prep.auth];
  for (const i of prep.sign_indexes) {
    auth[i] = await kit.signAuthEntry(auth[i]!, { expiration: prep.valid_until, contextRuleIds: [0] });
  }
  return api.relayedSubmit(prep.func, auth);
}
