import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { attestationToJson, transferReference, type BankTransfer, type PayoutView } from "@fallbackpay/shared";
import { createProvider, type ProviderDeps } from "../src/agent.js";
import { createBank } from "../../mock-bank/src/app.js";
import { createAttestor } from "../../attestor/src/app.js";
import { ID, PROVIDER_A, PROVIDER_B, SENDER, payout, terms } from "../../../packages/shared/test/fixtures.js";

const attestorSecret = Keypair.random().secret();
const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 5));
const quoteSecret = Keypair.random().secret();

function world(over: { payout?: Partial<PayoutView>; account?: string } = {}) {
  let clock = 1_000;
  const bank = createBank({ now: () => clock });
  let current = payout(over.payout);
  const submitted: string[] = [];
  const reported: string[] = [];
  const t = over.account ? { ...terms, details: { ...terms.details, recipient: { ...terms.details.recipient, account_number: over.account } } } : terms;
  // For the invalid-account case the terms (and their hash) must agree.
  const hashOk = !over.account;
  void hashOk;

  const att = createAttestor({
    secret: attestorSecret,
    networkId: Buffer.alloc(32, 9),
    contractId: CONTRACT,
    getPayout: async () => current,
    getTransfer: async (ref) => {
      const r = await bank.app.request(`/transfers/${ref}`);
      return r.ok ? (((await r.json()) as any).transfer as BankTransfer) : null;
    },
    getTerms: async () => t,
    now: () => clock,
  });

  const dir = mkdtempSync(join(tmpdir(), "landed-prov-"));
  const dbPath = join(dir, "a.sqlite");
  const mk = (id: "A" | "B" = "A", extra: Partial<ProviderDeps> = {}) =>
    createProvider({
      id,
      name: `Provider ${id}`,
      address: id === "A" ? PROVIDER_A : PROVIDER_B,
      quoteSecret,
      rateKoboPerUsdc: 160_000n,
      minFeeBps: 50,
      networkId: Buffer.alloc(32, 9),
      contractId: CONTRACT,
      dbPath,
      getPayout: async () => current,
      listActive: async () => [ID],
      getTerms: async () => t,
      sendTransfer: async (x) => (((await (await bank.app.request("/transfers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(x) })).json()) as any).transfer as BankTransfer),
      getTransfer: async (ref) => {
        const r = await bank.app.request(`/transfers/${ref}`);
        return r.ok ? (((await r.json()) as any).transfer as BankTransfer) : null;
      },
      requestAttestation: async (pid, attempt) => {
        try {
          const { attestation, signature } = await att.evaluate(pid, attempt);
          return { attestation: attestationToJson(attestation), signatures: [signature.toString("hex")] };
        } catch (e: any) {
          return { refused: e.code, message: e.message };
        }
      },
      submitProof: async (pid) => (submitted.push(pid), { hash: "h1" }),
      reportBad: async (pid) => (reported.push(pid), { hash: "h2" }),
      now: () => clock,
      log: () => undefined,
      ...extra,
    });
  const sends = async () => ((await (await bank.app.request("/audit/sends")).json()) as any).sends as { reference: string; n: number }[];
  return { mk, bank, sends, submitted, reported, advance: (s: number) => (clock += s), set: (p: Partial<PayoutView>) => (current = payout({ ...over.payout, ...p })) };
}

describe("provider agent", () => {
  it("restarting after sending never creates a second transfer or a second proof", async () => {
    const w = world();
    expect(await w.mk().handle(ID)).toBe("waiting for bank");
    // crash and restart: a brand new agent on the same database
    expect(await w.mk().handle(ID)).toBe("waiting for bank");
    w.advance(5);
    expect(await w.mk().handle(ID)).toBe("proved");
    expect(await w.mk().handle(ID)).toBe("proved");
    expect(await w.sends()).toEqual([{ reference: transferReference(ID, 0), n: 1 }]);
    expect(w.submitted).toHaveLength(1);
  });

  it("a crash between writing the intent and calling the bank re-sends with the same key", async () => {
    const w = world();
    const a = w.mk();
    a.db.prepare("INSERT INTO sends (reference, payout_id, attempt, state, created_at) VALUES (?, ?, 0, 'sending', 1000)").run(transferReference(ID, 0), ID);
    await w.mk().handle(ID);
    expect(await w.sends()).toEqual([{ reference: transferReference(ID, 0), n: 1 }]);
  });

  it("takes its configured preparation time before sending, so an outage can happen first", async () => {
    const w = world();
    const a = w.mk("A", { sendDelaySeconds: 10 });
    expect(await a.handle(ID)).toBe("preparing the transfer");
    w.advance(9);
    expect(await a.handle(ID)).toBe("preparing the transfer");
    expect(await w.sends()).toEqual([]);
    a.setKilled(true); // the outage happens during preparation: nothing is ever sent
    w.advance(5);
    expect(await a.handle(ID)).toBe("killed");
    expect(await w.sends()).toEqual([]);
    a.setKilled(false);
    expect(await a.handle(ID)).toBe("waiting for bank"); // revived: now it sends
  });

  it("does not send when less than 15 seconds remain", async () => {
    const w = world();
    w.advance(40); // deadline is 1045, now 1040
    expect(await w.mk().handle(ID)).toBe("too little time left");
    expect(await w.sends()).toEqual([]);
  });

  it("does not send when it is not the active provider", async () => {
    const w = world({ payout: { attempt: 1, status: "ActiveBackup", attemptStartedAt: 1_000n, currentDeadline: 1_060n } });
    expect(await w.mk("A").handle(ID)).toBe("not the active provider");
    expect(await w.sends()).toEqual([]);
    expect(await w.mk("B").handle(ID)).toBe("waiting for bank"); // B is active
  });

  it("does not send after the payout has left the active states", async () => {
    const w = world({ payout: { status: "ProofSubmitted" } });
    expect((await w.mk().handle(ID)).startsWith("not active")).toBe(true);
    expect(await w.sends()).toEqual([]);
  });

  it("refuses to send to details that do not match the on-chain terms_hash", async () => {
    const w = world();
    const a = w.mk("A", { getTerms: async () => ({ ...terms, details: { ...terms.details, recipient: { ...terms.details.recipient, account_number: "0000000002" } } }) });
    expect(await a.handle(ID)).toBe("terms mismatch");
    expect(await w.sends()).toEqual([]);
  });

  it("a killed provider does nothing", async () => {
    const w = world();
    const a = w.mk();
    a.setKilled(true);
    expect(await a.handle(ID)).toBe("killed");
    expect((await a.app.request("/offer", { method: "POST", body: JSON.stringify({ amount: "1000000000" }) })).status).toBe(503);
    expect((await a.app.request("/quote", { method: "POST", body: "{}" })).status).toBe(503);
    expect(await w.sends()).toEqual([]);
    // and the kill survives a restart until revived
    expect(w.mk().isKilled()).toBe(true);
  });

  it("does not submit proof when the bank failed the transfer", async () => {
    const w = world();
    const a = w.mk();
    await a.handle(ID);
    // make the bank fail this transfer
    w.bank.db.prepare("UPDATE transfers SET final_status = 'failed'").run();
    w.advance(5);
    expect(await a.handle(ID)).toBe("bank failed");
    expect(w.submitted).toHaveLength(0);
  });

  it("only signs quotes it can honour", () => {
    const w = world();
    const a = w.mk();
    const ok = { payout_id: ID, attempt: 0, sender: SENDER, amount: "1000000000", fee: "10000000", fiat_minor: "15900000", currency: "NGN", terms_hash: "11".repeat(32) };
    expect(a.signQuoteFor(ok).signature).toHaveLength(128);
    expect(() => a.signQuoteFor({ ...ok, fiat_minor: "16000001" })).toThrow(/rate/); // more naira than its rate delivers
    expect(() => a.signQuoteFor({ ...ok, fee: "1" })).toThrow(/fee/);
    expect(() => a.signQuoteFor({ ...ok, currency: "KES" })).toThrow();
    expect(() => a.signQuoteFor({ ...ok, attempt: 2 })).toThrow();
  });
});
