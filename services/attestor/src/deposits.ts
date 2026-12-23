// Deposit-address attestations (P1-a).
//
// A transfer to a `W...` address does not run the Fallback Pay contract; it only shows
// up as a token transfer event with `to_muxed_id`. So the attestor watches the
// token and signs two kinds of message:
//   funded_v1  the exact amount arrived through THIS payout's deposit id, in time
//   stray_v1   something arrived through a deposit address that is not a valid
//              funding (wrong amount, late, duplicate, unknown id): send it back
// The contract only lets either message move tokens that no bucket accounts for.

import {
  signFunding,
  signStray,
  unhex,
  type Funding,
  type PayoutView,
  type Stray,
} from "@fallbackpay/shared";
import { Refusal } from "./app.js";

export interface MuxedTransfer {
  txHash: string; // hex
  from: string;
  amount: bigint;
  depositId: bigint;
  ledger: number;
  closedAt: number; // unix seconds
}

export interface DepositDeps {
  secret: string;
  networkId: Buffer;
  contractId: string;
  getPayout: (idHex: string) => Promise<PayoutView | null>;
  getDepositPayout: (depositId: bigint) => Promise<string | null>;
  listTransfers: () => Promise<MuxedTransfer[]>;
  isTxUsed: (txHashHex: string) => Promise<boolean>;
  now?: () => number;
  validitySeconds?: number;
  /** Do not refund a deposit younger than this: it may be about to fund a payout. */
  strayMinAgeSeconds?: number;
}

export function createDepositAttestor(deps: DepositDeps) {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const validity = deps.validitySeconds ?? 3600;
  const minAge = deps.strayMinAgeSeconds ?? 8;

  const total = (p: PayoutView) => p.amount + p.fee;
  const open = (p: PayoutView) =>
    p.status === "AwaitingFunds" && BigInt(now()) <= p.fundingDeadline && BigInt(now()) < p.quotesValidUntil;

  /** The earliest unused transfer of exactly the right amount that arrived in time. */
  async function fundingCandidate(p: PayoutView, all: MuxedTransfer[]): Promise<MuxedTransfer | null> {
    const mine = all
      .filter((t) => t.depositId === p.depositId && t.amount === total(p) && BigInt(t.closedAt) <= p.fundingDeadline)
      .sort((a, b) => a.ledger - b.ledger);
    for (const t of mine) if (!(await deps.isTxUsed(t.txHash))) return t;
    return null;
  }

  async function evaluateFunding(idHex: string): Promise<{ funding: Funding; signature: Buffer }> {
    if (!/^[0-9a-f]{64}$/.test(idHex)) throw new Refusal("bad_request", "payout_id must be 32-byte hex", 400);
    const p = await deps.getPayout(idHex);
    if (!p) throw new Refusal("unknown_payout", "no such payout on chain", 404);
    if (p.status !== "AwaitingFunds") throw new Refusal("not_awaiting", `payout is ${p.status}, not awaiting funds`);
    if (!open(p)) throw new Refusal("closed", "the funding window or the provider quotes have expired");
    const c = await fundingCandidate(p, await deps.listTransfers());
    if (!c) throw new Refusal("no_deposit", "no unused deposit of exactly the right amount has arrived through this deposit address");
    const funding: Funding = {
      kind: "funded_v1",
      networkId: deps.networkId,
      contract: deps.contractId,
      payoutId: unhex(idHex),
      depositId: p.depositId,
      amount: total(p),
      txHash: unhex(c.txHash),
      // Deterministic (from the deposit's own ledger time) so all attestors sign identical content.
      expiresAt: BigInt(c.closedAt + validity),
    };
    return { funding, signature: signFunding(deps.secret, funding) };
  }

  async function evaluateStrays(): Promise<{ stray: Stray; signature: Buffer }[]> {
    const out: { stray: Stray; signature: Buffer }[] = [];
    const all = await deps.listTransfers();
    const candidates = new Map<string, string | null>(); // payoutId -> tx that may still fund it
    for (const t of all) {
      if (await deps.isTxUsed(t.txHash)) continue;
      if (now() - t.closedAt < minAge) continue;
      const idHex = await deps.getDepositPayout(t.depositId);
      const p = idHex ? await deps.getPayout(idHex) : null;
      let fundable = false;
      if (p && open(p) && t.amount === total(p) && BigInt(t.closedAt) <= p.fundingDeadline) {
        // The first matching transfer is the funding; any other is a duplicate.
        if (!candidates.has(p.id)) candidates.set(p.id, (await fundingCandidate(p, all))?.txHash ?? null);
        fundable = candidates.get(p.id) === t.txHash;
      }
      if (fundable) continue;
      const stray: Stray = {
        kind: "stray_v1",
        networkId: deps.networkId,
        contract: deps.contractId,
        txHash: unhex(t.txHash),
        to: t.from,
        amount: t.amount,
        // A 10-minute bucket keeps attestors that ask within the same window in agreement.
        expiresAt: BigInt(Math.floor(now() / 600) * 600 + validity),
      };
      out.push({ stray, signature: signStray(deps.secret, stray) });
    }
    return out;
  }

  return { evaluateFunding, evaluateStrays };
}
