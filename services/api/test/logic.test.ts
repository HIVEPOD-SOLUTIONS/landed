import { Account, Asset, Keypair, Operation, TransactionBuilder, Contract, BASE_FEE } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import type { CheckView, Rules, SlotView } from "@landed/shared";
import { NETWORK_PASSPHRASE, ONE, StrKeyHelpers } from "./helpers.js";
import { SCENARIOS, bytesHex, cleanText, deadlineLabel, derivedStatus, describeEvent, headline, planFor, readAgain, readProfiles, reliability, sniffImage, transactionAllowed, type IndexedEvent } from "../src/logic.js";

const CONTRACT = StrKeyHelpers.contract(0x11);
const TOKEN = StrKeyHelpers.contract(0x22);
const OTHER = StrKeyHelpers.contract(0x33);
const issuer = Keypair.random().publicKey();
const args = { passphrase: NETWORK_PASSPHRASE, contractId: CONTRACT, tokenId: TOKEN, tokenCode: "tUSDC", tokenIssuer: issuer };

const txWith = (op: any) => {
  const acct = new Account(Keypair.random().publicKey(), "1");
  return new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE }).addOperation(op).setTimeout(60).build().toXDR();
};

const ev = (name: string, data: Record<string, unknown> = {}): IndexedEvent => ({ name, checkId: "ab".repeat(32), subject: null, data, ledger: 1, txHash: "f".repeat(64), closedAt: "2026-12-25T10:00:00Z" });
const names = (a: string) => (a === "GA" ? "Checker A (simulated)" : a === "GB" ? "Checker B (simulated)" : `Checker ${a}`);
const text = (name: string, data: Record<string, unknown> = {}) => describeEvent(ev(name, data), names, "tUSDC")!.text;

describe("status from events", () => {
  it("follows a check from sealing to a result", () => {
    expect(derivedStatus([])).toBeNull();
    expect(derivedStatus([ev("created")])).toBe("Sealing");
    expect(derivedStatus([ev("created"), ev("assigned", { sealed_round: true }), ev("sealed")])).toBe("Sealing");
    expect(derivedStatus([ev("created"), ev("sealed"), ev("sealed"), ev("reveal_open")])).toBe("Revealing");
    expect(derivedStatus([ev("created"), ev("reveal_open"), ev("revealed"), ev("revealed"), ev("assigned", { sealed_round: false })])).toBe("Deciding");
    expect(derivedStatus([ev("created"), ev("reveal_open"), ev("revealed"), ev("revealed"), ev("final")])).toBe("Final");
    expect(derivedStatus([ev("created"), ev("no_show"), ev("refunded")])).toBe("Refunded");
  });
  it("goes back to sealing when a no-show is replaced or a fresh sealed round starts", () => {
    expect(derivedStatus([ev("created"), ev("no_show"), ev("assigned", { sealed_round: true })])).toBe("Sealing");
    expect(derivedStatus([ev("created"), ev("reveal_open"), ev("no_show"), ev("no_show"), ev("assigned", { sealed_round: true }), ev("assigned", { sealed_round: true })])).toBe("Sealing");
  });
  it("keeps the result after stakes are released or a test is opened", () => {
    expect(derivedStatus([ev("created"), ev("final"), ev("stakes_released")])).toBe("Final");
    expect(derivedStatus([ev("created"), ev("final"), ev("test_revealed")])).toBe("Final");
  });
});

describe("a bytes field of an indexed event", () => {
  it("reads the shape the index really stores: a Uint8Array that went through JSON", () => {
    // A checker whose picture failed to upload is retried only if this gives the picture's hash back.
    const stored = JSON.parse(JSON.stringify(new Uint8Array([150, 226, 253, 0, 7]))) as unknown;
    expect(stored).toEqual({ "0": 150, "1": 226, "2": 253, "3": 0, "4": 7 });
    expect(bytesHex(stored)).toBe("96e2fd0007");
    const hash = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256);
    expect(bytesHex(JSON.parse(JSON.stringify(hash)))).toBe(Buffer.from(hash).toString("hex"));
  });
  it("also reads hex and a plain list of numbers, and nothing else", () => {
    expect(bytesHex("ABcd01")).toBe("abcd01");
    expect(bytesHex([1, 2, 255])).toBe("0102ff");
    for (const bad of [null, undefined, 12, "", "xyz", {}, [], { "0": 256 }, { "0": 1.5 }, { "0": -1 }, { "1": 5 }, { "0": "5" }]) expect(bytesHex(bad)).toBeNull();
  });
});

