import { Account, Asset, Keypair, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { buildPaymentRequired, buildRequirement } from "../../../services/api/src/x402.js";
import { AGENT_KEY, TESTNET_PASSPHRASE, UnsettledError, buyCheck, buildAgentClient, decodeHeader, ensureFunds, friendly, loadAgentKey, newAgentKey, type AgentApi, type AgentInfo, type Step } from "../src/agent";

const ONE = 10_000_000n;
const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 0x22));
const GATEWAY = Keypair.random().publicKey();
const noWait = async () => {};

/** A stand-in for localStorage. */
function memory(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("the agent's key", () => {
  it("makes a key once and keeps it", () => {
    const store = memory();
    const first = loadAgentKey(store);
    expect(store.m.get(AGENT_KEY)).toBe(first.secret());
    expect(loadAgentKey(store).publicKey()).toBe(first.publicKey());
  });

  it("replaces it when asked", () => {
    const store = memory();
    const first = loadAgentKey(store);
    const next = newAgentKey(store);
    expect(next.publicKey()).not.toBe(first.publicKey());
    expect(loadAgentKey(store).publicKey()).toBe(next.publicKey());
  });

  it("still gives a key when storage is missing, throws, or holds rubbish", () => {
    expect(loadAgentKey(null).publicKey()).toMatch(/^G/);
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(loadAgentKey(broken).publicKey()).toMatch(/^G/);
    const rubbish = memory({ [AGENT_KEY]: "not a key" });
    expect(loadAgentKey(rubbish).publicKey()).toMatch(/^G/);
    expect(rubbish.m.get(AGENT_KEY)).not.toBe("not a key");
  });
});

/** A fake API that remembers what it was asked. `balances` is what the account holds on each look, the last one repeating. */
function fakeApi(balances: (string | Error)[], prepare: Awaited<ReturnType<AgentApi["walletPrepare"]>> = { needs_trustline: false }) {
  const calls: string[] = [];
  const submitted: string[] = [];
  let looked = 0;
  const api: AgentApi = {
    balance: async () => {
      calls.push("balance");
      const b = balances[Math.min(looked++, balances.length - 1)]!;
      if (b instanceof Error) throw b;
      return { balance: b };
    },
    walletPrepare: async () => (calls.push("prepare"), prepare),
    walletFund: async () => (calls.push("fund"), { funded: true, balance: "10000000000" }),
    submit: async (xdr) => (calls.push("submit"), submitted.push(xdr), { hash: "abc", explorer_url: "https://explorer.example/tx/abc" }),
  };
  return { api, calls, submitted };
}

function collect() {
  const steps: Step[] = [];
  return { steps, say: (s: Step) => void steps.push(s) };
}

describe("funding the agent", () => {
  const base = { code: "tUSDC", passphrase: TESTNET_PASSPHRASE, sleep: noWait };

  it("does nothing when the agent already holds enough", async () => {
    const f = fakeApi(["30000000"]);
    const { steps, say } = collect();
    await ensureFunds({ ...base, api: f.api, keypair: Keypair.random(), need: 20_000_000n, demo: true, say });
    expect(f.calls).toEqual(["balance"]);
    expect(steps[0]!.text).toMatch(/holds 3\.00 tUSDC/);
  });

  it("gives a new account a trustline signed with its own key, then test tokens, then waits for them", async () => {
    const kp = Keypair.random();
    const unsigned = new TransactionBuilder(new Account(kp.publicKey(), "1"), { fee: "100", networkPassphrase: TESTNET_PASSPHRASE })
      .addOperation(Operation.changeTrust({ asset: new Asset("TUSD", Keypair.random().publicKey()) }))
      .setTimeout(0)
      .build();
    // The account does not exist yet (the first look throws), then holds nothing, then the tokens arrive.
    const f = fakeApi([new Error("not found"), "0", "10000000000"], { needs_trustline: true, xdr: unsigned.toXDR(), network_passphrase: TESTNET_PASSPHRASE });
    const { steps, say } = collect();
    await ensureFunds({ ...base, api: f.api, keypair: kp, need: 20_000_000n, demo: true, say });
    expect(f.calls).toEqual(["balance", "prepare", "submit", "fund", "balance", "balance"]);
    // Ed25519 signatures are deterministic, so what was sent is exactly the transaction signed with this key.
    const expected = TransactionBuilder.fromXDR(unsigned.toXDR(), TESTNET_PASSPHRASE);
    expected.sign(kp);
    expect(f.submitted).toEqual([expected.toXDR()]);
    expect(steps.map((s) => s.kind)).toEqual(["info", "ok", "ok"]);
    expect(steps[1]!.href).toBe("https://explorer.example/tx/abc");
  });

  it("skips the trustline when the account has one", async () => {
    const f = fakeApi(["0", "10000000000"]);
    await ensureFunds({ ...base, api: f.api, keypair: Keypair.random(), need: 20_000_000n, demo: true, say: () => {} });
    expect(f.calls).toEqual(["balance", "prepare", "fund", "balance"]);
  });

  it("refuses, without touching the faucet, when the server is not a demo", async () => {
    const f = fakeApi(["0"]);
    const kp = Keypair.random();
    await expect(ensureFunds({ ...base, api: f.api, keypair: kp, need: 20_000_000n, demo: false, say: () => {} })).rejects.toThrow(/does not hand out test tokens.*send some to G/);
    expect(f.calls).toEqual(["balance"]);
  });

  it("gives up with a plain message when the tokens never arrive", async () => {
    const f = fakeApi(["0"]);
    await expect(ensureFunds({ ...base, api: f.api, keypair: Keypair.random(), need: 20_000_000n, demo: true, say: () => {} })).rejects.toThrow(/balance has not arrived/);
    expect(f.calls.filter((c) => c === "balance")).toHaveLength(9); // one look first, then eight tries
  });
});

describe("the agent's payer and the stock spend controls (the same rules as scripts/agent.ts)", () => {
  const requirement = buildRequirement({ network: "stellar:testnet", asset: TOKEN, gateway: GATEWAY }, 2n * ONE);
  const required = buildPaymentRequired({ url: "https://landed.example/v1/agent/checks" }, requirement);
  const secret = () => Keypair.random().secret();
  // Reaching this hook means the requirement was chosen. It stops the client before it calls Stellar.
  const stop = async () => ({ abort: true as const, reason: "stopped by the test" });

  it("accepts exactly this token, on testnet, for this price", async () => {
    const client = await buildAgentClient({ secret: secret(), tokenId: TOKEN, cap: 10n * ONE });
    client.onBeforePaymentCreation(stop);
    await expect(client.createPaymentPayload(required)).rejects.toThrow("Payment creation aborted: stopped by the test");
  });

  it("refuses a price above its cap", async () => {
    const client = await buildAgentClient({ secret: secret(), tokenId: TOKEN, cap: 1n * ONE });
    client.onBeforePaymentCreation(stop);
    await expect(client.createPaymentPayload(required)).rejects.toThrow(/allowedAssets maxAmountPerPayment/);
  });

  it("refuses any other token", async () => {
    const other = StrKey.encodeContract(Buffer.alloc(32, 0x77));
    const client = await buildAgentClient({ secret: secret(), tokenId: other, cap: 10n * ONE });
    client.onBeforePaymentCreation(stop);
    await expect(client.createPaymentPayload(required)).rejects.toThrow(/only default assets or entries in spendControls\.allowedAssets/);
  });

  it("will not pay on mainnet at all", async () => {
    const client = await buildAgentClient({ secret: secret(), tokenId: TOKEN, cap: 10n * ONE });
    client.onBeforePaymentCreation(stop);
    const pubnet = buildPaymentRequired({ url: "https://landed.example/v1/agent/checks" }, { ...requirement, network: "stellar:pubnet" });
    await expect(client.createPaymentPayload(pubnet)).rejects.toThrow(/No network\/scheme registered/);
  });
});

describe("saying what went wrong", () => {
  it("puts a network failure in plain words and leaves other messages alone", () => {
    expect(friendly("Failed to create payment payload: call: fetch failed")).toMatch(/could not reach the Stellar test network/);
    expect(friendly("Failed to fetch")).toMatch(/could not reach the Stellar test network/);
    expect(friendly("The service answered 503: Could not read the gateway's balance. You were not charged. Try again in a moment.")).toMatch(/^The service answered 503/);
  });

  it("an unsettled check carries its id, so the page can still show it", () => {
    const e = new UnsettledError("not confirmed", "ab".repeat(32));
    expect(e).toBeInstanceOf(Error);
    expect(e.checkId).toBe("ab".repeat(32));
  });
});

describe("reading a payment header", () => {
  it("decodes base64 JSON, and says nothing for anything else", () => {
    const header = btoa(JSON.stringify({ success: true, transaction: "abc" }));
    expect(decodeHeader(header)).toEqual({ success: true, transaction: "abc" });
    expect(decodeHeader(null)).toBeNull();
    expect(decodeHeader("%%%")).toBeNull();
    expect(decodeHeader(btoa("not json"))).toBeNull();
  });
});

describe("buying a check", () => {
  const info: AgentInfo = { demo_mode: true, passphrase: TESTNET_PASSPHRASE, rpc: "https://rpc.example", token: { id: TOKEN, code: "tUSDC" }, features: { x402: { route: "/v1/agent/checks" } } };
  const f = fakeApi(["0"]);
  const go = (i: AgentInfo) => buyCheck({ origin: "https://landed.example", info: i, keypair: Keypair.random(), body: { question: "q", place: "p", zone: 1, consent: true }, cap: 10n * ONE, api: f.api, say: () => {}, fetchImpl: (() => { throw new Error("no network in this test"); }) as unknown as typeof fetch });

  it("will not run against a server that is not on testnet", async () => {
    await expect(go({ ...info, passphrase: "Public Global Stellar Network ; September 2015" })).rejects.toThrow(/not on Stellar testnet/);
  });

  it("says so when the server has no x402 gateway", async () => {
    await expect(go({ ...info, features: {} })).rejects.toThrow(/no x402 gateway/);
    expect(f.calls).toEqual([]);
  });
});
