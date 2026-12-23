import { afterEach, describe, expect, it, vi } from "vitest";
import { collectQuorum, collectQuorumMany } from "../src/index.js";

const keys = ["aa".repeat(32), "bb".repeat(32), "cc".repeat(32)];
const urls = ["http://a", "http://b", "http://c"];
const sig = (n: number) => String(n).repeat(128).slice(0, 128);

/** Stub fetch: each url returns the given reply, or null to simulate an attestor that is down. */
function stub(replies: Record<string, unknown | null>) {
  vi.stubGlobal("fetch", async (u: string) => {
    const base = /^http:\/\/[a-z]/.exec(u)![0];
    const r = replies[base];
    if (r === null || r === undefined) throw new Error("connection refused");
    return { json: async () => r };
  });
}
const args = { urls, path: "/attest", body: {}, field: "attestation", keys, threshold: 2 };
const msg = { payout_id: "x", paid_at: "100" };

afterEach(() => vi.unstubAllGlobals());

describe("attestor quorum", () => {
  it("fills the signature slots by key index when enough attestors agree", async () => {
    stub({ "http://a": { attestation: msg, signature: sig(1), signer: keys[0] }, "http://b": null, "http://c": { attestation: msg, signature: sig(3), signer: keys[2] } });
    const r = await collectQuorum(args);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.signers).toBe(2);
      expect(r.signatures).toHaveLength(3);
      expect(r.signatures[0]!.toString("hex")).toBe(sig(1));
      expect(r.signatures[1]!.equals(Buffer.alloc(64))).toBe(true); // the attestor that is down leaves its slot empty
      expect(r.signatures[2]!.toString("hex")).toBe(sig(3));
    }
  });

  it("does not combine signatures over different messages", async () => {
    stub({
      "http://a": { attestation: msg, signature: sig(1), signer: keys[0] },
      "http://b": { attestation: { ...msg, paid_at: "101" }, signature: sig(2), signer: keys[1] },
      "http://c": null,
    });
    const r = await collectQuorum(args);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.refused).toBe("no_quorum");
  });

  it("ignores signers that are not registered attestors and counts nobody twice", async () => {
    stub({
      "http://a": { attestation: msg, signature: sig(1), signer: keys[0] },
      "http://b": { attestation: msg, signature: sig(2), signer: "dd".repeat(32) }, // not registered
      "http://c": { attestation: msg, signature: sig(3), signer: keys[0] }, // same key again
    });
    const r = await collectQuorum(args);
    expect(r.ok).toBe(false);
  });

  it("passes on the reason when attestors refuse", async () => {
    stub({ "http://a": { refused: "pending", message: "bank says pending" }, "http://b": { refused: "pending", message: "bank says pending" }, "http://c": null });
    const r = await collectQuorum(args);
    expect(r).toEqual({ ok: false, refused: "pending", message: "bank says pending" });
  });

  it("one honest attestor is not enough when the threshold is two", async () => {
    stub({ "http://a": { attestation: msg, signature: sig(1), signer: keys[0] }, "http://b": null, "http://c": null });
    expect((await collectQuorum(args)).ok).toBe(false);
  });

  it("combines lists of messages (stray refunds) one by one", async () => {
    const s1 = { tx_hash: "t1" };
    const s2 = { tx_hash: "t2" };
    stub({
      "http://a": { signer: keys[0], strays: [{ stray: s1, signature: sig(1) }, { stray: s2, signature: sig(1) }] },
      "http://b": { signer: keys[1], strays: [{ stray: s1, signature: sig(2) }] }, // does not know about t2
      "http://c": null,
    });
    const out = await collectQuorumMany({ urls, path: "/attest/strays", body: {}, listField: "strays", itemField: "stray", keys, threshold: 2 });
    expect(out.map((x) => (x.message as { tx_hash: string }).tx_hash)).toEqual(["t1"]); // t2 only has one signer
  });
});
