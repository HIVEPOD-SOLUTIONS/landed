// The private draw, the location rule and the ID desk's messages: the TypeScript side of what the
// contract does, checked against values the contract tests also assert.
import { describe, expect, it } from "vitest";
import {
  CLAIM_ROUNDS,
  U64_MAX,
  attestationMessage,
  chainStep,
  distanceM,
  holdsTicket,
  locationVerdict,
  makeChain,
  readingFromPosition,
  readingOk,
  revocationMessage,
  thresholdOf,
  ticketOf,
  toE6,
  validGeo,
} from "../src/index.js";

const LAT = 6_450_000;
const LON = 3_390_000;
const place = { latE6: LAT, lonE6: LON, radiusM: 150 };
const metresNorth = (m: number) => Math.trunc((m * 1_000_000) / 111_195);
const metresEast = (m: number) => Math.trunc((m * 1_000_000 * 10_000) / (111_195 * 9_937));

describe("hash chains", () => {
  const root = Buffer.alloc(32, 0x07);
  it("each link hashes to the one above it, and the end is what a checker registers", () => {
    const c = makeChain(root, 10);
    expect(chainStep(c.link(0)).equals(c.end)).toBe(true);
    for (let k = 1; k < 10; k++) expect(chainStep(c.link(k)).equals(c.link(k - 1))).toBe(true);
    expect(c.link(9).equals(root)).toBe(true);
  });
  it("runs out, and refuses nonsense", () => {
    const c = makeChain(root, 3);
    expect(() => c.link(3)).toThrow();
    expect(() => c.link(-1)).toThrow();
    expect(() => makeChain(root, 0)).toThrow();
    expect(() => chainStep(Buffer.alloc(31))).toThrow();
  });
});

describe("tickets and thresholds", () => {
  const id = Buffer.alloc(32, 0x11);
  const seed = Buffer.alloc(32, 0x55);
  it("a ticket depends on the check, its seed, the phase and the link", () => {
    const link = Buffer.alloc(32, 0x66);
    const base = ticketOf(id, seed, 0, link);
    expect(ticketOf(id, seed, 0, link)).toBe(base);
    expect(new Set([base, ticketOf(Buffer.alloc(32, 0x12), seed, 0, link), ticketOf(id, Buffer.alloc(32, 0x56), 0, link), ticketOf(id, seed, 1, link), ticketOf(id, seed, 0, Buffer.alloc(32, 0x67))]).size).toBe(5);
  });
  it("the threshold doubles each round and is everybody in the last", () => {
    expect(thresholdOf(20, 0)).toBe((U64_MAX / 20n) * 3n);
    expect(thresholdOf(20, 1)).toBe((U64_MAX / 20n) * 6n);
    expect(thresholdOf(20, 2)).toBe((U64_MAX / 20n) * 12n);
    expect(thresholdOf(20, 3)).toBe((U64_MAX / 20n) * 24n > U64_MAX ? U64_MAX : thresholdOf(20, 3));
    expect(thresholdOf(20, CLAIM_ROUNDS - 1)).toBe(U64_MAX);
    // A small zone: everyone wins at once. An empty pool is treated as one.
    expect(thresholdOf(3, 0)).toBe(U64_MAX);
    expect(thresholdOf(0, 0)).toBe(U64_MAX);
  });
  it("about three in a pool of 30 hold a winning ticket in the first round", () => {
    const id2 = Buffer.alloc(32, 0x21);
    let wins = 0;
    const trials = 3000;
    for (let i = 0; i < trials; i++) {
      const secret = Buffer.alloc(32);
      secret.writeUInt32BE(i, 28);
      if (holdsTicket({ id: id2.toString("hex"), seed: seed.toString("hex"), epoch: 0, pool: 30, round: 0 }, secret)) wins++;
    }
    // Expected: 3/30 = 10% of 3000 = 300. Allow a wide band: this is a sanity check of the arithmetic, not a statistics test.
    expect(wins).toBeGreaterThan(220);
    expect(wins).toBeLessThan(390);
  });
});

