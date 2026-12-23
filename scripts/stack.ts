// Starts every Fallback Pay service as a child process and tears them down together.
// Used by `npm run demo` and by `npm run evidence`.

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, createWriteStream } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, STATE_DIR, loadState, sleep, type LandedState } from "@fallbackpay/shared";

export interface Stack {
  state: LandedState;
  apiUrl: string;
  stop: () => Promise<void>;
  /** Restart one service (used to prove a provider restart cannot double-send). */
  restart: (name: string) => Promise<void>;
  /** Stop one service (for example one attestor) without touching the rest. */
  stopService: (name: string) => Promise<void>;
  startService: (name: string) => Promise<void>;
  names: string[];
}

interface Svc {
  name: string;
  file: string;
  env?: Record<string, string>;
}

const COLORS = ["\x1b[36m", "\x1b[35m", "\x1b[33m", "\x1b[32m", "\x1b[34m", "\x1b[31m", "\x1b[96m"];

export async function startStack(opts: { demoMode?: boolean; quiet?: boolean; keepers?: 1 | 2 } = {}): Promise<Stack> {
  const state = loadState();
  mkdirSync(join(STATE_DIR, "logs"), { recursive: true });
  const services: Svc[] = [
    { name: "bank", file: "services/mock-bank/src/main.ts" },
    ...state.attestors.map((_k, i) => ({ name: `attestor-${i + 1}`, file: "services/attestor/src/main.ts", env: { ATTESTOR_INDEX: String(i) } })),
    { name: "provider-A", file: "services/provider/src/main.ts", env: { PROVIDER_ID: "A" } },
    { name: "provider-B", file: "services/provider/src/main.ts", env: { PROVIDER_ID: "B" } },
    { name: "keeper", file: "services/keeper/src/main.ts", env: { KEEPER: "1" } },
    ...(opts.keepers === 2 ? [{ name: "keeper-2", file: "services/keeper/src/main.ts", env: { KEEPER: "2" } }] : []),
    { name: "api", file: "services/api/src/main.ts", env: { DEMO_MODE: opts.demoMode === false ? "false" : "true" } },
  ];
  const procs = new Map<string, ChildProcess>();

  const launch = (svc: Svc, i: number) => {
    const color = COLORS[i % COLORS.length]!;
    const child = spawn(process.execPath, ["--import", "tsx", svc.file], {
      cwd: REPO_ROOT,
      env: { ...process.env, ...svc.env, NODE_NO_WARNINGS: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const file = createWriteStream(join(STATE_DIR, "logs", `${svc.name}.log`), { flags: "a" });
    const pipe = (stream: NodeJS.ReadableStream) =>
      stream.on("data", (b: Buffer) => {
        file.write(b);
        if (!opts.quiet) for (const line of b.toString().split("\n")) if (line.trim()) console.log(`${color}${line}\x1b[0m`);
      });
    pipe(child.stdout!);
    pipe(child.stderr!);
    child.on("exit", (code) => {
      if (procs.get(svc.name) === child) console.log(`\x1b[31m[${svc.name}] exited (${code})\x1b[0m`);
    });
    procs.set(svc.name, child);
  };

  services.forEach(launch);

  const apiUrl = `http://127.0.0.1:${state.ports.api}`;
  for (let i = 0; i < 240; i++) {
    try {
      const r = await fetch(`${apiUrl}/health`);
      if (r.ok) break;
    } catch {
      /* not up yet */
    }
    if (i === 239) throw new Error("API did not start. See .landed/logs/api.log");
    await sleep(500);
  }

  // A kill from an earlier session must not leak into a fresh run.
  if (opts.demoMode !== false) {
    for (let i = 0; i < 40; i++) {
      await fetch(`${apiUrl}/demo/reset`, { method: "POST" }).catch(() => null);
      const r = await fetch(`${apiUrl}/v1/providers`).then((x) => x.json() as Promise<{ providers: { online: boolean }[] }>).catch(() => null);
      if (r && r.providers.length === 2 && r.providers.every((p) => p.online)) break;
      await sleep(750);
    }
  }

  const stop = async () => {
    for (const c of procs.values()) c.kill("SIGTERM");
    await sleep(500);
    for (const c of procs.values()) if (!c.killed) c.kill("SIGKILL");
  };

  const restart = async (name: string) => {
    const idx = services.findIndex((s) => s.name === name);
    const old = procs.get(name);
    if (idx < 0 || !old) throw new Error(`unknown service ${name}`);
    procs.delete(name);
    old.kill("SIGKILL");
    await sleep(500);
    launch(services[idx]!, idx);
    await sleep(1500);
  };

  const stopService = async (name: string) => {
    const c = procs.get(name);
    if (!c) throw new Error(`unknown service ${name}`);
    procs.delete(name);
    c.kill("SIGKILL");
    await sleep(500);
  };
  const startService = async (name: string) => {
    const idx = services.findIndex((x) => x.name === name);
    if (idx < 0) throw new Error(`unknown service ${name}`);
    if (!procs.has(name)) launch(services[idx]!, idx);
    await sleep(1500);
  };

  return { state, apiUrl, stop, restart, stopService, startService, names: services.map((s) => s.name) };
}
