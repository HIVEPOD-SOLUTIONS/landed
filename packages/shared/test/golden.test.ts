// The hashes the contract and every client must agree on. The same five vectors are
// asserted by contracts/landed/src/test.rs (`golden_hashes_match_the_typescript_client`),
// so the Rust and TypeScript sides cannot drift apart.
import { describe, expect, it } from "vitest";
import { canonicalJson, oneTimeCode, questionHash, sealHash, testSealHash } from "../src/index.js";

const id = Buffer.alloc(32, 0x11);
const salt = Buffer.alloc(32, 0x22);
const photo = Buffer.alloc(32, 0x33);
// The all-zero account and the all-zero contract: fixed, valid addresses.
const ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const CONTRACT = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";

describe("golden hashes (Rust == TypeScript)", () => {
  it("sealed answers", () => {
    expect(sealHash(id, ACCOUNT, true, salt, photo).toString("hex")).toBe("8d754bbae00a1d84fe540cb665f6c2a5bf2f98bc03e52460162d7fca239df89e");
    expect(sealHash(id, ACCOUNT, false, salt, photo).toString("hex")).toBe("3dbd691a38f6266806f6a017bd8ddf7839cfad802bdfa9cad085d75132097576");
    // A passkey account is a contract address: it hashes differently from an account with the same bytes.
    expect(sealHash(id, CONTRACT, true, salt, photo).toString("hex")).toBe("0cc4b53736e672695bbfd9fc1d214abc70edc06fa358b97a995f5bc39c4b819c");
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
    expect(new Set([base, ...others]).size).toBe(6);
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
