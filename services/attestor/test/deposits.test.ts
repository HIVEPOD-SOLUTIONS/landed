import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { fundingHash, rawPublicKey, strayHash, verifyDigest, type PayoutView } from "@fallbackpay/shared";
import { createDepositAttestor, type MuxedTransfer } from "../src/deposits.js";
import { ID, SENDER, payout } from "../../../packages/shared/test/fixtures.js";
import { StrKey } from "@stellar/stellar-sdk";

const secret = Keypair.random().secret();
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 5));
const TOTAL = 1_010_000_000n; // 100 + 1 fee
const DEP = 777n;
const NOW = 5_000;

const awaiting = (over: Partial<PayoutView> = {}) =>
  payout({ status: "AwaitingFunds", depositId: DEP, fundingDeadline: BigInt(NOW + 100), quotesValidUntil: BigInt(NOW + 500), attemptStartedAt: 0n, currentDeadline: 0n, ...over });

const transfer = (over: Partial<MuxedTransfer> = {}): MuxedTransfer => ({
  txHash: "11".repeat(32),
  from: SENDER,
  amount: TOTAL,
  depositId: DEP,
  ledger: 100,
  closedAt: NOW - 20,
  ...over,
});

function build(p: PayoutView | null, transfers: MuxedTransfer[], used: string[] = []) {
  return createDepositAttestor({
    secret,
    networkId: Buffer.alloc(32, 9),
    contractId: CONTRACT,
    getPayout: async () => p,
    getDepositPayout: async (d) => (p && d === DEP ? ID : null),
    listTransfers: async () => transfers,
    isTxUsed: async (tx) => used.includes(tx),
    now: () => NOW,
  });
}

describe("deposit attestor: funding", () => {
  it("signs funded_v1 for the exact amount through this deposit id", async () => {
    const { funding, signature } = await build(awaiting(), [transfer()]).evaluateFunding(ID);
    expect(funding.kind).toBe("funded_v1");
    expect(funding.depositId).toBe(DEP);
    expect(funding.amount).toBe(TOTAL);
    expect(verifyDigest(rawPublicKey(secret), fundingHash(funding), signature)).toBe(true);
  });

  it("refuses when nothing, the wrong amount, or another deposit id arrived", async () => {
    const refused = async (t: MuxedTransfer[]) => (await build(awaiting(), t).evaluateFunding(ID).catch((e) => e)).code;
    expect(await refused([])).toBe("no_deposit");
    expect(await refused([transfer({ amount: TOTAL - 1n })])).toBe("no_deposit");
    expect(await refused([transfer({ depositId: 778n })])).toBe("no_deposit");
  });

  it("refuses a deposit that arrived after the funding deadline", async () => {
    const late = transfer({ closedAt: NOW + 101 });
    expect((await build(awaiting(), [late]).evaluateFunding(ID).catch((e) => e)).code).toBe("no_deposit");
  });

  it("refuses when the payout is not awaiting funds, or the window or quotes have closed", async () => {
    expect((await build(payout({ status: "ActivePrimary" }), [transfer()]).evaluateFunding(ID).catch((e) => e)).code).toBe("not_awaiting");
    expect((await build(awaiting({ fundingDeadline: BigInt(NOW - 1) }), [transfer()]).evaluateFunding(ID).catch((e) => e)).code).toBe("closed");
    expect((await build(awaiting({ quotesValidUntil: BigInt(NOW) }), [transfer()]).evaluateFunding(ID).catch((e) => e)).code).toBe("closed");
    expect((await build(null, [transfer()]).evaluateFunding(ID).catch((e) => e)).code).toBe("unknown_payout");
  });

  it("skips a transaction the contract already used and picks the next exact deposit", async () => {
    const a = transfer({ txHash: "aa".repeat(32), ledger: 100 });
    const b = transfer({ txHash: "bb".repeat(32), ledger: 101 });
    const { funding } = await build(awaiting(), [a, b], [a.txHash]).evaluateFunding(ID);
    expect(Buffer.from(funding.txHash).toString("hex")).toBe(b.txHash);
  });
});

describe("deposit attestor: strays", () => {
  const strays = async (p: PayoutView | null, t: MuxedTransfer[], used: string[] = []) => build(p, t, used).evaluateStrays();

  it("sends back a wrong-amount deposit to its payer", async () => {
    const [x] = await strays(awaiting(), [transfer({ amount: 500_000_000n })]);
    expect(x?.stray.to).toBe(SENDER);
    expect(x?.stray.amount).toBe(500_000_000n);
    expect(verifyDigest(rawPublicKey(secret), strayHash(x!.stray), x!.signature)).toBe(true);
  });

  it("never refunds the deposit that is about to fund the payout", async () => {
    expect(await strays(awaiting(), [transfer()])).toEqual([]);
  });

  it("refunds a duplicate: only the first exact deposit can fund", async () => {
    const first = transfer({ txHash: "aa".repeat(32), ledger: 100 });
    const dup = transfer({ txHash: "bb".repeat(32), ledger: 101 });
    const out = await strays(awaiting(), [first, dup]);
    expect(out.map((o) => Buffer.from(o.stray.txHash).toString("hex"))).toEqual([dup.txHash]);
  });

  it("refunds a deposit to a payout that is already funded, cancelled or unknown", async () => {
    expect(await strays(payout({ status: "ActivePrimary", depositId: DEP }), [transfer()])).toHaveLength(1);
    expect(await strays(awaiting({ status: "Cancelled" }), [transfer()])).toHaveLength(1);
    expect(await strays(null, [transfer({ depositId: 999n })])).toHaveLength(1);
  });

  it("refunds a late deposit but leaves a very recent one alone", async () => {
    expect(await strays(awaiting({ fundingDeadline: BigInt(NOW - 50) }), [transfer({ closedAt: NOW - 20 })])).toHaveLength(1);
    expect(await strays(null, [transfer({ depositId: 999n, closedAt: NOW - 2 })])).toHaveLength(0);
  });

  it("ignores transfers the contract has already accounted for", async () => {
    const t = transfer();
    expect(await strays(payout({ status: "ActivePrimary", depositId: DEP }), [t], [t.txHash])).toEqual([]);
  });
});
