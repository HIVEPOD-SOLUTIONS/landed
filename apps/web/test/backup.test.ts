import { describe, expect, it } from "vitest";
import { decryptSealed, encryptSealed, matchesCommitment, parseSavedCopy, readRecord, savedCopyText, SAVED_COPY_PREFIX } from "../src/backup";
import { takePrf } from "../src/passkey";
import type { SealedAnswer } from "../src/sealed";

const ACCOUNT = "C".padEnd(56, "A");
const CHECK = "ab".repeat(32);
const record: SealedAnswer = {
  yes: true,
  salt: "01".repeat(32),
  evidenceHash: "02".repeat(32),
  photo: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ",
  reading: { latE6: 6_524_400, lonE6: 3_379_200, accuracyM: 20 },
};
const secret = (n: number): Uint8Array => new Uint8Array(32).fill(n);

describe("the encrypted copy of a sealed answer", () => {
  it("opens with the passkey's secret and gives back exactly what was sealed", async () => {
    const blob = await encryptSealed(secret(5), ACCOUNT, CHECK, record);
    expect(await decryptSealed(secret(5), ACCOUNT, CHECK, blob)).toEqual(record);
    // An answer with no reading comes back without one.
    const bare: SealedAnswer = { ...record };
    delete bare.reading;
    expect(await decryptSealed(secret(5), ACCOUNT, CHECK, await encryptSealed(secret(5), ACCOUNT, CHECK, bare))).toEqual(bare);
  });

  it("holds nothing readable: the answer, the salt and the photo are not in it", async () => {
    const blob = await encryptSealed(secret(5), ACCOUNT, CHECK, record);
    for (const piece of [record.salt, record.evidenceHash, record.photo.slice(30), '"yes"', "true"]) expect(blob).not.toContain(piece);
    // A fresh nonce each time: the same answer encrypted twice does not look the same.
    expect(await encryptSealed(secret(5), ACCOUNT, CHECK, record)).not.toBe(blob);
  });

  it("does not open with another passkey's secret, for another check or for another account", async () => {
    const blob = await encryptSealed(secret(5), ACCOUNT, CHECK, record);
    expect(await decryptSealed(secret(6), ACCOUNT, CHECK, blob)).toBeNull();
    expect(await decryptSealed(secret(5), ACCOUNT, "cd".repeat(32), blob)).toBeNull();
    expect(await decryptSealed(secret(5), "C".padEnd(56, "B"), CHECK, blob)).toBeNull();
  });

  it("is refused when it was changed, cut or is not a backup at all", async () => {
    const blob = JSON.parse(await encryptSealed(secret(5), ACCOUNT, CHECK, record)) as { v: number; iv: string; data: string };
    const flipped = { ...blob, data: `${blob.data.slice(0, 10)}${blob.data[10] === "A" ? "B" : "A"}${blob.data.slice(11)}` };
    for (const bad of [JSON.stringify(flipped), JSON.stringify({ ...blob, data: blob.data.slice(0, -8) }), JSON.stringify({ ...blob, v: 2 }), JSON.stringify({ v: 1 }), "nope", "", "null"]) {
      expect(await decryptSealed(secret(5), ACCOUNT, CHECK, bad), bad.slice(0, 30)).toBeNull();
    }
  });
});

describe("what counts as a sealed answer", () => {
  it("needs the answer, a 32-byte salt and photo hash, and a picture", () => {
    expect(readRecord(record)).toEqual(record);
    for (const bad of [null, "x", {}, { ...record, yes: "yes" }, { ...record, salt: "01" }, { ...record, salt: "zz".repeat(32) }, { ...record, evidenceHash: "02".repeat(31) }, { ...record, photo: "http://x/y.jpg" }, { ...record, photo: "data:text/html;base64,PGI+" }, { ...record, reading: { latE6: 1.5, lonE6: 2, accuracyM: 3 } }]) {
      expect(readRecord(bad), JSON.stringify(bad)?.slice(0, 50)).toBeNull();
    }
    // Extra fields are dropped, not kept.
    expect(readRecord({ ...record, note: "x" })).toEqual(record);
  });
});

describe("the saved copy", () => {
  const text = savedCopyText(ACCOUNT, CHECK, record, new Date(Date.UTC(2026, 11, 26, 18, 5)));

  it("is a file with one line a person pastes back, and it says it holds the answer in the clear", () => {
    expect(text.split("\n").some((l) => l.startsWith(`${SAVED_COPY_PREFIX}:`))).toBe(true);
    expect(text).toContain(`Account:   ${ACCOUNT}`);
    expect(text).toContain(`Check:     ${CHECK}`);
    expect(text).toContain("Saved:     2026-12-26 18:05 UTC");
    expect(text).toMatch(/in the clear/);
    expect(text).toMatch(/TESTNET/);
    expect(text).not.toMatch(/undefined|NaN|\[object/);
  });

  it("is read back whole from the line, or from the whole file, even with the text around it", () => {
    const line = text.split("\n").find((l) => l.startsWith(SAVED_COPY_PREFIX))!;
    expect(parseSavedCopy(line)).toEqual({ ok: true, account: ACCOUNT, checkId: CHECK, record });
    expect(parseSavedCopy(text)).toEqual({ ok: true, account: ACCOUNT, checkId: CHECK, record });
    expect(parseSavedCopy(`here you go:\n${line}\nthanks`)).toMatchObject({ ok: true });
  });

  it("is refused, with a reason, when it is not one or is damaged", () => {
    const line = text.split("\n").find((l) => l.startsWith(SAVED_COPY_PREFIX))!;
    for (const bad of ["hello", `${SAVED_COPY_PREFIX}:`, `${SAVED_COPY_PREFIX}:!!!`, line.slice(0, line.length - 30), line.replace("LANDED", "LANDEX")]) {
      const r = parseSavedCopy(bad);
      expect(r.ok, bad.slice(0, 30)).toBe(false);
    }
  });
});

describe("checking a restored answer against what was sealed", () => {
  it("accepts the answer whose hash is the commitment and refuses any other", () => {
    const hash = (r: SealedAnswer) => (r.yes ? "aa".repeat(32) : "bb".repeat(32));
    expect(matchesCommitment(record, "aa".repeat(32), hash)).toBe(true);
    expect(matchesCommitment({ ...record, yes: false }, "aa".repeat(32), hash)).toBe(false);
  });
});

describe("the passkey's secret, held for a moment", () => {
  it("is nothing when no signature has returned one", () => {
    expect(takePrf("some-credential")).toBeNull();
  });
});
