import { Account, BASE_FEE, Contract, Keypair, Networks, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { HEADROOM, SubmitError, errorText, getAccountSteady, prepareWithHeadroom, submitAndConfirm } from "../src/submit.js";

const SUCCESS = { status: "SUCCESS", ledger: 7 };
const NOT_FOUND = { status: "NOT_FOUND" };

function fake(polls: unknown[], sends: { status: string }[] = []) {
  const calls = { send: 0, poll: 0 };
  const server = {
    sendTransaction: async () => ({ hash: "h", ...(sends[calls.send++] ?? { status: "PENDING" }) }),
    pollTransaction: async () => polls[Math.min(calls.poll++, polls.length - 1)],
  } as never;
  return { server, calls };
}
const tx = {} as never;
const quick = { sleep: async () => undefined };

describe("submitAndConfirm", () => {
  it("returns as soon as the transaction lands, with one send", async () => {
    const f = fake([SUCCESS]);
    const r = await submitAndConfirm(f.server, tx, "x", quick);
    expect(r).toMatchObject({ hash: "h", ledger: 7 });
    expect(f.calls.send).toBe(1);
  });

  it("re-sends the same transaction when the network dropped it, then succeeds", async () => {
    const f = fake([NOT_FOUND, NOT_FOUND, SUCCESS]);
    const r = await submitAndConfirm(f.server, tx, "x", quick);
    expect(r.ledger).toBe(7);
    expect(f.calls.send).toBe(3); // sent three times, same signed transaction
  });

  it("gives up after the configured rounds and says it was never included", async () => {
    const f = fake([NOT_FOUND]);
    const e = await submitAndConfirm(f.server, tx, "x", { ...quick, rounds: 3 }).catch((x) => x);
    expect(e).toBeInstanceOf(SubmitError);
    expect(e.message).toContain("never included");
    expect(f.calls.send).toBe(3);
  });

  it("does not re-send a transaction that FAILED on chain", async () => {
    const f = fake([{ status: "FAILED" }]);
    const e = await submitAndConfirm(f.server, tx, "x", quick).catch((x) => x);
    expect(e.status).toBe("FAILED");
    expect(f.calls.send).toBe(1);
  });

  it("fails fast when the first send is rejected outright", async () => {
    const f = fake([SUCCESS], [{ status: "ERROR" }]);
    const e = await submitAndConfirm(f.server, tx, "x", quick).catch((x) => x);
    expect(e).toBeInstanceOf(SubmitError);
    expect(f.calls.poll).toBe(0);
  });
});

describe("prepareWithHeadroom", () => {
  const source = new Account(Keypair.random().publicKey(), "7");
  const call = () =>
    new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
      .addOperation(new Contract("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM").call("set_available"))
      .setTimeout(30)
      .build();
  /** What the RPC answers for a call that used 1,000,000 instructions, wrote 440 bytes and needs 9,000 stroops. */
  const simulated = () => ({
    _parsed: true,
    id: "1",
    latestLedger: 10,
    events: [],
    minResourceFee: "9000",
    transactionData: new SorobanDataBuilder().setResources(1_000_000, 0, 440).setResourceFee(9000),
    result: { auth: [], retval: xdr.ScVal.scvVoid() },
  });

  it("declares more bytes, more work and a larger fee budget than the simulation used", async () => {
    const tx = await prepareWithHeadroom({ simulateTransaction: async () => simulated() } as never, call());
    const data = tx.toEnvelope().value.tx.ext.value as xdr.SorobanTransactionData;
    expect(data.resources.writeBytes).toBe(440 + HEADROOM.writeBytes);
    expect(data.resources.instructions).toBe(1_300_000 + HEADROOM.instructions);
    expect(data.resources.diskReadBytes).toBe(0);
    expect(BigInt(data.resourceFee)).toBe(18_000n + HEADROOM.feeStroops);
    // The fee the account authorises is the inclusion fee plus that budget.
    expect(BigInt(tx.fee)).toBe(BigInt(BASE_FEE) + 18_000n + HEADROOM.feeStroops);
  });

  it("never declares more work than the network allows in one transaction", async () => {
    const big = simulated();
    big.transactionData = new SorobanDataBuilder().setResources(90_000_000, 0, 440).setResourceFee(9000);
    const tx = await prepareWithHeadroom({ simulateTransaction: async () => big } as never, call());
    expect((tx.toEnvelope().value.tx.ext.value as xdr.SorobanTransactionData).resources.instructions).toBe(100_000_000);
  });

  it("passes a failed simulation on with the contract's error in the message", async () => {
    const failing = { simulateTransaction: async () => ({ _parsed: true, id: "1", latestLedger: 10, events: [], error: "HostError: Error(Contract, #25)" }) } as never;
    await expect(prepareWithHeadroom(failing, call())).rejects.toThrow(/Error\(Contract, #25\)/);
  });
});

describe("getAccountSteady", () => {
  const quick = { sleep: async () => undefined };
  // What the RPC client rejects with: a plain object, not an Error.
  const notFound = { code: 404, message: "Account not found: GABC" };

  it("asks again when the RPC says an account does not exist, and returns it once a node knows it", async () => {
    let calls = 0;
    const server = { getAccount: async () => (++calls < 3 ? Promise.reject(notFound) : ({ id: "GABC" } as never)) };
    expect(await getAccountSteady(server as never, "GABC", quick)).toEqual({ id: "GABC" });
    expect(calls).toBe(3);
  });

  it("gives up after three tries with an Error that carries the RPC's words", async () => {
    let calls = 0;
    const server = { getAccount: async () => (calls++, Promise.reject(notFound)) };
    await expect(getAccountSteady(server as never, "GABC", quick)).rejects.toThrow("Account not found: GABC");
    expect(calls).toBe(3);
  });
});

describe("errorText", () => {
  it("reads the message out of whatever was thrown", () => {
    expect(errorText(new Error("boom"))).toBe("boom");
    expect(errorText({ code: 404, message: "Account not found: GABC" })).toBe("Account not found: GABC");
    expect(errorText("plain")).toBe("plain");
    expect(errorText({ amount: 5n })).toBe('{"amount":"5"}');
  });
});
