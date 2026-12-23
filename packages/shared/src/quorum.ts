// Collecting a quorum of attestor signatures.
//
// Every attestor checks the bank/chain independently and signs the SAME message.
// The contract wants one signature slot per registered attestor key (all zeros =
// did not sign) and at least `threshold` valid ones. This asks every attestor,
// keeps the largest group that signed identical content, and fills the slots.

export interface QuorumArgs {
  urls: string[];
  path: string; // e.g. "/attest"
  body: unknown;
  /** Field that carries the signed message in a response: "attestation", "funding" or "stray". */
  field: string;
  /** Registered attestor public keys (raw, hex), in on-chain slot order. */
  keys: string[];
  threshold: number;
  timeoutMs?: number;
}

export type QuorumResult<M> =
  | { ok: true; message: M; signatures: Buffer[]; signers: number }
  | { ok: false; refused: string; message: string };

interface Reply {
  signer?: string;
  signature?: string;
  refused?: string;
  message?: string;
  [k: string]: unknown;
}

export async function collectQuorum<M = any>(a: QuorumArgs): Promise<QuorumResult<M>> {
  const replies = await Promise.all(
    a.urls.map(async (u): Promise<Reply | null> => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), a.timeoutMs ?? 8000);
      try {
        const r = await fetch(`${u}${a.path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a.body), signal: ctl.signal });
        return (await r.json()) as Reply;
      } catch {
        return null; // an attestor that is down simply does not sign
      } finally {
        clearTimeout(t);
      }
    }),
  );
  // Group signers by the exact message they signed.
  const groups = new Map<string, { message: M; sigs: Map<number, Buffer> }>();
  let firstRefusal: Reply | null = null;
  for (const r of replies) {
    if (!r) continue;
    if (r.refused) {
      firstRefusal ??= r;
      continue;
    }
    const msg = r[a.field];
    if (!msg || typeof r.signature !== "string" || typeof r.signer !== "string") continue;
    const slot = a.keys.indexOf(r.signer);
    if (slot < 0) continue; // not a registered attestor: ignore
    const key = JSON.stringify(msg);
    const g = groups.get(key) ?? { message: msg as M, sigs: new Map() };
    g.sigs.set(slot, Buffer.from(r.signature, "hex"));
    groups.set(key, g);
  }
  let best: { message: M; sigs: Map<number, Buffer> } | null = null;
  for (const g of groups.values()) if (!best || g.sigs.size > best.sigs.size) best = g;
  if (best && best.sigs.size >= a.threshold) {
    const signatures = a.keys.map((_k, i) => best!.sigs.get(i) ?? Buffer.alloc(64));
    return { ok: true, message: best.message, signatures, signers: best.sigs.size };
  }
  if (firstRefusal) return { ok: false, refused: String(firstRefusal.refused), message: String(firstRefusal.message ?? "") };
  return { ok: false, refused: "no_quorum", message: `only ${best?.sigs.size ?? 0} of the required ${a.threshold} attestors signed` };
}

/** Wire form of a signature slot list (hex strings; all-zero = empty). */
export const slotsToHex = (s: Buffer[]): string[] => s.map((b) => b.toString("hex"));
export const slotsFromHex = (h: string[]): Buffer[] => h.map((x) => Buffer.from(x, "hex"));

/**
 * For endpoints that return a LIST of signed messages (stray refunds): every
 * attestor returns its own list, and each message is combined separately.
 */
export async function collectQuorumMany<M = any>(a: Omit<QuorumArgs, "field"> & { listField: string; itemField: string }): Promise<{ message: M; signatures: Buffer[] }[]> {
  const replies = await Promise.all(
    a.urls.map(async (u): Promise<any | null> => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), a.timeoutMs ?? 8000);
      try {
        const r = await fetch(`${u}${a.path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a.body ?? {}), signal: ctl.signal });
        return await r.json();
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    }),
  );
  const groups = new Map<string, { message: M; sigs: Map<number, Buffer> }>();
  for (const r of replies) {
    if (!r || typeof r.signer !== "string" || !Array.isArray(r[a.listField])) continue;
    const slot = a.keys.indexOf(r.signer);
    if (slot < 0) continue;
    for (const item of r[a.listField]) {
      const key = JSON.stringify(item[a.itemField]);
      const g = groups.get(key) ?? { message: item[a.itemField] as M, sigs: new Map() };
      g.sigs.set(slot, Buffer.from(item.signature, "hex"));
      groups.set(key, g);
    }
  }
  return [...groups.values()]
    .filter((g) => g.sigs.size >= a.threshold)
    .map((g) => ({ message: g.message, signatures: a.keys.map((_k, i) => g.sigs.get(i) ?? Buffer.alloc(64)) }));
}
