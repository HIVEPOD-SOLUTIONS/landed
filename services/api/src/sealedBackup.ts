// An encrypted copy of a checker's sealed answer, kept by the server so the answer survives the loss of the device that sealed it
// (apps/web/src/backup.ts has the other half and the threat model; docs/RECOVERY.md says what it does and does not do).
//
// The server CANNOT read it: it is encrypted in the browser with a key made from a secret only the checker's passkey can make again. All the
// server does is keep it under the check and the checker, and give it back to anyone who asks. A copy is accepted only with a seal that
// really went on chain: it rides along with the sponsored seal call, so it is stored only for the account whose passkey signed that call. Nobody
// can store a copy for someone else's answer, or overwrite one.

import { Address, scValToNative, type xdr } from "@stellar/stellar-sdk";

/** The most a copy may hold (characters): a photo of at most 1.5 MB, encrypted and written as text, with room to spare. */
export const MAX_BACKUP_CHARS = 3_400_000;

export interface BackupRow {
  checkId: string;
  checker: string;
  blob: string;
}

/**
 * What a backup attached to a sponsored call is for: the check and the checker, read from the call itself (never from the request), so a copy
 * can only be filed under the answer that call sealed. A problem is returned, in words for the log, when the copy cannot be kept; the seal
 * itself is never refused over it.
 */
export function backupFor(fn: xdr.HostFunction, landedContractId: string, attached: unknown): BackupRow | { problem: string } {
  const a = (attached ?? null) as { check_id?: unknown; blob?: unknown } | null;
  if (!a || typeof a !== "object" || typeof a.check_id !== "string" || !/^[0-9a-f]{64}$/.test(a.check_id) || typeof a.blob !== "string") return { problem: "the backup is not { check_id, blob }" };
  if (a.blob.length === 0 || a.blob.length > MAX_BACKUP_CHARS) return { problem: "the backup is empty or too large" };
  try {
    const v = JSON.parse(a.blob) as { v?: unknown; iv?: unknown; data?: unknown };
    if (v.v !== 1 || typeof v.iv !== "string" || typeof v.data !== "string" || v.iv.length > 40) return { problem: "the backup is not in the form the page writes" };
  } catch {
    return { problem: "the backup is not JSON" };
  }
  if (fn.type !== "hostFunctionTypeInvokeContract") return { problem: "a backup goes with a seal" };
  const call = fn.invokeContract;
  const name = call.functionName.toString();
  if (Address.fromScAddress(call.contractAddress).toString() !== landedContractId || (name !== "seal_answer" && name !== "claim_seal")) return { problem: "a backup goes with a seal" };
  const args = call.args;
  if (args.length < 2) return { problem: "the seal call has no check and checker" };
  const checkId = Buffer.from(scValToNative(args[0]!) as Uint8Array).toString("hex");
  const checker = scValToNative(args[1]!) as unknown;
  if (typeof checker !== "string") return { problem: "the seal call has no checker" };
  if (checkId !== a.check_id) return { problem: "the backup is for another check" };
  return { checkId, checker, blob: a.blob };
}
