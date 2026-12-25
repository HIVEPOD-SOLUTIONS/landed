// The checker's hash chain for the private draw, kept on this device.
//
// Only a 32-byte root is stored. The chain is CHAIN_LENGTH links long, each the hash of the one
// before, and the contract holds only its END. A claim reveals the link just below the end, which
// proves (to anyone, and to the contract) that the checker knows the chain, and then becomes the new
// end. So nobody can tell who holds a winning ticket until that checker claims, and a link can only
// be used once. If this device is lost the account is not: it loses its place in private draws until
// it registers a new chain (`set_chain`), which needs its passkey.

import { CHAIN_LENGTH, chainPosition, makeChain } from "@landed/shared-browser";
import { fromHex, toHex } from "./sealed";

const KEY = "landed.drawchain.v1";

const slot = (account: string) => `${KEY}:${account}`;

function loadRoot(account: string): Uint8Array | null {
  try {
    const v = localStorage.getItem(slot(account));
    return v && /^[0-9a-f]{64}$/.test(v) ? fromHex(v) : null;
  } catch {
    return null;
  }
}

function saveRoot(account: string, root: Uint8Array): boolean {
  try {
    localStorage.setItem(slot(account), toHex(root));
    return localStorage.getItem(slot(account)) !== null;
  } catch {
    return false;
  }
}

/** The end of this account's chain, to register on chain. Makes a new root the first time. */
export function drawChainEnd(account: string, fresh = false): Uint8Array {
  let root = fresh ? null : loadRoot(account);
  if (!root) {
    root = crypto.getRandomValues(new Uint8Array(32));
    if (!saveRoot(account, root)) throw new Error("This browser cannot keep your draw chain, so you could not be picked in a private draw. Leave private browsing and try again.");
  }
  return makeChain(root, CHAIN_LENGTH).end;
}

/** Does this device hold the chain whose end the contract holds? If so, the next link to reveal; else null. */
export function nextLink(account: string, chainEnd: string | null): Uint8Array | null {
  const root = loadRoot(account);
  if (!root || !chainEnd) return null;
  const used = chainPosition(root, CHAIN_LENGTH, fromHex(chainEnd));
  if (used === null || used >= CHAIN_LENGTH) return null;
  return makeChain(root, CHAIN_LENGTH).link(used);
}

/** Does this device hold a draw chain for the account at all? */
export const hasDrawRoot = (account: string): boolean => loadRoot(account) !== null;
