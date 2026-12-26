// Submit a signed transaction and wait for it to land, re-sending if the network drops it.
//
// Stellar can accept a transaction (PENDING) and then lose it before it reaches a
// ledger, especially under load. Re-sending the SAME signed transaction is safe: it
// has the same hash, so it can only ever be applied once. We re-send while its time
// bounds still allow, and only then give up.

import { rpc, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";
import { networkCause } from "./network.js";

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

/** The words of whatever was thrown. The RPC client rejects with plain objects ({ code, message }), not Errors. */
export function errorText(e: unknown): string {
  if (e instanceof Error) {
    // A bare "fetch failed" says nothing: add the network error under it (ETIMEDOUT, ECONNREFUSED, ...).
    const why = /fetch failed/i.test(e.message) ? networkCause(e) : undefined;
    return why ? `${e.message} (${why})` : e.message;
  }
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) ?? String(e);
  } catch {
    return String(e);
  }
}

/**
 * Read an account that is known to exist, asking again if the RPC says it does not.
 *
 * Seen on testnet: for a few minutes one RPC node answered "Account not found" for accounts that
 * had been in use all day, and three scenarios stopped. Asking again a moment later reaches a node
 * that knows the account. An account that really does not exist costs about three seconds extra.
 */
export async function getAccountSteady(server: Pick<rpc.Server, "getAccount">, publicKey: string, opts: { tries?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  const tries = opts.tries ?? 3;
  const pause = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 1; ; i++) {
    try {
      return await server.getAccount(publicKey);
    } catch (e) {
      if (i >= tries) throw new Error(errorText(e));
      await pause(1000 * i);
    }
  }
}

/** How much more than its simulation used a transaction declares. */
export const HEADROOM = {
  /** Bytes written: room for about twenty more addresses in a zone's list, or one more slot on a check. */
  writeBytes: 1024,
  /** Work: a third more, plus a fixed amount. */
  instructionsPercent: 30,
  instructions: 300_000,
  /** Budget for it: twice the simulated resource fee plus this many stroops (0.01 XLM). What is not used comes back. */
  feeStroops: 100_000n,
};
/** The most work one transaction may declare on the network. */
const MAX_INSTRUCTIONS = 100_000_000;

/**
 * Simulate a contract call and get it ready to sign, declaring a little MORE than the simulation used.
 *
 * A transaction must say in advance how many bytes it will write and how much work it will do, and
 * the simulation measures that against the ledger as it is NOW. If another transaction lands first
 * and grows an entry both of them write (a second checker going on duty in the same zone, the other
 * checker's answer on the same check), the very same call writes a few more bytes than it declared
 * and the network fails it: "byte-write resources exceeds amount specified". A margin absorbs that.
 *
 * It does not help when the other transaction changes WHICH entries this one touches (the footprint).
 * That still fails and has to be sent again; see "Things that bite" in AGENTS.md.
 */
export async function prepareWithHeadroom(server: Pick<rpc.Server, "simulateTransaction">, tx: Transaction): Promise<Transaction> {
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const used = sim.transactionData.build();
  const r = used.resources;
  sim.transactionData
    .setResources(
      Math.min(MAX_INSTRUCTIONS, Math.ceil((r.instructions * (100 + HEADROOM.instructionsPercent)) / 100) + HEADROOM.instructions),
      r.diskReadBytes,
      r.writeBytes + HEADROOM.writeBytes,
    )
    .setResourceFee((BigInt(used.resourceFee) * 2n + HEADROOM.feeStroops).toString());
  return rpc.assembleTransaction(tx, sim).build();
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
