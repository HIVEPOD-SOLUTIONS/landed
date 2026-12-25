// The hashes the contract and every client must agree on. The same five vectors are
// asserted by contracts/landed/src/test.rs (`golden_hashes_match_the_typescript_client`),
// so the Rust and TypeScript sides cannot drift apart.
import { describe, expect, it } from "vitest";
import { canonicalJson, chainStep, oneTimeCode, questionHash, sealHash, testSealHash, ticketOf } from "../src/index.js";

const id = Buffer.alloc(32, 0x11);
const salt = Buffer.alloc(32, 0x22);
const photo = Buffer.alloc(32, 0x33);
// The all-zero account and the all-zero contract: fixed, valid addresses.
const ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const CONTRACT = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";

describe("golden hashes (Rust == TypeScript)", () => {
  it("sealed answers", () => {
    expect(sealHash(id, ACCOUNT, true, salt, photo).toString("hex")).toBe("cbe2fbc6e96f1aa9d9636396485db382bf45a397380fd7011e9918e0885f94d2");
    expect(sealHash(id, ACCOUNT, false, salt, photo).toString("hex")).toBe("33402e6d20763df20b5b3f9d9f269a4b6191de8f898f47ca340d0dc4715afa6b");
    // A passkey account is a contract address: it hashes differently from an account with the same bytes.
    expect(sealHash(id, CONTRACT, true, salt, photo).toString("hex")).toBe("45cca45df87e039d6d7319bc6b12b98c2447b4e2357dbf8b4d5f2742f94ff501");
  });
  it("sealed answers that carry a location reading, with negative coordinates too", () => {
    expect(sealHash(id, ACCOUNT, true, salt, photo, { latE6: 6_450_123, lonE6: 3_390_456, accuracyM: 25 }).toString("hex")).toBe(
      "7d6b7c9c8426049dfbf3b5a6a0997190bf35764912a4fd9d89b54f0b187a27f7",
    );
    expect(sealHash(id, ACCOUNT, true, salt, photo, { latE6: -33_868_820, lonE6: 151_209_290, accuracyM: 7 }).toString("hex")).toBe(
      "d4ce3d0c6a72c92b3589a8cbde1a27eb0040036a368fb0edc6a32c71d9f887de",
    );
  });
  it("the private draw's chain step and ticket", () => {
    expect(chainStep(Buffer.alloc(32, 0x44)).toString("hex")).toBe("b57c8da1dbfffe379b1aec515c3c4c809ab7f37b1d033a8baf7a7976dba44159");
    expect(ticketOf(id, Buffer.alloc(32, 0x55), 3, Buffer.alloc(32, 0x66)).toString()).toBe("2252420769010936303");
  });
  it("hidden-test seals", () => {
    expect(testSealHash(id, true, salt).toString("hex")).toBe("e5b2d00cadd74b1657a33c1813c708c0e8086ed7e2ed60a8c35046acfe7b1980");
    expect(testSealHash(id, false, salt).toString("hex")).toBe("dfa028394935c38fc26cb1ca1a0be73c81ad1496b4d84b6057b33cd2165809c6");
  });
  it("refuses inputs of the wrong length", () => {
    expect(() => sealHash(Buffer.alloc(31), ACCOUNT, true, salt, photo)).toThrow();
    expect(() => sealHash(id, ACCOUNT, true, Buffer.alloc(33), photo)).toThrow();
    expect(() => testSealHash(id, true, Buffer.alloc(8))).toThrow();
  });
});

describe("a sealed answer hides the answer and binds the checker", () => {
  it("changes with the answer, the salt, the photo, the check and the checker", () => {
    const base = sealHash(id, ACCOUNT, true, salt, photo).toString("hex");
    const others = [
      sealHash(id, ACCOUNT, false, salt, photo),
      sealHash(id, ACCOUNT, true, Buffer.alloc(32, 0x23), photo),
      sealHash(id, ACCOUNT, true, salt, Buffer.alloc(32, 0x34)),
      sealHash(Buffer.alloc(32, 0x12), ACCOUNT, true, salt, photo),
      sealHash(id, CONTRACT, true, salt, photo),
    ].map((b) => b.toString("hex"));
    expect(new Set([base, ...others, sealHash(id, ACCOUNT, true, salt, photo, { latE6: 1, lonE6: 0, accuracyM: 0 }).toString("hex")]).size).toBe(7);
  });
});

describe("one-time code", () => {
  const check = "ab".repeat(32);
  it("is six easy-to-read characters, fixed for a check and a checker", () => {
    const code = oneTimeCode(check, ACCOUNT);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(oneTimeCode(check, ACCOUNT)).toBe(code);
  });
  it("differs for another check or another checker", () => {
    expect(oneTimeCode("cd".repeat(32), ACCOUNT)).not.toBe(oneTimeCode(check, ACCOUNT));
    expect(oneTimeCode(check, CONTRACT)).not.toBe(oneTimeCode(check, ACCOUNT));
  });
});

describe("question hash", () => {
  it("canonical JSON ignores key order and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 }, e: undefined })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });
  it("is the same for the same question and changes with any word", () => {
    const q = { v: 1 as const, zone: 1, place: "Plot 14", question: "Is the roof on?" };
    const h = questionHash(q).toString("hex");
    expect(questionHash({ question: "Is the roof on?", place: "Plot 14", zone: 1, v: 1 }).toString("hex")).toBe(h);
    expect(questionHash({ ...q, question: "Is the roof off?" }).toString("hex")).not.toBe(h);
    expect(questionHash({ ...q, zone: 2 }).toString("hex")).not.toBe(h);
    expect(questionHash({ ...q, place_id: "plot-14" }).toString("hex")).not.toBe(h);
  });
});
