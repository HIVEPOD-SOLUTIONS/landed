import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { addr, bytes } from "@landed/shared";
import { describe, expect, it } from "vitest";
import { MAX_BACKUP_CHARS, backupFor } from "../src/sealedBackup.js";

const LANDED = StrKey.encodeContract(Buffer.alloc(32, 1));
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 2));
const CHECKER = StrKey.encodeContract(Buffer.alloc(32, 3));
const CHECK = Buffer.alloc(32, 7);
const blob = JSON.stringify({ v: 1, iv: "AAAAAAAAAAAAAAAA", data: "c2VhbGVk" });

const call = (contract: string, fn: string, args: xdr.ScVal[]): xdr.HostFunction =>
  xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName: fn, args }));
const seal = (fn = "seal_answer", check = CHECK, checker = CHECKER): xdr.HostFunction => call(LANDED, fn, [bytes(check), addr(checker), bytes(Buffer.alloc(32, 9))]);
const attached = (over: Record<string, unknown> = {}) => ({ check_id: CHECK.toString("hex"), blob, ...over });

describe("an encrypted copy that comes with a seal", () => {
  it("is filed under the check and the checker the seal call itself names", () => {
    expect(backupFor(seal(), LANDED, attached())).toEqual({ checkId: CHECK.toString("hex"), checker: CHECKER, blob });
    // A seat taken in the same call (the private draw) seals too.
    const claim = call(LANDED, "claim_seal", [bytes(CHECK), addr(CHECKER), bytes(Buffer.alloc(32, 4)), bytes(Buffer.alloc(32, 9))]);
    expect(backupFor(claim, LANDED, attached())).toMatchObject({ checker: CHECKER });
  });

  it("is refused for any other call: it can only ride along with a seal on the Landed contract", () => {
    for (const fn of ["reveal_answer", "decide", "deposit", "create_check", "set_available"]) expect(backupFor(call(LANDED, fn, [bytes(CHECK), addr(CHECKER)]), LANDED, attached()), fn).toHaveProperty("problem");
    expect(backupFor(call(TOKEN, "seal_answer", [bytes(CHECK), addr(CHECKER)]), LANDED, attached())).toHaveProperty("problem");
    const notInvoke = xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.from([0, 1, 2]));
    expect(backupFor(notInvoke, LANDED, attached())).toHaveProperty("problem");
  });

  it("cannot be filed under another check than the one that was sealed, whatever the request says", () => {
    expect(backupFor(seal(), LANDED, attached({ check_id: Buffer.alloc(32, 8).toString("hex") }))).toEqual({ problem: "the backup is for another check" });
  });

  it("has to be in the form the page writes, and not too large", () => {
    for (const bad of [undefined, null, "x", {}, attached({ check_id: "nope" }), attached({ check_id: 5 }), attached({ blob: 5 }), attached({ blob: "" }), attached({ blob: "not json" }), attached({ blob: JSON.stringify({ v: 2, iv: "a", data: "b" }) }), attached({ blob: JSON.stringify({ v: 1, iv: 5, data: "b" }) }), attached({ blob: JSON.stringify({ v: 1, iv: "a".repeat(100), data: "b" }) })]) {
      expect(backupFor(seal(), LANDED, bad), JSON.stringify(bad)?.slice(0, 60)).toHaveProperty("problem");
    }
    const big = JSON.stringify({ v: 1, iv: "AAAAAAAAAAAAAAAA", data: "x".repeat(MAX_BACKUP_CHARS) });
    expect(backupFor(seal(), LANDED, attached({ blob: big }))).toEqual({ problem: "the backup is empty or too large" });
  });

  it("is refused for a seal call that does not name a check and a checker", () => {
    expect(backupFor(call(LANDED, "seal_answer", [bytes(CHECK)]), LANDED, attached())).toEqual({ problem: "the seal call has no check and checker" });
    expect(backupFor(call(LANDED, "seal_answer", [bytes(CHECK), bytes(CHECK)]), LANDED, attached())).toHaveProperty("problem");
  });
});
