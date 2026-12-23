import { describe, expect, it } from "vitest";
import { ONE, bpsOf, canonicalJson, decryptJson, encryptJson, formatUnits, newSalt, parseIntString, parseUnits, termsHash } from "../src/index.js";
import { details } from "./fixtures.js";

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
    expect(bpsOf(100n * ONE, 200)).toBe(2n * ONE); // 2% late penalty
    expect(bpsOf(100n * ONE, 20)).toBe(2_000_000n); // 0.2% protocol fee = 0.20
    expect(bpsOf(1n, 20)).toBe(0n);
  });
  it("accepts only integer strings for money on the wire", () => {
    expect(parseIntString("123")).toBe(123n);
    for (const bad of [123, "1.5", "abc", null, undefined]) expect(() => parseIntString(bad)).toThrow();
  });
});

describe("terms hash", () => {
  it("canonical JSON ignores key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
  });
  it("depends on the random salt, so an account number cannot be guessed from the hash", () => {
    const a = termsHash(newSalt(), details).toString("hex");
    const b = termsHash(newSalt(), details).toString("hex");
    expect(a).not.toBe(b);
  });
  it("changes if any detail changes", () => {
    const salt = newSalt();
    const base = termsHash(salt, details).toString("hex");
    const changed = { ...details, recipient: { ...details.recipient, account_number: "0000000002" } };
    expect(termsHash(salt, changed).toString("hex")).not.toBe(base);
  });
  it("encrypts stored recipient details and detects tampering", () => {
    const key = Buffer.alloc(32, 7);
    const blob = encryptJson(key, { salt: "00", details });
    expect(blob).not.toContain("Test Recipient");
    expect(decryptJson<{ details: typeof details }>(key, blob).details.recipient.name).toBe("Test Recipient");
    const tampered = Buffer.from(blob, "base64");
    tampered[tampered.length - 1]! ^= 1;
    expect(() => decryptJson(key, tampered.toString("base64"))).toThrow();
    expect(() => decryptJson(Buffer.alloc(32, 8), blob)).toThrow();
  });
});
