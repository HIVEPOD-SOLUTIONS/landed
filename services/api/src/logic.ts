// Pure helpers for the API: no I/O, fully unit-tested.

import { EXPLORER_TX, ONE, bpsOf, formatUnits, type Status } from "@landed/shared";
import { Address, Operation, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";

/**
 * Sender-facing fee, set by the MAIN provider's reliability label (see `reliability`):
 * Good 0.8%, Fair and New 1%, Poor 1.5%, never less than 0.05. Mock pricing, not validated.
 * Every tier stays above the providers' own minimum (0.5%) and the protocol's cut (0.2%).
 */
export const FEE_BPS_BY_LABEL = { Good: 80, Fair: 100, New: 100, Poor: 150 } as const;
export const FEE_BPS = FEE_BPS_BY_LABEL.New;
export const MIN_FEE = ONE / 20n;
export const feeBpsFor = (label: keyof typeof FEE_BPS_BY_LABEL): number => FEE_BPS_BY_LABEL[label];
export const feeFor = (amount: bigint, label: keyof typeof FEE_BPS_BY_LABEL = "New"): bigint => {
  const f = bpsOf(amount, feeBpsFor(label));
  return f < MIN_FEE ? MIN_FEE : f;
};

export interface IndexedEvent {
  name: string;
  payoutId: string;
  data: Record<string, unknown>;
  ledger: number;
  txHash: string;
  closedAt: string;
}

/** Status implied by the events seen so far (used for discovery; the chain is the source of truth). */
export function derivedStatus(events: { name: string }[]): Status | null {
  let s: Status | null = null;
  for (const e of events) {
    if (e.name === "created") s = "ActivePrimary";
    else if (e.name === "deposit_created") s = "AwaitingFunds";
    else if (e.name === "funded") s = "ActivePrimary";
    else if (e.name === "cancelled") s = "Cancelled";
    else if (e.name === "failed_over") s = "ActiveBackup";
    else if (e.name === "proof") s = "ProofSubmitted";
    else if (e.name === "disputed") s = "Disputed";
    else if (e.name === "settled") s = "Settled";
    else if (e.name === "refunded") s = "Refunded";
  }
  return s;
}

export const isActiveStatus = (s: Status | null): boolean => s === "ActivePrimary" || s === "ActiveBackup";

const big = (v: unknown): bigint => BigInt(v as string | number | bigint);
/** Amount in the token a penalty was actually taken in (mock T-bills when the provider posted them). */
const amt = (d: Record<string, unknown>): string => (d.tbill ? `${formatUnits(big(d.amount))} mTBILL` : usd(d.amount));
const usd = (v: unknown): string => `${formatUnits(big(v))} tUSDC`;

export interface TimelineItem {
  at: string; // ISO time of the ledger
  kind: string;
  text: string;
  txHash: string;
  explorerUrl: string;
}

export function describeEvent(e: IndexedEvent, nameOf: (addr: string) => string): TimelineItem | null {
  const d = e.data;
  const who = (k: string) => nameOf(String(d[k] ?? ""));
  let text: string | null = null;
  switch (e.name) {
    case "created":
      text = `Payout created. ${usd(d.amount)} plus a ${usd(d.fee)} fee is locked in the contract. ${who("primary")} pays first, ${who("backup")} is ready as backup.`;
      break;
    case "deposit_created":
      text = `Payout created and waiting for your deposit of ${usd(big(d.amount) + big(d.fee))}. Nothing is locked yet.`;
      break;
    case "funded":
      text = `Deposit received: ${usd(d.amount)} is now locked in the contract. The first provider's deadline starts now.`;
      break;
    case "cancelled":
      text = `The deposit did not arrive in time, so this payout was cancelled. Nothing was locked.`;
      break;
    case "stray_refunded":
      text = `A deposit that did not match the payout (wrong amount, late or duplicate) was sent back: ${usd(d.amount)}.`;
      break;
    case "failed_over":
      text = `The deadline passed. ${who("provider")} is taking over as backup.`;
      break;
    case "penalized":
      text =
        Number(d.kind) === 1
          ? `${who("provider")} lost a dispute and was charged a ${amt(d)} fraud penalty (kept in the insurance pool).`
          : `${who("provider")} missed its deadline and was charged a ${amt(d)} late penalty.`;
      break;
    case "proof":
      text = `${who("provider")} proved the naira was delivered. Funds are held for the dispute window.`;
      break;
    case "confirmed":
      text = `Receipt confirmed. Releasing the funds.`;
      break;
    case "disputed":
      text = `Delivery was disputed. The arbiter will decide.`;
      break;
    case "resolved":
      text = d.provider_wins ? `The arbiter sided with ${who("provider")}.` : `The arbiter sided with the sender.`;
      break;
    case "settled": {
      const bonus = big(d.bonus);
      text = `Settled. ${who("provider")} received ${usd(d.to_provider)}${bonus > 0n ? `, including ${usd(bonus)} from the provider that missed its deadline` : ""}.`;
      break;
    }
    case "refunded": {
      const reasons = ["both providers missed their deadlines", "the bank account was invalid", "a dispute was upheld"];
      text = `Refunded to the sender: ${usd(d.to_sender)} (${reasons[Number(d.reason)] ?? "refund"}).`;
      break;
    }
    case "bond_released":
      text = d.forfeited ? `The dispute was rejected, so the ${usd(d.amount)} dispute bond went to ${who("to")}.` : `The ${usd(d.amount)} dispute bond was returned to ${who("to")}.`;
      break;
    case "tbill_paid":
      text = `${who("to")} was paid ${formatUnits(big(d.amount))} mTBILL (a penalty paid in the same collateral token).`;
      break;
    case "claimable":
      text = `A transfer could not be delivered (no trustline), so ${usd(d.amount)} is held for ${nameOf(String(d.owner))} to claim.`;
      break;
    default:
      return null;
  }
  return { at: e.closedAt, kind: e.name, text, txHash: e.txHash, explorerUrl: `${EXPLORER_TX}${e.txHash}` };
}

/** Plain-words headline for the current state. Never shows contract state names. */
export function headline(status: Status, attempt: number, nameOf: (a: string) => string, active: string): string {
  const who = nameOf(active);
  switch (status) {
    case "ActivePrimary":
      return `${who} is paying the naira.`;
    case "ActiveBackup":
      return `${nameOf(active)} is taking over after the first provider missed the deadline.`;
    case "ProofSubmitted":
      return `${who} has proven delivery. Waiting for confirmation.`;
    case "Disputed":
      return `Delivery is disputed. The arbiter is deciding.`;
    case "Settled":
      return attempt === 1 ? `Done. The first provider failed, but the payment still arrived.` : `Done. The payment arrived.`;
    case "Refunded":
      return `Refunded. The sender has their money back.`;
    case "AwaitingFunds":
      return `Waiting for your deposit. Send the exact amount to the deposit address.`;
    case "Cancelled":
      return `Cancelled. The deposit did not arrive in time and nothing was locked.`;
  }
}

// ----- transaction allowlist for POST /v1/transactions -----------------------

export interface AllowArgs {
  passphrase: string;
  contractId: string;
  tokenId: string;
  tokenCode: string;
  tokenIssuer: string;
}

/** Only relay transactions that touch our contract, our token, or add a trustline to our token. */
export function transactionAllowed(envelopeXdr: string, a: AllowArgs): { ok: true } | { ok: false; reason: string } {
  let ops: xdr.Operation[];
  try {
    const tx = TransactionBuilder.fromXDR(envelopeXdr, a.passphrase);
    ops = "operations" in tx ? (tx.operations as unknown as xdr.Operation[]) : [];
  } catch {
    return { ok: false, reason: "not a valid transaction envelope" };
  }
  if (ops.length === 0) return { ok: false, reason: "no operations" };
  for (const raw of ops as unknown as Array<ReturnType<typeof Operation.fromXDRObject>>) {
    const op = raw as any;
    if (op.type === "changeTrust") {
      const line = op.line;
      if (line && line.code === a.tokenCode && line.issuer === a.tokenIssuer) continue;
      return { ok: false, reason: "only a trustline to the demo token is allowed" };
    }
    if (op.type === "invokeHostFunction") {
      const fn = op.func as xdr.HostFunction;
      if (fn.type !== "hostFunctionTypeInvokeContract") return { ok: false, reason: "only contract invocations are allowed" };
      const target = Address.fromScAddress(fn.invokeContract.contractAddress).toString();
      if (target === a.contractId || target === a.tokenId) continue;
      return { ok: false, reason: "contract is not Landed or the demo token" };
    }
    return { ok: false, reason: `operation ${op.type} is not allowed` };
  }
  return { ok: true };
}


/** Jobs a provider needs before its score is shown as more than "New". */
export const SCORE_MIN_JOBS = 5;

export interface Reliability {
  /** 0 to 100. Delivered jobs over all jobs, with one imagined success and one imagined failure so a provider with no history starts at 50. */
  score: number;
  jobs: number;
  label: "New" | "Good" | "Fair" | "Poor";
}

/**
 * A provider's public reliability, computed only from the counters the contract
 * keeps (delivered, missed, disputes lost). It changes no money rule: it is shown
 * to users and used to break ties when two providers offer the same naira.
 */
export function reliability(delivered: number, missed: number, disputesLost: number): Reliability {
  const jobs = delivered + missed + disputesLost;
  const score = Math.round((100 * (delivered + 1)) / (jobs + 2));
  const label = jobs < SCORE_MIN_JOBS ? "New" : score >= 90 ? "Good" : score >= 70 ? "Fair" : "Poor";
  return { score, jobs, label };
}
