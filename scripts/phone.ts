// npm run phone   (or ./landed phone)
//
// Opens an https address on the internet that reaches the running demo, so a REAL phone can try passkeys,
// the camera and location. They only work on a secure page: https, or http://localhost on the same device.
// A phone that reaches this computer at http://192.168.x.x gets none of them (docs/PHONE-TEST.md).
//
// It starts nothing: the demo must already be running (./landed start). It uses a tunnel tool that is ALREADY
// installed, in this order, and never downloads or installs anything:
//   1. cloudflared   (Cloudflare quick tunnel, https://<words>.trycloudflare.com)
//   2. ssh           (localhost.run, https://<id>.lhr.life)
// While it runs, ANYONE with the link can reach the demo. It asks first, and Ctrl-C closes the tunnel.
//
//   --yes, -y        do not ask for Enter (the warning is still printed)
//   --port <n>       the demo's port (default 4000)
//   --wait <s>       how long to wait for the new address to answer (default 60); 0 or --no-wait skips the check
//
// The parts that decide things (reading the tool's output, choosing the tool, the arguments) are plain
// functions, unit tested with sample output in packages/shared/test/webauthn-support.test.ts. NOT YET RUN
// against a real tunnel: those samples were written from the tools' documented behaviour, not captured.

import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

export type TunnelTool = "cloudflared" | "ssh";

export const DEFAULT_PORT = 4000;

export interface TunnelPlan {
  tool: TunnelTool;
  /** For people: what is being used. */
  name: string;
  command: string;
  args: string[];
}

export interface PhoneOptions {
  yes: boolean;
  port: number;
  waitSeconds: number;
  help: boolean;
  /** Set when an argument could not be understood. */
  error?: string;
}

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

/** Remove the colour and cursor codes a tool may print, so the text can be searched. */
export function stripAnsi(s: string): string {
  return s.replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "").replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "");
}

// Addresses on the tool's own domain that are not a tunnel: cloudflared names its API when it complains.
const CLOUDFLARE_NOT_A_TUNNEL = new Set(["api", "www", "dash", "developers", "blog", "try"]);

/** The https://<words>.trycloudflare.com address in cloudflared's output, or null. Key on the domain, not the wording around it. */
export function parseCloudflaredUrl(output: string): string | null {
  for (const m of stripAnsi(output).matchAll(/https:\/\/([a-z0-9][a-z0-9-]*)\.trycloudflare\.com\b/gi)) {
    const label = m[1]!.toLowerCase();
    if (!CLOUDFLARE_NOT_A_TUNNEL.has(label)) return `https://${label}.trycloudflare.com`;
  }
  return null;
}

// localhost.run prints its own pages too (an admin page, the docs): never take those for the tunnel.
const LOCALHOST_RUN_PAGES = /^(?:localhost\.run|(?:admin|www|docs|nextfe)\.localhost\.run)$/i;

/**
 * The https address in localhost.run's output, or null. It follows "tunneled with tls termination," (newer) or
 * "Connect to http://x or" (older), on the same line or the next. Failing that, any https://<id>.lhr.life.
 */
export function parseLocalhostRunUrl(output: string): string | null {
  const text = stripAnsi(output);
  const anchored = /(?:tunneled with tls termination,?|Connect to http:\/\/\S+ or)\s+https:\/\/([a-z0-9][a-z0-9.-]*[a-z0-9])/i.exec(text);
  if (anchored && !LOCALHOST_RUN_PAGES.test(anchored[1]!)) return `https://${anchored[1]!.toLowerCase()}`;
  const lhr = /https:\/\/([a-z0-9][a-z0-9-]*)\.lhr\.life\b/i.exec(text);
  return lhr ? `https://${lhr[1]!.toLowerCase()}.lhr.life` : null;
}

export function parseTunnelUrl(tool: TunnelTool, output: string): string | null {
  return tool === "cloudflared" ? parseCloudflaredUrl(output) : parseLocalhostRunUrl(output);
}

/**
 * Which tool to use and how to start it: cloudflared if there is one, else ssh, else nothing.
 * The ssh command is the usual localhost.run one plus BatchMode (never stop to ask for a password) and
 * ServerAliveInterval (keep an idle connection open).
 */
