// npm run fake-dojah
//
// A FAKE Dojah, on this computer, so the ID desk can be tried without a Dojah account. It is NOT Dojah and checks nothing real.
// It answers POST /api/v1/kyc/nin/verify in the shape Dojah documents (an `entity` with `selfie_verification.match` and
// `confidence_value`) and refuses the way Dojah documents (401 for wrong credentials, 400 for a bad body, 404 for an unknown NIN,
// 402, 424, 429 and 5xx). What the real sandbox does with a selfie is not documented, so this does not copy that.
//
// Which NIN gives which answer (made up here, not Dojah's):
//   70123456780 .. 70123456789   a match, score 99.81  (70123456789 is the NIN Dojah documents for its sandbox)
//   70000000001                  no match, score 38.5
//   70000000000                  an answer with no selfie_verification (the desk must refuse to guess)
//   70000000402 / 424 / 429 / 500  the status of that name
//   any other 11 digits          404, no record
//
// Start Landed against it (the secret and app id are the two below, or set FAKE_DOJAH_APP_ID and FAKE_DOJAH_SECRET):
//   ID_DESK=dojah DOJAH_APP_ID=fake-app-id DOJAH_SECRET_KEY=fake-secret-key DOJAH_BASE_URL=http://127.0.0.1:4591 ./landed start

import { createServer, type IncomingMessage, type Server } from "node:http";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const FAKE_APP_ID = "fake-app-id";
export const FAKE_SECRET = "fake-secret-key";

export interface FakeDojahOptions {
  appId?: string;
  secret?: string;
  /** Called with what arrived, so a test can check it. The selfie is cut short here. */
  seen?: (r: { method: string; url: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> | null }) => void;
}

const answer = (status: number, json: unknown) => ({ status, json });

export function createFakeDojah(o: FakeDojahOptions = {}): Server {
  const appId = o.appId ?? FAKE_APP_ID;
  const secret = o.secret ?? FAKE_SECRET;
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      let body: Record<string, unknown> | null = null;
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (v && typeof v === "object" && !Array.isArray(v)) body = v as Record<string, unknown>;
      } catch {
        /* not JSON */
      }
      o.seen?.({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });

      const out = (() => {
        if (req.method !== "POST" || req.url !== "/api/v1/kyc/nin/verify") return answer(404, { error: "no such endpoint on this fake" });
        const auth = req.headers.authorization ?? "";
        // Dojah wants the key as it is: "Bearer <key>" is a 401.
        if (auth !== secret || req.headers.appid !== appId) return answer(401, { error: "Unauthorized" });
        if (!body) return answer(400, { error: "body must be JSON" });
        const nin = body.nin;
        const selfie = body.selfie_image;
        const threshold = body.threshold === undefined ? 90 : body.threshold;
        if (typeof nin !== "string" || !/^\d{11}$/.test(nin)) return answer(400, { error: "nin must be 11 digits" });
        if (typeof selfie !== "string" || selfie === "" || selfie.startsWith("data:") || !/^[A-Za-z0-9+/]+={0,2}$/.test(selfie)) return answer(400, { error: "selfie_image must be base64 without a data: prefix" });
        if (typeof threshold !== "number" || threshold < 50 || threshold > 100) return answer(400, { error: "threshold must be 50 to 100" });

        const entity = (score: number) => ({ entity: { nin: `${nin[0]}*****${nin.slice(-5)}`, firstname: "JOHN", surname: "MUSA", gender: "m", birthdate: "10-06-1983", selfie_verification: { confidence_value: score, match: score >= threshold } } });
        if (/^7012345678\d$/.test(nin)) return answer(200, entity(99.81));
        if (nin === "70000000001") return answer(200, entity(38.5));
        if (nin === "70000000000") return answer(200, { entity: { nin: "7*****00000", firstname: "JOHN", surname: "MUSA" } });
        const status = ({ "70000000402": 402, "70000000424": 424, "70000000429": 429, "70000000500": 500 } as Record<string, number>)[nin];
        if (status) return answer(status, { error: `the fake answers ${status} for this NIN` });
        return answer(404, { error: "No record found for that NIN" });
      })();
      res.writeHead(out.status, { "content-type": "application/json" });
      res.end(JSON.stringify(out.json));
    });
  });
}

// Run directly (npm run fake-dojah), not when a test imports createFakeDojah.
const direct = (() => {
  try {
    return process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (direct) {
  const port = Number(process.env.FAKE_DOJAH_PORT ?? 4591);
  const appId = process.env.FAKE_DOJAH_APP_ID ?? FAKE_APP_ID;
  const secret = process.env.FAKE_DOJAH_SECRET ?? FAKE_SECRET;
  createFakeDojah({ appId, secret }).listen(port, "127.0.0.1", () => {
    console.log("FAKE DOJAH (not Dojah: it checks nothing real)");
    console.log(`listening on http://127.0.0.1:${port}\n`);
    console.log("In another terminal, start Landed against it:\n");
    console.log(`  ID_DESK=dojah DOJAH_APP_ID=${appId} DOJAH_SECRET_KEY=${secret} DOJAH_BASE_URL=http://127.0.0.1:${port} ./landed start\n`);
    console.log("Then Be a checker, NIN 70123456789 (a match) or 70000000001 (no match), and take a selfie.");
  });
}
