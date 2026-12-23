// The keeper. Contracts cannot wake themselves up, so every deadline only takes
// effect when someone submits a transaction. The keeper does that. It is NOT
// trusted: fail_over, refund_expired, finalize and resolve_timeout are public,
// anyone can call them, and the contract re-checks every condition.
//
// Running two keepers is safe: a call that has already been done by the other
// one fails with a contract error that we treat as success.

import { ChainError, isAlreadyDone, type PayoutView } from "@fallbackpay/shared";

export type KeeperAction = "fail_over" | "refund_expired" | "finalize" | "resolve_timeout" | "cancel_unfunded";

/** The one time-based call that is valid right now, or null. Mirrors the contract's rules exactly. */
export function nextAction(p: PayoutView, now: bigint): KeeperAction | null {
  const end = p.currentDeadline + p.rules.proofGrace;
  switch (p.status) {
    case "ActivePrimary":
      return now > end ? "fail_over" : null;
    case "ActiveBackup":
      return now > end ? "refund_expired" : null;
    case "ProofSubmitted":
      return now > p.disputeDeadline ? "finalize" : null;
    case "Disputed":
      return now > p.arbiterDeadline ? "resolve_timeout" : null;
    case "AwaitingFunds":
      // Mirrors cancel_unfunded: the funding window ended, or the provider quotes did.
      return now > p.fundingDeadline || now >= p.quotesValidUntil ? "cancel_unfunded" : null;
    default:
      return null;
  }
}

export interface KeeperDeps {
  getPayout: (idHex: string) => Promise<PayoutView | null>;
  chainTime: () => Promise<number>;
  call: (action: KeeperAction, idHex: string) => Promise<{ hash: string }>;
  /** Ledger-event driven discovery of payout ids: returns ids opened or closed since last call. */
  discover: () => Promise<{ opened: string[]; closed: string[] }>;
  /** Deposit-address payouts: ask the attestor for a funding message and submit it. null = nothing to fund yet. */
  fund?: (idHex: string) => Promise<{ hash: string } | null>;
  /** Deposit-address payouts: refund stray deposits. Returns how many were sent back. */
  sweepStrays?: () => Promise<number>;
  log?: (m: string) => void;
  /** Safety margin so we do not waste a failing transaction on a ledger-clock edge. */
  marginSeconds?: number;
  now?: () => number;
}

export function createKeeper(deps: KeeperDeps) {
  const log = deps.log ?? ((m) => console.log(`[keeper] ${m}`));
  const open = new Set<string>();
  const backoff = new Map<string, { until: number; failures: number }>();
  const clock = deps.now ?? (() => Date.now());
  const margin = BigInt(deps.marginSeconds ?? 1);
  const done: { action: KeeperAction; id: string; hash: string | null }[] = [];
  let lastSweep = 0;

  async function tick(): Promise<void> {
    const found = await deps.discover();
    for (const id of found.opened) open.add(id);
    for (const id of found.closed) open.delete(id);
    if (deps.sweepStrays && clock() - lastSweep > 15_000) {
      lastSweep = clock();
      try {
        const n = await deps.sweepStrays();
        if (n > 0) log(`refunded ${n} stray deposit(s)`);
      } catch (e) {
        log(`stray sweep failed: ${e instanceof Error ? e.message.slice(0, 140) : e}`);
      }
    }
    if (open.size === 0) return;
    const now = BigInt(await deps.chainTime());
    for (const id of [...open]) {
      const b = backoff.get(id);
      if (b && clock() < b.until) continue;
      try {
        const p = await deps.getPayout(id);
        if (!p) continue;
        if (p.status === "Settled" || p.status === "Refunded") {
          open.delete(id);
          continue;
        }
        const action = nextAction(p, now - margin);
        if (!action && p.status === "AwaitingFunds" && deps.fund) {
          const r = await deps.fund(id);
          if (r) {
            log(`fund_from_deposit ${id.slice(0, 8)} -> ${r.hash.slice(0, 10)}…`);
            done.push({ action: "cancel_unfunded", id, hash: r.hash });
          }
          continue;
        }
        if (!action) continue;
        try {
          const r = await deps.call(action, id);
          log(`${action} ${id.slice(0, 8)} -> ${r.hash.slice(0, 10)}…`);
          done.push({ action, id, hash: r.hash });
          backoff.delete(id);
        } catch (e) {
          if (isAlreadyDone(e)) {
            log(`${action} ${id.slice(0, 8)}: already done by someone else`);
            done.push({ action, id, hash: null });
            continue;
          }
          // Two keepers can both pass simulation and race into the same ledger;
          // the loser's transaction then ends FAILED on chain. If the payout has
          // moved on, someone else did the work and that counts as success.
          const after = await deps.getPayout(id);
          if (after && nextAction(after, now - margin) !== action) {
            log(`${action} ${id.slice(0, 8)}: lost the race to another keeper (payout is now ${after.status})`);
            done.push({ action, id, hash: null });
            continue;
          }
          throw e;
        }
      } catch (e) {
        const failures = (backoff.get(id)?.failures ?? 0) + 1;
        const wait = Math.min(60_000, 1_000 * 2 ** failures);
        backoff.set(id, { until: clock() + wait, failures });
        log(`${id.slice(0, 8)}: ${e instanceof ChainError ? e.message.slice(0, 160) : e} (retry in ${wait / 1000}s)`);
      }
    }
  }

  return { tick, openIds: () => [...open], done };
}
