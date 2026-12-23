import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { attestationHash, rawPublicKey, termsHash, verifyDigest, transferReference, type BankTransfer, type PayoutView } from "@fallbackpay/shared";
import { createAttestor, Refusal } from "../src/app.js";
import { ID, PROVIDER_A, PROVIDER_B, details, payout, salt, terms } from "../../../packages/shared/test/fixtures.js";

const secret = Keypair.random().secret();
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 5));
const NET = Buffer.alloc(32, 9);

function transfer(over: Partial<BankTransfer> = {}): BankTransfer {
  return {
    reference: transferReference(ID, 0),
    provider: PROVIDER_A,
    amountMinor: "15900000",
    currency: "NGN",
    destination: { bank_code: "000", account_number: "0000000001" },
    status: "success",
    createdAt: 1_005,
    finalAt: 1_010,
    ...over,
  };
}

function attestor(p: Partial<PayoutView> | null, t: BankTransfer | null, termsOverride: typeof terms | null = terms) {
  return createAttestor({
    secret,
    networkId: NET,
    contractId: CONTRACT,
    getPayout: async () => (p === null ? null : payout(p)),
    getTransfer: async () => t,
    getTerms: async () => termsOverride,
    now: () => 1_020,
  });
}

const refusal = async (a: ReturnType<typeof attestor>, attempt = 0) => {
  const e = await a.evaluate(ID, attempt).then(() => null, (x) => x);
  expect(e).toBeInstanceOf(Refusal);
  return (e as Refusal).code;
};

describe("attestor", () => {
  it("signs a final success that matches the payout, and the contract's key can verify it", async () => {
    const { attestation, signature } = await attestor({}, transfer()).evaluate(ID, 0);
    expect(attestation.kind).toBe("paid_v1");
    expect(attestation.paidAt).toBe(1_010n);
    expect(attestation.provider).toBe(PROVIDER_A);
    expect(verifyDigest(rawPublicKey(secret), attestationHash(attestation), signature)).toBe(true);
  });

  it("signs bad_dest_v1 only for a confirmed invalid account", async () => {
    const { attestation } = await attestor({}, transfer({ status: "invalid_account" })).evaluate(ID, 0);
    expect(attestation.kind).toBe("bad_dest_v1");
  });

  it("refuses to sign while the bank says pending", async () => {
    expect(await refusal(attestor({}, transfer({ status: "pending", finalAt: null })))).toBe("pending");
  });

  it("refuses a failed transfer and a missing one", async () => {
    expect(await refusal(attestor({}, transfer({ status: "failed" })))).toBe("failed");
    expect(await refusal(attestor({}, null))).toBe("no_transfer");
  });

  it("refuses a wrong amount, currency, destination or provider", async () => {
    expect(await refusal(attestor({}, transfer({ amountMinor: "15899999" })))).toBe("wrong_amount");
    expect(await refusal(attestor({}, transfer({ destination: { bank_code: "000", account_number: "0000000002" } })))).toBe("wrong_destination");
    expect(await refusal(attestor({}, transfer({ destination: { bank_code: "999", account_number: "0000000001" } })))).toBe("wrong_destination");
    expect(await refusal(attestor({}, transfer({ provider: PROVIDER_B })))).toBe("wrong_provider");
  });

  it("refuses a transfer that finished outside this attempt's window", async () => {
    expect(await refusal(attestor({}, transfer({ finalAt: 1_046 })))).toBe("too_late");
    expect(await refusal(attestor({}, transfer({ finalAt: 999 })))).toBe("too_early");
  });

  it("only attests the current attempt: a failed-over provider's late transfer is its own loss", async () => {
    const a = attestor({ attempt: 1, status: "ActiveBackup", attemptStartedAt: 1_100n, currentDeadline: 1_160n }, transfer());
    expect(await refusal(a, 0)).toBe("stale_attempt");
  });

  it("refuses payouts that are not active, or do not exist", async () => {
    expect(await refusal(attestor({ status: "Settled" }, transfer()))).toBe("not_active");
    expect(await refusal(attestor(null, transfer()))).toBe("unknown_payout");
  });

  it("refuses if the stored terms do not hash to the on-chain terms_hash", async () => {
    const forged = { salt: terms.salt, details: { ...details, recipient: { ...details.recipient, account_number: "0000000002" } } };
    expect(await refusal(attestor({}, transfer({ destination: { bank_code: "000", account_number: "0000000002" } }), forged))).toBe("terms_mismatch");
    expect(termsHash(salt, details).toString("hex")).toBe(payout().termsHash);
  });

  it("validates its input over HTTP", async () => {
    const a = attestor({}, transfer({ status: "pending", finalAt: null }));
    const bad = await a.app.request("/attest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ payout_id: "zz", attempt: 0 }) });
    expect(bad.status).toBe(400);
    const pending = await a.app.request("/attest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ payout_id: ID, attempt: 0 }) });
    expect(pending.status).toBe(409);
    expect(((await pending.json()) as any).refused).toBe("pending");
  });
});
