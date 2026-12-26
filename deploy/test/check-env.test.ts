import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../check-env.sh", import.meta.url));
const TEMPLATE = readFileSync(fileURLToPath(new URL("../vm.env.example", import.meta.url)), "utf8");

/** Run the checker on a file with this text (null: no file at all). */
function check(text: string | null): { status: number; out: string } {
  const file = join(mkdtempSync(join(tmpdir(), "landed-env-")), ".env.vm");
  if (text !== null) writeFileSync(file, text);
  const r = spawnSync("sh", [SCRIPT, file], { encoding: "utf8" });
  return { status: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}

const GOOD = "DOMAIN=landed.example.com\nCHECKER_TRAVEL_S=10\nEXAMINER_EVERY_S=0\n";

describe("deploy/check-env.sh", () => {
  it("accepts a file with a host name and the template's settings", () => {
    const r = check(GOOD);
    expect(r.status).toBe(0);
    expect(r.out).toContain("OK");
    expect(r.out).not.toMatch(/FAIL|WARN/);
  });

  it("accepts the shipped template once DOMAIN is filled in, and refuses it as it is", () => {
    expect(check(TEMPLATE.replace(/^DOMAIN=$/m, "DOMAIN=landed.example.com")).status).toBe(0);
    const empty = check(TEMPLATE);
    expect(empty.status).toBe(1);
    expect(empty.out).toMatch(/DOMAIN is missing or empty/);
  });

  it("explains what is wrong with a DOMAIN Caddy cannot use", () => {
    const cases: [string, RegExp][] = [
      ["https://landed.example.com", /scheme/],
      ["landed.example.com/", /slash/],
      ["landed.example.com:8443", /port/],
      ['"landed.example.com"', /character/],
      ["landed example.com", /character/],
      [".landed.example.com", /not a valid host name/],
      ["landed..example.com", /not a valid host name/],
      ["landed.example.com.", /not a valid host name/],
      ["203.0.113.7", /IP address.*sslip\.io/],
      ["", /missing or empty/],
    ];
    for (const [domain, why] of cases) {
      const r = check(`DOMAIN=${domain}\n`);
      expect(r.status, `DOMAIN=${domain}`).toBe(1);
      expect(r.out, `DOMAIN=${domain}`).toMatch(why);
    }
    expect(check("CHECKER_TRAVEL_S=10\n").out).toMatch(/DOMAIN is missing/);
  });

  it("warns, without failing, about localhost, and takes an IP address as a name only through sslip.io", () => {
    const r = check("DOMAIN=localhost\n");
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/localhost/);
    expect(check("DOMAIN=203.0.113.7.sslip.io\n").out).not.toMatch(/WARN|FAIL/);
    expect(check("DOMAIN=203-0-113-7.sslip.io\n").status).toBe(0);
  });

  it("uses the last line that sets a name, as the container does", () => {
    expect(check("DOMAIN=https://wrong\nDOMAIN=landed.example.com\n").status).toBe(0);
    expect(check("DOMAIN=landed.example.com\nDOMAIN=https://wrong\n").status).toBe(1);
  });

  it("catches Windows line endings", () => {
    const r = check("DOMAIN=landed.example.com\r\nCHECKER_TRAVEL_S=10\r\n");
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/Windows line endings/);
  });

  it("wants whole numbers, and does not treat an empty value as unset", () => {
    for (const bad of ["", "ten", "1.5", "-3", "10s"]) {
      const r = check(`${GOOD}CHECKER_DEPOSIT=${bad}\n`);
      expect(r.status, `CHECKER_DEPOSIT=${bad}`).toBe(1);
      expect(r.out).toMatch(/CHECKER_DEPOSIT must be a whole number/);
    }
    expect(check(`${GOOD}CHECKER_DEPOSIT=100\nUPGRADE_DELAY_S=60\n`).status).toBe(0);
    // A value is never echoed back.
    expect(check(`${GOOD}CHECKER_TRAVEL_S=hunter2\n`).out).not.toContain("hunter2");
  });

  it("wants PUBLIC_URL to be an https address with no path", () => {
    expect(check(`${GOOD}PUBLIC_URL=https://landed.example.com\n`).status).toBe(0);
    for (const bad of ["http://landed.example.com", "landed.example.com", "https://landed.example.com/", "https://landed.example.com/app", "https://"]) {
      expect(check(`${GOOD}PUBLIC_URL=${bad}\n`).status, bad).toBe(1);
    }
  });

  it("knows the push settings, and wants an address push services can reach and plain host names", () => {
    for (const ok of ["PUSH_SUBJECT=mailto:ops@example.com", "PUSH_SUBJECT=https://landed.example.com", "PUSH_EXTRA_HOSTS=push.example.org", "PUSH_EXTRA_HOSTS=a.example.org,b.example.org"]) {
      const r = check(`${GOOD}${ok}\n`);
      expect(r.status, ok).toBe(0);
      expect(r.out, ok).not.toMatch(/WARN|FAIL/);
    }
    for (const bad of ["PUSH_SUBJECT=", "PUSH_SUBJECT=ops@example.com", "PUSH_SUBJECT=mailto:", "PUSH_SUBJECT=http://landed.example.com", "PUSH_EXTRA_HOSTS=", "PUSH_EXTRA_HOSTS=https://push.example.org", "PUSH_EXTRA_HOSTS=a.example.org b.example.org"]) {
      expect(check(`${GOOD}${bad}\n`).status, bad).toBe(1);
    }
  });

  it("refuses the settings the image makes for itself", () => {
    for (const k of ["LANDED_STATE_DIR=/x", "API_PORT=4001", "API_HOST=127.0.0.1", "DEMO_MODE=false", "NODE_ENV=development", "KEEPER=0"]) {
      const r = check(`${GOOD}${k}\n`);
      expect(r.status, k).toBe(1);
      expect(r.out).toMatch(/set by the image/);
    }
  });

  it("warns about a setting Landed does not read", () => {
    const r = check(`${GOOD}STAFF_TOKEN=abc\n`);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/WARN\s+STAFF_TOKEN is not a setting Landed reads/);
    expect(r.out).not.toContain("abc");
  });

  it("refuses a key, and never prints it", () => {
    const key = `S${"A".repeat(54)}B`; // the shape of a Stellar secret key: S and 55 base32 characters
    for (const line of [`LANDED_KEY=${key}`, `X="${key}"`, `# note ${key}`]) {
      const r = check(`${GOOD}${line}\n`);
      expect(r.status, line).toBe(1);
      expect(r.out).toMatch(/look like a Stellar secret key/);
      expect(r.out).not.toContain("AAAAAAAAAA");
    }
    // A long word that is only SIMILAR is not a key: 56 characters but not all base32, or one character short.
    expect(check(`${GOOD}NOTE=S${"A".repeat(54)}\n`).out).not.toMatch(/secret key/);
    expect(check(`${GOOD}NOTE=S${"A".repeat(54)}1\n`).out).not.toMatch(/secret key/);
  });

  it("names the lines that are not KEY=VALUE", () => {
    const r = check("DOMAIN=landed.example.com\nthis is not a setting\n# a comment is fine\n\nexport X=1\n");
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/line\(s\) 2 5 are not KEY=VALUE/);
  });

  it("says so when there is no file", () => {
    const r = check(null);
    expect(r.status).toBe(2);
    expect(r.out).toMatch(/cannot be read/);
  });
});
