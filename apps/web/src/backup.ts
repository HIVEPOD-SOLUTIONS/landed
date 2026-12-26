// A copy of a checker's sealed answer that survives losing the device (docs/RECOVERY.md, "A sealed answer"). The answer, its salt and its
// photo are kept in this browser until both checkers have sealed; a lost phone used to lose them, and an answer that is never opened costs
// the stake. Two ways to get it back:
//
//   1. AN ENCRYPTED COPY ON THE SERVER. When the passkey signs the seal, the same tap returns a secret (WebAuthn "prf"), which only that
//      passkey can make again. The record is encrypted with a key made from it and the check, and the server keeps the ciphertext. The server
//      cannot read it; nobody can without the passkey. A passkey that syncs (iCloud Keychain, Google Password Manager) gives the same secret
//      on the new device; a different passkey of the same account gives a different secret and cannot open it. Not every passkey can make
//      the secret: then there is no copy, and the page says so.
//   2. A SAVED COPY. A text file the person keeps. It holds the answer, the salt and the photo in the clear, so whoever reads it before the
//      answer is opened could tell what was sealed. Keep it private, and use it only for this.

import { fromHex, type SealedAnswer } from "./sealed";

const te = new TextEncoder();
const td = new TextDecoder();
const b64 = (b: Uint8Array): string => btoa(Array.from(b, (x) => String.fromCharCode(x)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string): Uint8Array => {
  const p = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(p + "=".repeat((4 - (p.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

async function keyFor(secret: Uint8Array, account: string, checkId: string): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", secret as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: te.encode(`landed.sealed.v1|${account}|${checkId}`) }, ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const aad = (account: string, checkId: string): BufferSource => te.encode(`${account}|${checkId}`);

/** The record, encrypted for this account and check with a key made from the passkey's secret. A JSON string the server can keep and not read. */
export async function encryptSealed(secret: Uint8Array, account: string, checkId: string, record: SealedAnswer): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(account, checkId) }, await keyFor(secret, account, checkId), te.encode(JSON.stringify(record))));
  return JSON.stringify({ v: 1, iv: b64(iv), data: b64(data) });
}

/** What `encryptSealed` made, opened. Null when it is not a backup of this account's answer to this check, or the secret is another passkey's. */
export async function decryptSealed(secret: Uint8Array, account: string, checkId: string, blob: string): Promise<SealedAnswer | null> {
  try {
    const v = JSON.parse(blob) as { v?: unknown; iv?: unknown; data?: unknown };
    if (v.v !== 1 || typeof v.iv !== "string" || typeof v.data !== "string") return null;
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(v.iv) as BufferSource, additionalData: aad(account, checkId) }, await keyFor(secret, account, checkId), unb64(v.data) as BufferSource);
    return readRecord(JSON.parse(td.decode(plain)));
  } catch {
    return null;
  }
}

/** A record as it must be to be opened later: the answer, a 32-byte salt, the photo's hash and the photo. Anything else is refused. */
export function readRecord(v: unknown): SealedAnswer | null {
  const r = (v ?? null) as Partial<SealedAnswer> | null;
  if (!r || typeof r !== "object" || typeof r.yes !== "boolean") return null;
  if (typeof r.salt !== "string" || !/^[0-9a-f]{64}$/.test(r.salt) || typeof r.evidenceHash !== "string" || !/^[0-9a-f]{64}$/.test(r.evidenceHash)) return null;
  if (typeof r.photo !== "string" || !/^data:image\/(?:jpeg|png|webp);base64,/.test(r.photo)) return null;
  const g = r.reading;
  if (g !== undefined && !(g && Number.isInteger(g.latE6) && Number.isInteger(g.lonE6) && Number.isInteger(g.accuracyM))) return null;
  return { yes: r.yes, salt: r.salt, evidenceHash: r.evidenceHash, photo: r.photo, ...(g ? { reading: { latE6: g.latE6, lonE6: g.lonE6, accuracyM: g.accuracyM } } : {}) };
}

// ---------------------------------------------------------------- the saved copy

export const SAVED_COPY_PREFIX = "LANDED-SEALED-1";

/** The file a person keeps. The answer is in it in the clear: it says so. */
export function savedCopyText(account: string, checkId: string, record: SealedAnswer, made: Date): string {
  const body = b64(te.encode(JSON.stringify({ account, checkId, record })));
  return [
    "LANDED SEALED ANSWER",
    "====================",
    "",
    "This is your answer to one check, sealed on chain, with what is needed to open it. Keep it private until the answer has been opened:",
    "it holds your answer, the secret salt and your photo in the clear, and anyone who reads it could tell what you sealed.",
    "",
    `Account:   ${account}`,
    `Check:     ${checkId}`,
    `Saved:     ${made.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    "",
    'To use it: open the check on Be a checker on a device you are signed in on and press "Restore from a saved copy", then paste the line below',
    `(it starts with ${SAVED_COPY_PREFIX}).`,
    "",
    `${SAVED_COPY_PREFIX}:${body}`,
    "",
    "This is a TESTNET demo answer.",
    "",
  ].join("\n");
}

export type ParsedCopy = { ok: true; account: string; checkId: string; record: SealedAnswer } | { ok: false; reason: string };

/** Read a saved copy back from the line, or the whole file. */
export function parseSavedCopy(text: string): ParsedCopy {
  const at = text.indexOf(`${SAVED_COPY_PREFIX}:`);
  if (at < 0) return { ok: false, reason: `That is not a saved copy. Paste the line that starts with ${SAVED_COPY_PREFIX}.` };
  const body = text.slice(at + SAVED_COPY_PREFIX.length + 1).split(/\s+/)[0] ?? "";
  try {
    const v = JSON.parse(td.decode(unb64(body))) as { account?: unknown; checkId?: unknown; record?: unknown };
    const record = readRecord(v.record);
    if (typeof v.account !== "string" || typeof v.checkId !== "string" || !/^[0-9a-f]{64}$/.test(v.checkId) || !record) return { ok: false, reason: "The saved copy is damaged or cut short. Paste the whole line." };
    return { ok: true, account: v.account, checkId: v.checkId, record };
  } catch {
    return { ok: false, reason: "The saved copy is damaged or cut short. Paste the whole line." };
  }
}

/** Does this record open the answer sealed on chain? The contract checks the same hash; checking here spares a person a penalty for a wrong file. */
export function matchesCommitment(record: SealedAnswer, commitment: string, hash: (record: SealedAnswer, salt: Uint8Array) => string): boolean {
  return hash(record, fromHex(record.salt)) === commitment;
}
