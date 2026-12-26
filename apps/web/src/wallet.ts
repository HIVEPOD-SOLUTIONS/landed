// DEMO WALLET. A throwaway TESTNET keypair kept in this browser's localStorage so
// the demo can sign transactions without an extension. Never put a real key here.

import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";

const KEY = "landed.demoWallet.v1";

export interface DemoWallet {
  public: string;
  sign: (xdr: string, passphrase: string) => string;
}

function load(): Keypair {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return Keypair.fromSecret(saved);
  } catch {
    /* storage unavailable: fall through to a session-only key */
  }
  const kp = Keypair.random();
  try {
    localStorage.setItem(KEY, kp.secret());
  } catch {
    /* private window: the key lives for this tab only */
  }
  return kp;
}

let cached: Keypair | null = null;

export function getWallet(): DemoWallet {
  cached ??= load();
  const kp = cached;
  return {
    public: kp.publicKey(),
    sign: (xdr, passphrase) => {
      const tx = TransactionBuilder.fromXDR(xdr, passphrase);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

export function resetWallet(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  cached = null;
}

/** The demo key's secret, to keep somewhere: the only way to open the same demo account in another browser. TESTNET ONLY. */
export function exportDemoKey(): string {
  cached ??= load();
  return cached.secret();
}

/** Use a saved demo key instead of this browser's. Says, in plain words, if it is not a Stellar secret key. Returns the account. */
export function importDemoKey(secret: string): string {
  let kp: Keypair;
  try {
    kp = Keypair.fromSecret(secret.trim());
  } catch {
    throw new Error("That is not a Stellar secret key. It starts with S and is 56 characters long.");
  }
  try {
    localStorage.setItem(KEY, kp.secret());
  } catch {
    /* a private window: the key lasts for this tab only */
  }
  cached = kp;
  return kp.publicKey();
}
