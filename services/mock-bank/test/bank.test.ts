import { describe, expect, it } from "vitest";
import { createBank } from "../src/app.js";

function bank() {
  let t = 1_000;
  const b = createBank({ now: () => t });
  return {
    ...b,
    advance: (s: number) => (t += s),
    send: (reference: string, account = "0000000001") =>
      b.app.request("/transfers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference, provider: "GPROV", amount_minor: "15900000", currency: "NGN", destination: { bank_code: "000", account_number: account } }),
      }),
    get: async (reference: string) => ((await (await b.app.request(`/transfers/${reference}`)).json()) as any).transfer,
    audit: async () => ((await (await b.app.request("/audit/sends")).json()) as any).sends as { reference: string; n: number }[],
  };
}

describe("simulated bank", () => {
  it("is pending first, then succeeds", async () => {
    const b = bank();
    await b.send("r1");
    expect((await b.get("r1")).status).toBe("pending");
    b.advance(5);
    const t = await b.get("r1");
    expect(t.status).toBe("success");
    expect(t.finalAt).not.toBeNull();
  });

  it("never moves money twice for the same reference", async () => {
    const b = bank();
    const first = (await (await b.send("r1")).json()) as any;
    const again = (await (await b.send("r1")).json()) as any;
    expect(first.duplicate).toBe(false);
    expect(again.duplicate).toBe(true);
    expect(await b.audit()).toEqual([{ reference: "r1", n: 1 }]);
  });

  it("rejects an invalid account, fails some, and can stay pending", async () => {
    const b = bank();
    await b.send("bad", "0000000000");
    await b.send("fail", "0000000008");
    await b.send("stuck", "0000000009");
    b.advance(10);
    expect((await b.get("bad")).status).toBe("invalid_account");
    expect((await b.get("fail")).status).toBe("failed");
    expect((await b.get("stuck")).status).toBe("pending");
    b.advance(700);
    expect((await b.get("stuck")).status).toBe("success");
  });

  it("validates input and 404s unknown references", async () => {
    const b = bank();
    const res = await b.app.request("/transfers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reference: "x" }) });
    expect(res.status).toBe(400);
    expect((await b.app.request("/transfers/nope")).status).toBe(404);
  });
});
