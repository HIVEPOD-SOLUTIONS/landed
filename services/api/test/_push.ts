// Shared by the push tests: the browser's side of RFC 8291, written from the RFC and not from webpush.ts.

import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import { expect } from "vitest";

/** What a browser does with a push body it receives: the message it was sent. */
export function decrypt(body: Buffer, uaPrivate: Buffer, authSecret: Buffer): Buffer {
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idLen = body[20]!;
  const senderPublic = body.subarray(21, 21 + idLen);
  const record = body.subarray(21 + idLen);
  expect(record.length).toBeLessThanOrEqual(rs);
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(uaPrivate);
  const shared = ua.computeSecret(senderPublic);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), senderPublic]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(record.subarray(record.length - 16));
  const plain = Buffer.concat([d.update(record.subarray(0, record.length - 16)), d.final()]);
  // Padding is zeros after a delimiter: 0x02 marks the last record.
  let end = plain.length;
  while (end > 0 && plain[end - 1] === 0) end--;
  expect(plain[end - 1]).toBe(2);
  return plain.subarray(0, end - 1);
}
