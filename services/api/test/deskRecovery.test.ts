import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { credentialKeyId, personIdentity, toBase64Url } from "@landed/shared";
import { describe, expect, it } from "vitest";
import type { AccountView } from "../src/accounts.js";
import { DESK_TOKEN_SECONDS, checkStart, deskRecoveryFromEnv, deskRefusal, readToken, signToken, verifyForRecovery, type DeskRecoveryDeps } from "../src/deskRecovery.js";
import type { IdentityProvider } from "../src/desk.js";

const ACCOUNT = StrKey.encodeContract(Buffer.alloc(32, 5));
const DESK = "09".repeat(32);
const KEY = "token-key";
const NOW = 1_800_000_000;
const point = (n: number): Buffer => Buffer.from([4, ...Array.from({ length: 64 }, (_, i) => (i + n) & 255)]);
const credential = (n: number): string => toBase64Url(Buffer.alloc(32, n));
const idOf = (credentialId: string): string => credentialKeyId(credentialId).toString("hex");

const view = (over: Partial<AccountView> = {}): AccountView => ({
  version: 2,
  passkeys: [{ id: idOf(credential(1)), key: new Uint8Array(point(1)) }],
  recovery: null,
  pending: null,
  extended: true,
  guardians: null,
  approvals: [],
  desk: { key: DESK, delaySeconds: 300 },
  ...over,
});

const provider = (result: Awaited<ReturnType<IdentityProvider["verify"]>>, over: Partial<IdentityProvider> = {}): IdentityProvider & { calls: number } => {
  const p = {
    id: "dojah",
    label: "Fake Dojah (local test server)",
    sandbox: true,
    idName: "NIN",
    checks: "nothing real",
    calls: 0,
    async verify() {
      p.calls += 1;
      return result;
    },
    ...over,
  };
  return p;
};
const OK = { ok: true as const, document: "70123456789", note: "match 95" };

function deps(over: { provider?: IdentityProvider; held?: { owner: string | null; revoked: boolean } | null; account?: AccountView | null } = {}): DeskRecoveryDeps & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    provider: over.provider ?? provider(OK),
    deskSalt: "salt",
    chain: {
      getIdentity: async (hex: string) => {
        asked.push(hex);
        return over.held === undefined ? { owner: ACCOUNT, revoked: false } : over.held;
      },
    },
    read: async () => (over.account === undefined ? view() : over.account),
    deskHex: DESK,
    tokenKey: KEY,
    now: () => NOW * 1000,
  };
}

describe("when recovery by ID check is on", () => {
  const sandbox = provider(OK);
  const real = provider(OK, { sandbox: false, label: "Dojah" });

  it("is off unless it is asked for", () => {
    for (const env of [{}, { ID_DESK_RECOVERY: "" }, { ID_DESK_RECOVERY: "off" }, { ID_DESK_RECOVERY: " OFF " }]) {
      expect(deskRecoveryFromEnv(env, real), JSON.stringify(env)).toEqual({ offered: false, problems: [], warnings: [] });
    }
  });

  it("stops the API on the simulated desk, which checks nothing", () => {
    const r = deskRecoveryFromEnv({ ID_DESK_RECOVERY: "on" }, null);
    expect(r.offered).toBe(false);
    expect(r.problems).toEqual([expect.stringMatching(/needs a real ID provider.*anyone could type an ID number/)]);
  });

  it("turns on with a provider, and says what that trusts; a sandbox or a fake is said to check nobody", () => {
    const prod = deskRecoveryFromEnv({ ID_DESK_RECOVERY: "ON" }, real);
    expect(prod).toMatchObject({ offered: true, problems: [] });
    expect(prod.warnings).toEqual([expect.stringMatching(/trusts the ID desk/)]);
    const test = deskRecoveryFromEnv({ ID_DESK_RECOVERY: "on" }, sandbox);
    expect(test.offered).toBe(true);
    expect(test.warnings).toEqual([expect.stringMatching(/data is made up.*verifies nobody.*For testing only/)]);
  });

  it("refuses a value it does not know", () => {
    expect(deskRecoveryFromEnv({ ID_DESK_RECOVERY: "yes" }, real).problems).toEqual([expect.stringMatching(/must be on or off/)]);
  });
});

