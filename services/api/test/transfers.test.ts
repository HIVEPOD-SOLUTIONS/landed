import { StrKey } from "@stellar/stellar-sdk";
import { ONE } from "@landed/shared";
import { describe, expect, it } from "vitest";
import { MAX_TRANSFER, parseTransfer, refuseDestination } from "../src/transfers.js";

const G = (n: number): string => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const C = (n: number): string => StrKey.encodeContract(Buffer.alloc(32, n));
/** The same address with its last character changed, so its checksum no longer matches. */
const corrupt = (a: string): string => a.slice(0, 55) + (a.endsWith("A") ? "B" : "A");

describe("a transfer request", () => {
  it("is read from a sender, a destination and a whole number of the smallest unit", () => {
    expect(parseTransfer({ from: C(1), to: G(2), amount: "25000000" })).toEqual({ from: C(1), to: G(2), amount: 25_000_000n });
    expect(parseTransfer({ from: G(1), to: C(2), amount: "1" })).toEqual({ from: G(1), to: C(2), amount: 1n });
  });

  it("trims the destination, which is often pasted with a space or a newline", () => {
    expect(parseTransfer({ from: C(1), to: `  ${G(2)}\n`, amount: "10" })).toMatchObject({ to: G(2) });
  });

  it("says in plain words what is wrong with the destination", () => {
    expect(parseTransfer({ from: C(1), to: "", amount: "10" })).toBe("Type the wallet address to send to.");
    expect(parseTransfer({ from: C(1), to: "   ", amount: "10" })).toBe("Type the wallet address to send to.");
    expect(parseTransfer({ from: C(1), to: "GABC", amount: "10" })).toMatch(/not a wallet address/);
    expect(parseTransfer({ from: C(1), to: corrupt(G(2)), amount: "10" })).toMatch(/not a wallet address/);
    expect(parseTransfer({ from: C(1), to: corrupt(C(2)), amount: "10" })).toMatch(/not a wallet address/);
    expect(parseTransfer({ from: C(1), to: "0x52908400098527886E0F7030069857D2E4169EE7", amount: "10" })).toMatch(/not a wallet address/);
    expect(parseTransfer({ from: C(1), to: C(1), amount: "10" })).toMatch(/your own address/);
  });

  it("needs a sender that is an account", () => {
    expect(parseTransfer({ to: G(2), amount: "10" })).toMatch(/from must be/);
    expect(parseTransfer({ from: "not an address", to: G(2), amount: "10" })).toMatch(/from must be/);
    expect(parseTransfer(null)).toMatch(/JSON object/);
    expect(parseTransfer("x")).toMatch(/JSON object/);
    expect(parseTransfer({ from: corrupt(C(1)), to: G(2), amount: "10" })).toMatch(/from must be/);
  });

  it("accepts only a whole, positive amount that is not absurd", () => {
    for (const amount of ["", "0", "-5", "1.5", "1e7", "0x10", " 5", "5 ", 5, null, "9".repeat(21)]) {
      expect(typeof parseTransfer({ from: C(1), to: G(2), amount }), `amount ${JSON.stringify(amount)}`).toBe("string");
    }
    expect(parseTransfer({ from: C(1), to: G(2), amount: "0" })).toBe("The amount must be more than zero.");
    expect(parseTransfer({ from: C(1), to: G(2), amount: (MAX_TRANSFER + 1n).toString() })).toMatch(/more than one transfer may carry/);
    expect(parseTransfer({ from: C(1), to: G(2), amount: MAX_TRANSFER.toString() })).toMatchObject({ amount: MAX_TRANSFER });
    expect(MAX_TRANSFER).toBe(1_000_000n * ONE);
  });
});

describe("where a transfer may not go", () => {
  const own = { contractId: C(10), tokenId: C(11), issuer: G(12), tokenCode: "tUSDC" };

  it("refuses the Landed contract, the token contract and the issuer, because nothing sent there can be taken out", () => {
    expect(refuseDestination(own.contractId, own)).toMatch(/Landed contract/);
    expect(refuseDestination(own.contractId, own)).toMatch(/Deposit/);
    expect(refuseDestination(own.tokenId, own)).toMatch(/tUSDC token contract/);
    expect(refuseDestination(own.issuer, own)).toMatch(/tUSDC issuer/);
  });

  it("lets any other address through", () => {
    expect(refuseDestination(G(2), own)).toBeNull();
    expect(refuseDestination(C(3), own)).toBeNull();
  });
});