export function planTunnel(available: Partial<Record<TunnelTool, boolean>>, port: number = DEFAULT_PORT): TunnelPlan | null {
  if (available.cloudflared) {
    return { tool: "cloudflared", name: "cloudflared (a Cloudflare quick tunnel)", command: "cloudflared", args: ["tunnel", "--url", `http://localhost:${port}`, "--no-autoupdate"] };
  }
  if (available.ssh) {
    return {
      tool: "ssh",
      name: "ssh to localhost.run",
      command: "ssh",
      args: ["-o", "StrictHostKeyChecking=accept-new", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=30", "-R", `80:localhost:${port}`, "nokey@localhost.run"],
    };
  }
  return null;
}

/** The first executable file called `name` on the PATH, or null. */
export function findOnPath(name: string, pathVar: string | undefined = process.env.PATH): string | null {
  for (const dir of (pathVar ?? "").split(delimiter)) {
    if (!dir) continue;
    const file = join(dir, name);
    try {
      if (!statSync(file).isFile()) continue;
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      /* not here */
    }
  }
  return null;
}

export const detectTools = (pathVar: string | undefined = process.env.PATH): Record<TunnelTool, boolean> => ({
  cloudflared: findOnPath("cloudflared", pathVar) !== null,
  ssh: findOnPath("ssh", pathVar) !== null,
});

export const phoneCheckUrl = (base: string): string => `${base.replace(/\/+$/, "")}/#/phone-check`;

export function parseArgs(argv: string[]): PhoneOptions {
  const o: PhoneOptions = { yes: false, port: DEFAULT_PORT, waitSeconds: 60, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const eq = a.startsWith("--") ? a.indexOf("=") : -1;
    const flag = eq >= 0 ? a.slice(0, eq) : a;
    const inline = eq >= 0 ? a.slice(eq + 1) : undefined;
    const value = (): string | undefined => inline ?? argv[++i];
    if (flag === "--yes" || flag === "-y") o.yes = true;
    else if (flag === "--help" || flag === "-h") o.help = true;
    else if (flag === "--no-wait") o.waitSeconds = 0;
    else if (flag === "--port") {
      const n = Number(value());
      if (!Number.isInteger(n) || n < 1 || n > 65535) return { ...o, error: "--port needs a number from 1 to 65535." };
      o.port = n;
    } else if (flag === "--wait") {
      const n = Number(value());
      if (!Number.isFinite(n) || n < 0) return { ...o, error: "--wait needs a number of seconds (0 skips the check)." };
      o.waitSeconds = n;
    } else return { ...o, error: `I do not know "${a}".` };
  }
  return o;
}

export const USAGE = `Usage: ./landed phone [--yes] [--port 4000] [--wait 60 | --no-wait]

Opens an https address that reaches the running demo, so a real phone can use passkeys, the camera and location.
Start the demo first: ./landed start. Stop the tunnel with Ctrl-C. Steps and a checklist: docs/PHONE-TEST.md`;

/** What to print when neither tool is installed. Nothing is installed for the person. */
export function installHelp(): string {
  return `No tunnel tool was found, and this script never installs anything. Install ONE of these, then run it again:

  cloudflared   a free Cloudflare quick tunnel, no account
                macOS:  brew install cloudflared
                other:  https://github.com/cloudflare/cloudflared/releases
  ssh           the OpenSSH client, which most computers already have
                Debian, Ubuntu:  sudo apt install openssh-client
                macOS:           built in
                (it opens a tunnel to localhost.run, which needs your network to allow outgoing ssh)`;
}

/** The warning shown before anything is opened. */
export function tunnelWarning(plan: TunnelPlan, port: number): string {
  const lines = [
    "This will make the Landed demo on this computer reachable from the internet.",
    "",
    `  Tool:  ${plan.name}`,
    `  Opens: a public https address that goes to http://localhost:${port}`,
    "",
    "  * Anyone who has the link can use the demo until you press Ctrl-C. That includes its",
    "    reset and test-token buttons. Do not post or share the link.",
    "  * It is the Stellar TESTNET: the tokens are test tokens and the checkers are simulated.",
    "    No real money is involved.",
    "  * The tunnel service ends the https connection for you, so it can see the traffic.",
    "  * A new link is made every time. Passkeys belong to the address they were made at,",
    "    so they will not work on a later link.",
  ];
  if (plan.tool === "ssh") lines.push("  * The first time, ssh adds localhost.run's key to ~/.ssh/known_hosts (StrictHostKeyChecking=accept-new).");
  return lines.join("\n");
}

/** Is the demo answering on this port? The same test as `./landed status`. */
export async function landedIsRunning(port: number, fetchFn: typeof fetch = fetch): Promise<boolean> {
  try {
    return (await fetchFn(`http://localhost:${port}/health`, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

/** A failed request, in words. Node puts the useful part (ENOTFOUND, ECONNREFUSED...) in `cause`. */
export function describeFetchError(e: unknown): string {
  const code = (e as { cause?: { code?: string } } | null)?.cause?.code;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `its name is not known to DNS yet (${code})`;
  if (code === "ECONNREFUSED") return "the connection was refused (ECONNREFUSED)";
  const name = e instanceof Error ? e.name : "";
  if (code === "UND_ERR_CONNECT_TIMEOUT" || name === "TimeoutError" || name === "AbortError") return "no answer within 5 seconds";
  return code ?? (e instanceof Error ? e.message : String(e));
}

export type HealthResult = { ok: true; tries: number } | { ok: false; tries: number; last: string };

/** Ask `<base>/health` until it answers, for up to `timeoutMs`. A new tunnel address can take a little while to be reachable. */
export async function waitForHealth(
  base: string,
  opts: { timeoutMs?: number; intervalMs?: number; fetchFn?: typeof fetch; sleepFn?: (ms: number) => Promise<void>; onWait?: () => void; cancelled?: () => boolean } = {},
): Promise<HealthResult> {
  const { timeoutMs = 60_000, intervalMs = 2000, fetchFn = fetch, sleepFn = (ms) => new Promise<void>((r) => setTimeout(r, ms)), onWait, cancelled } = opts;
  const deadline = Date.now() + timeoutMs;
  let tries = 0;
  let last = "no answer yet";
  for (;;) {
    if (cancelled?.()) return { ok: false, tries, last: "cancelled" };
    tries++;
    try {
      const res = await fetchFn(`${base.replace(/\/+$/, "")}/health`, { signal: AbortSignal.timeout(5000), redirect: "manual" });
      if (res.ok) return { ok: true, tries };
      last = `the address answered with HTTP ${res.status}`;
    } catch (e) {
      last = describeFetchError(e);
    }
    if (Date.now() + intervalMs > deadline) return { ok: false, tries, last };
    onWait?.();
    await sleepFn(intervalMs);
  }
}

/** The QR code for `text`, drawn with block characters in black on white whatever the terminal's colours are. Null if the package is missing. */
export async function terminalQr(text: string): Promise<string | null> {
  try {
    const QRCode = createRequire(import.meta.url)("qrcode") as { toString: (t: string, o: Record<string, unknown>) => Promise<string> };
    return await QRCode.toString(text, { type: "terminal", small: true, errorCorrectionLevel: "L" });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------------------------

const URL_TIMEOUT_MS = 45_000;

async function confirm(): Promise<"yes" | "no" | "not-interactive"> {
  if (!process.stdin.isTTY) return "not-interactive";
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answered = await new Promise<boolean>((resolve) => {
    rl.once("SIGINT", () => resolve(false));
    rl.once("close", () => resolve(false));
    rl.question("\nPress Enter to open the tunnel, or Ctrl-C to cancel. ", () => resolve(true));
  });
  rl.close();
  return answered ? "yes" : "no";
}

export async function main(argv: string[]): Promise<number> {
  const opts = parseArgs(argv);
  if (opts.error) {
    console.error(`${opts.error}\n\n${USAGE}`);
    return 1;
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }

  if (!(await landedIsRunning(opts.port))) {
    console.error(`Landed is not running on port ${opts.port}. Start it first:  ./landed start\nThis command does not start it.`);
    return 1;
  }
  console.log(`Landed is live on http://localhost:${opts.port}.`);

  const plan = planTunnel(detectTools(), opts.port);
  if (!plan) {
    console.error(`\n${installHelp()}`);
    return 1;
  }

  console.log(`\n${tunnelWarning(plan, opts.port)}`);
  if (opts.yes) console.log("\n--yes given: not asking.");
  else {
    const answer = await confirm();
    if (answer === "not-interactive") {
      console.error("\nThis is not an interactive terminal, so I cannot ask. Run it again with --yes to continue without asking.");
      return 1;
    }
    if (answer === "no") {
      console.log("\nCancelled. Nothing was opened.");
      return 130;
    }
  }

  console.log(`\nOpening the tunnel with ${plan.name}...`);
  const child: ChildProcess = spawn(plan.command, plan.args, { stdio: [plan.tool === "ssh" ? "pipe" : "ignore", "pipe", "pipe"] });
  let stopping = false;
  let spawnError: Error | null = null;
  let tail = "";
  let finish: (code: number | null) => void = () => undefined;
  const exited = new Promise<number | null>((resolve) => (finish = resolve));
  child.once("exit", (code) => finish(code));
  child.once("error", (e) => {
    spawnError = e; // for example the file is not executable: there is then no "exit" event
    finish(null);
  });

  const stop = (): void => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    setTimeout(() => child.kill("SIGKILL"), 3000).unref();
  };
  // Ctrl-C closes the tunnel (and only then do we leave). A second Ctrl-C does not wait.
  const onSignal = (): void => {
    if (stopping) child.kill("SIGKILL");
    stopping = true;
    console.log("\nClosing the tunnel...");
    stop();
  };
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(s, onSignal);
  process.once("exit", () => child.kill("SIGKILL"));

  // The output is read for the whole run: a tunnel that logs every request would stall on a full pipe.
  let seen = "";
  let found: ((url: string | null) => void) | null = null;
  const onData = (d: Buffer): void => {
    const text = d.toString("utf8");
    tail = (tail + text).slice(-4000);
    if (!found) return;
    seen = (seen + text).slice(-65_536);
    const url = parseTunnelUrl(plan.tool, seen);
    if (url) found(url);
  };
  child.stdout!.on("data", onData);
  child.stderr!.on("data", onData);

  const url = await new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), URL_TIMEOUT_MS);
    found = (u) => {
      clearTimeout(timer);
      resolve(u);
    };
    void exited.then(() => {
      clearTimeout(timer);
      resolve(null);
    });
  });
  found = null;

  const lastLines = (): string =>
    stripAnsi(tail)
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter(Boolean)
      .slice(-12)
      .map((l) => `    ${l}`)
      .join("\n");

  if (!url) {
    stop();
    await Promise.race([exited, new Promise((r) => setTimeout(r, 4000))]);
    if (stopping) {
      console.log("Cancelled. The tunnel is closed.");
      return 130;
    }
    const why = spawnError ? `It could not be started: ${(spawnError as Error).message}.` : child.exitCode !== null ? `It stopped (exit code ${child.exitCode}).` : `No address appeared within ${URL_TIMEOUT_MS / 1000} seconds.`;
    console.error(`\nThe tunnel did not open. ${why}`);
    if (tail.trim()) console.error(`What it said:\n${lastLines()}`);
    console.error(plan.tool === "ssh" ? "\nssh needs your network to allow outgoing connections on port 22. If it does not, try another network, or install cloudflared." : "\nIf cloudflared complains about a config file, move ~/.cloudflared/config.yml aside, or use ssh instead. Quick tunnels also need outgoing internet access.");
    return 1;
  }
  console.log(`The tunnel gave this address: ${url}`);

  if (opts.waitSeconds > 0) {
    console.log(`Waiting for it to answer (up to ${opts.waitSeconds} seconds; a new address can take a moment)...`);
    const health = await waitForHealth(url, { timeoutMs: opts.waitSeconds * 1000, onWait: () => process.stdout.write("."), cancelled: () => stopping });
    process.stdout.write("\n");
    if (!health.ok) {
      stop();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 4000))]);
      if (stopping) {
        console.log("Cancelled. The tunnel is closed.");
        return 130;
      }
      console.error(`\nThe address did not answer within ${opts.waitSeconds} seconds (${health.last}), so the tunnel was closed.`);
      console.error("Things to try:\n  - run it again (a new address is made each time)\n  - check that this computer is online\n  - if your phone can open the address even though this computer cannot (slow or cached DNS),\n    run again with --no-wait to skip this check\n  - run ./landed status to confirm the demo is still up");
      return 1;
    }
  }

  const phone = phoneCheckUrl(url);
  const qr = await terminalQr(phone);
  console.log(`
------------------------------------------------------------------------
  The demo is on the internet at:

    ${url}

  Open this one on the phone first (the phone check):

    ${phone}
${qr ? `\n${qr}\n` : "\n  (No QR code: run npm install once to get it. Type the link above instead.)\n"}
  Then follow docs/PHONE-TEST.md.

  Passkeys belong to the address they were made at. Accounts you make on this
  address are separate from the ones on localhost, and the next tunnel gets a
  new address, so passkeys made now will not work then.

  Anyone with the link can use the demo until you press Ctrl-C here.
------------------------------------------------------------------------`);

  const code = await exited;
  if (stopping) {
    console.log("The tunnel is closed. The link no longer works.");
    return 0;
  }
  console.error(`\nThe tunnel stopped by itself (exit code ${code}). The link no longer works.${tail.trim() ? `\nWhat it said last:\n${lastLines()}` : ""}`);
  return 1;
}

// Run only when started as a script, not when a test imports the functions above.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`\n[phone] ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    },
  );
}
