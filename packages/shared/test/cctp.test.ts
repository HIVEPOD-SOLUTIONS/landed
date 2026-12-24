import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { decodeFunctionData, encodeFunctionData, toFunctionSelector } from "viem";
import { CCTP, DEPOSIT_FOR_BURN_WITH_HOOK_ABI, ERC20_APPROVE_ABI, buildBurnCall, buildForwarderHookData, cctpPlan, contractToBytes32, decodeForwarderHookData, evmToStellarUnits, parseEvmUsdc, pollAttestation, stellarToEvmUnits } from "../src/cctp.js";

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

describe("browser burn call", () => {
  it("parses decimal USDC into 6-decimal units and refuses anything else", () => {
    expect(parseEvmUsdc("5")).toBe(5_000_000n);
    expect(parseEvmUsdc("0.25")).toBe(250_000n);
    expect(parseEvmUsdc(" 12.000001 ")).toBe(12_000_001n);
    for (const bad of ["", "-1", "1.2345678", "1e3", "abc", "1,5", "0x10"]) expect(() => parseEvmUsdc(bad), bad).toThrow();
  });

  it("sets mintRecipient AND destinationCaller to Circle's forwarder and puts the real recipient in the hook only", () => {
    const call = buildBurnCall(5_000_000n, G);
    const [amount, domain, mintRecipient, burnToken, destinationCaller, maxFee, finality, hookData] = call.burn.args;
    const forwarder = contractToBytes32(CCTP.stellar.forwarder);
    expect(mintRecipient).toBe(forwarder);
    expect(destinationCaller).toBe(forwarder);
    expect(amount).toBe(5_000_000n);
    expect(domain).toBe(27);
    expect(burnToken).toBe(CCTP.arc.usdc);
    expect(maxFee).toBe(500n);
    expect(finality).toBe(2000);
    expect(decodeForwarderHookData(hookData)).toEqual({ version: 0, forwardRecipient: G });
    // The recipient's own key must not appear anywhere in the two bytes32 fields.
    expect(mintRecipient.toLowerCase()).not.toContain(Buffer.from(StrKey.decodeEd25519PublicKey(G)).toString("hex"));
    expect(call.approve).toEqual({ address: CCTP.arc.usdc, spender: CCTP.arc.tokenMessenger, amount: 5_000_000n });
  });

  it("encodes to calldata that decodes back to the same arguments (what the wallet will be asked to sign)", () => {
    const call = buildBurnCall(7_500_000n, G);
    const data = encodeFunctionData({ abi: DEPOSIT_FOR_BURN_WITH_HOOK_ABI, functionName: "depositForBurnWithHook", args: call.burn.args });
    expect(data.slice(0, 10)).toBe(toFunctionSelector("depositForBurnWithHook(uint256,uint32,bytes32,address,bytes32,uint256,uint32,bytes)"));
    const back = decodeFunctionData({ abi: DEPOSIT_FOR_BURN_WITH_HOOK_ABI, data });
    expect(back.args).toEqual(call.burn.args);
    const approve = encodeFunctionData({ abi: ERC20_APPROVE_ABI, functionName: "approve", args: [call.approve.spender, call.approve.amount] });
    expect(approve.slice(0, 10)).toBe("0x095ea7b3");
  });

  it("refuses an amount that cannot cover the fee, and a recipient that is not a Stellar G, C or M address", () => {
    expect(() => buildBurnCall(500n, G)).toThrow(/transfer fee/);
    expect(() => buildBurnCall(0n, G)).toThrow();
    expect(() => buildBurnCall(5_000_000n, "0x1234")).toThrow(/G\.\.\., C\.\.\. or M/);
    expect(() => buildBurnCall(5_000_000n, "GABC")).toThrow();
  });
});
