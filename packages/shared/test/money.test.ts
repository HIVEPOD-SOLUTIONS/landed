import { describe, expect, it } from "vitest";
import { ONE, bpsOf, formatUnits, parseIntString, parseUnits } from "../src/index.js";

describe("money", () => {
  it("parses and formats 7-decimal amounts exactly", () => {
    expect(parseUnits("100")).toBe(1_000_000_000n);
    expect(parseUnits("100.8")).toBe(1_008_000_000n);
    expect(parseUnits("0.0000001")).toBe(1n);
    expect(formatUnits(1_008_000_000n)).toBe("100.80");
    expect(formatUnits(-20n * ONE)).toBe("-20.00");
    expect(formatUnits(1n)).toBe("0.0000001");
  });
  it("rejects junk and over-precise amounts", () => {
    for (const bad of ["", "abc", "1.00000001", "-1", "1e3", "1,5"]) expect(() => parseUnits(bad)).toThrow();
  });
  it("rounds basis points down", () => {
    expect(bpsOf(10n * ONE, 5_000)).toBe(5n * ONE); // a wrong answer loses half of a 10 stake
    expect(bpsOf(2n * ONE, 1_000)).toBe(2_000_000n); // the 10% cut of a 2 fee = 0.20
    expect(bpsOf(1n, 20)).toBe(0n);
  });
  it("accepts only integer strings for money on the wire", () => {
    expect(parseIntString("123")).toBe(123n);
    for (const bad of [123, "1.5", "abc", null, undefined]) expect(() => parseIntString(bad)).toThrow();
  });
});
