// What the ID desk signs. The desk is a service holding an ed25519 key; the contract checks its
// signature (see "Identity" in contracts/landed/src/lib.rs). These are the byte layouts. Browser-safe:
// signing itself lives in the API, which holds the key.

import { Address } from "@stellar/stellar-sdk";

const be64 = (n: bigint): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(n);
  return b;
};

/** "This identity belongs to this account on this contract until `expiresAt` (unix seconds)." */
export function attestationMessage(contractId: string, checker: string, identity: Uint8Array, expiresAt: bigint): Buffer {
  if (identity.length !== 32) throw new Error("an identity is 32 bytes");
  return Buffer.concat([
    Buffer.from("landed.identity.v1"),
    new Address(contractId).toScVal().toXDR(),
    new Address(checker).toScVal().toXDR(),
    Buffer.from(identity),
    be64(expiresAt),
  ]);
}

/** "This identity is withdrawn." */
export function revocationMessage(contractId: string, identity: Uint8Array): Buffer {
  if (identity.length !== 32) throw new Error("an identity is 32 bytes");
  return Buffer.concat([Buffer.from("landed.identity.revoke.v1"), new Address(contractId).toScVal().toXDR(), Buffer.from(identity)]);
}
