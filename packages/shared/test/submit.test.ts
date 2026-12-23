import { describe, expect, it } from "vitest";
import { SubmitError, submitAndConfirm } from "../src/submit.js";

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