describe("the token a passed ID check earns", () => {
  it("names the account, and works until it runs out", () => {
    const t = signToken(KEY, ACCOUNT, NOW, "n1");
    expect(readToken(KEY, t, NOW)).toEqual({ account: ACCOUNT, nonce: "n1" });
    expect(readToken(KEY, t, NOW + DESK_TOKEN_SECONDS)).toEqual({ account: ACCOUNT, nonce: "n1" });
    expect(readToken(KEY, t, NOW + DESK_TOKEN_SECONDS + 1)).toBeNull();
  });

  it("is refused when it was made with another key, altered, cut or not a token at all", () => {
    const t = signToken(KEY, ACCOUNT, NOW, "n1");
    const [payload, mac] = t.split(".") as [string, string];
    expect(readToken("another key", t, NOW)).toBeNull();
    // Another account's payload under this token's MAC.
    const other = Buffer.from(JSON.stringify({ a: StrKey.encodeContract(Buffer.alloc(32, 6)), e: NOW + 600, n: "n1" })).toString("base64url");
    expect(readToken(KEY, `${other}.${mac}`, NOW)).toBeNull();
    expect(readToken(KEY, `${payload}.${mac.slice(0, -2)}`, NOW)).toBeNull();
    expect(readToken(KEY, `${payload}.`, NOW)).toBeNull();
    expect(readToken(KEY, payload, NOW)).toBeNull();
    expect(readToken(KEY, `${t}.extra`, NOW)).toBeNull();
    for (const junk of [undefined, null, 5, {}, "", "a.b", "x".repeat(500)]) expect(readToken(KEY, junk, NOW), String(junk)).toBeNull();
  });

  it("does not hold an account that is not a contract account", () => {
    const g = Keypair.random().publicKey();
    expect(readToken(KEY, signToken(KEY, g, NOW), NOW)).toBeNull();
  });
});

describe("why an account cannot be recovered by ID check", () => {
  it("says what is missing, in plain words", () => {
    expect(deskRefusal(view(), DESK)).toBeNull();
    expect(deskRefusal(null, DESK)).toMatch(/not an account that can be recovered/);
    expect(deskRefusal(view({ version: 1 }), DESK)).toMatch(/not an account that can be recovered/);
    expect(deskRefusal(view({ extended: false }), DESK)).toMatch(/did not turn on recovery by ID check/);
    expect(deskRefusal(view({ desk: null }), DESK)).toMatch(/did not turn on recovery by ID check/);
    expect(deskRefusal(view({ desk: { key: "08".repeat(32), delaySeconds: 300 } }), DESK)).toMatch(/not the one that account chose/);
  });
});

