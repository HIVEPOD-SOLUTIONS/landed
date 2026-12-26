// Starts every Landed service as a child process and tears them down together.
// Used by `npm run demo` and by `npm run evidence`.

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, createWriteStream } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT, STATE_DIR, loadState, sleep, type LandedState } from "@landed/shared";

export interface Stack {
  state: LandedState;
  apiUrl: string;
  stop: () => Promise<void>;
  /** Restart one service (used to prove a checker that restarts can still open its sealed answer). */
  restart: (name: string) => Promise<void>;
  /** Stop one service without touching the rest. */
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

/**
 * An environment with the ID desk settings taken out and the simulated desk chosen. `npm run evidence` runs scenarios that
 * type made-up ID numbers, which only the simulated desk accepts, so a Dojah setting left in the shell must not reach its stack.
 */
export function simulatedDeskEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (k !== "ID_DESK" && !k.startsWith("DOJAH_")) out[k] = v;
  out.ID_DESK = "simulated";
  return out;
}

export async function startStack(opts: { demoMode?: boolean; quiet?: boolean; keepers?: 1 | 2; /** Ignore ID_DESK and DOJAH_* in this process's environment: the scenarios need the simulated desk. */ simulatedIdDesk?: boolean } = {}): Promise<Stack> {
  const state = loadState();
  mkdirSync(join(STATE_DIR, "logs"), { recursive: true });
  const services: Svc[] = [
    // SIMULATED checkers: programs that stand in for people in the demo.
    ...state.checkers.map((c) => ({ name: `checker-${c.id}`, file: "services/checker/src/main.ts", env: { CHECKER_ID: c.id } })),
    { name: "keeper", file: "services/keeper/src/main.ts", env: { KEEPER: "1" } },
    ...(opts.keepers === 2 ? [{ name: "keeper-2", file: "services/keeper/src/main.ts", env: { KEEPER: "2" } }] : []),
    { name: "examiner", file: "services/examiner/src/main.ts" },
    { name: "api", file: "services/api/src/main.ts", env: { DEMO_MODE: opts.demoMode === false ? "false" : "true" } },
  ];
  const procs = new Map<string, ChildProcess>();
  const baseEnv = opts.simulatedIdDesk ? simulatedDeskEnv(process.env) : process.env;

  const launch = (svc: Svc, i: number) => {
    const color = COLORS[i % COLORS.length]!;
    const child = spawn(process.execPath, ["--import", "tsx", svc.file], {
      cwd: REPO_ROOT,
      env: { ...baseEnv, ...svc.env, NODE_NO_WARNINGS: "1" },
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
    if (i === 239) throw new Error(`API did not start. See ${join(STATE_DIR, "logs", "api.log")}`);
    await sleep(500);
  }

  // A plan or an off-duty checker from an earlier session must not leak into a fresh run.
  if (opts.demoMode !== false) {
    for (let i = 0; i < 40; i++) {
      const r = await fetch(`${apiUrl}/v1/checkers`).then((x) => x.json() as Promise<{ checkers: { simulated: boolean; online: boolean | null }[] }>).catch(() => null);
      const sim = r?.checkers.filter((c) => c.simulated) ?? [];
      if (sim.length === state.checkers.length && sim.every((c) => c.online)) break;
      await sleep(750);
    }
    await fetch(`${apiUrl}/demo/reset`, { method: "POST" }).catch(() => null);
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
