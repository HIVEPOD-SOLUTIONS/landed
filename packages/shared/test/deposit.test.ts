import { StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { depositAddress, newDepositId, parseDepositAddress } from "../src/index.js";

const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 0x42));

describe("deposit addresses", () => {
  it("round-trips a contract id and a 64-bit mux id as a W... address", () => {
    const id = 0x0102030405060708n;
    const w = depositAddress(CONTRACT, id);
    expect(w.startsWith("W")).toBe(true);
    expect(StrKey.isValidMuxedContract(w)).toBe(true);
    expect(parseDepositAddress(w)).toEqual({ contractId: CONTRACT, depositId: id });
  });
  it("supports the largest u64 and rejects zero and out-of-range ids", () => {
    const max = (1n << 64n) - 1n;
    expect(parseDepositAddress(depositAddress(CONTRACT, max)).depositId).toBe(max);
    expect(() => depositAddress(CONTRACT, 0n)).toThrow();
    expect(() => depositAddress(CONTRACT, 1n << 64n)).toThrow();
  });
  it("generates non-zero ids that differ", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newDepositId()));
    expect(ids.size).toBe(50);
    expect(ids.has(0n)).toBe(false);
  });
});