describe("plain-words timeline", () => {
  it("says what happened, with names and amounts", () => {
    expect(text("created", { fee: String(2n * ONE) })).toBe("Check created. The 2.00 tUSDC fee is locked in the contract, which picked two checkers at random.");
    expect(text("assigned", { checker: "GA", sealed_round: true })).toBe("Checker A (simulated) was picked, with its stake at risk.");
    expect(text("assigned", { checker: "GB", sealed_round: false })).toBe("Checker B (simulated) was picked to give one more answer, in the open.");
    expect(text("sealed", { checker: "GA" })).toContain("sent a sealed answer");
    expect(text("revealed", { checker: "GA", yes: true, sealed_round: true })).toBe("Checker A (simulated) answered YES.");
    expect(text("revealed", { checker: "GB", yes: false, sealed_round: false })).toBe("Checker B (simulated) answered NO in the open.");
    expect(text("paid", { checker: "GA", amount: "9000000" })).toBe("Checker A (simulated) was paid 0.90 tUSDC.");
    expect(text("stakes_released")).toContain("stakes were released");
  });
  it("tells a no-show from a hidden answer, and a lost vote from a failed test", () => {
    expect(text("no_show", { checker: "GA", penalty: String(ONE), hid_answer: false })).toBe("Checker A (simulated) did not show up. It was charged 1.00 tUSDC and replaced.");
    expect(text("no_show", { checker: "GA", penalty: String(5n * ONE), hid_answer: true })).toContain("sealed an answer and never opened it. It was charged 5.00 tUSDC");
    // The contract also took it off duty (it was on duty until then), and the timeline says so.
    expect(text("no_show", { checker: "GA", penalty: String(ONE), hid_answer: false, off_duty: true })).toBe("Checker A (simulated) did not show up. It was charged 1.00 tUSDC, taken off duty and replaced.");
    expect(text("no_show", { checker: "GA", penalty: String(5n * ONE), hid_answer: true, off_duty: true })).toMatch(/the same as a wrong answer, and taken off duty\.$/);
    expect(text("slashed", { checker: "GB", amount: String(5n * ONE), reason: 0 })).toBe("Checker B (simulated)'s answer lost. It was charged 5.00 tUSDC.");
    expect(text("slashed", { checker: "GB", amount: String(10n * ONE), reason: 1 })).toBe("A hidden test proved Checker B (simulated) wrong. It lost 10.00 tUSDC of its stake.");
    expect(describeEvent(ev("slashed", { checker: "GB", amount: "1", reason: 1 }), names, "tUSDC")!.tone).toBe("bad");
    expect(describeEvent(ev("no_show", { checker: "GB", penalty: "1" }), names, "tUSDC")!.tone).toBe("warn");
  });
  it("gives the result, the refund and the hidden test in full", () => {
    expect(text("final", { yes: true, from_others: "0" })).toBe("The answer is YES. It is saved on Stellar.");
    expect(text("final", { yes: false, from_others: String(5n * ONE) })).toBe("The answer is NO. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others.");
    expect(text("refunded", { amount: String(3n * ONE), penalties_included: String(ONE) })).toBe("No answer was reached. The requester was repaid 3.00 tUSDC, which includes 1.00 tUSDC in penalties.");
    expect(text("refunded", { amount: String(2n * ONE), penalties_included: "0" })).toBe("No answer was reached. The requester was repaid 2.00 tUSDC.");
    expect(text("test_revealed", { yes: false, failed: 2 })).toBe("This was a hidden test. The known answer was NO. 2 checkers failed.");
    expect(text("test_revealed", { yes: true, failed: 1 })).toContain("1 checker failed.");
    expect(text("test_revealed", { yes: true, failed: 0 })).toContain("Every checker passed.");
    expect(text("repaid", { checker: "GA", amount: String(5n * ONE) })).toBe("Checker A (simulated) was right all along and got back 5.00 tUSDC.");
  });
  it("ignores events that are not part of a check's story", () => {
    expect(describeEvent(ev("deposited"), names, "tUSDC")).toBeNull();
    expect(describeEvent(ev("something_new"), names, "tUSDC")).toBeNull();
  });
});

