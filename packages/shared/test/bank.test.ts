import { describe, expect, it } from "vitest";
import { bankDriverFromEnv, paystackDriver, paystackReference, paystackStatus } from "../src/bank.js";

const PROVIDER = "GB6MLMDF6AO33Z4VFRHAJJDCWKHMKAYWYXYGGXWFG2LB6U3MGU757HOE";
const REF = `${"ab".repeat(32)}:0`;

/** A fake of the parts of the Paystack API the driver uses, with the documented shapes. */
function fakePaystack(opts: { recipientHttp?: number; transferStatus?: string } = {}) {
  const calls: { method: string; path: string; body: any; auth: string }[] = [];
  const transfers = new Map<string, any>();
  const fetchImpl = async (url: string, init: any = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? "GET", path, body, auth: init.headers?.authorization });
    const reply = (http: number, json: unknown) => ({ ok: http < 400, status: http, json: async () => json });
    if (path === "/transferrecipient") {
      if ((opts.recipientHttp ?? 201) >= 400) return reply(opts.recipientHttp!, { status: false, message: "Could not resolve account name" });
      return reply(201, { status: true, data: { recipient_code: "RCP_test123", details: { account_number: body.account_number, bank_code: body.bank_code } } });
    }
    if (path === "/transfer") {
      if (transfers.has(body.reference)) return reply(400, { status: false, message: "Duplicate transfer reference" });
      const t = { reference: body.reference, amount: body.amount, status: opts.transferStatus ?? "success", reason: body.reason, createdAt: "2026-12-23T10:00:00.000Z", transferred_at: "2026-12-23T10:00:05.000Z", recipient: { details: { account_number: "0000000001", bank_code: "057" } } };
      transfers.set(body.reference, t);
      return reply(200, { status: true, data: t });
    }
    const m = /^\/transfer\/verify\/(.+)$/.exec(path);
    if (m) {
      const t = transfers.get(decodeURIComponent(m[1]!));
      return t ? reply(200, { status: true, data: t }) : reply(404, { status: false, message: "Transfer not found" });
    }
    return reply(404, { status: false, message: "no route" });
  };
  return { fetchImpl, calls, transfers };
}

const send = { reference: REF, provider: PROVIDER, amount_minor: "160000", currency: "NGN" as const, destination: { bank_code: "057", account_number: "0000000001", name: "Ada Test" } };

describe("paystack driver", () => {
  it("refuses any key that is not a test key", () => {
    for (const k of ["sk_live_abc123", "pk_test_abc", "", "sk_test_"]) expect(() => paystackDriver({ secretKey: k })).toThrow(/TEST secret key/);
  });

  it("makes a recipient, sends the exact kobo with a valid reference, and reads it back with the provider", async () => {
    const f = fakePaystack();
    const d = paystackDriver({ secretKey: "sk_test_abc123", fetchImpl: f.fetchImpl as any });
    const t = await d.sendTransfer(send);
    expect(t).toMatchObject({ reference: REF, provider: PROVIDER, amountMinor: "160000", currency: "NGN", status: "success", destination: { bank_code: "057", account_number: "0000000001" } });
    const post = f.calls.find((c) => c.path === "/transfer")!;
    expect(post.body.amount).toBe(160000);
    expect(post.body.reference).toBe(paystackReference(REF));
    expect(post.body.reference).toMatch(/^[a-z0-9_-]{16,80}$/);
    expect(post.auth).toBe("Bearer sk_test_abc123");
    // the attestor's view: the same transfer by reference, with the sender recovered from `reason`
    const seen = await d.getTransfer(REF);
    expect(seen).toMatchObject({ provider: PROVIDER, amountMinor: "160000", status: "success" });
    expect(seen!.finalAt).not.toBeNull();
  });

  it("is idempotent: sending the same reference twice makes one transfer", async () => {
    const f = fakePaystack();
    const d = paystackDriver({ secretKey: "sk_test_abc123", fetchImpl: f.fetchImpl as any });
    await d.sendTransfer(send);
    await d.sendTransfer(send);
    expect(f.calls.filter((c) => c.path === "/transfer").length).toBe(1);
  });

  it("reports pending (including OTP) as pending, with no final time", async () => {
    const d = paystackDriver({ secretKey: "sk_test_abc123", fetchImpl: fakePaystack({ transferStatus: "otp" }).fetchImpl as any });
    const t = await d.sendTransfer(send);
    expect(t.status).toBe("pending");
    expect(t.finalAt).toBeNull();
  });

  it("maps an account Paystack cannot resolve to invalid_account, and a missing transfer to null", async () => {
    const d = paystackDriver({ secretKey: "sk_test_abc123", fetchImpl: fakePaystack({ recipientHttp: 422 }).fetchImpl as any });
    expect((await d.sendTransfer(send)).status).toBe("invalid_account");
    expect(await d.getTransfer("nobody:0")).toBeNull();
  });

  it("does not let a transfer claim a provider it was not sent by", async () => {
    const f = fakePaystack();
    const d = paystackDriver({ secretKey: "sk_test_abc123", fetchImpl: f.fetchImpl as any });
    await d.sendTransfer(send);
    f.transfers.get(paystackReference(REF)).reason = "some other note";
    expect((await d.getTransfer(REF))!.provider).toBe("unknown");
  });

  it("folds statuses and references as documented", () => {
    expect(["success", "failed", "reversed", "pending", "otp", "processing"].map(paystackStatus)).toEqual(["success", "failed", "failed", "pending", "pending", "pending"]);
    expect(paystackReference("A:1")).toMatch(/^[a-z0-9_-]{16}$/);
    expect(paystackReference(`${"A".repeat(100)}:0`).length).toBe(80);
  });
});

describe("bankDriverFromEnv", () => {
  it("defaults to the mock bank and needs a key for paystack", () => {
    expect(bankDriverFromEnv({}, "http://127.0.0.1:4001").name).toBe("mock");
    expect(() => bankDriverFromEnv({ LANDED_BANK: "paystack" }, "x")).toThrow(/PAYSTACK_SECRET_KEY/);
    expect(bankDriverFromEnv({ LANDED_BANK: "paystack", PAYSTACK_SECRET_KEY: "sk_test_abc123" }, "x").name).toBe("paystack");
    expect(() => bankDriverFromEnv({ LANDED_BANK: "nope" }, "x")).toThrow(/unknown LANDED_BANK/);
  });
});
