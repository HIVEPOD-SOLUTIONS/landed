// Sending tokens to another wallet address, as the API sees it: what a request must say and what it may not do. Pure, so it is tested
// without a chain (test/transfers.test.ts); the route in app.ts builds the call and the browser signs it.
//
// The token is the demo's test token (7 decimals). A person sends it by signing a plain token transfer from their own account to any
// Stellar address, and receives by giving that address to whoever sends. Nothing here converts anything to cash: that needs a real
// token and an anchor or exchange, which this testnet demo does not have (README, "Money in and out").

import { StrKey } from "@stellar/stellar-sdk";
import { ONE } from "@landed/shared";

export interface Transfer {
  from: string;
  to: string;
  /** In the token's smallest unit (7 decimals). */
  amount: bigint;
}

/** The most one transfer may carry: a million tokens. A test token, but a typo should not move a thousand times what was meant. */
export const MAX_TRANSFER = 1_000_000n * ONE;

const isAddress = (v: unknown): v is string => typeof v === "string" && (StrKey.isValidEd25519PublicKey(v) || StrKey.isValidContract(v));

/** The transfer a request asks for, or the reason it cannot be one, in words a person can act on. */
export function parseTransfer(body: unknown): Transfer | string {
  const b = (body ?? null) as { from?: unknown; to?: unknown; amount?: unknown } | null;
  if (!b || typeof b !== "object") return "The request must be a JSON object.";
  if (!isAddress(b.from)) return "from must be an account address: a Stellar account (G…) or a Landed passkey account (C…).";
  if (typeof b.to !== "string" || b.to.trim() === "") return "Type the wallet address to send to.";
  const to = b.to.trim();
  if (!isAddress(to)) return "That is not a wallet address. A Stellar address starts with G or C and is 56 characters long.";
  if (to === b.from) return "That is your own address. Send to a different one.";
  if (typeof b.amount !== "string" || !/^\d{1,20}$/.test(b.amount)) return "amount must be a whole number of the token's smallest unit (7 decimals).";
  const amount = BigInt(b.amount);
  if (amount <= 0n) return "The amount must be more than zero.";
  if (amount > MAX_TRANSFER) return "That is more than one transfer may carry.";
  return { from: b.from, to, amount };
}

/**
 * Addresses a transfer must never go to, because what is sent there cannot be taken out again: the Landed contract (it credits nobody),
 * the token contract itself, and the token's issuer (a transfer to the issuer destroys it).
 */
export function refuseDestination(to: string, own: { contractId: string; tokenId: string; issuer: string; tokenCode: string }): string | null {
  if (to === own.contractId) return "That is the Landed contract's own address. Tokens sent there cannot be taken out. Use Deposit on Be a checker instead.";
  if (to === own.tokenId) return `That is the ${own.tokenCode} token contract itself. Tokens sent there are lost.`;
  if (to === own.issuer) return `That is the ${own.tokenCode} issuer. Tokens sent there are destroyed.`;
  return null;
}
