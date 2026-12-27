import type { AddressInfo } from "node:net";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { attestationMessage, personIdentity } from "@landed/shared";
import { describe, expect, it, vi } from "vitest";
import { FAKE_APP_ID, FAKE_SECRET, createFakeDojah, type FakeDojahOptions } from "../../../scripts/fake-dojah.js";
import { simulatedDeskEnv } from "../../../scripts/stack.js";
import { SIMULATED_DESK, attest, deskFromEnv, describeDesk, dojahProvider, parseSelfie, refusalWords, slidingLimiter, type DeskChain, type DeskDeps, type IdentityProvider } from "../src/desk.js";

/** Just enough of a JPEG for the desk's own checks (its first bytes); the fake does not decode it. */
const jpeg = (n = 4000, fill = 7): Buffer => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, fill)]);
const SELFIE_B64 = jpeg().toString("base64");
const SELFIE = `data:image/jpeg;base64,${SELFIE_B64}`;
const GOOD = "70123456789";
/** JSON, with the contract's 64-bit numbers as text. */
const json = (v: unknown): string => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

interface Seen {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: Record<string, unknown> | null;
}

/** A fake Dojah on a real local port for the length of `fn`. */
async function withFake<T>(fn: (base: string, seen: Seen[]) => Promise<T>, o: FakeDojahOptions = {}): Promise<T> {
  const seen: Seen[] = [];
  const server = createFakeDojah({ ...o, seen: (r) => seen.push(r) });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

const provider = (base: string, logs: string[] = [], over: Partial<Parameters<typeof dojahProvider>[0]> = {}) =>
  dojahProvider({ appId: FAKE_APP_ID, secret: FAKE_SECRET, env: "sandbox", baseUrl: base, log: (l) => logs.push(l), ...over });

describe("the selfie", () => {
  it("takes a data URL or bare base64, and hands back the base64 alone", () => {
    expect(parseSelfie(SELFIE)).toEqual({ base64: SELFIE_B64, bytes: jpeg().length });
    expect(parseSelfie(SELFIE_B64)).toEqual({ base64: SELFIE_B64, bytes: jpeg().length });
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(3000, 1)]).toString("base64");
    expect(parseSelfie(`data:image/png;base64,${png}`)).toMatchObject({ base64: png });
  });

  it("refuses what is missing, damaged, tiny, huge or not a JPEG or PNG, saying so plainly", () => {
    expect(parseSelfie(undefined)).toMatch(/Take a selfie/);
    expect(parseSelfie("")).toMatch(/Take a selfie/);
    expect(parseSelfie(42)).toMatch(/Take a selfie/);
    expect(parseSelfie("not base64 !!")).toMatch(/damaged/);
    expect(parseSelfie(SELFIE_B64.slice(0, -1))).toMatch(/damaged/); // not a multiple of 4
    expect(parseSelfie(jpeg(100).toString("base64"))).toMatch(/too small/);
    expect(parseSelfie(jpeg(800_000).toString("base64"))).toMatch(/too large/);
    expect(parseSelfie(Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(3000)]).toString("base64"))).toMatch(/JPEG or PNG/);
  });
});

