import { Account, Asset, Keypair, Operation, TransactionBuilder, Contract, BASE_FEE } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { NETWORK_PASSPHRASE, ONE, StrKeyHelpers } from "./helpers.js";
import { derivedStatus, describeEvent, feeBpsFor, feeFor, headline, reliability, transactionAllowed, type IndexedEvent } from "../src/logic.js";

const CONTRACT = StrKeyHelpers.contract(0x11);
const TOKEN = StrKeyHelpers.contract(0x22);
const OTHER = StrKeyHelpers.contract(0x33);
const issuer = Keypair.random().publicKey();
const args = { passphrase: NETWORK_PASSPHRASE, contractId: CONTRACT, tokenId: TOKEN, tokenCode: "tUSDC", tokenIssuer: issuer };

const txWith = (op: any) => {
  const acct = new Account(Keypair.random().publicKey(), "1");
  return new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE }).addOperation(op).setTimeout(60).build().toXDR();
};

describe("fee", () => {
  it("is 1% with a 0.05 floor", () => {
    expect(feeFor(100n * ONE)).toBe(1n * ONE);
    expect(feeFor(1n * ONE)).toBe(ONE / 20n);
  });
});

describe("status from events", () => {
  const ev = (...names: string[]) => names.map((name) => ({ name }));
  it("follows the lifecycle", () => {
    expect(derivedStatus(ev())).toBeNull();
    expect(derivedStatus(ev("created"))).toBe("ActivePrimary");
    expect(derivedStatus(ev("created", "penalized", "failed_over"))).toBe("ActiveBackup");
    expect(derivedStatus(ev("created", "proof"))).toBe("ProofSubmitted");
    expect(derivedStatus(ev("created", "proof", "disputed"))).toBe("Disputed");
    expect(derivedStatus(ev("created", "proof", "confirmed", "settled"))).toBe("Settled");
    expect(derivedStatus(ev("created", "failed_over", "penalized", "refunded"))).toBe("Refunded");
    expect(derivedStatus(ev("deposit_created"))).toBe("AwaitingFunds");
    expect(derivedStatus(ev("deposit_created", "funded"))).toBe("ActivePrimary");
    expect(derivedStatus(ev("deposit_created", "cancelled"))).toBe("Cancelled");
  });
});

describe("plain-words text", () => {
  const nameOf = (a: string) => (a === "GA" ? "Provider A" : a === "GB" ? "Provider B" : a);
  const e = (name: string, data: Record<string, unknown>): IndexedEvent => ({ name, payoutId: "x", data, ledger: 1, txHash: "ab".repeat(32), closedAt: "2026-12-22T21:00:00Z" });

  it("never shows contract state names", () => {
    for (const s of ["ActivePrimary", "ActiveBackup", "ProofSubmitted", "Disputed", "Settled", "Refunded"] as const) {
      expect(headline(s, 1, nameOf, "GB")).not.toMatch(/Active|Proof|Submitted/);
    }
  });
  it("describes failover and settlement with amounts", () => {
    expect(describeEvent(e("failed_over", { provider: "GB" }), nameOf)!.text).toBe("The deadline passed. Provider B is taking over as backup.");
    const settled = describeEvent(e("settled", { provider: "GB", to_provider: "1028000000", bonus: "20000000" }), nameOf)!;
    expect(settled.text).toContain("102.80 tUSDC");
    expect(settled.text).toContain("2.00 tUSDC");
    expect(settled.explorerUrl).toContain("/tx/");
  });
  it("describes refunds with a reason", () => {
    expect(describeEvent(e("refunded", { to_sender: "1050000000", reason: 0 }), nameOf)!.text).toContain("both providers missed");
    expect(describeEvent(e("refunded", { to_sender: "1010000000", reason: 1 }), nameOf)!.text).toContain("bank account was invalid");
  });
});

describe("transaction relay allowlist", () => {
  it("allows calls to Landed and the demo token, and the demo trustline", () => {
    expect(transactionAllowed(txWith(new Contract(CONTRACT).call("confirm_received")), args).ok).toBe(true);
    expect(transactionAllowed(txWith(new Contract(TOKEN).call("balance")), args).ok).toBe(true);
    expect(transactionAllowed(txWith(Operation.changeTrust({ asset: new Asset("tUSDC", issuer) })), args).ok).toBe(true);
  });
  it("refuses everything else", () => {
    expect(transactionAllowed(txWith(new Contract(OTHER).call("x")), args).ok).toBe(false);
    expect(transactionAllowed(txWith(Operation.payment({ destination: issuer, asset: Asset.native(), amount: "1" })), args).ok).toBe(false);
    expect(transactionAllowed(txWith(Operation.changeTrust({ asset: new Asset("EVIL", issuer) })), args).ok).toBe(false);
    expect(transactionAllowed("not xdr", args).ok).toBe(false);
  });
});

describe("fee tiers", () => {
  it("charge less for a Good main provider and more for a Poor one", () => {
    expect(feeFor(100n * ONE, "Good")).toBe((8n * ONE) / 10n);
    expect(feeFor(100n * ONE, "Fair")).toBe(ONE);
    expect(feeFor(100n * ONE, "New")).toBe(ONE);
    expect(feeFor(100n * ONE, "Poor")).toBe((15n * ONE) / 10n);
  });
  it("never go below the minimum fee, and stay above the provider minimum of 0.5%", () => {
    expect(feeFor(1n * ONE, "Good")).toBe(ONE / 20n);
    for (const l of ["Good", "Fair", "New", "Poor"] as const) expect(feeBpsFor(l)).toBeGreaterThanOrEqual(50);
  });
});

describe("reliability", () => {
  it("starts a provider with no history at 50 and labels it New", () => {
    expect(reliability(0, 0, 0)).toEqual({ score: 50, jobs: 0, label: "New" });
  });
  it("rewards deliveries and punishes misses and lost disputes", () => {
    expect(reliability(9, 0, 0)).toEqual({ score: 91, jobs: 9, label: "Good" });
    expect(reliability(8, 2, 0).label).toBe("Fair");
    expect(reliability(3, 5, 2).label).toBe("Poor");
  });
  it("stays between 0 and 100 and falls as failures rise", () => {
    let prev = 101;
    for (let m = 0; m < 50; m++) {
      const r = reliability(10, m, 0);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      expect(r.score).toBeLessThanOrEqual(prev);
      prev = r.score;
    }
  });
});

describe("reliability matches the contract's integer formula", () => {
  // contracts/landed/src/lib.rs computes score = (200 * (d + 1) + denom) / (2 * denom) on integers.
  const contractScore = (d: number, jobs: number): number => Number((200n * BigInt(d + 1) + BigInt(jobs + 2)) / (2n * BigInt(jobs + 2)));
  it("gives the same score and label over a grid", () => {
    for (let d = 0; d < 40; d++)
      for (let m = 0; m < 40; m++)
        for (let l = 0; l < 4; l++) {
          const jobs = d + m + l;
          const r = reliability(d, m, l);
          expect(r.score, `d=${d} m=${m} l=${l}`).toBe(contractScore(d, jobs));
          const label = jobs < 5 ? "New" : r.score >= 90 ? "Good" : r.score >= 70 ? "Fair" : "Poor";
          expect(r.label).toBe(label);
        }
  });
});
