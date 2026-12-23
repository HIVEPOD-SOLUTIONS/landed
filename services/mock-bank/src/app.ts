// SIMULATED BANK. Not a real bank, no real naira. It exists so the demo can show
// transfers that are pending, successful, failed, or sent to an invalid account.
//
// Outcome is decided by the destination account number (fictional data only):
//   0000000000      -> invalid_account (after about 1 second)
//   ...8 (ends in 8) -> failed (after about 2 seconds)
//   ...9 (ends in 9) -> stays pending for 10 minutes ("stuck"), then succeeds
//   anything else    -> pending for 2-3 seconds, then success
// Transfers are idempotent by `reference`: sending the same reference twice
// returns the first transfer and never moves money twice.

import { Hono } from "hono";
import { DatabaseSync, type BankStatus, type BankTransfer } from "@fallbackpay/shared";

export interface BankOptions {
  dbPath?: string; // ":memory:" for tests
  now?: () => number; // unix seconds, injectable for tests
  successDelayS?: number;
}

interface Row {
  reference: string;
  provider: string;
  amount_minor: string;
  currency: string;
  bank_code: string;
  account_number: string;
  status: BankStatus;
  created_at: number;
  resolve_at: number;
  final_status: BankStatus;
  final_at: number | null;
}

export function createBank(opts: BankOptions = {}) {
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  const db = new DatabaseSync(opts.dbPath ?? ":memory:");
  db.exec(`CREATE TABLE IF NOT EXISTS transfers (
    reference TEXT PRIMARY KEY, provider TEXT NOT NULL, amount_minor TEXT NOT NULL, currency TEXT NOT NULL,
    bank_code TEXT NOT NULL, account_number TEXT NOT NULL, status TEXT NOT NULL,
    created_at INTEGER NOT NULL, resolve_at INTEGER NOT NULL, final_status TEXT NOT NULL, final_at INTEGER)`);
  db.exec(`CREATE TABLE IF NOT EXISTS sends (n INTEGER PRIMARY KEY AUTOINCREMENT, reference TEXT NOT NULL, at INTEGER NOT NULL)`);

  const outcome = (account: string): { status: BankStatus; afterS: number } => {
    const base = opts.successDelayS ?? 2;
    if (account === "0000000000") return { status: "invalid_account", afterS: 1 };
    if (account.endsWith("8")) return { status: "failed", afterS: 2 };
    if (account.endsWith("9")) return { status: "success", afterS: 600 };
    return { status: "success", afterS: base + 1 };
  };

  /** Apply any resolution that is due, then return the row. */
  const settle = (r: Row): Row => {
    if (r.status === "pending" && now() >= r.resolve_at) {
      db.prepare("UPDATE transfers SET status = ?, final_at = ? WHERE reference = ?").run(r.final_status, r.resolve_at, r.reference);
      r = { ...r, status: r.final_status, final_at: r.resolve_at };
    }
    return r;
  };

  const toDto = (r: Row): BankTransfer => ({
    reference: r.reference,
    provider: r.provider,
    amountMinor: r.amount_minor,
    currency: r.currency as "NGN",
    destination: { bank_code: r.bank_code, account_number: r.account_number },
    status: r.status,
    createdAt: r.created_at,
    finalAt: r.final_at,
  });

  const get = (ref: string): Row | undefined => {
    const r = db.prepare("SELECT * FROM transfers WHERE reference = ?").get(ref) as Row | undefined;
    return r ? settle(r) : undefined;
  };

  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, mock: true, what: "SIMULATED BANK. No real money." }));

  app.post("/transfers", async (c) => {
    const b = (await c.req.json().catch(() => null)) as Record<string, any> | null;
    if (!b || typeof b.reference !== "string" || typeof b.provider !== "string" || typeof b.amount_minor !== "string" || !/^\d+$/.test(b.amount_minor) || b.currency !== "NGN" || typeof b.destination?.account_number !== "string" || typeof b.destination?.bank_code !== "string") {
      return c.json({ error: "bad_request" }, 400);
    }
    const existing = get(b.reference);
    if (existing) return c.json({ transfer: toDto(existing), duplicate: true });
    const o = outcome(b.destination.account_number);
    const t = now();
    db.prepare(
      "INSERT INTO transfers (reference, provider, amount_minor, currency, bank_code, account_number, status, created_at, resolve_at, final_status, final_at) VALUES (?,?,?,?,?,?,?,?,?,?,NULL)",
    ).run(b.reference, b.provider, b.amount_minor, b.currency, b.destination.bank_code, b.destination.account_number, "pending", t, t + o.afterS, o.status);
    db.prepare("INSERT INTO sends (reference, at) VALUES (?, ?)").run(b.reference, t);
    return c.json({ transfer: toDto(get(b.reference)!), duplicate: false }, 201);
  });

  app.get("/transfers/:reference", (c) => {
    const r = get(c.req.param("reference"));
    return r ? c.json({ transfer: toDto(r) }) : c.json({ error: "not_found" }, 404);
  });

  app.get("/transfers", (c) => {
    const rows = db.prepare("SELECT * FROM transfers ORDER BY created_at DESC LIMIT 100").all() as unknown as Row[];
    return c.json({ transfers: rows.map((r) => toDto(settle(r))) });
  });

  /** For tests: how many times each reference was actually sent (should always be 1). */
  app.get("/audit/sends", (c) => {
    const rows = db.prepare("SELECT reference, COUNT(*) AS n FROM sends GROUP BY reference").all() as unknown as { reference: string; n: number }[];
    return c.json({ sends: rows });
  });

  app.post("/admin/reset", (c) => {
    db.exec("DELETE FROM transfers; DELETE FROM sends;");
    return c.json({ ok: true });
  });

  return { app, db };
}
