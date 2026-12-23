// Submit a signed transaction and wait for it to land, re-sending if the network drops it.
//
// Stellar can accept a transaction (PENDING) and then lose it before it reaches a
// ledger, especially under load. Re-sending the SAME signed transaction is safe: it
// has the same hash, so it can only ever be applied once. We re-send while its time
// bounds still allow, and only then give up.

import { rpc, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";

export interface Landed {
  hash: string;
  ledger: number;
  response: rpc.Api.GetSuccessfulTransactionResponse;
}

export interface SubmitOptions {
  /** Polls (one per second) before re-sending. */
  pollsPerRound?: number;
  /** Total sends, including the first. */
  rounds?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class SubmitError extends Error {
  constructor(
    message: string,
    readonly hash: string | null,
    readonly status: string,
  ) {
    super(message);
  }
}

export async function submitAndConfirm(
  server: Pick<rpc.Server, "sendTransaction" | "pollTransaction">,
  tx: Transaction | FeeBumpTransaction,
  what: string,
  opts: SubmitOptions = {},
): Promise<Landed> {
  const polls = opts.pollsPerRound ?? 15;
  const rounds = opts.rounds ?? 4;
  const pause = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let hash: string | null = null;
  let last = "NOT_FOUND";
  for (let round = 0; round < rounds; round++) {
    const sent = await server.sendTransaction(tx);
    hash = sent.hash;
    if (sent.status === "ERROR") {
      // On a re-send, "already applied / bad sequence" means an earlier send landed: check before failing.
      if (round === 0) throw new SubmitError(`${what}: send failed ${sent.errorResult?.toXDR("base64") ?? ""}`, hash, "ERROR");
    } else if (sent.status === "TRY_AGAIN_LATER") {
      await pause(2000);
      continue;
    }
    const done = await server.pollTransaction(hash, { attempts: polls, sleepStrategy: () => 1000 });
    last = done.status;
    if (done.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash, ledger: done.ledger, response: done as rpc.Api.GetSuccessfulTransactionResponse };
    }
    if (done.status === rpc.Api.GetTransactionStatus.FAILED) throw new SubmitError(`${what}: transaction ${hash} FAILED`, hash, "FAILED");
    // NOT_FOUND: it may have been dropped. Loop and send the same transaction again.
  }
  throw new SubmitError(`${what}: transaction ${hash} ended ${last} (the network never included it)`, hash, last);
}