describe("step one: who is this?", () => {
  it("asks for an ID and a selfie", async () => {
    for (const body of [null, {}, { document: "70123456789" }, { document: "70123456789", selfie: "" }]) {
      const r = await verifyForRecovery(deps(), body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
  });

  it("answers with the account and a token when the person passes, looking the identity up by the salted hash of the confirmed ID", async () => {
    const d = deps();
    const r = await verifyForRecovery(d, { document: "70123456789", selfie: "data" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ account: ACCOUNT, expires_in: DESK_TOKEN_SECONDS, delay_seconds: 300, simulated: true });
    expect(readToken(KEY, r.body.token, NOW)).toMatchObject({ account: ACCOUNT });
    expect(d.asked).toEqual([personIdentity("salt", "70123456789").toString("hex")]);
  });

  it("says nothing about who holds an identity when the provider refuses: the chain is not asked", async () => {
    for (const refusal of [
      { ok: false as const, status: 422 as const, error: "no_match", message: "The selfie did not match." },
      { ok: false as const, status: 503 as const, error: "desk_unavailable", message: "The ID service did not answer." },
    ]) {
      const d = deps({ provider: provider(refusal) });
      const r = await verifyForRecovery(d, { document: "70123456789", selfie: "data" });
      expect(r.status).toBe(refusal.status);
      expect(r.body).toEqual({ error: refusal.error, message: refusal.message });
      expect(d.asked).toEqual([]);
    }
  });

  it("is turned away, with the reason, when no account is tied to the ID or it cannot be recovered this way", async () => {
    const say = async (over: Parameters<typeof deps>[0]) => verifyForRecovery(deps(over), { document: "70123456789", selfie: "data" });
    expect(await say({ held: null })).toMatchObject({ status: 404, body: { error: "no_account" } });
    expect(await say({ held: { owner: null, revoked: false } })).toMatchObject({ status: 404, body: { error: "no_account" } });
    expect(await say({ held: { owner: ACCOUNT, revoked: true } })).toMatchObject({ status: 403, body: { error: "identity_revoked" } });
    expect(await say({ held: { owner: Keypair.random().publicKey(), revoked: false } })).toMatchObject({ status: 409, body: { error: "not_recoverable" } });
    expect(await say({ account: view({ desk: null }) })).toMatchObject({ status: 409, body: { error: "not_opted_in" } });
    expect(await say({ account: null })).toMatchObject({ status: 409, body: { error: "not_opted_in" } });
  });

  it("never gives back the ID number or the selfie", async () => {
    const selfie = "SELFIE-BYTES-SHOULD-NOT-COME-BACK";
    const lines: string[] = [];
    const d = { ...deps(), log: (l: string) => lines.push(l) };
    for (const out of [await verifyForRecovery(d, { document: "70123456789", selfie }), await verifyForRecovery(deps({ held: null }), { document: "70123456789", selfie })]) {
      const text = JSON.stringify(out);
      expect(text).not.toContain("70123456789");
      expect(text).not.toContain(selfie);
    }
    expect(lines.join(" ")).not.toContain("70123456789");
    expect(lines.join(" ")).not.toContain(selfie);
  });
});

describe("step two: the new passkey", () => {
  const token = (nonce = "n1", at = NOW) => signToken(KEY, ACCOUNT, at, nonce);
  const body = (over: Record<string, unknown> = {}) => ({ token: token(), credential_id: credential(2), public_key: point(2).toString("hex"), ...over });
  const d = () => deps();

  it("accepts the token with a new passkey the account does not have", async () => {
    const r = await checkStart(d(), new Set(), body(), idOf);
    expect(r).toEqual({ account: ACCOUNT, nonce: "n1", credentialId: credential(2), publicKey: point(2).toString("hex") });
  });

  it("refuses a token that is forged, expired or already used", async () => {
    expect(await checkStart(d(), new Set(), body({ token: "nope" }), idOf)).toMatchObject({ status: 403, body: { error: "bad_token" } });
    expect(await checkStart(d(), new Set(), body({ token: token("n1", NOW - 10_000) }), idOf)).toMatchObject({ status: 403, body: { error: "bad_token" } });
    expect(await checkStart(d(), new Set(["n1"]), body(), idOf)).toMatchObject({ status: 409, body: { error: "token_used" } });
  });

  it("refuses when the account stopped being recoverable this way after the ID check", async () => {
    expect(await checkStart(deps({ account: view({ desk: null }) }), new Set(), body(), idOf)).toMatchObject({ status: 409, body: { error: "not_opted_in" } });
    expect(await checkStart(deps({ account: view({ desk: { key: "08".repeat(32), delaySeconds: 300 } }) }), new Set(), body(), idOf)).toMatchObject({ status: 409, body: { error: "not_opted_in" } });
  });

  it("refuses a passkey that is already on the account, by id or by key, and a malformed one", async () => {
    expect(await checkStart(d(), new Set(), body({ credential_id: credential(1), public_key: point(2).toString("hex") }), idOf)).toMatchObject({ status: 409, body: { error: "already_there" } });
    expect(await checkStart(d(), new Set(), body({ public_key: point(1).toString("hex") }), idOf)).toMatchObject({ status: 409, body: { error: "already_there" } });
    for (const bad of [{ credential_id: "short" }, { public_key: "04ab" }, { credential_id: 5 }, { public_key: null }]) {
      expect(await checkStart(d(), new Set(), body(bad), idOf), JSON.stringify(bad)).toMatchObject({ status: 400 });
    }
    expect(await checkStart(d(), new Set(), null, idOf)).toMatchObject({ status: 400 });
  });
});