const RULES: Rules = { minFee: ONE, maxFee: 100n * ONE, stakeMultiple: 5, wrongBps: 5000, noShowBps: 1000, testFailBps: 10000, protocolFeeBps: 1000, sealWindow: 120n, revealWindow: 45n, decideWindow: 90n, holdPeriod: 45n, maxCheckers: 5, maxFailedTests: 3, appealBondMultiple: 3 };
const slot = (o: Partial<SlotView>): SlotView => ({ checker: "GA", state: "Assigned", sealedRound: true, commitment: "0".repeat(64), answer: null, evidence: "0".repeat(64), lost: 0n, stakeHeld: true, latE6: 0, lonE6: 0, accuracyM: 0, ...o });
const check = (o: Partial<CheckView>): CheckView => ({ id: "ab".repeat(32), requester: "GR", zone: 1, questionHash: "", seal: "", fee: 2n * ONE, stake: 10n * ONE, rules: RULES, status: "Sealing", deadline: 100n, slots: [slot({}), slot({ checker: "GB" })], answer: null, held: 0n, createdAt: 0n, decidedAt: 0n, releaseAfter: 0n, stakesReleased: false, testRevealed: false, beneficiary: "GR", privateDraw: false, seed: "0".repeat(64), pool: 0, round: 0, epoch: 0, geo: null, panel: 2, appealOf: null, barred: [], ...o });

describe("headline", () => {
  it("names the step in plain words", () => {
    expect(headline(check({}))).toBe("Two checkers are on their way.");
    expect(headline(check({ slots: [slot({ state: "Sealed" }), slot({ checker: "GB" })] }))).toBe("One answer is sealed. Waiting for the other.");
    expect(headline(check({ status: "Revealing" }))).toBe("Both answers are sealed. Opening them.");
    expect(headline(check({ status: "Deciding", slots: [slot({ state: "Revealed", answer: "yes" }), slot({ checker: "GB", state: "Revealed", answer: "no" }), slot({ checker: "GC", sealedRound: false })] }))).toBe("The answers differ. One more checker is deciding.");
    expect(headline(check({ status: "Deciding", slots: [slot({ state: "Revealed", answer: "yes" }), slot({ checker: "GB", state: "NoShow" }), slot({ checker: "GC", sealedRound: false })] }))).toBe("One checker hid its answer. Another is answering in the open.");
    expect(headline(check({ status: "Final", answer: "yes" }))).toBe("The answer is yes.");
    expect(headline(check({ status: "Final", answer: "no" }))).toBe("The answer is no.");
    expect(headline(check({ status: "Refunded" }))).toBe("No answer was reached. The requester was repaid.");
  });
  it("labels the countdown for each live step and nothing after", () => {
    expect(deadlineLabel("Sealing")).toContain("sealed answers");
    expect(deadlineLabel("Revealing")).toContain("open");
    expect(deadlineLabel("Deciding")).toContain("extra answer");
    expect(deadlineLabel("Final")).toBe("");
  });
});

describe("reliability (same formula as the contract)", () => {
  it("starts at 50 and is New until 5 jobs", () => {
    expect(reliability(0, 0, 0, 0)).toEqual({ score: 50, jobs: 0, label: "New" });
    expect(reliability(4, 0, 0, 0).label).toBe("New");
  });
  it("matches the contract's test vectors", () => {
    expect(reliability(5, 0, 0, 0)).toEqual({ score: 86, jobs: 5, label: "Fair" });
    expect(reliability(18, 0, 0, 0)).toEqual({ score: 95, jobs: 18, label: "Good" });
    expect(reliability(19, 0, 0, 1)).toEqual({ score: 87, jobs: 19, label: "Fair" });
  });
  it("falls with wrong answers, no-shows and failed tests", () => {
    expect(reliability(5, 5, 0, 0).label).toBe("Poor");
    expect(reliability(10, 0, 2, 0).score).toBeLessThan(reliability(10, 0, 0, 0).score);
    expect(reliability(10, 0, 0, 1).score).toBeLessThan(reliability(10, 1, 0, 0).score);
  });
});

describe("demo plans", () => {
  it("is honest unless something says otherwise", () => {
    expect(planFor(null, null, 0)).toBe("honest");
    expect(planFor("honest", null, 1)).toBe("honest");
  });
  it("applies a scenario by pick order", () => {
    expect([planFor("one_lies", null, 0), planFor("one_lies", null, 1), planFor("one_lies", null, -1)]).toEqual(["lie", "honest", "honest"]);
    expect([planFor("both_lie", null, 0), planFor("both_lie", null, 1)]).toEqual(["lie", "lie"]);
    expect([planFor("liar_wins", null, 0), planFor("liar_wins", null, 1), planFor("liar_wins", null, -1)]).toEqual(["honest", "lie", "lie"]);
    expect(planFor("one_absent", null, 0)).toBe("absent");
    expect(planFor("one_hides", null, 0)).toBe("hide");
  });
  it("lets a replacement in the sealed round just do its job", () => {
    expect(planFor("one_absent", null, 2)).toBe("honest");
    expect(planFor("both_lie", null, 3)).toBe("honest");
  });
  it("puts an explicit plan for one checker above the scenario", () => {
    expect(planFor("honest", "lie", 1)).toBe("lie");
    expect(planFor("both_lie", "honest", 0)).toBe("honest");
  });
  it("describes every scenario", () => {
    for (const sc of Object.values(SCENARIOS)) expect(sc.label.length > 3 && sc.note.length > 10).toBe(true);
  });
});

