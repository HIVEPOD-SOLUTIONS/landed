// The keeper. Contracts cannot wake themselves up, so every deadline only takes
// effect when someone submits a transaction. The keeper does that. It is NOT
// trusted: `advance` and `release_stakes` are public, anyone can call them, and
// the contract re-checks every condition.
//
// Running two keepers is safe: a call that has already been done by the other
// one fails with a contract error that we treat as success.

import { ChainError, ContractError, isAlreadyDone, isLive, type CheckView } from "@landed/shared";

export type KeeperAction = "advance" | "release_stakes";

/** The one time-based call that is valid right now, or null. Mirrors the contract's rules exactly. */
export function nextAction(c: CheckView, now: bigint): KeeperAction | null {
  // `advance` works strictly after the step's deadline.
  if (isLive(c.status)) return now > c.deadline ? "advance" : null;
  // `release_stakes` works from the end of the hold period.
  if (c.status === "Final" && !c.stakesReleased) return now >= c.releaseAfter ? "release_stakes" : null;
  return null;
}

/** Nothing more will ever be due on this check. */
export const isOver = (c: CheckView): boolean => c.status === "Refunded" || (c.status === "Final" && c.stakesReleased);

export interface KeeperDeps {
  getCheck: (idHex: string) => Promise<CheckView | null>;
  chainTime: () => Promise<number>;
  call: (action: KeeperAction, idHex: string) => Promise<{ hash: string }>;
  /** Ledger-event driven discovery of check ids: returns ids opened or closed since the last call. */
  discover: () => Promise<{ opened: string[]; closed: string[] }>;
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

  async function tick(): Promise<void> {
    const found = await deps.discover();
    for (const id of found.opened) open.add(id);
    for (const id of found.closed) open.delete(id);
    if (open.size === 0) return;
    const now = BigInt(await deps.chainTime());
    for (const id of [...open]) {
      const b = backoff.get(id);
      if (b && clock() < b.until) continue;
      try {
        const c = await deps.getCheck(id);
        if (!c) continue;
        if (isOver(c)) {
          open.delete(id);
          backoff.delete(id);
          continue;
        }
        const action = nextAction(c, now - margin);
        if (!action) continue;
        const r = await deps.call(action, id);
        log(`${action} ${id.slice(0, 8)} -> ${r.hash.slice(0, 10)}…`);
        done.push({ action, id, hash: r.hash });
        backoff.delete(id);
      } catch (e) {
        if (isAlreadyDone(e)) {
          // Another keeper (or anyone else) got there first. That is success.
          done.push({ action: "advance", id, hash: null });
          backoff.delete(id);
          continue;
        }
        if (e instanceof ChainError && e.contractCode === ContractError.AppealOpen) {
          // The stakes stay held while a panel decides. Look again in a little while; nothing is wrong.
          backoff.set(id, { until: clock() + 5_000, failures: 0 });
          continue;
        }
        const failures = (backoff.get(id)?.failures ?? 0) + 1;
        backoff.set(id, { until: clock() + Math.min(60_000, 2_000 * 2 ** failures), failures });
        log(`${id.slice(0, 8)}: ${e instanceof ChainError ? e.message.slice(0, 160) : e instanceof Error ? e.message.slice(0, 160) : e}`);
      }
    }
  }

  return { tick, open, done };
}
