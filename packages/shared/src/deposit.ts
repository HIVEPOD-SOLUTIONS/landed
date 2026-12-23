// Deposit addresses (Protocol 30, CAP-84): a contract address plus a 64-bit id,
// shown as a `W...` strkey. A plain token transfer to it does NOT run the Fallback Pay
// contract. The id only appears in the token's transfer event as `to_muxed_id`,
// so an attestor has to watch the token and sign `funded_v1`.

import { randomBytes } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";

export function depositAddress(contractId: string, depositId: bigint): string {
  if (depositId <= 0n || depositId >= 1n << 64n) throw new Error("deposit id must be a non-zero u64");
  const id = Buffer.alloc(8);
  id.writeBigUInt64BE(depositId);
  return StrKey.encodeMuxedContract(Buffer.concat([StrKey.decodeContract(contractId), id]));
}

export function parseDepositAddress(w: string): { contractId: string; depositId: bigint } {
  const raw = Buffer.from(StrKey.decodeMuxedContract(w));
  if (raw.length !== 40) throw new Error("not a muxed contract address");
  return { contractId: StrKey.encodeContract(raw.subarray(0, 32)), depositId: raw.readBigUInt64BE(32) };
}

/** A random non-zero 64-bit id. Collisions are rejected by the contract (DepositIdUsed). */
export function newDepositId(): bigint {
  for (;;) {
    const v = randomBytes(8).readBigUInt64BE();
    if (v !== 0n) return v;
  }
}
