// The examiner. It asks hidden tests: checks about a place whose answer it already
// knows. A test goes through the same public API as any other check and looks the
// same on chain. Its `seal` commits to the known answer. Once the check is final,
// the examiner opens the seal on chain, and the contract penalises checkers who
// answered wrongly, even if they agreed with each other.
//
// TRUSTED in v1 (docs/TRUST.md): the examiner decides which checkers fail a test.
// It cannot change a real check's result, and it cannot turn a real check into a
// test afterwards, because a real check's seal is random.
//
// In the demo the known answer comes from the demo's made-up world, and tests are
// asked from a couple of fixed accounts. A real examiner would visit the place (or
// stage it) and rotate the accounts it asks from.

import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { DEMO_PLACES, DatabaseSync, demoPlace, testSealHash, type CheckView, type DemoPlace } from "@landed/shared";

export interface ExaminerDeps {
  dbPath: string;
  internalToken: string;
  fee: bigint;
  /** Ordinary-looking accounts to ask from: an address and a way to sign a transaction with it. */
  testers: { address: string; sign: (xdr: string, passphrase: string) => string }[];
  /** The same public API calls any requester's software makes. */
  draft: (body: Record<string, unknown>) => Promise<{ check_id: string }>;
  buildTx: (checkId: string, requester: string) => Promise<{ xdr: string; network_passphrase: string }>;
  submit: (signedXdr: string) => Promise<{ hash: string }>;
  getCheck: (idHex: string) => Promise<CheckView | null>;
  revealTest: (idHex: string, yes: boolean, salt: Buffer) => Promise<{ hash: string }>;
  pick?: () => DemoPlace;
  log?: (m: string) => void;
}

interface TestRow {
  check_id: string;
  yes: number;
  salt: string;
  state: "asked" | "opened" | "missed";
}

export function createExaminer(deps: ExaminerDeps) {
  const log = deps.log ?? ((m) => console.log(`[examiner] ${m}`));
  const db = new DatabaseSync(deps.dbPath);
  db.exec("CREATE TABLE IF NOT EXISTS tests (check_id TEXT PRIMARY KEY, yes INTEGER NOT NULL, salt TEXT NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL)");
  let asked = (db.prepare("SELECT COUNT(*) AS n FROM tests").get() as { n: number }).n;

  /** Ask one hidden test. `scenario` is a demo-only hint for how the simulated checkers should behave. */
  async function run(opts: { place_id?: string; scenario?: string } = {}): Promise<{ check_id: string }> {
    const place = demoPlace(opts.place_id) ?? deps.pick?.() ?? DEMO_PLACES[Math.floor(Math.random() * DEMO_PLACES.length)]!;
    const tester = deps.testers[asked % deps.testers.length]!;
    const id = randomBytes(32);
    const salt = randomBytes(32);
    const seal = testSealHash(id, place.truth, salt);
    // Keep the answer and the salt before anything is sent: without them the test can never be opened.
    db.prepare("INSERT INTO tests (check_id, yes, salt, state, created_at) VALUES (?,?,?,'asked',?)").run(id.toString("hex"), place.truth ? 1 : 0, salt.toString("hex"), Date.now());
    asked++;
    try {
      const d = await deps.draft({
        requester: tester.address,
        zone: place.zone,
        place: place.place,
        place_id: place.id,
        question: place.question,
        fee: deps.fee.toString(),
        consent: true,
        // A hidden test has to look like any check, so it sometimes draws privately and sometimes asks for a location.
        // (One the demo scripts, with a scenario, stays public: who is "first" is then the draw's own order.)
        ...(!opts.scenario && Math.random() < 0.4 ? { private: true } : {}),
        ...(Math.random() < 0.3 ? { location: { lat: place.lat, lon: place.lon, radius_m: 150 } } : {}),
        check_id: id.toString("hex"),
        seal: seal.toString("hex"),
        ...(opts.scenario ? { scenario: opts.scenario } : {}),
      });
      const tx = await deps.buildTx(d.check_id, tester.address);
      await deps.submit(tester.sign(tx.xdr, tx.network_passphrase));
    } catch (e) {
      db.prepare("UPDATE tests SET state = 'missed' WHERE check_id = ?").run(id.toString("hex"));
      throw e;
    }
    log(`asked a hidden test ${id.toString("hex").slice(0, 8)} (known answer kept sealed)`);
    return { check_id: id.toString("hex") };
  }

  /** Open every test whose check has ended. Must happen before the stakes are released. */
  async function tick(): Promise<void> {
    const rows = db.prepare("SELECT * FROM tests WHERE state = 'asked'").all() as unknown as TestRow[];
    for (const t of rows) {
      try {
        const c = await deps.getCheck(t.check_id);
        if (!c) continue; // not on chain (yet)
        if (c.status === "Refunded" || (c.status === "Final" && c.stakesReleased && !c.testRevealed)) {
          db.prepare("UPDATE tests SET state = 'missed' WHERE check_id = ?").run(t.check_id);
          log(`${t.check_id.slice(0, 8)}: ended with nothing to open (${c.status === "Refunded" ? "refunded" : "stakes already released"})`);
          continue;
        }
        if (c.status !== "Final") continue;
        if (!c.testRevealed) {
          const r = await deps.revealTest(t.check_id, t.yes === 1, Buffer.from(t.salt, "hex"));
          log(`${t.check_id.slice(0, 8)}: opened the hidden test, known answer ${t.yes === 1 ? "yes" : "no"} (${r.hash.slice(0, 10)}…)`);
        }
        db.prepare("UPDATE tests SET state = 'opened' WHERE check_id = ?").run(t.check_id);
      } catch (e) {
        log(`${t.check_id.slice(0, 8)}: ${e instanceof Error ? e.message.slice(0, 160) : e}`);
      }
    }
  }

  const app = new Hono();
  app.get("/health", (c) => c.json({ ok: true, role: "examiner" }));
  app.post("/run", async (c) => {
    if (c.req.header("authorization") !== `Bearer ${deps.internalToken}`) return c.json({ error: "forbidden" }, 403);
    const b = (await c.req.json().catch(() => ({}))) as { place_id?: string; scenario?: string };
    try {
      return c.json(await run(b), 201);
    } catch (e) {
      return c.json({ error: "failed", message: e instanceof Error ? e.message.slice(0, 240) : String(e) }, 502);
    }
  });

  return { app, run, tick, db };
}
