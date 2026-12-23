// A local stand-in for the parts of Paystack's transfer API that Landed uses, so the
// whole stack can be run through the Paystack driver without an account.
// It is NOT Paystack: it only mimics the documented request and response shapes.
//   npm run fake-paystack     then, in another terminal:
//   LANDED_BANK=paystack PAYSTACK_SECRET_KEY=sk_test_fake PAYSTACK_URL=http://127.0.0.1:4590 npm run demo
import { serve } from "@hono/node-server";
import { Hono } from "hono";

const port = Number(process.env.FAKE_PAYSTACK_PORT ?? 4590);
const app = new Hono();
const transfers = new Map<string, Record<string, unknown>>();
const recipients = new Map<string, { account_number: string; bank_code: string }>();

app.use("*", async (c, next) => {
  if (!/^Bearer sk_test_/.test(c.req.header("authorization") ?? "")) return c.json({ status: false, message: "Invalid key" }, 401);
  await next();
});

app.post("/transferrecipient", async (c) => {
  const b = await c.req.json();
  if (!/^\d{10}$/.test(String(b.account_number))) return c.json({ status: false, message: "Could not resolve account name" }, 422);
  const code = `RCP_${recipients.size + 1}`;
  recipients.set(code, { account_number: b.account_number, bank_code: b.bank_code });
  return c.json({ status: true, data: { recipient_code: code, details: recipients.get(code) } }, 201);
});

app.post("/transfer", async (c) => {
  const b = await c.req.json();
  if (transfers.has(b.reference)) return c.json({ status: false, message: "Duplicate transfer reference" }, 400);
  const details = recipients.get(b.recipient);
  if (!details) return c.json({ status: false, message: "Recipient specified is invalid" }, 400);
  const now = new Date().toISOString();
  const t = { reference: b.reference, amount: b.amount, currency: b.currency, reason: b.reason, status: "success", createdAt: now, transferred_at: now, recipient: { details } };
  transfers.set(b.reference, t);
  console.log(`[fake-paystack] transfer ${b.amount} kobo to ${details.account_number} (${b.reference.slice(0, 12)}…)`);
  return c.json({ status: true, data: t });
});

app.get("/transfer/verify/:reference", (c) => {
  const t = transfers.get(c.req.param("reference"));
  return t ? c.json({ status: true, data: t }) : c.json({ status: false, message: "Transfer not found" }, 404);
});

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
console.log(`[fake-paystack] listening on http://127.0.0.1:${port} (a stand-in, not Paystack)`);
