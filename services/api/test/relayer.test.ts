import { describe, expect, it } from "vitest";
import { RelayerError, channelsRelayer, parseProxyResponse, proxyRelayer, relayerFromEnv } from "../src/relayer.js";

describe("relayer proxy", () => {
  it("posts func and auth and returns the hash", async () => {
    let seen: any;
    const r = proxyRelayer("https://proxy.test/", async (url, init) => {
      seen = { url, body: JSON.parse(init.body), method: init.method };
      return { ok: true, status: 200, json: async () => ({ success: true, data: { transactionId: "t1", hash: "abc123", status: "confirmed" } }) };
    });
    expect(await r.send("FUNC", ["A1", "A2"])).toEqual({ hash: "abc123", status: "confirmed" });
    expect(seen).toEqual({ url: "https://proxy.test/", method: "POST", body: { func: "FUNC", auth: ["A1", "A2"] } });
  });

  it("turns refusals and transport failures into RelayerError with a code", async () => {
    const refused = proxyRelayer("u", async () => ({ ok: false, status: 400, json: async () => ({ success: false, error: "SIMULATION_FAILED", message: "bad call", errorCode: "SIMULATION_FAILED" }) }));
    await expect(refused.send("f", [])).rejects.toMatchObject({ message: "bad call", code: "SIMULATION_FAILED" });
    const down = proxyRelayer("u", async () => { throw new Error("socket hang up"); });
    await expect(down.send("f", [])).rejects.toMatchObject({ message: "socket hang up", code: "TRANSPORT" });
  });

  it("treats a 200 without success:true or a hash as failure", () => {
    expect(() => parseProxyResponse(true, 200, { success: false })).toThrow(RelayerError);
    expect(() => parseProxyResponse(true, 200, { success: true, data: {} })).toThrow(RelayerError);
    expect(() => parseProxyResponse(false, 502, null)).toThrow(/502/);
  });
});

describe("channels relayer", () => {
  it("passes func and auth to submitSorobanTransaction and keeps the error code", async () => {
    const ok = channelsRelayer({ submitSorobanTransaction: async (q) => ({ hash: `h-${q.auth.length}`, status: "confirmed" }) });
    expect(await ok.send("F", ["a"])).toEqual({ hash: "h-1", status: "confirmed" });
    const bad = channelsRelayer({ submitSorobanTransaction: async () => { throw Object.assign(new Error("fee limit"), { errorDetails: { code: "FEE_LIMIT_EXCEEDED" } }); } });
    await expect(bad.send("F", [])).rejects.toMatchObject({ message: "fee limit", code: "FEE_LIMIT_EXCEEDED" });
  });
});

describe("relayerFromEnv", () => {
  it("picks nothing, the proxy, or Channels from the environment", async () => {
    expect(await relayerFromEnv({})).toBeNull();
    expect((await relayerFromEnv({ RELAYER_URL: "https://p.test" }))!.name).toBe("proxy");
    expect((await relayerFromEnv({ CHANNELS_API_KEY: "k", RELAYER_URL: "https://p.test" }))!.name).toBe("channels");
  });
});
