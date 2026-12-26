// Sending tokens to another wallet address: what to check before anything is sent. Pure, so it is tested (test/send.test.ts).

import { StrKey } from "@stellar/stellar-sdk";
import { formatUnits, parseUnits } from "@landed/shared-browser";

/** The units an amount like "12.5" means, or null when it is not a usable amount (empty, zero, negative, more than 7 decimals). */
export function amountUnits(text: string): bigint | null {
  try {
    const v = parseUnits(text);
    return v > 0n ? v : null;
  } catch {
    return null;
  }
}

/** What is wrong with a transfer before it is sent, in plain words; null when it can go. `balance` is in units, or null while unknown. */
export function transferProblem(o: { from: string; to: string; amount: string; balance: string | null; code: string }): string | null {
  const to = o.to.trim();
  if (to === "") return "Type the wallet address to send to.";
  if (!(StrKey.isValidEd25519PublicKey(to) || StrKey.isValidContract(to))) return "That is not a wallet address. A Stellar address starts with G or C and is 56 characters long.";
  if (to === o.from) return "That is your own address. Send to a different one.";
  const units = amountUnits(o.amount);
  if (units === null) return "Type an amount of more than zero, with up to 7 decimals.";
  if (o.balance !== null && units > BigInt(o.balance)) return `You hold ${formatUnits(BigInt(o.balance))} ${o.code}, less than that.`;
  return null;
}