describe("the location rule matches the contract", () => {
  it("100 m is inside a 150 m place and 300 m is outside, in every direction", () => {
    for (const [dlat, dlon, inside] of [
      [metresNorth(100), 0, true],
      [-metresNorth(100), 0, true],
      [0, metresEast(100), true],
      [0, -metresEast(100), true],
      [metresNorth(300), 0, false],
      [0, metresEast(300), false],
      [metresNorth(110), metresEast(110), false],
    ] as const) {
      expect(readingOk(place, { latE6: LAT + dlat, lonE6: LON + dlon, accuracyM: 1 })).toBe(inside);
    }
  });
  it("the same offsets as the Rust test: about 78 m is fine with a reading good to 20 m, 550 m is not", () => {
    expect(readingOk(place, { latE6: LAT + 500, lonE6: LON + 500, accuracyM: 20 })).toBe(true);
    expect(readingOk(place, { latE6: LAT, lonE6: LON + 5_000, accuracyM: 20 })).toBe(false);
  });
  it("a missing or vague reading never satisfies a place, but anything satisfies no place", () => {
    expect(readingOk(place, { latE6: 0, lonE6: 0, accuracyM: 0 })).toBe(false);
    expect(readingOk(place, { latE6: LAT, lonE6: LON, accuracyM: 201 })).toBe(false);
    expect(readingOk(place, { latE6: LAT, lonE6: LON, accuracyM: 200 })).toBe(true);
    expect(readingOk(null, { latE6: 0, lonE6: 0, accuracyM: 0 })).toBe(true);
    expect(readingOk(null, { latE6: 95_000_000, lonE6: 0, accuracyM: 5 })).toBe(false);
  });
  it("tells people what is wrong with a reading", () => {
    expect(locationVerdict(place, { latE6: LAT, lonE6: LON, accuracyM: 10 })).toBe("near");
    expect(locationVerdict(place, { latE6: LAT, lonE6: LON + 9_000, accuracyM: 10 })).toBe("far");
    expect(locationVerdict(place, { latE6: LAT, lonE6: LON, accuracyM: 900 })).toBe("vague");
    expect(locationVerdict(place, { latE6: 0, lonE6: 0, accuracyM: 0 })).toBe("none");
  });
  it("measures distance the way the contract does", () => {
    expect(distanceM(LAT, LON, LAT + metresNorth(100), LON)).toBeGreaterThanOrEqual(99);
    expect(distanceM(LAT, LON, LAT + metresNorth(100), LON)).toBeLessThanOrEqual(100);
    expect(distanceM(LAT, LON, LAT, LON)).toBe(0);
    // Across the date line the short way round is used.
    expect(distanceM(0, 179_999_000, 0, -179_999_000)).toBeLessThan(300);
  });
  it("a place has to be on the map with a radius the contract accepts", () => {
    expect(validGeo(place)).toBe(true);
    expect(validGeo({ ...place, radiusM: 10 })).toBe(false);
    expect(validGeo({ ...place, radiusM: 20_000 })).toBe(false);
    expect(validGeo({ ...place, latE6: 91_000_000 })).toBe(false);
    expect(validGeo({ ...place, lonE6: 181_000_000 })).toBe(false);
  });
  it("turns a browser position into a reading, never with zero accuracy", () => {
    expect(readingFromPosition({ latitude: 6.45, longitude: 3.39, accuracy: 12.4 })).toEqual({ latE6: 6_450_000, lonE6: 3_390_000, accuracyM: 12 });
    expect(readingFromPosition({ latitude: -33.86882, longitude: 151.20929, accuracy: 0 }).accuracyM).toBe(1);
    expect(toE6(6.4500001)).toBe(6_450_000);
  });
});

describe("what the ID desk signs", () => {
  const contract = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
  const account = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  const person = Buffer.alloc(32, 0xd1);
  it("names the contract, the account, the person and the expiry", () => {
    const m = attestationMessage(contract, account, person, 1_700_000_000n);
    expect(m.subarray(0, 18).toString()).toBe("landed.identity.v1");
    expect(m.subarray(m.length - 8).readBigUInt64BE()).toBe(1_700_000_000n);
    expect(attestationMessage(contract, account, person, 1_700_000_001n).equals(m)).toBe(false);
    expect(attestationMessage(contract, account, Buffer.alloc(32, 0xd2), 1_700_000_000n).equals(m)).toBe(false);
    expect(() => attestationMessage(contract, account, Buffer.alloc(31), 1n)).toThrow();
  });
  it("a revocation is a different message from an attestation", () => {
    const r = revocationMessage(contract, person);
    expect(r.subarray(0, 25).toString()).toBe("landed.identity.revoke.v1");
    expect(r.length).toBeLessThan(attestationMessage(contract, account, person, 1n).length);
  });
});
