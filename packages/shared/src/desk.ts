// The ID desk: the one party the contract trusts to say "this identity belongs to this account".
//
// In this demo the desk is SIMULATED: it checks nothing. It takes whatever ID number a person types,
// turns it into a hash that does not reveal the number, and signs that the hash belongs to their
// account. A real deployment would put a real identity provider behind the same signature (a KYC
// service, a SEP-12 anchor): the contract cannot tell the difference and does not need to. What the
// contract does enforce, whoever the desk is: one identity, one checker account; a statement that
// runs out; a desk that can withdraw an identity for good. Node only (it holds a key).

import { Keypair, hash } from "@stellar/stellar-sdk";
import { CHAIN_LENGTH } from "./constants.js";
import { chainPosition, makeChain } from "./draw.js";
import { attestationMessage, revocationMessage } from "./identity.js";
import type { KeyPair } from "./node.js";

/** Upper case, and no spaces, dashes or dots: "ab-12 34" and "AB1234" are the same document. */
export function normaliseDocument(s: string): string {
  return s.replace(/[\s.\-_/]/g, "").toUpperCase();
}

/** The person's identity: a salted hash of their document number. Never the number itself. */
export function personIdentity(deskSalt: string, document: string): Buffer {
  return Buffer.from(hash(Buffer.concat([Buffer.from("landed.person.v1"), Buffer.from(deskSalt, "utf8"), Buffer.from(normaliseDocument(document), "utf8")])));
}

export interface SignedAttestation {
  identity: Buffer;
  expiresAt: bigint;
  attestation: Buffer;
}

/** The desk says: this identity belongs to this account until `expiresAt`. */
export function signAttestation(desk: KeyPair, contractId: string, checker: string, identity: Uint8Array, expiresAt: bigint): SignedAttestation {
  const attestation = Buffer.from(Keypair.fromSecret(desk.secret).sign(attestationMessage(contractId, checker, identity, expiresAt)));
  return { identity: Buffer.from(identity), expiresAt, attestation };
}

/** The desk withdraws an identity. Anyone can relay the signature to the contract. */
export function signRevocation(desk: KeyPair, contractId: string, identity: Uint8Array): Buffer {
  return Buffer.from(Keypair.fromSecret(desk.secret).sign(revocationMessage(contractId, identity)));
}

/** The desk's public key as the 32 raw bytes the contract stores. */
export const deskPublicBytes = (desk: KeyPair): Buffer => Buffer.from(Keypair.fromSecret(desk.secret).rawPublicKey());

/**
 * A simulated checker's draw chain. The root is derived from its secret key and a generation
 * number, so nothing has to be stored: after a restart it finds its place by hashing from the root
 * until it reaches the end the contract holds (see `chainPosition`).
 */
export function chainRoot(secret: string, generation = 0): Buffer {
  return Buffer.from(hash(Buffer.concat([Buffer.from("landed.chainroot.v1"), Buffer.from(secret, "utf8"), Buffer.from([generation])])));
}

/** A simulated checker's chain at a generation: the end to register, and the link to reveal at each step. */
export const simulatedChain = (secret: string, generation = 0) => makeChain(chainRoot(secret, generation), CHAIN_LENGTH);

/**
 * Which chain is the one the contract holds, and how many links has it used? Null if the end on
 * chain is not on any of the first ten generations (so a new one has to be registered).
 */
export function locateChain(secret: string, currentEnd: Uint8Array): { generation: number; used: number } | null {
  for (let generation = 0; generation < 10; generation++) {
    const used = chainPosition(chainRoot(secret, generation), CHAIN_LENGTH, currentEnd);
    if (used !== null) return { generation, used };
  }
  return null;
}
