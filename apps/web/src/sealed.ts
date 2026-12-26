// What a checker's phone keeps between sealing an answer and opening it: the answer,
// the secret salt and the photo. It stays on this device until both checkers have
// sealed, so nobody, not even the Landed server, can see the answer early.

const KEY = "landed.sealed.v1";

export interface SealedAnswer {
  yes: boolean;
  /** hex */
  salt: string;
  /** hex SHA-256 of the photo */
  evidenceHash: string;
  /** The photo as a data: URL. */
  photo: string;
  /** Where the checker said it was, sealed with the answer: millionths of a degree and metres (accuracy 0: none). */
  reading?: { latE6: number; lonE6: number; accuracyM: number };
}

const key = (account: string, checkId: string) => `${KEY}:${account}:${checkId}`;

/** Returns false if the device cannot keep it (for example a private window with storage blocked). */
export function saveSealed(account: string, checkId: string, v: SealedAnswer): boolean {
  try {
    localStorage.setItem(key(account, checkId), JSON.stringify(v));
    return localStorage.getItem(key(account, checkId)) !== null;
  } catch {
    return false;
  }
}

export function loadSealed(account: string, checkId: string): SealedAnswer | null {
  try {
    const v = localStorage.getItem(key(account, checkId));
    return v ? (JSON.parse(v) as SealedAnswer) : null;
  } catch {
    return null;
  }
}

/** A note that an encrypted copy of this answer was kept by the server (backup.ts), so the page can say so. It holds no secret. */
const backedKey = (account: string, checkId: string) => `landed.sealed.backed.v1:${account}:${checkId}`;
export function markBackedUp(account: string, checkId: string): void {
  try {
    localStorage.setItem(backedKey(account, checkId), "1");
  } catch {
    /* only the page's note is lost */
  }
}
export function wasBackedUp(account: string, checkId: string): boolean {
  try {
    return localStorage.getItem(backedKey(account, checkId)) === "1";
  } catch {
    return false;
  }
}

export function dropSealed(account: string, checkId: string): void {
  try {
    localStorage.removeItem(backedKey(account, checkId));
    localStorage.removeItem(key(account, checkId));
  } catch {
    /* nothing to drop */
  }
}

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const fromHex = (h: string): Uint8Array => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

export function dataUrlBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}
