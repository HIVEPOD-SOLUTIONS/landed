import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { CCTP, buildForwarderHookData, cctpPlan, contractToBytes32, decodeForwarderHookData, evmToStellarUnits, pollAttestation, stellarToEvmUnits } from "../src/cctp.js";

const G = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey();

describe("CCTP forwarder hook data", () => {
  it("follows Circle's layout: 24 zero bytes, version 0, length, strkey", () => {
    const hex = buildForwarderHookData(G);
    const b = Buffer.from(hex.slice(2), "hex");
    expect(b.length).toBe(32 + 56);
    expect(b.subarray(0, 24).every((x) => x === 0)).toBe(true);
    expect(b.readUInt32BE(24)).toBe(0);
    expect(b.readUInt32BE(28)).toBe(56);
    expect(b.subarray(32).toString("utf8")).toBe(G);
    expect(hex.slice(2, 2 + 64)).toBe(`${"00".repeat(28)}00000038`);
  });

  it("round-trips and rejects anything that is not a plain G, C or M recipient", () => {
    for (const who of [G, CCTP.stellar.forwarder, StrKey.encodeMed25519PublicKey(Buffer.concat([Buffer.alloc(32, 7), Buffer.alloc(8, 1)]))]) {
      expect(decodeForwarderHookData(buildForwarderHookData(who))).toEqual({ version: 0, forwardRecipient: who });
    }
    expect(() => buildForwarderHookData("0xabc")).toThrow(/G\.\.\., C\.\.\. or M/);
    expect(decodeForwarderHookData("0x1234")).toBeNull();
    expect(decodeForwarderHookData(`0x${"01".repeat(24)}${"00".repeat(8)}`)).toBeNull();
    const bad = Buffer.from(buildForwarderHookData(G).slice(2), "hex");
    bad.writeUInt32BE(999, 28);
    expect(decodeForwarderHookData(`0x${bad.toString("hex")}`)).toBeNull();
  });
});

describe("CCTP addresses and amounts", () => {
  it("encodes the forwarder as the 32 raw bytes of its contract id", () => {
    const hex = contractToBytes32(CCTP.stellar.forwarder);
    expect(hex).toMatch(/^0x[0-9a-f]{64}$/);
    expect(StrKey.encodeContract(Buffer.from(hex.slice(2), "hex"))).toBe(CCTP.stellar.forwarder);
    expect(() => contractToBytes32(G)).toThrow();
  });

  it("converts 6-decimal EVM units to 7-decimal Stellar units and drops the 7th decimal going back", () => {
    expect(evmToStellarUnits(1_000_000n)).toBe(10_000_000n);
    expect(stellarToEvmUnits(10_000_009n)).toBe(1_000_000n);
  });

  it("plans a transfer to the sender's wallet and warns about the stuck-funds rule", () => {
    const p = cctpPlan(G);
    expect(p.hook_data).toBe(buildForwarderHookData(G));
    expect(p.steps.join(" ")).toContain(`--to ${G}`);
    expect(p.caveats.join(" ")).toMatch(/stuck/);
  });
});

describe("attestation polling", () => {
  it("returns null until complete, and the message when complete", async () => {
    const urls: string[] = [];
    const mk = (status: number, body: unknown) => async (u: string) => (urls.push(u), { ok: status < 400, status, json: async () => body });
    expect(await pollAttestation(26, "0xabc", mk(404, {}))).toBeNull();
    expect(await pollAttestation(26, "0xabc", mk(200, { messages: [{ message: "m", attestation: "a", status: "pending_confirmations" }] }))).toBeNull();
    expect(await pollAttestation(26, "0xabc", mk(200, { messages: [{ message: "0xm", attestation: "0xa", status: "complete" }] }))).toEqual({ message: "0xm", attestation: "0xa", status: "complete" });
    await expect(pollAttestation(26, "0xabc", mk(500, {}))).rejects.toThrow(/500/);
    expect(urls[0]).toBe("https://iris-api-sandbox.circle.com/v2/messages/26?transactionHash=0xabc");
  });
});
