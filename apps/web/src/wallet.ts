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
