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

  it("warns, without failing, when a setting is on two lines, and shows the lines but never a value", () => {
    // Docker keeps the last one. An old key left above a new key is the usual way to get here.
    const r = check(`${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=sk-first-hunter1\n# QWEN_API_KEY=commented-hunter3\nQWEN_API_KEY=sk-second-hunter2\n`);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/WARN\s+QWEN_API_KEY is set on lines 5 7: the container uses the last one/);
    expect(r.out).not.toContain("hunter");
    // Three lines, and a second setting that is only set once.
    const three = check("DOMAIN=landed.example.com\nCHECKER_TRAVEL_S=7\nEXAMINER_EVERY_S=0\nCHECKER_TRAVEL_S=8\nCHECKER_TRAVEL_S=9\n");
    expect(three.status).toBe(0);
    expect(three.out).toMatch(/WARN\s+CHECKER_TRAVEL_S is set on lines 2 4 5: the container uses the last one/);
    expect(three.out).not.toMatch(/(DOMAIN|EXAMINER_EVERY_S) is set on lines/);
  });

  it("does not warn about a setting that is only set once, or only repeated in a comment", () => {
    expect(check(GOOD).out).not.toMatch(/is set on lines/);
    expect(check(`${GOOD}# CHECKER_TRAVEL_S=20\n`).out).not.toMatch(/is set on lines/);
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

  it("knows RECOVERY_DELAY_S, wants 60 to 2592000 whole seconds, and reads an empty value as not set", () => {
    for (const ok of ["60", "120", "172800", "2592000", ""]) {
      const r = check(`${GOOD}RECOVERY_DELAY_S=${ok}\n`);
      expect(r.status, `RECOVERY_DELAY_S=${ok}`).toBe(0);
      expect(r.out, ok).not.toMatch(/WARN|FAIL/);
    }
    for (const bad of ["59", "0", "2592001", "soon", "1.5", "-5", "2 days"]) {
      const r = check(`${GOOD}RECOVERY_DELAY_S=${bad}\n`);
      expect(r.status, `RECOVERY_DELAY_S=${bad}`).toBe(1);
      expect(r.out).toMatch(/RECOVERY_DELAY_S must be a whole number of seconds from 60 to 2592000/);
    }
  });

  describe("the ID desk", () => {
    const SECRET = "not-a-real-key-abc123XYZ";
    const DOJAH = `${GOOD}ID_DESK=dojah\nDOJAH_APP_ID=app-123\nDOJAH_SECRET_KEY=${SECRET}\n`;

    it("needs nothing for the simulated desk, which is the default, in any case it is spelled", () => {
      for (const line of ["", "ID_DESK=simulated\n", "ID_DESK=Simulated\n", "ID_DESK= simulated \n", "ID_DESK=\n"]) {
        const r = check(`${GOOD}${line}`);
        expect(r.status, line).toBe(0);
        expect(r.out, line).not.toMatch(/WARN|FAIL/);
      }
    });

    it("accepts a Dojah desk with an app id and a secret key, warns that a secret is in the file, and never prints a value", () => {
      for (const text of [DOJAH, DOJAH.replace("ID_DESK=dojah", "ID_DESK=DOJAH"), `${DOJAH}DOJAH_ENV=sandbox\nDOJAH_THRESHOLD=90\n`, `${DOJAH}DOJAH_THRESHOLD=50\n`, `${DOJAH}DOJAH_THRESHOLD=100\n`]) {
        const r = check(text);
        expect(r.status, text).toBe(0);
        expect(r.out).toMatch(/WARN\s+DOJAH_SECRET_KEY is in this file: keep the file readable by you only/);
        expect(r.out).not.toMatch(/FAIL/);
        expect(r.out).not.toContain(SECRET);
        expect(r.out).not.toContain("app-123");
      }
    });

    it("fails a Dojah desk without an app id or a secret key, or with one that has a space or a quote in it", () => {
      expect(check(`${GOOD}ID_DESK=dojah\n`).out).toMatch(/needs DOJAH_APP_ID[\s\S]*needs DOJAH_SECRET_KEY/);
      expect(check(`${GOOD}ID_DESK=dojah\nDOJAH_SECRET_KEY=${SECRET}\n`).out).toMatch(/needs DOJAH_APP_ID/);
      expect(check(`${GOOD}ID_DESK=dojah\nDOJAH_APP_ID=app-123\nDOJAH_SECRET_KEY=\n`).out).toMatch(/needs DOJAH_SECRET_KEY/);
      for (const bad of ["two words", `"${SECRET}"`, `'${SECRET}'`, "has\\backslash"]) {
        const r = check(`${GOOD}ID_DESK=dojah\nDOJAH_APP_ID=app-123\nDOJAH_SECRET_KEY=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out, bad).toMatch(/DOJAH_SECRET_KEY has a space, a quote or a backslash/);
        expect(r.out).not.toContain("backslash\n" + bad);
      }
    });

    it("fails an ID_DESK it does not know", () => {
      for (const bad of ["smile", "dojah2", "true", "dojah dojah"]) {
        const r = check(`${GOOD}ID_DESK=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out).toMatch(/ID_DESK must be simulated or dojah/);
      }
    });

    it("checks DOJAH_ENV, DOJAH_THRESHOLD and DOJAH_BASE_URL, and warns about production and a fake", () => {
      expect(check(`${DOJAH}DOJAH_ENV=prod\n`).out).toMatch(/DOJAH_ENV must be sandbox or production/);
      const prod = check(`${DOJAH}DOJAH_ENV=production\n`);
      expect(prod.status).toBe(0);
      expect(prod.out).toMatch(/WARN\s+DOJAH_ENV=production: real people's ID numbers and selfies would be sent to Dojah/);
      for (const bad of ["49", "101", "ninety", "", "-5", "9.5", "0"]) expect(check(`${DOJAH}DOJAH_THRESHOLD=${bad}\n`).status, `threshold ${bad}`).toBe(1);
      expect(check(`${DOJAH}DOJAH_THRESHOLD=ninety\n`).out).toMatch(/DOJAH_THRESHOLD must be a whole number from 50 to 100/);
      expect(check(`${DOJAH}DOJAH_BASE_URL=ftp://x\n`).out).toMatch(/DOJAH_BASE_URL must start with http/);
      const fake = check(`${DOJAH}DOJAH_BASE_URL=http://127.0.0.1:4591\n`);
      expect(fake.status).toBe(0);
      expect(fake.out).toMatch(/WARN\s+DOJAH_BASE_URL is set, which points the ID desk at a fake Dojah/);
      expect(check(`${DOJAH}DOJAH_BASE_URL=\n`).status).toBe(0); // empty means not set, as the API reads it
    });

    it("warns about a Dojah value that would be ignored, and does not judge it", () => {
      const r = check(`${GOOD}DOJAH_APP_ID=app-123\nDOJAH_SECRET_KEY=${SECRET}\nDOJAH_THRESHOLD=10\n`);
      expect(r.status).toBe(0);
      expect(r.out).toMatch(/WARN\s+DOJAH_APP_ID is set but ID_DESK is not dojah, so Landed ignores it/);
      expect(r.out).toMatch(/WARN\s+DOJAH_SECRET_KEY is set but ID_DESK is not dojah/);
      expect(r.out).not.toContain(SECRET);
      // An empty value is the same as leaving it out.
      expect(check(`${GOOD}DOJAH_APP_ID=\n`).out).not.toMatch(/WARN|FAIL/);
    });

    it("leaves the template's ID desk lines commented, and a template with them switched on but empty is refused", () => {
      const filled = TEMPLATE.replace(/^DOMAIN=$/m, "DOMAIN=landed.example.com");
      expect(check(filled).out).not.toMatch(/WARN|FAIL/);
      const on = filled.replace(/^# (ID_DESK=dojah|DOJAH_APP_ID=|DOJAH_SECRET_KEY=)/gm, "$1");
      const r = check(on);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/needs DOJAH_APP_ID/);
    });
  });

  describe("recovery by ID check", () => {
    const SECRET = "not-a-real-key-abc123XYZ";
    const DOJAH = `${GOOD}ID_DESK=dojah\nDOJAH_APP_ID=app-123\nDOJAH_SECRET_KEY=${SECRET}\n`;

    it("is off unless it is asked for, in any case it is spelled", () => {
      for (const line of ["", "ID_DESK_RECOVERY=off\n", "ID_DESK_RECOVERY=Off\n", "ID_DESK_RECOVERY=\n"]) {
        const r = check(`${GOOD}${line}`);
        expect(r.status, line).toBe(0);
        expect(r.out, line).not.toMatch(/WARN|FAIL/);
      }
    });

    it("is refused with the simulated desk: anyone could type an ID number and take over an account that opted in", () => {
      for (const text of [`${GOOD}ID_DESK_RECOVERY=on\n`, `${GOOD}ID_DESK=simulated\nID_DESK_RECOVERY=on\n`]) {
        const r = check(text);
        expect(r.status, text).toBe(1);
        expect(r.out).toMatch(/ID_DESK_RECOVERY=on needs ID_DESK=dojah/);
      }
    });

    it("is allowed with a Dojah desk, and says what that trusts: a sandbox protects nothing, production trusts the desk", () => {
      const sandbox = check(`${DOJAH}ID_DESK_RECOVERY=on\n`);
      expect(sandbox.status).toBe(0);
      expect(sandbox.out).toMatch(/WARN\s+ID_DESK_RECOVERY=on with a Dojah sandbox \(or a fake\) checks made-up data, so it protects nothing: for testing only/);
      const prod = check(`${DOJAH}DOJAH_ENV=production\nID_DESK_RECOVERY=ON\n`);
      expect(prod.status).toBe(0);
      expect(prod.out).toMatch(/WARN\s+ID_DESK_RECOVERY=on with DOJAH_ENV=production: whoever passes Dojah's check as an account's owner can start a recovery of it/);
      expect(sandbox.out + prod.out).not.toContain(SECRET);
    });

    it("refuses a value it does not know", () => {
      for (const bad of ["yes", "true", "1", "on off"]) {
        const r = check(`${GOOD}ID_DESK_RECOVERY=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out).toMatch(/ID_DESK_RECOVERY must be on or off/);
      }
    });

    it("is a setting Landed reads (no warning that it is unknown), and the template keeps it commented", () => {
      expect(check(`${DOJAH}ID_DESK_RECOVERY=on\n`).out).not.toMatch(/is not a setting Landed reads/);
      const filled = TEMPLATE.replace(/^DOMAIN=$/m, "DOMAIN=landed.example.com");
      expect(check(filled).out).not.toMatch(/WARN|FAIL/);
      expect(TEMPLATE).toMatch(/^# ID_DESK_RECOVERY=on$/m);
    });
  });

  describe("the Ask assistant", () => {
    const KEY = "sk-ant-not-a-real-key-abc123";
    const ON = `${GOOD}ASK_ASSISTANT=claude\nANTHROPIC_API_KEY=${KEY}\n`;

    it("needs nothing for the built-in rules, which are the default, in any case it is spelled", () => {
      for (const line of ["", "ASK_ASSISTANT=rules\n", "ASK_ASSISTANT=Rules\n", "ASK_ASSISTANT=off\n", "ASK_ASSISTANT=\n"]) {
        const r = check(`${GOOD}${line}`);
        expect(r.status, line).toBe(0);
        expect(r.out, line).not.toMatch(/WARN|FAIL/);
      }
    });

    it("accepts Claude with a key, warns that a key and what people type go out, and never prints the key", () => {
      for (const text of [ON, ON.replace("=claude", "=CLAUDE"), `${ON}ASSIST_MODEL=claude-haiku-5-5\n`, `${ON}ASSIST_MODEL=\n`]) {
        const r = check(text);
        expect(r.status, text).toBe(0);
        expect(r.out).toMatch(/WARN\s+ANTHROPIC_API_KEY is in this file: keep the file readable by you only/);
        expect(r.out).toMatch(/sent to Anthropic/);
        expect(r.out).not.toMatch(/FAIL/);
        expect(r.out).not.toContain(KEY);
      }
    });

    it("fails Claude without a key, or with one that has a space or a quote in it", () => {
      expect(check(`${GOOD}ASK_ASSISTANT=claude\n`).out).toMatch(/needs ANTHROPIC_API_KEY/);
      expect(check(`${GOOD}ASK_ASSISTANT=claude\nANTHROPIC_API_KEY=\n`).status).toBe(1);
      for (const bad of ["two words", `"${KEY}"`, `'${KEY}'`, "has\\backslash"]) {
        const r = check(`${GOOD}ASK_ASSISTANT=claude\nANTHROPIC_API_KEY=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out, bad).toMatch(/ANTHROPIC_API_KEY has a space, a quote or a backslash/);
      }
    });

    it("fails an ASK_ASSISTANT it does not know", () => {
      for (const bad of ["gpt", "claude2", "qwen2", "true", "claude claude"]) {
        const r = check(`${GOOD}ASK_ASSISTANT=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out).toMatch(/ASK_ASSISTANT must be rules, claude or qwen/);
      }
    });

    it("checks ASSIST_MODEL and ASSIST_BASE_URL, and warns about a fake Anthropic", () => {
      for (const bad of ["gpt-5", "claude-", "claude-opus 5", "Claude-Opus-5-5", "claude-opus-5-5!"]) {
        const r = check(`${ON}ASSIST_MODEL=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out, bad).toMatch(/ASSIST_MODEL must be a Claude model id/);
      }
      expect(check(`${ON}ASSIST_BASE_URL=ftp://x\n`).out).toMatch(/ASSIST_BASE_URL must start with http/);
      const fake = check(`${ON}ASSIST_BASE_URL=http://127.0.0.1:4592\n`);
      expect(fake.status).toBe(0);
      expect(fake.out).toMatch(/WARN\s+ASSIST_BASE_URL is set, which points the assistant at a fake Anthropic/);
    });

    it("warns about a key that would be ignored, and does not judge it", () => {
      const r = check(`${GOOD}ANTHROPIC_API_KEY=${KEY}\nASSIST_MODEL=gpt-5\n`);
      expect(r.status).toBe(0);
      expect(r.out).toMatch(/WARN\s+ANTHROPIC_API_KEY is set but ASK_ASSISTANT is not claude or qwen, so Landed ignores it/);
      expect(r.out).not.toContain(KEY);
      expect(check(`${GOOD}ANTHROPIC_API_KEY=\n`).out).not.toMatch(/WARN|FAIL/);
    });

    it("leaves the template's assistant lines commented, and a template with them switched on but empty is refused", () => {
      const filled = TEMPLATE.replace(/^DOMAIN=$/m, "DOMAIN=landed.example.com");
      expect(check(filled).out).not.toMatch(/WARN|FAIL/);
      const on = filled.replace(/^# (ASK_ASSISTANT=claude|ANTHROPIC_API_KEY=)/gm, "$1");
      const r = check(on);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/needs ANTHROPIC_API_KEY/);
    });
  });

  describe("the Ask assistant with Qwen", () => {
    const KEY = "sk-qwen-not-a-real-key-abc123";
    const ON = `${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=${KEY}\n`;

    it("accepts Qwen with a key, warns that a key and what people type go out, and never prints the key", () => {
      for (const text of [ON, ON.replace("=qwen", "=QWEN"), `${ON}ASSIST_MODEL=qwen3.7-plus\n`, `${ON}ASSIST_MODEL=qwen/qwen3-max\n`, `${ON}ASSIST_MODEL=\n`, `${GOOD}ASK_ASSISTANT=qwen\nDASHSCOPE_API_KEY=${KEY}\n`]) {
        const r = check(text);
        expect(r.status, text).toBe(0);
        expect(r.out).toMatch(/WARN\s+(QWEN|DASHSCOPE)_API_KEY is in this file: keep the file readable by you only/);
        expect(r.out).toMatch(/sent to Alibaba Cloud/);
        expect(r.out).not.toMatch(/FAIL/);
        expect(r.out).not.toContain(KEY);
      }
    });

    it("warns, without failing, when a QwenCloud key (sk-ws-) has no QwenCloud address, and never prints the key", () => {
      const cloud = "sk-ws-H.NOT-A-REAL-KEY-abc123";
      const SINGAPORE = "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1";
      const needsUrl = /WARN\s+QWEN_API_KEY looks like a QwenCloud key \(sk-ws-\.\.\.\), which works only at QwenCloud's address for the region it was made in: set QWEN_BASE_URL=https:\/\/ap-southeast-1\.maas\.qwencloudapi\.com\/compatible-mode\/v1 for Singapore/;
      for (const extra of ["", "QWEN_BASE_URL=\n", "QWEN_BASE_URL=https://dashscope-intl.aliyuncs.com/compatible-mode/v1\n", "QWEN_BASE_URL=https://evil.example/qwencloudapi.com/v1\n", "QWEN_BASE_URL=https://evilqwencloudapi.com/v1\n"]) {
        const r = check(`${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=${cloud}\n${extra}`);
        expect(r.status, extra).toBe(0);
        expect(r.out, extra).toMatch(needsUrl);
        expect(r.out).not.toContain(cloud);
        expect(r.out).not.toContain("NOT-A-REAL-KEY");
      }
      // The same key under Alibaba's own variable name.
      expect(check(`${GOOD}ASK_ASSISTANT=qwen\nDASHSCOPE_API_KEY=${cloud}\n`).out).toMatch(/WARN\s+DASHSCOPE_API_KEY looks like a QwenCloud key/);
      // At a QwenCloud address (any region, with or without a port or a trailing slash), or with another kind of key, nothing to say.
      for (const url of [SINGAPORE, `${SINGAPORE}/`, "https://eu-central-1.maas.qwencloudapi.com/compatible-mode/v1", "https://ap-southeast-1.maas.qwencloudapi.com:443/compatible-mode/v1"]) {
        const r = check(`${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=${cloud}\nQWEN_BASE_URL=${url}\n`);
        expect(r.status, url).toBe(0);
        expect(r.out, url).not.toMatch(/QwenCloud key/);
      }
      expect(check(ON).out).not.toMatch(/QwenCloud key/);
    });

    it("reads DASHSCOPE_API_KEY only when QWEN_API_KEY is empty, as Landed does", () => {
      expect(check(`${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=\nDASHSCOPE_API_KEY=${KEY}\n`).status).toBe(0);
      const r = check(`${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=two words\nDASHSCOPE_API_KEY=${KEY}\n`);
      expect(r.status).toBe(1); // QWEN_API_KEY wins, and it is not a key
      expect(r.out).toMatch(/QWEN_API_KEY has a space/);
    });

    it("fails Qwen without a key, or with one that has a space or a quote in it", () => {
      expect(check(`${GOOD}ASK_ASSISTANT=qwen\n`).out).toMatch(/needs QWEN_API_KEY/);
      expect(check(`${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=\nDASHSCOPE_API_KEY=\n`).status).toBe(1);
      for (const bad of ["two words", `"${KEY}"`, `'${KEY}'`, "has\\backslash"]) {
        const r = check(`${GOOD}ASK_ASSISTANT=qwen\nQWEN_API_KEY=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out, bad).toMatch(/QWEN_API_KEY has a space, a quote or a backslash/);
      }
    });

    it("checks ASSIST_MODEL and QWEN_BASE_URL", () => {
      for (const bad of ["has space", "-qwen", "qwen;rm", "qwen!", "x".repeat(81)]) {
        const r = check(`${ON}ASSIST_MODEL=${bad}\n`);
        expect(r.status, bad).toBe(1);
        expect(r.out, bad).toMatch(/ASSIST_MODEL must be a model id|longer than 80/);
      }
      for (const url of ["https://dashscope.aliyuncs.com/compatible-mode/v1", "https://ws-1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/", "https://openrouter.ai/api/v1", "https://example.com/a@b"]) {
        const r = check(`${ON}QWEN_BASE_URL=${url}\n`);
        expect(r.status, url).toBe(0);
        expect(r.out, url).not.toMatch(/FAIL/);
      }
      const refused: [string, RegExp][] = [
        ["http://example.com/v1", /must start with https/],
        ["http://127.0.0.1.evil.example/v1", /must start with https/],
        ["ftp://example.com/v1", /must start with https/],
        ["example.com/v1", /must start with https/],
        ["https://user:pass@example.com/v1", /user name or password/],
        ["https://example.com/v1?key=1", /\? or #/],
      ];
      for (const [url, why] of refused) {
        const r = check(`${ON}QWEN_BASE_URL=${url}\n`);
        expect(r.status, url).toBe(1);
        expect(r.out, url).toMatch(why);
      }
    });

    it("warns about a stand-in on this computer, and does not fail it", () => {
      for (const url of ["http://127.0.0.1:4593/compatible-mode/v1", "http://localhost:4593/v1", "http://[::1]:4593/v1"]) {
        const r = check(`${ON}QWEN_BASE_URL=${url}\nASSIST_FAKE=on\n`);
        expect(r.status, url).toBe(0);
        expect(r.out, url).toMatch(/WARN\s+QWEN_BASE_URL points at a server on this machine/);
        expect(r.out, url).toMatch(/WARN\s+ASSIST_FAKE is set/);
      }
    });

    it("warns about settings for the other assistant, which Landed ignores, and does not print a key", () => {
      const r = check(`${ON}ANTHROPIC_API_KEY=sk-ant-other\nASSIST_BASE_URL=http://127.0.0.1:9\n`);
      expect(r.status).toBe(0);
      expect(r.out).toMatch(/WARN\s+ANTHROPIC_API_KEY is set but ASK_ASSISTANT is qwen, so Landed ignores it/);
      expect(r.out).toMatch(/WARN\s+ASSIST_BASE_URL is set but ASK_ASSISTANT is qwen/);
      expect(r.out).not.toContain("sk-ant-other");
      const claude = check(`${GOOD}ASK_ASSISTANT=claude\nANTHROPIC_API_KEY=sk-ant-x\nQWEN_API_KEY=${KEY}\n`);
      expect(claude.out).toMatch(/WARN\s+QWEN_API_KEY is set but ASK_ASSISTANT is claude, so Landed ignores it/);
      expect(claude.out).not.toContain(KEY);
      const off = check(`${GOOD}QWEN_API_KEY=${KEY}\nQWEN_BASE_URL=https://x.example/v1\n`);
      expect(off.out).toMatch(/WARN\s+QWEN_API_KEY is set but ASK_ASSISTANT is not claude or qwen, so Landed ignores it/);
      expect(off.out).not.toContain(KEY);
    });

    it("leaves the template's Qwen lines commented, and a template with them switched on but empty is refused", () => {
      const filled = TEMPLATE.replace(/^DOMAIN=$/m, "DOMAIN=landed.example.com");
      expect(TEMPLATE).toMatch(/^# ASK_ASSISTANT=qwen$/m);
      expect(TEMPLATE).toMatch(/^# QWEN_API_KEY=$/m);
      expect(check(filled).out).not.toMatch(/WARN|FAIL/);
      const on = filled.replace(/^# ASK_ASSISTANT=qwen$/m, "ASK_ASSISTANT=qwen").replace(/^# QWEN_API_KEY=$/m, "QWEN_API_KEY=");
      const r = check(on);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/needs QWEN_API_KEY/);
    });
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
