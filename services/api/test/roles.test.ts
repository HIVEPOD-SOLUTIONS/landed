import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { rolesOf, type RolesChain, type RolesState } from "../src/roles.js";

/** A key pair as the state folder holds it: with a secret that must never be shown. */
const kp = () => {
  const k = Keypair.random();
  return { public: k.publicKey(), secret: k.secret() };
};
const state = () => ({ contractId: "C".padEnd(56, "A"), admin: kp(), examiner: kp(), keeper: kp(), keeper2: kp(), sponsor: kp(), gateway: kp() });
const DESK = "ab".repeat(32);

/** A chain that answers each read from a table; a value that is an Error makes that read fail. */
function chainOf(answers: Record<string, unknown>, attester: string | null | Error = null): RolesChain {
  return {
    view: async <T>(method: string) => {
      const a = answers[method];
      if (a instanceof Error) throw a;
      return a as T;
    },
    getAttester: async () => {
      if (attester instanceof Error) throw attester;
      return attester;
    },
  };
}

describe("who holds each role", () => {
  it("reads the owner, examiner and desk from the contract, and the keepers, sponsor and gateway from this server's state", async () => {
    const s = state();
    const r = await rolesOf(chainOf({ get_owner: s.admin.public, get_examiner: s.examiner.public, get_upgrade_delay: 60n, get_pending_upgrade: undefined }, DESK), s, DESK);
    expect(r).toEqual({
      contract_id: s.contractId,
      owner: { address: s.admin.public, kind: "account", held_here: true },
      upgrade: { delay_seconds: 60, pending: false },
      examiner: { address: s.examiner.public, held_here: true },
      desk: { public_key: DESK, set_on_chain: true, simulated: true, label: "ID desk (no real check)", provider: null, held_here: true, recovery: false },
      keepers: [s.keeper.public, s.keeper2.public],
      sponsor: s.sponsor.public,
      gateway: s.gateway.public,
    });
  });

  it("says when the owner is a multisig account, or not a key this server holds", async () => {
    const s = state();
    const multisig = "C".padEnd(56, "B");
    const r = await rolesOf(chainOf({ get_owner: multisig, get_examiner: s.examiner.public, get_upgrade_delay: 3600, get_pending_upgrade: undefined }), s, DESK);
    expect(r.owner).toEqual({ address: multisig, kind: "contract", held_here: false });
    expect(r.upgrade.delay_seconds).toBe(3600);
    const other = await rolesOf(chainOf({ get_owner: Keypair.random().publicKey(), get_examiner: s.examiner.public, get_upgrade_delay: 60n }), s, DESK);
    expect(other.owner).toMatchObject({ kind: "account", held_here: false });
  });

  it("shows an announced upgrade as pending", async () => {
    const s = state();
    const r = await rolesOf(chainOf({ get_owner: s.admin.public, get_examiner: s.examiner.public, get_upgrade_delay: 60n, get_pending_upgrade: { wasm_hash: "x" } }), s, DESK);
    expect(r.upgrade).toEqual({ delay_seconds: 60, pending: true });
  });

  it("falls back to the desk this server holds when the contract has none, and says so", async () => {
    const s = state();
    const none = await rolesOf(chainOf({ get_owner: s.admin.public, get_examiner: s.examiner.public, get_upgrade_delay: 60n }, null), s, DESK);
    expect(none.desk).toEqual({ public_key: DESK, set_on_chain: false, simulated: true, label: "ID desk (no real check)", provider: null, held_here: true, recovery: false });
    // The contract trusts a different desk key than the one this server holds.
    const foreign = await rolesOf(chainOf({ get_owner: s.admin.public, get_examiner: s.examiner.public, get_upgrade_delay: 60n }, "cd".repeat(32)), s, DESK);
    expect(foreign.desk).toEqual({ public_key: "cd".repeat(32), set_on_chain: true, simulated: true, label: "ID desk (no real check)", provider: null, held_here: false, recovery: false });
    // Where recovery by ID check is on, the desk entry says so: the desk's key can then start a recovery.
    const on = await rolesOf(chainOf({ get_owner: s.admin.public, get_examiner: s.examiner.public, get_upgrade_delay: 60n }, DESK), s, DESK, { simulated: true, label: "Fake Dojah (local test server)", provider: "dojah", recovery: true });
    expect(on.desk).toMatchObject({ provider: "dojah", recovery: true });
  });

  it("reports a read that fails as unknown and still answers with the rest", async () => {
    const s = state();
    const down = new Error("rpc down");
    const r = await rolesOf(chainOf({ get_owner: down, get_examiner: down, get_upgrade_delay: down, get_pending_upgrade: down }, down), s, DESK);
    expect(r.owner).toBeNull();
    expect(r.examiner).toBeNull();
    expect(r.upgrade).toEqual({ delay_seconds: null, pending: null });
    expect(r.desk.public_key).toBe(DESK);
    expect(r.keepers).toEqual([s.keeper.public, s.keeper2.public]);
    expect(r.sponsor).toBe(s.sponsor.public);
  });

  it("never carries a secret key", async () => {
    const s = state();
    const r = await rolesOf(chainOf({ get_owner: s.admin.public, get_examiner: s.examiner.public, get_upgrade_delay: 60n }, DESK), s, DESK);
    const text = JSON.stringify(r, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    for (const k of [s.admin, s.examiner, s.keeper, s.keeper2, s.sponsor, s.gateway]) expect(text).not.toContain(k.secret);
    expect(text).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });
});