describe("text and images from people", () => {
  it("cleans a question: no control characters, single spaces, trimmed", () => {
    expect(cleanText("  Is the\troof\n on? \u0000 ")).toBe("Is the roof on?");
    expect(cleanText(42)).toBe("");
    expect(cleanText(undefined)).toBe("");
  });
  it("accepts only real raster images", () => {
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
    expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBe("image/png");
    expect(sniffImage(Uint8Array.from([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP"), 0]))).toBe("image/webp");
    expect(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"))).toBeNull();
    expect(sniffImage(Buffer.from("<html>"))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

describe("which transactions the API will relay", () => {
  it("allows calls on Landed and on the demo token, and a trustline to the demo token", () => {
    expect(transactionAllowed(txWith(new Contract(CONTRACT).call("advance")), args)).toEqual({ ok: true });
    expect(transactionAllowed(txWith(new Contract(TOKEN).call("transfer")), args)).toEqual({ ok: true });
    expect(transactionAllowed(txWith(Operation.changeTrust({ asset: new Asset("tUSDC", issuer) })), args)).toEqual({ ok: true });
  });
  it("refuses anything else", () => {
    expect(transactionAllowed(txWith(new Contract(OTHER).call("anything")), args).ok).toBe(false);
    expect(transactionAllowed(txWith(Operation.changeTrust({ asset: new Asset("EVIL", issuer) })), args).ok).toBe(false);
    expect(transactionAllowed(txWith(Operation.payment({ destination: issuer, asset: Asset.native(), amount: "1" })), args).ok).toBe(false);
    expect(transactionAllowed("not xdr", args).ok).toBe(false);
  });
});

describe("private draws, appeals and locations in plain words", () => {
  it("tells a private check from a public one, and an appeal's panel from both", () => {
    expect(text("created", { fee: String(2n * ONE), private_draw: true })).toContain("Nobody is picked yet");
    expect(text("created", { fee: String(6n * ONE), appeal_of: "cd".repeat(32), panel: 3 })).toContain("appeal panel");
    expect(text("created", { fee: String(2n * ONE) })).toContain("picked two checkers at random");
  });
  it("says who took a seat, and that the draw was widened", () => {
    expect(text("claimed", { checker: "GA", sealed_round: true })).toBe("Checker A (simulated) held a winning ticket and took a seat. Its sealed answer is in.");
    expect(text("claimed", { checker: "GB", sealed_round: false })).toContain("answer in the open");
    expect(text("draw_widened", { round: 1 })).toContain("round 2");
  });
  it("a fresh claiming phase is news, the first one is not", () => {
    expect(describeEvent(ev("claims_open", { epoch: 0, deciding: false }), names, "tUSDC")).toBeNull();
    expect(text("claims_open", { epoch: 1, deciding: true })).toContain("open for one more checker");
    expect(text("claims_open", { epoch: 2, deciding: false })).toContain("fresh pair");
  });
  it("tells how an appeal ended", () => {
    expect(text("appeal_opened", { bond: String(6n * ONE) })).toContain("6.00 tUSDC");
    expect(text("appeal_settled", { state: 1 })).toContain("stands");
    const t = text("appeal_settled", { state: 2, answer: 2, to_panel: String(5n * ONE), repaid: String(5n * ONE) });
    expect(t).toContain("overturned");
    expect(t).toContain("now NO");
    expect(t).toContain("5.00 tUSDC");
    expect(t).toContain("bond was returned");
    expect(text("appeal_settled", { state: 3 })).toContain("could not reach an answer");
    expect(text("slashed", { checker: "GA", reason: 2, amount: String(5n * ONE) })).toContain("overturned");
  });
  it("mentions a location reading when there is one", () => {
    expect(text("revealed", { checker: "GA", yes: true, sealed_round: true, accuracy_m: 12 })).toContain("good to 12 m");
    expect(text("revealed", { checker: "GA", yes: true, sealed_round: true, accuracy_m: 0 })).not.toContain("location");
  });
  it("follows a private check's phases", () => {
    expect(derivedStatus([ev("created"), ev("claims_open", { deciding: false, epoch: 0 }), ev("claimed"), ev("claimed"), ev("reveal_open")])).toBe("Revealing");
    expect(derivedStatus([ev("created"), ev("reveal_open"), ev("claims_open", { deciding: true, epoch: 1 })])).toBe("Deciding");
    expect(derivedStatus([ev("created"), ev("reveal_open"), ev("claims_open", { deciding: false, epoch: 1 })])).toBe("Sealing");
  });
  const base = (o: Partial<CheckView>) => check({ privateDraw: true, slots: [], ...o });
  it("headlines: nobody picked, a panel, and what an appeal did to the answer", () => {
    expect(headline(base({}))).toContain("Nobody is picked yet");
    expect(headline(base({ appealOf: "cd".repeat(32), panel: 3 }))).toContain("appeal panel is open");
    const final = check({ status: "Final", answer: "no" });
    expect(headline(final)).toBe("The answer is no.");
    const appeal = (state: "Open" | "Upheld" | "Overturned" | "Unresolved") => ({ appealCheck: "cd".repeat(32), appellant: "GR", bond: 6n * ONE, state, originalAnswer: "yes" as const, openedAt: 0n });
    expect(headline(final, appeal("Open"))).toContain("requester appealed");
    expect(headline(final, appeal("Overturned"))).toBe("A panel overturned the first answer. The answer is now no.");
    expect(headline(final, appeal("Upheld"))).toContain("agreed");
    expect(headline(check({ status: "Sealing", appealOf: "cd".repeat(32), panel: 3, slots: [slot({}), slot({}), slot({})] }))).toContain("panel of three");
  });
});

describe("reading the chain when the network is unsteady", () => {
  const netFail = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } });
  const noWait = { sleep: async () => {} };

  it("readAgain tries a read once more when the network failed, and returns the second answer", async () => {
    let calls = 0;
    const waits: number[] = [];
    const v = await readAgain(
      async () => {
        calls += 1;
        if (calls === 1) throw netFail();
        return "rules";
      },
      { sleep: async (ms) => void waits.push(ms) },
    );
    expect(v).toBe("rules");
    expect(calls).toBe(2);
    expect(waits).toEqual([300]);
  });

  it("readAgain gives up after the second failure, with that failure", async () => {
    let calls = 0;
    await expect(
      readAgain(async () => {
        calls += 1;
        throw netFail();
      }, noWait),
    ).rejects.toThrow("fetch failed");
    expect(calls).toBe(2);
  });

  it("readAgain throws the contract's own 'no' at once, without a second try", async () => {
    let calls = 0;
    await expect(
      readAgain(async () => {
        calls += 1;
        throw new Error("HostError: Error(Contract, #5)");
      }, noWait),
    ).rejects.toThrow("Error(Contract, #5)");
    expect(calls).toBe(1);
  });

  it("readProfiles returns every profile when all reads work", async () => {
    const out = await readProfiles(["A", "B"], async (a) => ({ who: a }), new Map(), noWait);
    expect(out).toEqual([{ who: "A" }, { who: "B" }]);
  });

  it("readProfiles keeps a checker whose read the network failed twice, as it was last seen, instead of dropping it", async () => {
    const last = new Map([["B", { who: "B", seen: "before" }]]);
    const out = await readProfiles(
      ["A", "B", "C"],
      async (a) => {
        if (a === "A") return { who: "A", seen: "now" };
        throw netFail();
      },
      last,
      noWait,
    );
    expect(out).toEqual([{ who: "A", seen: "now" }, { who: "B", seen: "before" }, null]); // C was never seen: nothing to keep
  });

  it("readProfiles leaves out an address the contract says is no checker, even if it was seen before", async () => {
    const out = await readProfiles(["A"], async () => { throw new Error("HostError: Error(Contract, #3)"); }, new Map([["A", { who: "A" }]]), noWait);
    expect(out).toEqual([null]);
  });

  it("readProfiles reads all addresses at the same time, not one after another", async () => {
    let running = 0;
    let most = 0;
    await readProfiles(["A", "B", "C", "D"], async (a) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 10));
      running -= 1;
      return a;
    }, new Map(), noWait);
    expect(most).toBe(4);
  });
});