describe("Dojah, as its documentation describes it", () => {
  it("is asked the way the documentation says: the key as it is in Authorization, the app id, the NIN and the bare base64 selfie", async () => {
    await withFake(async (base, seen) => {
      const r = await provider(base).verify({ document: "701-234 56789", selfie: SELFIE });
      expect(r).toEqual({ ok: true, document: GOOD, note: "match 99.81, needs 90" });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ method: "POST", url: "/api/v1/kyc/nin/verify" });
      expect(seen[0]!.headers.authorization).toBe(FAKE_SECRET); // never "Bearer …": Dojah answers that with 401
      expect(seen[0]!.headers.appid).toBe(FAKE_APP_ID);
      expect(String(seen[0]!.headers["content-type"])).toMatch(/application\/json/);
      expect(seen[0]!.body).toEqual({ nin: GOOD, selfie_image: SELFIE_B64, threshold: 90 });
    });
  });

  it("uses Dojah's own addresses for sandbox and production, and a fake only when told", async () => {
    const calls: string[] = [];
    const spy = (async (url: string) => (calls.push(url), new Response(JSON.stringify({ entity: { selfie_verification: { match: true, confidence_value: 99 } } }), { status: 200 }))) as unknown as typeof fetch;
    await dojahProvider({ appId: "a", secret: "s", env: "sandbox", fetchImpl: spy }).verify({ document: GOOD, selfie: SELFIE });
    await dojahProvider({ appId: "a", secret: "s", env: "production", fetchImpl: spy }).verify({ document: GOOD, selfie: SELFIE });
    expect(calls).toEqual(["https://sandbox.dojah.io/api/v1/kyc/nin/verify", "https://api.dojah.io/api/v1/kyc/nin/verify"]);
  });

  it("says what it is: a sandbox and a fake are marked as made-up data, production is not", () => {
    const mk = (o: Partial<Parameters<typeof dojahProvider>[0]>) => dojahProvider({ appId: "a", secret: "s", env: "sandbox", ...o });
    expect(mk({})).toMatchObject({ label: "Dojah sandbox (mock data)", sandbox: true, idName: "NIN" });
    expect(mk({ env: "production" })).toMatchObject({ label: "Dojah", sandbox: false });
    expect(mk({ baseUrl: "http://127.0.0.1:1" })).toMatchObject({ label: "Fake Dojah (local test server)", sandbox: true });
    expect(mk({ env: "production", baseUrl: "http://127.0.0.1:1" })).toMatchObject({ label: "Fake Dojah (local test server)", sandbox: true });
    expect(mk({ baseUrl: "https://sandbox.dojah.io/" })).toMatchObject({ label: "Dojah sandbox (mock data)" });
  });

  it.each<[string, string, number, string, RegExp]>([
    ["a selfie that does not match", "70000000001", 422, "no_match", /did not match the photo/],
    ["a NIN with no record", "70999999999", 422, "not_found", /No record was found/],
    ["a provider account out of credit", "70000000402", 503, "desk_unfunded", /no credit left/],
    ["a source that failed (424)", "70000000424", 503, "desk_unavailable", /Try again in a moment/],
    ["a server error", "70000000500", 503, "desk_unavailable", /Try again in a moment/],
    ["too many requests", "70000000429", 429, "desk_busy", /busy/],
    ["an answer without a selfie result", "70000000000", 502, "desk_error", /nothing was signed/],
  ])("refuses %s, and signs nothing", async (_name, nin, status, error, message) => {
    await withFake(async (base) => {
      const r = await provider(base).verify({ document: nin, selfie: SELFIE });
      expect(r).toMatchObject({ ok: false, status, error });
      expect((r as { message: string }).message).toMatch(message);
    });
  });

  it("calls its own credentials the desk's problem, not the person's, and never repeats them", async () => {
    await withFake(async (base) => {
      for (const bad of [{ secret: "wrong-secret-value" }, { appId: "wrong-app-id-value" }]) {
        const logs: string[] = [];
        const r = await provider(base, logs, bad).verify({ document: GOOD, selfie: SELFIE });
        expect(r).toMatchObject({ ok: false, status: 503, error: "desk_misconfigured" });
        const said = JSON.stringify(r) + logs.join("\n");
        expect(said).not.toContain("wrong-secret-value");
        expect(said).not.toContain("wrong-app-id-value");
        expect(said).not.toContain(FAKE_SECRET);
        expect(logs.join("\n")).toMatch(/refused this desk's credentials/);
      }
    });
  });

  it("holds the answer to its own threshold as well, in case the provider ignored the one it was sent", async () => {
    const weak = (async () => new Response(JSON.stringify({ entity: { selfie_verification: { match: true, confidence_value: 70 } } }), { status: 200 })) as unknown as typeof fetch;
    const r = await dojahProvider({ appId: "a", secret: "s", env: "sandbox", fetchImpl: weak }).verify({ document: GOOD, selfie: SELFIE });
    expect(r).toMatchObject({ ok: false, status: 422, error: "no_match" });
    // And a stricter threshold is sent, and kept.
    await withFake(async (base, seen) => {
      const strict = await provider(base, [], { threshold: 100 }).verify({ document: GOOD, selfie: SELFIE });
      expect(seen[0]!.body?.threshold).toBe(100);
      expect(strict).toMatchObject({ ok: false, error: "no_match" }); // the fake's 99.81 is below 100
    });
  });

  it("does not guess: an answer it cannot read is a refusal", async () => {
    const answering = (res: () => Response) => dojahProvider({ appId: "a", secret: "s", env: "sandbox", fetchImpl: (async () => res()) as unknown as typeof fetch });
    for (const res of [
      () => new Response("not json", { status: 200 }),
      () => new Response("{}", { status: 200 }),
      () => new Response(JSON.stringify({ entity: { selfie_verification: { match: "yes" } } }), { status: 200 }),
      () => new Response(JSON.stringify({ entity: { selfie_verification: {} } }), { status: 200 }),
      () => new Response("", { status: 302, headers: { location: "https://elsewhere.example/" } }),
      () => new Response("", { status: 418 }),
    ]) {
      expect(await answering(res).verify({ document: GOOD, selfie: SELFIE })).toMatchObject({ ok: false, status: 502, error: "desk_error" });
    }
  });

  it("does not follow a redirect, and gives up on a provider that does not answer", async () => {
    let init: RequestInit | undefined;
    const hang = ((_url: string, i: RequestInit) => {
      init = i;
      return new Promise((_resolve, reject) => i.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    }) as unknown as typeof fetch;
    const logs: string[] = [];
    const r = await dojahProvider({ appId: "a", secret: "s", env: "sandbox", fetchImpl: hang, timeoutMs: 30, log: (l) => logs.push(l) }).verify({ document: GOOD, selfie: SELFIE });
    expect(init?.redirect).toBe("manual");
    expect(r).toMatchObject({ ok: false, status: 503, error: "desk_unavailable" });
  });

  it("says the service is unavailable when nothing is listening", async () => {
    const r = await dojahProvider({ appId: "a", secret: "s", env: "sandbox", baseUrl: "http://127.0.0.1:1", timeoutMs: 2000 }).verify({ document: GOOD, selfie: SELFIE });
    expect(r).toMatchObject({ ok: false, status: 503, error: "desk_unavailable" });
  });

  it("refuses a bad number or selfie before it asks anyone, so nothing is spent", async () => {
    const spy = vi.fn(async () => new Response("{}", { status: 200 }));
    const p = dojahProvider({ appId: "a", secret: "s", env: "sandbox", fetchImpl: spy as unknown as typeof fetch });
    for (const document of ["", "1234", "7012345678", "701234567890", "7012345678A", "NG-1234-5678"]) {
      expect(await p.verify({ document, selfie: SELFIE }), document).toMatchObject({ ok: false, status: 400, error: "bad_id" });
    }
    for (const selfie of ["", "damaged!!", jpeg(10).toString("base64")]) {
      expect(await p.verify({ document: GOOD, selfie }), selfie).toMatchObject({ ok: false, status: 400, error: "bad_selfie" });
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("keeps the number, the selfie and the keys out of every message it writes", async () => {
    const logs: string[] = [];
    const said: string[] = [];
    await withFake(async (base) => {
      // A confirmed person's number goes back to the desk, in memory, to make the fingerprint; nothing else of it is passed on.
      const confirmed = await provider(base, logs).verify({ document: GOOD, selfie: SELFIE });
      expect(confirmed).toMatchObject({ ok: true, document: GOOD });
      said.push(JSON.stringify({ ...confirmed, document: undefined }));
      for (const nin of ["70000000001", "70999999999", "70000000402", "70000000424", "70000000000"]) {
        const r = await provider(base, logs).verify({ document: nin, selfie: SELFIE });
        said.push(JSON.stringify(r));
      }
      said.push(JSON.stringify(await provider(base, logs, { secret: "nope" }).verify({ document: GOOD, selfie: SELFIE })));
    });
    const all = `${said.join("\n")}\n${logs.join("\n")}`;
    for (const secret of [GOOD, "70000000001", SELFIE_B64.slice(0, 40), FAKE_SECRET, "JOHN", "MUSA"]) expect(all, secret).not.toContain(secret);
  });
});

describe("what the server's log says when Dojah refuses", () => {
  const answering = (status: number, body: string, logs: string[]) =>
    dojahProvider({ appId: "a", secret: "s", env: "sandbox", log: (l) => logs.push(l), fetchImpl: (async () => new Response(body, { status })) as unknown as typeof fetch });

  it("gives the status and Dojah's own error words, so a person running the server can tell a missing record from a wrong address", async () => {
    const cases: [number, string, RegExp][] = [
      [404, JSON.stringify({ error: "Entity not found" }), /no record \(404: Entity not found\)/],
      [404, JSON.stringify({ message: "Cannot POST /api/v1/kyc/nin/verifyy" }), /no record \(404: Cannot POST \/api\/v1\/kyc\/nin\/verifyy\)/],
      [400, JSON.stringify({ error: { message: "selfie_image is not a valid image" } }), /rejected the request \(400: selfie_image is not a valid image\)/],
      [401, JSON.stringify({ error: "Invalid AppId" }), /refused this desk's credentials \(401: Invalid AppId\)/],
      [402, JSON.stringify({ error: "Insufficient wallet balance" }), /no credit \(402: Insufficient wallet balance\)/],
      [500, "<html>oops</html>", /unavailable \(500: not JSON\)/],
      [418, JSON.stringify({ error: "teapot" }), /unexpected status 418 \(teapot\)/],
    ];
    for (const [status, body, expected] of cases) {
      const logs: string[] = [];
      await answering(status, body, logs).verify({ document: GOOD, selfie: SELFIE });
      expect(logs.join("\n"), `${status} ${body}`).toMatch(expected);
    }
  });

  it("masks numbers and long tokens in those words and cuts them short, so the NIN and the picture cannot come back out", async () => {
    const logs: string[] = [];
    const echo = `NIN ${GOOD} was not found; image ${SELFIE_B64.slice(0, 60)} ${"x".repeat(400)}`;
    await answering(404, JSON.stringify({ error: echo }), logs).verify({ document: GOOD, selfie: SELFIE });
    const line = logs.join("\n");
    expect(line).not.toContain(GOOD);
    expect(line).not.toContain(SELFIE_B64.slice(0, 30));
    expect(line).not.toContain("xxxxxxxxxxxxxxxxxxxxxxxx");
    expect(line).toMatch(/NIN # was not found/);
    expect(line.length).toBeLessThan(260);
  });

  it("says nothing about a good answer but its score: the name and birth date in it never reach the log", async () => {
    const logs: string[] = [];
    const good = JSON.stringify({ entity: { firstname: "JOHN", surname: "MUSA", birthdate: "10-06-1983", selfie_verification: { match: true, confidence_value: 99.81 } } });
    expect(await answering(200, good, logs).verify({ document: GOOD, selfie: SELFIE })).toMatchObject({ ok: true });
    expect(logs).toEqual([]);
  });

  it("cuts a refusal down to a few error words", () => {
    expect(refusalWords('{"error":"Entity not found"}')).toBe("Entity not found");
    expect(refusalWords('{"message":"No record for 70123456789"}')).toBe("No record for #");
    expect(refusalWords('{"error":{"message":"bad image"}}')).toBe("bad image");
    expect(refusalWords("<html>")).toBe("not JSON");
    expect(refusalWords('{"detail":5}')).toBe("no words");
    expect(refusalWords("{}")).toBe("no words");
    expect(refusalWords("null")).toBe("no words");
    expect(refusalWords(`{"error":"${"word ".repeat(100)}"}`).length).toBeLessThanOrEqual(120);
  });
});

describe("the settings", () => {
  const key = "s3cr3t-key-value";
  const ok = { ID_DESK: "dojah", DOJAH_APP_ID: "app-123", DOJAH_SECRET_KEY: key };

  it("is the simulated desk unless dojah is asked for, and says when a key is set but unused", () => {
    expect(deskFromEnv({})).toEqual({ provider: null, problems: [], warnings: [] });
    expect(deskFromEnv({ ID_DESK: "simulated" }).provider).toBeNull();
    expect(deskFromEnv({ ID_DESK: " Simulated " }).provider).toBeNull();
    const w = deskFromEnv({ DOJAH_APP_ID: "x", DOJAH_SECRET_KEY: key });
    expect(w.provider).toBeNull();
    expect(w.warnings.join(" ")).toMatch(/DOJAH_APP_ID is set but ID_DESK is not "dojah"/);
    expect(w.warnings.join(" ")).not.toContain(key);
  });

  it("builds a Dojah sandbox desk from an app id and a key", () => {
    const d = deskFromEnv(ok);
    expect(d.problems).toEqual([]);
    expect(d.provider).toMatchObject({ id: "dojah", label: "Dojah sandbox (mock data)", sandbox: true });
    expect(d.warnings).toEqual([]);
  });

  it("warns out loud about production, and builds it only when asked in words", () => {
    const d = deskFromEnv({ ...ok, DOJAH_ENV: "production" });
    expect(d.provider).toMatchObject({ label: "Dojah", sandbox: false });
    expect(d.warnings.join(" ")).toMatch(/real people's ID numbers and selfies will be sent to Dojah/);
    expect(deskFromEnv({ ...ok, DOJAH_ENV: "prod" }).problems.join(" ")).toMatch(/DOJAH_ENV must be "sandbox" or "production"/);
  });

  it("stops the API from starting on a half-set desk, naming the setting and never the value", () => {
    const cases: [Record<string, string>, RegExp][] = [
      [{ ID_DESK: "dojah" }, /DOJAH_APP_ID is missing[\s\S]*DOJAH_SECRET_KEY is missing/],
      [{ ID_DESK: "dojah", DOJAH_APP_ID: "a" }, /DOJAH_SECRET_KEY is missing/],
      [{ ...ok, DOJAH_SECRET_KEY: `${key} extra` }, /must not contain spaces/],
      [{ ...ok, DOJAH_THRESHOLD: "49" }, /DOJAH_THRESHOLD must be a whole number from 50 to 100/],
      [{ ...ok, DOJAH_THRESHOLD: "ninety" }, /DOJAH_THRESHOLD/],
      [{ ...ok, DOJAH_BASE_URL: "ftp://x" }, /DOJAH_BASE_URL must be an http or https address/],
      [{ ID_DESK: "smile" }, /ID_DESK must be "simulated" or "dojah"/],
    ];
    for (const [env, why] of cases) {
      const d = deskFromEnv(env);
      expect(d.provider, JSON.stringify(env)).toBeNull();
      expect(d.problems.join(" | "), JSON.stringify(env)).toMatch(why);
      expect(d.problems.join(" ")).not.toContain(key);
    }
    expect(deskFromEnv({ ...ok, DOJAH_THRESHOLD: "50" }).problems).toEqual([]);
    expect(deskFromEnv({ ...ok, DOJAH_THRESHOLD: "100" }).problems).toEqual([]);
  });

  it("describes each desk for the page", () => {
    expect(describeDesk(null)).toBe(SIMULATED_DESK);
    expect(SIMULATED_DESK).toMatchObject({ simulated: true, label: "ID desk (no real check)", needsSelfie: false });
    const d = describeDesk(deskFromEnv(ok).provider);
    expect(d).toMatchObject({ simulated: true, provider: "dojah", label: "Dojah sandbox (mock data)", needsSelfie: true, idName: "NIN", sandbox: true });
    const prod = describeDesk(deskFromEnv({ ...ok, DOJAH_ENV: "production" }).provider);
    expect(prod).toMatchObject({ simulated: false, sandbox: false, label: "Dojah", needsSelfie: true });
  });
});

describe("the limiter", () => {
  it("lets a key through a few times a window, and each key on its own", () => {
    let t = 0;
    const allow = slidingLimiter(2, 1000, () => t);
    expect([allow("a"), allow("a"), allow("a"), allow("b")]).toEqual([true, true, false, true]);
    t = 999;
    expect(allow("a")).toBe(false);
    t = 1001;
    expect(allow("a")).toBe(true);
  });
});

// ---------------------------------------------------------------- the decision

const CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 5));
const deskKey = Keypair.random();
const DESK = { public: deskKey.publicKey(), secret: deskKey.secret() };
const PERSON = Keypair.random().publicKey();
const OTHER = Keypair.random().publicKey();
const SIM = Keypair.random().publicKey();
const T0 = 1_800_000_000;

function setup(o: { provider?: IdentityProvider | null; held?: (hex: string) => { owner: string | null; revoked: boolean } | null; mine?: { identity: string | null } | null; limit?: DeskDeps["limit"] } = {}) {
  const recorded: Parameters<DeskDeps["record"]>[0][] = [];
  const logs: string[] = [];
  const reads = { identity: 0 };
  const chain: DeskChain = {
    getIdentity: async (hex) => (reads.identity++, o.held?.(hex) ?? null),
    getChecker: async () => o.mine ?? null,
    chainTime: async () => T0,
  };
  const deps: DeskDeps = {
    provider: o.provider ?? null,
    deskSalt: "salt",
    desk: DESK,
    deskHex: "ab".repeat(32),
    contractId: CONTRACT,
    chain,
    identitySeconds: 2_592_000,
    simulatedAccounts: new Set([SIM]),
    record: (r) => recorded.push(r),
    limit: o.limit,
    now: () => T0 * 1000,
    log: (l) => logs.push(l),
  };
  return { deps, recorded, logs, reads };
}
const who = { who: "203.0.113.9", internal: false };

describe("the simulated desk (unchanged)", () => {
  it("signs whatever number is typed, in a form the contract checks, and keeps only the fingerprint", async () => {
    const { deps, recorded } = setup();
    const r = await attest(deps, { account: PERSON, document: "ab-12 34" }, who);
    expect(r.status).toBe(200);
    const identity = personIdentity("salt", "AB1234");
    expect(r.body).toMatchObject({ identity: identity.toString("hex"), simulated: true, provider: null, label: "ID desk (no real check)", sandbox: false });
    expect(String(r.body.note)).toMatch(/^No real check was made/);
    const expiresAt = BigInt(T0) + 2_592_000n;
    expect(r.body.expires_at).toBe(expiresAt);
    // What the contract verifies: the desk's signature over exactly this account, contract, identity and expiry.
    const sig = Buffer.from(String(r.body.attestation), "hex");
    expect(deskKey.verify(attestationMessage(CONTRACT, PERSON, identity, expiresAt), sig)).toBe(true);
    expect(deskKey.verify(attestationMessage(CONTRACT, OTHER, identity, expiresAt), sig)).toBe(false);
    expect(recorded).toEqual([{ identity: identity.toString("hex"), account: PERSON, issuedAt: T0, expiresAt: Number(expiresAt) }]);
  });

  it("treats spellings of one number as one number", async () => {
    const { deps } = setup();
    const a = await attest(deps, { account: PERSON, document: "ng 1234.5678" }, who);
    const b = await attest(deps, { account: PERSON, document: "NG-1234-5678" }, who);
    expect(a.body.identity).toBe(b.body.identity);
  });

  it("refuses a missing account and a number of the wrong length, with the same words as before", async () => {
    const { deps, recorded } = setup();
    expect(await attest(deps, null, who)).toEqual({ status: 400, body: { error: "bad_request", message: "account is required" } });
    expect(await attest(deps, { account: "nope", document: "123456" }, who)).toMatchObject({ status: 400 });
    for (const document of ["123", "x".repeat(41), undefined, 5]) {
      const r = await attest(deps, { account: PERSON, document }, who);
      expect(r.status, String(document)).toBe(400);
      expect(r.body.message).toBe("Type an ID number of 4 to 40 characters. Make one up: nothing is checked.");
    }
    expect(recorded).toEqual([]);
  });

  it("holds one number to one account: another account, a withdrawn number, an account tied to another number", async () => {
    const hex = personIdentity("salt", "AB1234").toString("hex");
    expect(await attest(setup({ held: () => ({ owner: OTHER, revoked: false }) }).deps, { account: PERSON, document: "ab1234" }, who)).toMatchObject({ status: 409, body: { error: "identity_taken" } });
    expect(await attest(setup({ held: () => ({ owner: OTHER, revoked: true }) }).deps, { account: PERSON, document: "ab1234" }, who)).toMatchObject({ status: 403, body: { error: "identity_revoked" } });
    expect(await attest(setup({ mine: { identity: "cd".repeat(32) } }).deps, { account: PERSON, document: "ab1234" }, who)).toMatchObject({ status: 409, body: { error: "identity_taken" } });
    // The same account asking again for the same number is a renewal.
    expect((await attest(setup({ held: () => ({ owner: PERSON, revoked: false }), mine: { identity: hex } }).deps, { account: PERSON, document: "ab1234" }, who)).status).toBe(200);
  });

  it("lets a failing chain read fail the call, for the route to report", async () => {
    const { deps } = setup();
    deps.chain.getIdentity = async () => {
      throw new Error("rpc down");
    };
    await expect(attest(deps, { account: PERSON, document: "ab1234" }, who)).rejects.toThrow("rpc down");
  });
});

describe("a provider desk", () => {
  it("wants a selfie as well as the number, and says so", async () => {
    const { deps } = setup({ provider: dojahProvider({ appId: "a", secret: "s", env: "sandbox" }) });
    const r = await attest(deps, { account: PERSON, document: GOOD }, who);
    expect(r).toEqual({ status: 400, body: { error: "bad_request", message: "The ID desk needs a selfie as well as your NIN." } });
  });

  it("signs only after the provider confirms the person, makes the fingerprint from the confirmed number, and keeps nothing else", async () => {
    await withFake(async (base) => {
      const s = setup();
      const logs: string[] = [];
      s.deps.provider = provider(base, logs);
      s.deps.log = (l) => logs.push(l);
      const r = await attest(s.deps, { account: PERSON, document: "701 234-56789", selfie: SELFIE }, who);
      expect(r.status).toBe(200);
      const identity = personIdentity("salt", GOOD);
      expect(r.body).toMatchObject({ identity: identity.toString("hex"), provider: "dojah", label: "Fake Dojah (local test server)", sandbox: true, simulated: true });
      expect(String(r.body.note)).toMatch(/sandbox or a fake/);
      const sig = Buffer.from(String(r.body.attestation), "hex");
      expect(deskKey.verify(attestationMessage(CONTRACT, PERSON, identity, BigInt(T0) + 2_592_000n), sig)).toBe(true);
      // What is kept: the fingerprint, the account and two dates. Not the number, not the picture, not a name.
      expect(s.recorded).toHaveLength(1);
      const everything = json(s.recorded) + json(r.body) + logs.join("\n");
      for (const pii of [GOOD, SELFIE_B64.slice(0, 40), "JOHN", "MUSA", FAKE_SECRET]) expect(everything, pii).not.toContain(pii);
    });
  });

  it("signs nothing, records nothing and says nothing about who holds a number when the provider refuses", async () => {
    await withFake(async (base) => {
      const s = setup({ held: () => ({ owner: OTHER, revoked: false }) });
      s.deps.provider = provider(base);
      for (const nin of ["70000000001", "70999999999", "70000000402"]) {
        const r = await attest(s.deps, { account: PERSON, document: nin, selfie: SELFIE }, who);
        expect(r.status, nin).toBeGreaterThanOrEqual(422);
        expect(r.body.attestation).toBeUndefined();
        expect(String(r.body.message)).not.toMatch(/already belongs/);
      }
      expect(s.recorded).toEqual([]);
      expect(s.reads.identity).toBe(0); // the chain was not even asked
    });
  });

  it("then holds a confirmed person to one account: another account's number, a withdrawn number", async () => {
    await withFake(async (base) => {
      const taken = setup({ held: () => ({ owner: OTHER, revoked: false }) });
      taken.deps.provider = provider(base);
      expect(await attest(taken.deps, { account: PERSON, document: GOOD, selfie: SELFIE }, who)).toMatchObject({ status: 409, body: { error: "identity_taken" } });
      const gone = setup({ held: () => ({ owner: OTHER, revoked: true }) });
      gone.deps.provider = provider(base);
      expect(await attest(gone.deps, { account: PERSON, document: GOOD, selfie: SELFIE }, who)).toMatchObject({ status: 403, body: { error: "identity_revoked" } });
      expect(taken.recorded.concat(gone.recorded)).toEqual([]);
    });
  });

  it("asks the provider only a few times an hour for one account or one address, and does not ask at all once the limit is reached", async () => {
    const spy = vi.fn(async () => new Response(JSON.stringify({ entity: { selfie_verification: { match: false, confidence_value: 10 } } }), { status: 200 }));
    const p = dojahProvider({ appId: "a", secret: "s", env: "sandbox", fetchImpl: spy as unknown as typeof fetch });
    const s = setup({ provider: p, limit: { perAccount: slidingLimiter(2, 3_600_000), perAddress: slidingLimiter(100, 3_600_000) } });
    const attempt = () => attest(s.deps, { account: PERSON, document: GOOD, selfie: SELFIE }, who);
    expect((await attempt()).status).toBe(422);
    expect((await attempt()).status).toBe(422);
    expect(await attempt()).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(spy).toHaveBeenCalledTimes(2);
    // Another account from the same address is counted against the address.
    const byAddress = setup({ provider: p, limit: { perAccount: slidingLimiter(100, 3_600_000), perAddress: slidingLimiter(1, 3_600_000) } });
    expect((await attest(byAddress.deps, { account: PERSON, document: GOOD, selfie: SELFIE }, who)).status).toBe(422);
    expect((await attest(byAddress.deps, { account: OTHER, document: GOOD, selfie: SELFIE }, who)).status).toBe(429);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("keeps this server's own simulated checkers on the simulated desk, because they are not people, but only with the server's own token", async () => {
    const spy = vi.fn(async () => new Response("{}", { status: 200 }));
    const s = setup({ provider: dojahProvider({ appId: "a", secret: "s", env: "sandbox", fetchImpl: spy as unknown as typeof fetch }) });
    const asChecker = await attest(s.deps, { account: SIM, document: "simulated-checker-A" }, { who: "127.0.0.1", internal: true });
    expect(asChecker.status).toBe(200);
    expect(asChecker.body).toMatchObject({ simulated: true, provider: null, label: "ID desk (no real check)" });
    // Without the token, or for anyone else, the provider is in charge.
    expect((await attest(s.deps, { account: SIM, document: "simulated-checker-A" }, { who: "1.2.3.4", internal: false })).status).toBe(400);
    expect((await attest(s.deps, { account: PERSON, document: "simulated-checker-A" }, { who: "127.0.0.1", internal: true })).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("a stack for the scenarios", () => {
  it("leaves out every ID desk setting, chooses the simulated desk and keeps the rest", () => {
    const env = simulatedDeskEnv({ PATH: "/bin", HOME: "/h", ID_DESK: "dojah", DOJAH_APP_ID: "a", DOJAH_SECRET_KEY: "s", DOJAH_ENV: "production", DOJAH_BASE_URL: "http://x" });
    expect(env).toEqual({ PATH: "/bin", HOME: "/h", ID_DESK: "simulated" });
    expect(simulatedDeskEnv({}).ID_DESK).toBe("simulated");
    // And the API reads that as the simulated desk, with nothing to warn about.
    expect(deskFromEnv(env)).toEqual({ provider: null, problems: [], warnings: [] });
  });
});
