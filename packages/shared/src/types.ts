// Shared types. Money is always a bigint in token base units (7 decimals) and
// travels as an integer string in JSON. Never a floating-point number.

export type Currency = "NGN";

export interface Quote {
  kind: "quote_v1";
  networkId: Buffer;
  contract: string;
  payoutId: Buffer;
  provider: string;
  attempt: number;
  sender: string;
  amount: bigint;
  fee: bigint;
  fiatMinor: bigint;
  currency: Currency;
  termsHash: Buffer;
  expiresAt: bigint;
}

export interface Attestation {
  kind: "paid_v1" | "bad_dest_v1";
  networkId: Buffer;
  contract: string;
  payoutId: Buffer;
  provider: string;
  attempt: number;
  fiatMinor: bigint;
  currency: Currency;
  termsHash: Buffer;
  receiptHash: Buffer;
  paidAt: bigint;
  expiresAt: bigint;
}

export interface Funding {
  kind: "funded_v1";
  networkId: Buffer;
  contract: string;
  payoutId: Buffer;
  depositId: bigint;
  amount: bigint;
  txHash: Buffer;
  expiresAt: bigint;
}

export interface Stray {
  kind: "stray_v1";
  networkId: Buffer;
  contract: string;
  txHash: Buffer;
  to: string;
  amount: bigint;
  expiresAt: bigint;
}

export interface Recipient {
  name: string;
  bank_code: string;
  account_number: string;
}

export interface Rules {
  primaryWindow: bigint;
  backupWindow: bigint;
  proofGrace: bigint;
  disputeWindow: bigint;
  arbiterWindow: bigint;
  fundingWindow: bigint;
  disputeBondBps: number;
  latePenaltyBps: number;
  fraudSlashBps: number;
  protocolFeeBps: number;
  reserveBps: number;
  minAmount: bigint;
  maxAmount: bigint;
}

export type Status =
  | "ActivePrimary"
  | "ActiveBackup"
  | "ProofSubmitted"
  | "Disputed"
  | "Settled"
  | "Refunded"
  | "AwaitingFunds"
  | "Cancelled";

export interface PayoutView {
  id: string; // hex
  sender: string;
  confirmer: string | null;
  primary: string;
  backup: string;
  attempt: number;
  amount: bigint;
  fee: bigint;
  fiatMinor: bigint;
  currency: string;
  termsHash: string;
  status: Status;
  attemptStartedAt: bigint;
  currentDeadline: bigint;
  disputeDeadline: bigint;
  arbiterDeadline: bigint;
  heldPenalty: bigint;
  rules: Rules;
  receiptHash: string;
  depositId: bigint;
  fundingDeadline: bigint;
  quotesValidUntil: bigint;
  bond: bigint;
  bondHolder: string | null;
  primaryTbill: boolean;
  backupTbill: boolean;
  tbillPrice: bigint;
  heldPenaltyT: bigint;
}

export interface ProviderView {
  quoteKey: string; // hex
  active: boolean;
  deposit: bigint;
  reserved: bigint;
  delivered: number;
  missed: number;
  disputesLost: number;
  tbillDeposit: bigint;
  tbillReserved: bigint;
}

export interface Totals {
  deposits: bigint;
  activeFunds: bigint;
  heldPenalties: bigint;
  claimable: bigint;
  protocolFees: bigint;
  insurance: bigint;
  bonds: bigint;
  tbillDeposits: bigint;
  tbillHeld: bigint;
  tbillClaimable: bigint;
  tbillInsurance: bigint;
}

/** A transfer as the simulated bank reports it. */
export type BankStatus = "pending" | "success" | "failed" | "invalid_account";

export interface BankTransfer {
  reference: string; // idempotency key: payout_id + attempt
  provider: string;
  amountMinor: string; // kobo, integer string
  currency: Currency;
  destination: { bank_code: string; account_number: string };
  status: BankStatus;
  createdAt: number; // unix seconds
  finalAt: number | null;
}
