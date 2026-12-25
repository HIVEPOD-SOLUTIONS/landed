// The private draw, as the contract does it (see "The private draw" in contracts/landed/src/lib.rs).
//
// A checker registers the END of a hash chain: x_N, where x_(i+1) = H(x_i) and only the checker knows
// x_0. To claim a seat it reveals the previous link, which anyone can check hashes to the current end,
// and that link becomes the new end. A link can be used once and the next one cannot be guessed, so
// nobody can tell who holds a winning ticket before it claims. Browser-safe.

import { hash } from "@stellar/stellar-sdk";

/** The draw aims for this many checkers holding a winning ticket in its first round. */
export const OVERSAMPLE = 3n;
/** Rounds of one draw. In the last everybody on duty holds a ticket. */
export const CLAIM_ROUNDS = 4;
export const U64_MAX = (1n << 64n) - 1n;

const sha256 = (...parts: Uint8Array[]): Buffer => Buffer.from(hash(Buffer.concat(parts.map((p) => Buffer.from(p)))));

const bytes32 = (b: Uint8Array, what: string): Buffer => {
  if (b.length !== 32) throw new Error(`${what} must be 32 bytes`);
  return Buffer.from(b);
};

/** One step of a chain: the value a checker registers is this applied to its secret end. */
export function chainStep(secret: Uint8Array): Buffer {
  return sha256(Buffer.from("landed.chain.v1"), bytes32(secret, "secret"));
}

/**
 * A chain of `length` links from a 32-byte root. `end` is what the checker registers. `link(k)` is
 * the k-th link it will reveal (k = 0 first): the one just below the end.
 * Only the root and a counter need to be stored: a link is `length - 1 - k` hashes from the root.
 */
export function makeChain(root: Uint8Array, length: number): { end: Buffer; link: (k: number) => Buffer } {
  if (!Number.isInteger(length) || length < 1) throw new Error("a chain needs at least one link");
  const at = (steps: number): Buffer => {
    let v = bytes32(root, "root");
    for (let i = 0; i < steps; i++) v = chainStep(v);
    return v;
  };
  return {
    end: at(length),
    link: (k: number) => {
      if (!Number.isInteger(k) || k < 0 || k >= length) throw new Error("the chain has run out");
      return at(length - 1 - k);
    },
  };
}

/** A ticket: the first 8 bytes of a hash of the check, its seed, the claiming phase and the link. */
export function ticketOf(checkId: Uint8Array, seed: Uint8Array, epoch: number, secret: Uint8Array): bigint {
  const e = Buffer.alloc(4);
  e.writeUInt32BE(epoch);
  const h = sha256(Buffer.from("landed.ticket.v1"), bytes32(checkId, "check id"), bytes32(seed, "seed"), e, bytes32(secret, "secret"));
  return h.readBigUInt64BE(0);
}

/** A ticket wins at or below this. It doubles with each round, to everybody in the last. */
export function thresholdOf(pool: number, round: number): bigint {
  const p = BigInt(Math.max(pool, 1));
  const want = OVERSAMPLE * (1n << BigInt(Math.min(round, 20)));
  return want >= p ? U64_MAX : (U64_MAX / p) * want;
}

/** Does this link give a winning ticket for the check as it stands? */
export function holdsTicket(check: { id: string; seed: string; epoch: number; pool: number; round: number }, secret: Uint8Array): boolean {
  return ticketOf(Buffer.from(check.id, "hex"), Buffer.from(check.seed, "hex"), check.epoch, secret) <= thresholdOf(check.pool, check.round);
}

/**
 * Where is a chain that starts at `root` and is `length` links long, given the end the contract
 * holds now? Returns the number of links already used (0 = none), or null if the end is not on this
 * chain (it was replaced, or belongs to another root). Costs up to `length` hashes.
 */
export function chainPosition(root: Uint8Array, length: number, currentEnd: Uint8Array): number | null {
  const want = Buffer.from(currentEnd).toString("hex");
  let v: Buffer = bytes32(root, "root");
  // The chain's end is x_length; after k claims the end is x_(length-k).
  for (let i = 0; i <= length; i++) {
    if (v.toString("hex") === want) return length - i;
    v = chainStep(v);
  }
  return null;
}
