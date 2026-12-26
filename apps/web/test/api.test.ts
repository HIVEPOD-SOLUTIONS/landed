import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure, api, retryPolicy } from "../src/api";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const original = [...retryPolicy.delaysMs];

beforeEach(() => {
  retryPolicy.delaysMs = [0, 0]; // no waiting in a test
});
afterEach(() => {
  retryPolicy.delaysMs = [...original];
  vi.unstubAllGlobals();
});

/** fetch answers with these, in order, and the last one forever. An Error is thrown, as a browser does when the server is down. */
function answers(...list: (Response | Error)[]) {
  let i = 0;
  const fn = vi.fn(async () => {
    const a = list[Math.min(i++, list.length - 1)]!;
    if (a instanceof Error) throw a;
    return a.clone();
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("the API client's reads", () => {
  it("has the default delays 0.4 s and 1.2 s", () => {
    expect(original).toEqual([400, 1200]);
  });

  it("tries a GET again when the API answers 5xx for a moment, and returns the answer", async () => {
    const fetchFn = answers(json(500, { error: "chain_error", message: "call: fetch failed" }), json(200, { network: "testnet" }));
    await expect(api.info()).resolves.toEqual({ network: "testnet" });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("tries a GET again when the API cannot be reached (it is restarting)", async () => {
    const fetchFn = answers(new TypeError("Failed to fetch"), new TypeError("Failed to fetch"), json(200, { network: "testnet" }));
    await expect(api.info()).resolves.toEqual({ network: "testnet" });
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("gives up after three tries, with the API's own message", async () => {
    const fetchFn = answers(json(503, { error: "unavailable", message: "Could not read the gateway's balance." }));
    const e = await api.info().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiFailure);
    expect((e as ApiFailure).status).toBe(503);
    expect((e as ApiFailure).message).toBe("Could not read the gateway's balance.");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("says the API is not reachable when every try throws", async () => {
    const fetchFn = answers(new TypeError("Failed to fetch"));
    const e = (await api.info().catch((x: unknown) => x)) as ApiFailure;
    expect(e.status).toBe(0);
    expect(e.message).toBe("The Landed API is not reachable right now.");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it.each([400, 404, 409, 429])("does not repeat a GET that was refused with %i: asking again would not help", async (status) => {
    const fetchFn = answers(json(status, { error: "no", message: "No." }));
    await expect(api.info()).rejects.toMatchObject({ status });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("waits the policy's delays between tries", async () => {
    retryPolicy.delaysMs = [40, 40];
    answers(new TypeError("down"), new TypeError("down"), json(200, {}));
    const t = Date.now();
    await api.info();
    expect(Date.now() - t).toBeGreaterThanOrEqual(70);
  });
});

describe("the API client's writes", () => {
  it("never repeats a POST, on a 5xx or when the API cannot be reached: it may already have reached the chain", async () => {
    const five = answers(json(500, { error: "chain_error", message: "x" }), json(200, {}));
    await expect(api.submit("AAAA")).rejects.toMatchObject({ status: 500 });
    expect(five).toHaveBeenCalledTimes(1);

    const down = answers(new TypeError("Failed to fetch"), json(200, {}));
    await expect(api.reset()).rejects.toMatchObject({ status: 0 });
    expect(down).toHaveBeenCalledTimes(1);
  });
});
