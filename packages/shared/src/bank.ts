// Bank drivers: how a provider sends naira and how an attestor checks it was sent.
//
//  - mock     the in-process simulated bank (default; no real money, no account needed)
//  - paystack Paystack's TEST mode transfer API (a real provider's sandbox: it behaves
//             like the live API but moves no money). Only sk_test_ keys are accepted.
//             LANDED_BANK=paystack  PAYSTACK_SECRET_KEY=sk_test_...
//
// The Paystack driver is covered by tests against a fake server that mimics the
// documented request and response shapes. It has NOT been run against Paystack itself
// unless you do so with your own test key (see docs/CREDENTIALS.md).

import type { BankStatus, BankTransfer } from "./types.js";

export interface SendRequest {
  reference: string;
  provider: string;
  amount_minor: string;
  currency: "NGN";
  destination: { bank_code: string; account_number: string; name?: string };
}

export interface BankDriver {
  readonly name: "mock" | "paystack";
  sendTransfer(t: SendRequest): Promise<BankTransfer>;
  getTransfer(reference: string): Promise<BankTransfer | null>;
}

type Env = Record<string, string | undefined>;
type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

// --- mock ---------------------------------------------------------------------

export function mockBankDriver(baseUrl: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): BankDriver {
  return {
    name: "mock",
    async sendTransfer(t) {
      const r = await fetchImpl(`${baseUrl}/transfers`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(t) });
      if (!r.ok) throw new Error(`bank ${r.status}`);
      return ((await r.json()) as { transfer: BankTransfer }).transfer;
    },
    async getTransfer(reference) {
      const r = await fetchImpl(`${baseUrl}/transfers/${encodeURIComponent(reference)}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`bank ${r.status}`);
      return ((await r.json()) as { transfer: BankTransfer }).transfer;
    },
  };
}

// --- Paystack (test mode) -------------------------------------------------------

export const PAYSTACK_URL = "https://api.paystack.co";

/** Paystack references are 16 to 80 characters: lowercase letters, digits, dash and underscore. */
export function paystackReference(reference: string): string {
  const r = reference.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
  return (r.length < 16 ? `landed-${r}`.padEnd(16, "-") : r).slice(0, 80);
}

/** Paystack's transfer statuses, folded into the three that matter here. */
export function paystackStatus(s: unknown): BankStatus {
  switch (String(s)) {
    case "success":
      return "success";
    case "failed":
    case "reversed":
    case "rejected":
    case "blocked":
    case "abandoned":
      return "failed";
    default:
      return "pending"; // pending, processing, queued, received, otp
  }
}

interface PaystackBody {
  status?: boolean;
  message?: string;
  data?: Record<string, any> | null;
}

export function paystackDriver(opts: { secretKey: string; baseUrl?: string; fetchImpl?: FetchLike }): BankDriver {
  if (!/^sk_test_[A-Za-z0-9]+$/.test(opts.secretKey)) {
    throw new Error("Only a Paystack TEST secret key (sk_test_...) is accepted. This project never uses live keys.");
  }
  const base = opts.baseUrl ?? PAYSTACK_URL;
  const f = opts.fetchImpl ?? (fetch as unknown as FetchLike);
  const call = async (method: "GET" | "POST", path: string, body?: unknown): Promise<{ http: number; body: PaystackBody }> => {
    const r = await f(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${opts.secretKey}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = ((await r.json().catch(() => ({}))) ?? {}) as PaystackBody;
    return { http: r.status, body: json };
  };

  // Paystack has one merchant, not our two providers, so the sending provider is written into
  // the transfer's `reason` and read back from it. The attestor then checks it matches the chain.
  const reasonFor = (provider: string): string => `Landed testnet payout by ${provider}`;
  const providerFrom = (reason: unknown): string => /by (G[A-Z2-7]{55})\b/.exec(String(reason ?? ""))?.[1] ?? "unknown";

  const toTransfer = (d: Record<string, any>, ref: string, provider: string): BankTransfer => {
    const status = paystackStatus(d.status);
    const iso = (v: unknown): number => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? Math.floor(Date.parse(v) / 1000) : Math.floor(Date.now() / 1000));
    return {
      reference: ref,
      provider,
      amountMinor: String(d.amount),
      currency: "NGN",
      destination: { bank_code: String(d.recipient?.details?.bank_code ?? ""), account_number: String(d.recipient?.details?.account_number ?? "") },
      status,
      createdAt: iso(d.createdAt ?? d.created_at),
      finalAt: status === "pending" ? null : iso(d.transferred_at ?? d.updatedAt ?? d.updated_at),
    };
  };

  const getTransfer = async (reference: string): Promise<BankTransfer | null> => {
    const r = await call("GET", `/transfer/verify/${encodeURIComponent(paystackReference(reference))}`);
    if (r.http === 404 || (r.body.status === false && /not found/i.test(r.body.message ?? ""))) return null;
    if (r.http >= 400 || !r.body.data) throw new Error(`paystack ${r.http}: ${r.body.message ?? "no data"}`);
    return toTransfer(r.body.data, reference, providerFrom(r.body.data.reason));
  };

  return {
    name: "paystack",
    getTransfer,
    async sendTransfer(t) {
      // Idempotent: a restart that re-sends the same reference finds the first transfer.
      const existing = await getTransfer(t.reference);
      if (existing) return existing;

      const rec = await call("POST", "/transferrecipient", {
        type: "nuban",
        name: t.destination.name?.trim() || "Landed recipient",
        account_number: t.destination.account_number,
        bank_code: t.destination.bank_code,
        currency: "NGN",
      });
      const code = rec.body.data?.recipient_code;
      if (!code) {
        // A 4xx here means Paystack refused the account itself (wrong number or bank).
        if (rec.http >= 400 && rec.http < 500) {
          return { reference: t.reference, provider: t.provider, amountMinor: t.amount_minor, currency: "NGN", destination: { bank_code: t.destination.bank_code, account_number: t.destination.account_number }, status: "invalid_account", createdAt: Math.floor(Date.now() / 1000), finalAt: Math.floor(Date.now() / 1000) };
        }
        throw new Error(`paystack ${rec.http}: ${rec.body.message ?? "could not create a recipient"}`);
      }

      const sent = await call("POST", "/transfer", {
        source: "balance",
        amount: Number(t.amount_minor), // kobo
        recipient: code,
        reference: paystackReference(t.reference),
        reason: reasonFor(t.provider),
        currency: "NGN",
      });
      if (!sent.body.data) {
        if (/duplicate/i.test(sent.body.message ?? "")) {
          const again = await getTransfer(t.reference);
          if (again) return again;
        }
        throw new Error(`paystack ${sent.http}: ${sent.body.message ?? "transfer was not created"}`);
      }
      return { ...toTransfer({ ...sent.body.data, recipient: { details: { bank_code: t.destination.bank_code, account_number: t.destination.account_number } }, amount: sent.body.data.amount ?? t.amount_minor }, t.reference, t.provider), amountMinor: String(sent.body.data.amount ?? t.amount_minor) };
    },
  };
}

// --- choosing one -------------------------------------------------------------

export function bankDriverFromEnv(env: Env, mockUrl: string): BankDriver {
  const which = (env.LANDED_BANK ?? "mock").toLowerCase();
  if (which === "paystack") {
    if (!env.PAYSTACK_SECRET_KEY) throw new Error("LANDED_BANK=paystack needs PAYSTACK_SECRET_KEY=sk_test_...");
    return paystackDriver({ secretKey: env.PAYSTACK_SECRET_KEY, ...(env.PAYSTACK_URL ? { baseUrl: env.PAYSTACK_URL } : {}) });
  }
  if (which !== "mock") throw new Error(`unknown LANDED_BANK "${which}" (use mock or paystack)`);
  return mockBankDriver(mockUrl);
}
