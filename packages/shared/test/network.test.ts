import net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONNECT_ATTEMPT_MS, isNetworkError, networkCause, rateLimited, tuneNetwork } from "../src/network.js";
import { errorText } from "../src/submit.js";

const before = net.getDefaultAutoSelectFamilyAttemptTimeout();
afterEach(() => {
  net.setDefaultAutoSelectFamilyAttemptTimeout(before);
  vi.restoreAllMocks();
});

describe("tuneNetwork", () => {
  it("gives each address 4 seconds instead of Node's 250 ms", () => {
    expect(before).toBe(250); // if Node changes its own default, this note is out of date
    expect(CONNECT_ATTEMPT_MS).toBe(4000);
    expect(tuneNetwork({})).toBe(4000);
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(4000);
  });

  it("is made by node.ts when it loads, and every service and script loads node.ts through @landed/shared", async () => {
    net.setDefaultAutoSelectFamilyAttemptTimeout(250); // back to Node's own
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(250);
    const node = await import("../src/node.js"); // the first load in this file: its top-level call to tuneNetwork() runs now
    expect(node.STATE_DIR).toBeTruthy();
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(4000);
  });

  it("can be called again and again", () => {
    expect(tuneNetwork({})).toBe(4000);
    expect(tuneNetwork({})).toBe(4000);
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(4000);
  });

  it("takes LANDED_CONNECT_ATTEMPT_MS when it is a whole number from 10 to 60000", () => {
    expect(tuneNetwork({ LANDED_CONNECT_ATTEMPT_MS: "8000" })).toBe(8000);
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(8000);
    expect(tuneNetwork({ LANDED_CONNECT_ATTEMPT_MS: " 250 " })).toBe(250);
    expect(tuneNetwork({ LANDED_CONNECT_ATTEMPT_MS: "10" })).toBe(10);
    expect(tuneNetwork({ LANDED_CONNECT_ATTEMPT_MS: "60000" })).toBe(60000);
  });

  it.each(["abc", "0", "9", "60001", "-5", "1.5", "4s"])("says so and keeps 4000 when LANDED_CONNECT_ATTEMPT_MS is %j", (bad) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(tuneNetwork({ LANDED_CONNECT_ATTEMPT_MS: bad })).toBe(4000);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("LANDED_CONNECT_ATTEMPT_MS must be a whole number from 10 to 60000");
  });

  it("is quiet when the variable is unset or empty", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(tuneNetwork({ LANDED_CONNECT_ATTEMPT_MS: "" })).toBe(4000);
    expect(tuneNetwork({})).toBe(4000);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("networkCause", () => {
  const withCause = (message: string, cause: unknown) => Object.assign(new TypeError(message), { cause });

  it("finds the code under Node's fetch failed", () => {
    expect(networkCause(withCause("fetch failed", { code: "ECONNREFUSED" }))).toBe("ECONNREFUSED");
  });

  it("finds the codes in the list of errors Node collects when it tried several addresses", () => {
    const aggregate = Object.assign(new Error(""), { errors: [{ code: "ETIMEDOUT" }, { code: "ETIMEDOUT" }, { code: "ENETUNREACH" }] });
    expect(networkCause(withCause("fetch failed", aggregate))).toBe("ETIMEDOUT+ENETUNREACH");
  });

  it("looks through the Stellar SDK's wrapper (an Axios error around the fetch error)", () => {
    const inner = withCause("fetch failed", { code: "UND_ERR_CONNECT_TIMEOUT" });
    expect(networkCause(withCause("fetch failed", inner))).toBe("UND_ERR_CONNECT_TIMEOUT");
  });

  it("says nothing when there is no code, no cause, or no Error", () => {
    expect(networkCause(new Error("boom"))).toBeUndefined();
    expect(networkCause(withCause("fetch failed", { message: "no code" }))).toBeUndefined();
    expect(networkCause({ code: 404 })).toBeUndefined();
    expect(networkCause(undefined)).toBeUndefined();
    expect(networkCause("text")).toBeUndefined();
  });

  it("does not loop on a cause that points back at itself", () => {
    const a: Error & { cause?: unknown } = new Error("fetch failed");
    a.cause = { cause: a };
    expect(networkCause(a)).toBeUndefined();
  });
});

describe("isNetworkError", () => {
  it("is true for a fetch that failed, with or without its cause, and for the timeouts of the Stellar client", () => {
    expect(isNetworkError(Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } }))).toBe(true);
    expect(isNetworkError(new TypeError("fetch failed"))).toBe(true);
    expect(isNetworkError(new Error("The operation was aborted due to timeout"))).toBe(true);
    expect(isNetworkError(new Error("timeout of 5000ms exceeded"))).toBe(true);
    expect(isNetworkError(new Error("Connection timed out"))).toBe(true);
    expect(isNetworkError({ message: "fetch failed" })).toBe(true);
    expect(isNetworkError(Object.assign(new Error("anything"), { cause: { code: "ECONNREFUSED" } }))).toBe(true);
  });

  it("is false for an answer from the server or the contract, which would be the same again", () => {
    expect(isNetworkError(new Error("HostError: Error(Contract, #5)"))).toBe(false);
    expect(isNetworkError({ code: 404, message: "Account not found: GABC" })).toBe(false);
    expect(isNetworkError(new Error("Request failed (409)"))).toBe(false);
    expect(isNetworkError("plain")).toBe(false);
    expect(isNetworkError(undefined)).toBe(false);
  });
});

describe("errorText", () => {
  it("adds the network error under a bare 'fetch failed', so the log says why", () => {
    const e = Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } });
    expect(errorText(e)).toBe("fetch failed (ETIMEDOUT)");
    const axios = Object.assign(new Error("fetch failed"), { cause: e });
    expect(errorText(axios)).toBe("fetch failed (ETIMEDOUT)");
  });

  it("leaves every other message exactly as it was", () => {
    expect(errorText(new Error("boom"))).toBe("boom");
    expect(errorText(Object.assign(new Error("Account not found"), { cause: { code: "ETIMEDOUT" } }))).toBe("Account not found");
    expect(errorText(new TypeError("fetch failed"))).toBe("fetch failed");
  });
});

describe("rateLimited", () => {
  it("says the first failure at once, then at most once per period, counting what it skipped", () => {
    let now = 1_000_000;
    const said: string[] = [];
    const log = rateLimited((l) => said.push(l), 60_000, () => now);
    log("indexer: fetch failed");
    now += 2000;
    log("indexer: fetch failed");
    now += 2000;
    log("indexer: fetch failed");
    expect(said).toEqual(["indexer: fetch failed"]);
    now += 60_000;
    log("indexer: fetch failed (ETIMEDOUT)");
    expect(said).toEqual(["indexer: fetch failed", "indexer: fetch failed (ETIMEDOUT) (2 more since the last line)"]);
    now += 61_000;
    log("again");
    expect(said[2]).toBe("again");
  });
});
