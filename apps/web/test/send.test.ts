import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { ONE } from "@landed/shared-browser";
import { describe, expect, it } from "vitest";
import { amountUnits, transferProblem } from "../src/send";

const ME = StrKey.encodeContract(Buffer.alloc(32, 1));
const OTHER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const OTHER_C = StrKey.encodeContract(Buffer.alloc(32, 3));
const ok = { from: ME, to: OTHER, amount: "10", balance: (50n * ONE).toString(), code: "tUSDC" };

describe("an amount a person types", () => {
  it("is read in the token's units, with up to 7 decimals", () => {
    expect(amountUnits("1")).toBe(ONE);
    expect(amountUnits("12.5")).toBe(125_000_000n);
    expect(amountUnits(" 0.0000001 ")).toBe(1n);
  });

  it("is nothing when it is empty, zero, negative, too precise or not a number", () => {
    for (const t of ["", "0", "0.0", "-1", "1.00000001", "abc", "1,5", "1e3", "$5"]) expect(amountUnits(t), t).toBeNull();
  });
});

describe("checking a transfer before it is sent", () => {
  it("lets a good one go", () => {
    expect(transferProblem(ok)).toBeNull();
    expect(transferProblem({ ...ok, to: OTHER_C })).toBeNull();
    expect(transferProblem({ ...ok, to: `  ${OTHER}  ` })).toBeNull();
  });

  it("says what is missing or wrong, in order", () => {
    expect(transferProblem({ ...ok, to: "" })).toMatch(/Type the wallet address/);
    expect(transferProblem({ ...ok, to: "hello" })).toMatch(/not a wallet address/);
    expect(transferProblem({ ...ok, to: ME })).toMatch(/your own address/);
    expect(transferProblem({ ...ok, amount: "" })).toMatch(/amount of more than zero/);
    expect(transferProblem({ ...ok, amount: "0" })).toMatch(/amount of more than zero/);
  });

  it("will not send more than the account holds, and says how much it holds", () => {
    expect(transferProblem({ ...ok, amount: "50" })).toBeNull();
    expect(transferProblem({ ...ok, amount: "50.0000001" })).toBe("You hold 50.00 tUSDC, less than that.");
  });

  it("leaves the balance to the server while it is not known yet", () => {
    expect(transferProblem({ ...ok, amount: "9999", balance: null })).toBeNull();
  });
});
