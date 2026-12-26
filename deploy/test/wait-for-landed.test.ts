import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../wait-for-landed.sh", import.meta.url));

/**
 * Run the script with a fake `curl` and a fake `docker` first on the PATH.
 * - curl answers on its Nth public call (`okAfter`), never if that is 0, and otherwise fails with status `rc` (7: refused);
 *   a call that skips DNS (--resolve) answers when `caddyLocal`.
 * - docker says what `state` and `health` are, and prints a marker for each log it is asked for, Caddy's with `caddyLog` after it.
 */
function run(o: { okAfter?: number; caddyLocal?: boolean; health?: string; rc?: number; caddyLog?: string; env?: Record<string, string> }): { status: number; out: string; seconds: number } {
  const dir = mkdtempSync(join(tmpdir(), "landed-wait-"));
  const fake = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  fake(
    "curl",
    `case "$*" in *--resolve*) [ "$FAKE_LOCAL" = 1 ] && exit 0; exit 7;; esac
n=$(cat "${dir}/n" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "${dir}/n"
[ "$FAKE_OK_AFTER" -gt 0 ] && [ "$n" -ge "$FAKE_OK_AFTER" ] && exit 0
exit "$FAKE_RC"`,
  );
  fake(
    "docker",
    `case "$*" in
  *"ps -q"*) echo abc123 ;;
  *"logs"*"caddy"*) echo "LOG caddy $FAKE_CADDY_LOG" ;;
  *"logs"*"--tail 1"*) echo "landed-1  | the last line" ;;
  *"logs"*) echo "LOG landed" ;;
  *" ps"*) echo "PS OUTPUT" ;;
  *inspect*) case "$*" in *restarted*) echo "running, health \${FAKE_HEALTH}, restarted 0 times, out of memory false" ;; *) echo "\${FAKE_HEALTH}" ;; esac ;;
esac`,
  );
  const t0 = Date.now();
  const r = spawnSync("sh", [SCRIPT], {
    encoding: "utf8",
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      DOMAIN: "landed.example.com",
      COMPOSE: "docker compose -f docker-compose.cd.yml",
      STEP_S: "0",
      SAY_S: "0",
      FAKE_OK_AFTER: String(o.okAfter ?? 0),
      FAKE_LOCAL: o.caddyLocal ? "1" : "0",
      FAKE_HEALTH: o.health ?? "starting",
      FAKE_RC: String(o.rc ?? 7),
      FAKE_CADDY_LOG: o.caddyLog ?? "",
      ...o.env,
    },
  });
  return { status: r.status ?? -1, out: `${r.stdout}${r.stderr}`, seconds: (Date.now() - t0) / 1000 };
}

describe("deploy/wait-for-landed.sh", () => {
  it("returns at once when Landed already answers", () => {
    const r = run({ okAfter: 1 });
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/Landed answered after 0s/);
  });

  it("keeps trying while Landed starts, says what it is doing, then returns", () => {
    const r = run({ okAfter: 6, health: "starting" });
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/landed is running, health starting, restarted 0 times, out of memory false\. Last log line: landed-1 {2}\| the last line/);
    expect(r.out).toMatch(/Landed answered after/);
  });

  it("stops at its limit even though every try fails, and says Landed is the problem when it is not healthy", () => {
    const r = run({ health: "starting", env: { WAIT_S: "2", STEP_S: "1" } });
    expect(r.status).toBe(1);
    expect(r.seconds).toBeLessThan(8);
    expect(r.out).toMatch(/did not answer in 2s/);
    expect(r.out).toMatch(/Landed is not healthy yet or has stopped/);
    expect(r.out).toContain("LOG landed");
    expect(r.out).toContain("LOG caddy");
    expect(r.out).toContain("PS OUTPUT");
  });

  it("points at DNS and the firewall when Landed is healthy and Caddy answers on the machine", () => {
    const r = run({ health: "healthy", caddyLocal: true, env: { WAIT_S: "1" } });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/problem is outside it: DOMAIN's DNS.*ports 80 and 443/);
  });

  it("says the certificate is not trusted, not DNS, when curl refuses it (an IP address as DOMAIN gets Caddy's own certificate)", () => {
    // Caddy answers on this machine (caddyLocal), so only curl's status 60 tells this apart from a firewall problem.
    const r = run({ health: "healthy", caddyLocal: true, rc: 60, env: { WAIT_S: "1" } });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/certificate that is not trusted.*<ip>\.sslip\.io/);
    expect(r.out).not.toMatch(/DNS|firewall/);
  });

  it("says the same when Caddy's own log shows it made the certificate itself", () => {
    const r = run({ health: "healthy", rc: 35, caddyLog: '"certificate obtained successfully","issuer":"local"', env: { WAIT_S: "1" } });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/certificate that is not trusted/);
  });

  it("points at Caddy's certificate when Landed is healthy and Caddy does not answer", () => {
    const r = run({ health: "healthy", caddyLocal: false, env: { WAIT_S: "1" } });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/Landed is healthy but Caddy does not answer.*no certificate/);
  });

  it("refuses to start without DOMAIN or COMPOSE", () => {
    for (const missing of ["DOMAIN", "COMPOSE"]) {
      const r = run({ env: { [missing]: "" } });
      expect(r.status, missing).not.toBe(0);
      expect(r.out).toMatch(new RegExp(`${missing} is not set`));
    }
  });
});
