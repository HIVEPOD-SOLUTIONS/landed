import { StrKey } from "@stellar/stellar-sdk";
import { DEMO_RULES } from "../src/constants.js";
import { newSalt, termsHash, type TermsDetails } from "../src/terms.js";
import type { PayoutView } from "../src/types.js";

export const addrOf = (n: number): string => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
export const PROVIDER_A = addrOf(1);
export const PROVIDER_B = addrOf(2);
export const SENDER = addrOf(3);
export const ID = "ab".repeat(32);

export const details: TermsDetails = {
  recipient: { name: "Test Recipient", bank_code: "000", account_number: "0000000001" },
  fiat_minor: "15900000",
  currency: "NGN",
};
export const salt = newSalt();
export const terms = { salt: salt.toString("hex"), details };

export function payout(over: Partial<PayoutView> = {}): PayoutView {
  return {
    id: ID,
    sender: SENDER,
    confirmer: null,
    primary: PROVIDER_A,
    backup: PROVIDER_B,
    attempt: 0,
    amount: 1_000_000_000n,
    fee: 10_000_000n,
    fiatMinor: 15_900_000n,
    currency: "NGN",
    termsHash: termsHash(salt, details).toString("hex"),
    status: "ActivePrimary",
    attemptStartedAt: 1_000n,
    currentDeadline: 1_045n,
    disputeDeadline: 0n,
    arbiterDeadline: 0n,
    heldPenalty: 0n,
    rules: DEMO_RULES,
    receiptHash: "00".repeat(32),
    depositId: 0n,
    fundingDeadline: 0n,
    quotesValidUntil: 0n,
    bond: 0n,
    bondHolder: null,
    primaryTbill: false,
    backupTbill: false,
    tbillPrice: 0n,
    heldPenaltyT: 0n,
    ...over,
  };
}
