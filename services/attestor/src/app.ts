// The attestor never trusts a provider's word. It fetches the transfer from the
// bank by reference, then matches status, amount, currency, destination,
// provider and time against the on-chain payout before signing anything.
// It signs only a final success or a confirmed invalid destination, and
// refuses while the bank says pending. The signing key lives in this process.
//
// TRUSTED IN v1: a stolen attestor key could approve a false delivery.
// See docs/TRUST.md.

import { createHash } from "node:crypto";
import { Hono } from "hono";
import {
  attestationToJson,
  fundingToJson,
  strayToJson,
  canonicalJson,
  signAttestation,
  termsHash,
  transferReference,
  unhex,
  type Attestation,
  type BankTransfer,
  type PayoutView,
  type TermsDetails,
} from "@fallbackpay/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { createDepositAttestor, type DepositDeps } from "./deposits.js";

export interface AttestorDeps {
  secret: string;
  networkId: Buffer;
  contractId: string;
  getPayout: (idHex: string) => Promise<PayoutView | null>;
  getTransfer: (reference: string) => Promise<BankTransfer | null>;
  getTerms: (idHex: string) => Promise<{ salt: string; details: TermsDetails } | null>;
  now?: () => number;
  validitySeconds?: number;
  /** Enables /attest/funding and /attest/strays (deposit-address payouts). */
  deposits?: Omit<DepositDeps, "secret" | "networkId" | "contractId" | "getPayout">;
}

export class Refusal extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

export function createAttestor(deps: AttestorDeps) {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const validity = deps.validitySeconds ?? 3600;

  async function evaluate(idHex: string, attempt: number): Promise<{ attestation: Attestation; signature: Buffer }> {
    if (!/^[0-9a-f]{64}$/.test(idHex)) throw new Refusal("bad_request", "payout_id must be 32-byte hex", 400);
    if (attempt !== 0 && attempt !== 1) throw new Refusal("bad_request", "attempt must be 0 or 1", 400);

    const payout = await deps.getPayout(idHex);
    if (!payout) throw new Refusal("unknown_payout", "no such payout on chain", 404);
    if (payout.status !== "ActivePrimary" && payout.status !== "ActiveBackup") {
      throw new Refusal("not_active", `payout is ${payout.status}; only an active attempt can be attested`);
    }
    // A late transfer from a provider that has already been failed over is
    // that provider's loss: only the current attempt is ever attested.
    if (payout.attempt !== attempt) throw new Refusal("stale_attempt", `chain is on attempt ${payout.attempt}, not ${attempt}`);
    const provider = attempt === 0 ? payout.primary : payout.backup;

    const terms = await deps.getTerms(idHex);
    if (!terms) throw new Refusal("no_terms", "no off-chain terms stored for this payout", 404);
    const recomputed = termsHash(unhex(terms.salt), terms.details).toString("hex");
    if (recomputed !== payout.termsHash) throw new Refusal("terms_mismatch", "stored terms do not hash to the on-chain terms_hash");
    if (BigInt(terms.details.fiat_minor) !== payout.fiatMinor || terms.details.currency !== payout.currency) {
      throw new Refusal("terms_mismatch", "stored fiat amount or currency differs from chain");
    }

    const t = await deps.getTransfer(transferReference(idHex, attempt));
    if (!t) throw new Refusal("no_transfer", "the bank has no transfer with this reference");
    if (t.provider !== provider) throw new Refusal("wrong_provider", "transfer was not sent by the active provider");
    if (t.currency !== payout.currency) throw new Refusal("wrong_currency", "transfer currency differs");
    if (BigInt(t.amountMinor) !== payout.fiatMinor) throw new Refusal("wrong_amount", "transfer amount differs from the payout");
    const r = terms.details.recipient;
    if (t.destination.bank_code !== r.bank_code || t.destination.account_number !== r.account_number) {
      throw new Refusal("wrong_destination", "transfer destination differs from the payout recipient");
    }

    let kind: Attestation["kind"];
    if (t.status === "success") kind = "paid_v1";
    else if (t.status === "invalid_account") kind = "bad_dest_v1";
    else if (t.status === "pending") throw new Refusal("pending", "the bank says this transfer is still pending");
    else throw new Refusal("failed", "the bank says this transfer failed");

    if (t.finalAt === null) throw new Refusal("pending", "no final time recorded yet");
    const paidAt = BigInt(t.finalAt);
    if (paidAt < payout.attemptStartedAt) throw new Refusal("too_early", "transfer completed before this attempt began");
    if (paidAt > payout.currentDeadline) throw new Refusal("too_late", "transfer completed after the attempt deadline");

    const receipt = createHash("sha256").update(canonicalJson(t)).digest();
    const attestation: Attestation = {
      kind,
      networkId: deps.networkId,
      contract: deps.contractId,
      payoutId: unhex(idHex),
      provider,
      attempt,
      fiatMinor: payout.fiatMinor,
      currency: "NGN",
      termsHash: unhex(payout.termsHash),
      receiptHash: receipt,
      paidAt,
      // Deterministic, so every attestor signs byte-identical content: the quorum needs that.
      expiresAt: paidAt + BigInt(validity),
    };
    return { attestation, signature: signAttestation(deps.secret, attestation) };
  }

  const signerHex = Buffer.from(Keypair.fromSecret(deps.secret).rawPublicKey()).toString("hex");
  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, publicKey: Keypair.fromSecret(deps.secret).publicKey(), signer: signerHex }));
  app.post("/attest", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { payout_id?: string; attempt?: number } | null;
    if (!b || typeof b.payout_id !== "string" || typeof b.attempt !== "number") return c.json({ error: "bad_request" }, 400);
    try {
      const { attestation, signature } = await evaluate(b.payout_id, b.attempt);
      return c.json({ attestation: attestationToJson(attestation), signature: signature.toString("hex"), signer: signerHex });
    } catch (e) {
      if (e instanceof Refusal) return c.json({ refused: e.code, message: e.message }, e.status as 400 | 404 | 409);
      return c.json({ error: "internal", message: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  if (deps.deposits) {
    const dep = createDepositAttestor({ ...deps.deposits, secret: deps.secret, networkId: deps.networkId, contractId: deps.contractId, getPayout: deps.getPayout, now });
    app.post("/attest/funding", async (c) => {
      const b = (await c.req.json().catch(() => null)) as { payout_id?: string } | null;
      if (!b || typeof b.payout_id !== "string") return c.json({ error: "bad_request" }, 400);
      try {
        const { funding, signature } = await dep.evaluateFunding(b.payout_id);
        return c.json({ funding: fundingToJson(funding), signature: signature.toString("hex"), signer: signerHex });
      } catch (e) {
        if (e instanceof Refusal) return c.json({ refused: e.code, message: e.message }, e.status as 400 | 404 | 409);
        return c.json({ error: "internal", message: e instanceof Error ? e.message : String(e) }, 500);
      }
    });
    app.post("/attest/strays", async (c) => {
      try {
        const list = await dep.evaluateStrays();
        return c.json({ signer: signerHex, strays: list.map((x) => ({ stray: strayToJson(x.stray), signature: x.signature.toString("hex") })) });
      } catch (e) {
        return c.json({ error: "internal", message: e instanceof Error ? e.message : String(e) }, 500);
      }
    });
    return { app, evaluate, ...dep };
  }

  return { app, evaluate };
}
