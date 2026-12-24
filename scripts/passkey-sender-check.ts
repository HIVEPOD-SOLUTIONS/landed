// Checks the passkey-sender path against a running demo, with a software passkey:
// create the account, sign in, get test tokens, quote, and lock a payout signed by the passkey.
// Usage (demo running): npx tsx scripts/passkey-sender-check.ts
import { randomBytes } from "node:crypto";
import { SoftwarePasskey, passkeySignatureScVal, toBase64Url } from "@landed/shared";

const API = process.env.API_URL ?? "http://127.0.0.1:4000";
const post = async (path: string, body: unknown) => {
  const r = await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json()) as any;
  if (!r.ok) throw new Error(`${path} ${r.status}: ${j.message ?? JSON.stringify(j)}`);
  return j;
};

const pk = new SoftwarePasskey();
const credentialId = toBase64Url(randomBytes(32));
const reg = await post("/v1/passkeys/register", { credential_id: credentialId, public_key: pk.publicKey.toString("hex") });
console.log("account", reg.account, "created", reg.created);

const { challenge } = await post("/v1/passkeys/challenge", {});
const a = pk.assert(Buffer.from(challenge, "base64url"));
const login = await post("/v1/passkeys/login", { credential_id: credentialId, challenge, authenticator_data: toBase64Url(a.authenticatorData), client_data_json: toBase64Url(a.clientDataJson), signature: toBase64Url(a.signature) });
console.log("signed in as", login.account, login.account === reg.account ? "(same account)" : "(MISMATCH)");

const other = new SoftwarePasskey();
const ch2 = (await post("/v1/passkeys/challenge", {})).challenge;
const bad = other.assert(Buffer.from(ch2, "base64url"));
const refused = await post("/v1/passkeys/login", { credential_id: credentialId, challenge: ch2, authenticator_data: toBase64Url(bad.authenticatorData), client_data_json: toBase64Url(bad.clientDataJson), signature: toBase64Url(bad.signature) }).then(() => false, (e) => String(e));
console.log("another passkey refused:", refused);

console.log("fund", await post("/demo/wallet/fund", { public: reg.account }));
const quote = await post("/v1/quotes", { amount: "100000000", currency: "NGN", sender: reg.account, recipient: { name: "Test Recipient", bank_code: "000", account_number: "0000000001" } });
console.log("quote", quote.quote_id, "lock", quote.total_to_lock);

const prep = await post("/v1/sponsored/prepare", { action: "create_payout", quote_id: quote.quote_id, caller: reg.account });
const signatures = prep.signers.map((sg: { index: number; payload: string }) => ({ index: sg.index, signature_scval: passkeySignatureScVal(pk.assert(Buffer.from(sg.payload, "hex"))).toXDR("base64") }));
const sent = await post("/v1/sponsored/submit", { xdr: prep.xdr, valid_until: prep.valid_until, signatures });
console.log("payout locked with the passkey:", sent.explorer_url, "fee paid by", sent.fee_paid_by);
console.log(`payout page: ${API}/#/payout/${quote.quote_id}`);
