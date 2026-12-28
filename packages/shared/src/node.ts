// Node-only helpers: persisted run state, testnet funding and deployment.
// Everything here is testnet only. A secret key lives only in .landed-checks/state.json
// (gitignored), and only throwaway testnet keys are ever put there.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Address,
  Asset,
  BASE_FEE,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  contract,
  hash,
  rpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { addr, bytes, u64 } from "./encoding.js";
import { errorText, getAccountSteady, submitAndConfirm } from "./submit.js";
import { FRIENDBOT, NETWORK_PASSPHRASE, TESTNET_RPC } from "./constants.js";
import { LandedChain, rulesScVal } from "./chain.js";
import { withSimulatedNames } from "./demo-world.js";
import { tuneNetwork } from "./network.js";
import type { Rules } from "./types.js";

// Every Node program in this repository (each service, every script) loads this module, so this is where the network
// setting is made. Without it a slow connection makes Node give up on the Stellar servers: see network.ts.
tuneNetwork();

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
// The payout product (tag payouts-v4) kept its state in `.landed`. Checks use their own folder,
// so the two never read each other's keys or databases.
export const STATE_DIR = process.env.LANDED_STATE_DIR ?? join(REPO_ROOT, ".landed-checks");
export const STATE_FILE = join(STATE_DIR, "state.json");

export interface KeyPair {
  secret: string;
  public: string;
}

export interface Ports {
  api: number;
  examiner: number;
  web: number;
}

/** A simulated checker: a testnet account run by `services/checker` instead of a person. */
export interface SimulatedChecker {
  id: string;
  name: string;
  account: KeyPair;
  zone: number;
  port: number;
}

export interface LandedState {
  version: 2;
  /** Marks this state as the check product's. State without it belongs to the payout product. */
  product: "checks";
  network: { rpc: string; passphrase: string };
  contractId: string;
  tokenId: string;
  tokenCode: string;
  tokenIssuer: string;
  tokenMode: "self-issued";
  wasmHash: string;
  /** `dataLayout` of the deployed code. New code with another layout cannot read this contract's records. */
  layout?: string;
  upgradeable: true;
  upgradeDelaySeconds: number;
  deployedLedger: number;
  deployTx: string;
  rules: Record<string, string | number>;
  /** The contract's owner. */
  admin: KeyPair;
  /** Opens hidden tests. Trusted in v1 (docs/TRUST.md). */
  examiner: KeyPair;
  keeper: KeyPair;
  keeper2: KeyPair;
  /** Pays the fees of sponsored transactions, so passkey accounts never need XLM. */
  sponsor: KeyPair;
  issuer: KeyPair;
  /** The SIMULATED ID desk's signing key. Its public key is what the contract trusts for identity statements. */
  desk: KeyPair;
  /** Secret mixed into every identity the desk issues, so an identity hash cannot be guessed from a document number. */
  deskSalt: string;
  /** Pays for the checks agents buy with x402, and holds the float it fronts them from. */
  gateway: KeyPair;
  /** A plain requester account for smoke runs and the testnet evidence. */
  requester: KeyPair;
  /** Ordinary-looking accounts the examiner asks hidden tests from. */
  testers: KeyPair[];
  checkers: SimulatedChecker[];
  zones: { id: number; name: string; note: string }[];
  internalToken: string;
  ports: Ports;
  evidence?: Record<string, unknown>;
}

export const DEFAULT_PORTS: Ports = { api: 4000, examiner: 4002, web: 5173 };
/** Simulated checker i listens on this port plus i. */
export const CHECKER_PORT_BASE = 4101;

export function loadState(): LandedState {
  if (!existsSync(STATE_FILE)) throw new Error(`No ${STATE_FILE}. Run \`./landed\` (or \`npm run setup\`) first.`);
  const s = JSON.parse(readFileSync(STATE_FILE, "utf8")) as LandedState;
  if (s.product !== "checks") throw new Error(`${STATE_FILE} belongs to the payout product, not to checks. Run \`npm run setup\` to set it aside and start fresh.`);
  s.checkers = withSimulatedNames(s.checkers);
  return s;
}

/**
 * If the state folder holds the PAYOUT product's files (for example a server volume from before the
 * conversion), move them into a subfolder so nothing is lost and nothing is mistaken for check state.
 * The payout contract must never be "upgraded" to the check contract: they store different data.
 */
export function setAsidePayoutState(log: (m: string) => void = () => undefined): boolean {
  if (!existsSync(STATE_FILE)) return false;
  let product: unknown;
  try {
    product = (JSON.parse(readFileSync(STATE_FILE, "utf8")) as { product?: unknown }).product;
  } catch {
    product = undefined;
  }
  if (product === "checks") return false;
  const aside = join(STATE_DIR, `payouts-state-${Date.now()}`);
  mkdirSync(aside, { recursive: true });
  for (const name of readdirSync(STATE_DIR)) {
    if (name.startsWith("payouts-state-") || name === "logs" || name === "landed.pid" || name === "landed.out") continue;
    renameSync(join(STATE_DIR, name), join(aside, name));
  }
  log(`found the payout product's state here; moved it to ${aside}`);
  return true;
}

/**
 * A contract was replaced by a new one (its code changed in a way an in-place upgrade cannot
 * carry). The services' databases describe the old contract's checks, so move them into a
 * subfolder: nothing is deleted, and nothing old is mistaken for the new contract's.
 */
export function setAsideContractFiles(oldContractId: string, log: (m: string) => void = () => undefined): string | null {
  if (!existsSync(STATE_DIR)) return null;
  const names = readdirSync(STATE_DIR).filter((n) => /\.sqlite(-wal|-shm|-journal)?$/.test(n) || /^multisig(-.+)?\.json$/.test(n));
  if (names.length === 0) return null;
  const aside = join(STATE_DIR, `retired-${oldContractId.slice(0, 8)}-${Date.now()}`);
  mkdirSync(aside, { recursive: true });
  for (const n of names) renameSync(join(STATE_DIR, n), join(aside, n));
  log(`moved the old contract's databases to ${aside}`);
  return aside;
}

export function tryLoadState(): LandedState | null {
  try {
    return loadState();
  } catch {
    return null;
  }
}

export function saveState(s: LandedState): void {
  mkdirSync(STATE_DIR, { recursive: true });
  const tmp = `${STATE_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
  renameSync(tmp, STATE_FILE);
}

export function newKeyPair(): KeyPair {
  const kp = Keypair.random();
  return { secret: kp.secret(), public: kp.publicKey() };
}

/**
 * A service must not die because of one bad request or one failed background call.
 * Log it loudly and keep serving. (Used by every service's main.)
 */
export function installCrashGuard(name: string): void {
  process.on("uncaughtException", (e) => console.error(`[${name}] uncaught error (kept running): ${e instanceof Error ? e.stack ?? e.message : errorText(e)}`));
  process.on("unhandledRejection", (e) => console.error(`[${name}] unhandled rejection (kept running): ${e instanceof Error ? e.stack ?? e.message : errorText(e)}`));
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function rpcServer(url = TESTNET_RPC): rpc.Server {
  return new rpc.Server(url, { allowHttp: url.startsWith("http://") });
}

/** Fund a throwaway testnet account with test XLM. Safe to call twice. */
export async function friendbot(publicKey: string, server = rpcServer()): Promise<void> {
  try {
    await server.getAccount(publicKey);
    return;
  } catch {
    /* not created yet */
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(publicKey)}`);
    if (res.ok) break;
    const body = await res.text();
    if (/already funded|op_already_exists|createAccountAlreadyExist/i.test(body)) break;
    if (attempt === 5) throw new Error(`friendbot failed for ${publicKey}: ${res.status} ${body.slice(0, 200)}`);
    await sleep(2000 * (attempt + 1));
  }
  for (let i = 0; i < 30; i++) {
    try {
      await server.getAccount(publicKey);
      return;
    } catch {
      await sleep(1000);
    }
  }
  throw new Error(`account ${publicKey} did not appear after friendbot`);
}

async function sendPrepared(server: rpc.Server, tx: Transaction, what: string): Promise<{ hash: string; ledger: number }> {
  const done = await submitAndConfirm(server, tx, what);
  return { hash: done.hash, ledger: done.ledger };
}

/** Submit classic operations (trustlines, payments) signed by `secret`. */
export async function submitClassic(
  server: rpc.Server,
  secret: string,
  ops: xdr.Operation[],
  what: string,
  extraSigners: string[] = [],
): Promise<{ hash: string; ledger: number }> {
  const kp = Keypair.fromSecret(secret);
  const account = await getAccountSteady(server, kp.publicKey());
  const b = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * ops.length * 10), networkPassphrase: NETWORK_PASSPHRASE });
  for (const op of ops) b.addOperation(op);
  const tx = b.setTimeout(120).build();
  tx.sign(kp, ...extraSigners.map((s) => Keypair.fromSecret(s)));
  return sendPrepared(server, tx, what);
}

/** Submit a single Soroban host function (upload, create, invoke), simulated first. */
export async function submitSoroban(
  server: rpc.Server,
  secret: string,
  op: xdr.Operation,
  what: string,
): Promise<{ hash: string; ledger: number; returnValue?: xdr.ScVal }> {
  const kp = Keypair.fromSecret(secret);
  const account = await getAccountSteady(server, kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const done = await submitAndConfirm(server, prepared, what);
  return { hash: done.hash, ledger: done.ledger, returnValue: done.response.returnValue };
}

export function wasmPath(name = "landed"): string {
  if (name === "landed" && process.env.LANDED_WASM) return process.env.LANDED_WASM;
  return join(REPO_ROOT, "artifacts", `${name}.wasm`);
}

export function readWasm(name = "landed"): Buffer {
  const p = wasmPath(name);
  if (!existsSync(p)) throw new Error(`${p} not found. Build it with: npm run build:contract (needs Rust + wasm32v1-none).`);
  return readFileSync(p);
}

/**
 * A fingerprint of the data types the contract declares: every struct and union, with its
 * fields and their types (doc comments left out). Two builds with the same fingerprint store
 * their records the same way, so one can replace the other in place. If it differs, the new
 * code cannot read what the old code stored (for example after a field was added to `Checker`),
 * and an in-place upgrade would break every existing record.
 *
 * It sees only the types named in the contract's interface. Storage keys are not among them,
 * so a change to `DataKey` is not detected here (docs/UPGRADING.md).
 */
export function dataLayout(wasm: Buffer): string {
  return layoutOfSpec(contract.Spec.fromWasm(wasm).entries);
}

/** `dataLayout` for a contract interface that is already parsed. */
export function layoutOfSpec(entries: xdr.ScSpecEntry[]): string {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k]) => k !== "doc")
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, x]) => [k, strip(x)]),
      );
    }
    return typeof v === "bigint" ? v.toString() : v;
  };
  const shapes: string[] = [];
  for (const entry of entries) {
    const json = JSON.parse(JSON.stringify(entry, (_k, x) => (typeof x === "bigint" ? x.toString() : x))) as Record<string, unknown>;
    const kind = Object.keys(json)[0] ?? "";
    if (!/^udt_(struct|union|enum)_v0$/.test(kind)) continue;
    shapes.push(JSON.stringify(strip(json)));
  }
  if (shapes.length === 0) throw new Error("this WASM declares no data types: is it a Landed contract?");
  return createHash("sha256").update(shapes.sort().join("\n")).digest("hex");
}

/** `dataLayout` of the code a deployed contract is running right now, read from the network. */
export async function deployedDataLayout(server: rpc.Server, contractId: string): Promise<string> {
  return dataLayout(Buffer.from(await server.getContractWasmByContractId(contractId)));
}

export interface DeployArgs {
  admin: KeyPair;
  examiner: string;
  tokenId: string;
  rules: Rules;
  upgradeDelaySeconds: number;
}

export async function deployContract(server: rpc.Server, a: DeployArgs): Promise<{ contractId: string; wasmHash: string; layout: string; tx: string; ledger: number }> {
  const wasm = readWasm();
  const wasmHash = Buffer.from(hash(wasm)).toString("hex");
  await submitSoroban(server, a.admin.secret, Operation.uploadContractWasm({ wasm }), "upload wasm");
  const create = Operation.createCustomContract({
    address: new Address(a.admin.public),
    wasmHash: Buffer.from(wasmHash, "hex"),
    salt: Buffer.from(hash(Buffer.from(`landed-checks-${Date.now()}-${Math.random()}`))),
    constructorArgs: [addr(a.admin.public), addr(a.examiner), addr(a.tokenId), rulesScVal(a.rules), u64(BigInt(a.upgradeDelaySeconds))],
  });
  const res = await submitSoroban(server, a.admin.secret, create, "create contract");
  const contractId = Address.fromScVal(res.returnValue!).toString();
  return { contractId, wasmHash, layout: dataLayout(wasm), tx: res.hash, ledger: res.ledger };
}

/** Asset helper for the self-issued demo token. */
export function demoAsset(code: string, issuer: string): Asset {
  return new Asset(code, issuer);
}

export async function ensureAssetContract(server: rpc.Server, payerSecret: string, asset: Asset): Promise<string> {
  const id = asset.contractId(NETWORK_PASSPHRASE);
  try {
    await submitSoroban(server, payerSecret, Operation.createStellarAssetContract({ asset }), "deploy asset contract");
  } catch (e) {
    // Already deployed is fine.
    if (!/ExistingValue|already exists|trapped|HostError/i.test(String(e))) throw e;
  }
  return id;
}

export function validStrKey(a: string): boolean {
  return StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);
}

/**
 * Deploy a contract from `artifacts/<name>.wasm`. With `salt`, the address is fixed in advance
 * (see `contractAddress`), which is how a passkey's account is found again when signing in.
 */
export async function deployWasm(server: rpc.Server, signer: KeyPair, name: string, constructorArgs: xdr.ScVal[], salt?: Buffer): Promise<string> {
  const wasm = readWasm(name);
  await submitSoroban(server, signer.secret, Operation.uploadContractWasm({ wasm }), `upload ${name}`);
  const create = Operation.createCustomContract({
    address: new Address(signer.public),
    wasmHash: Buffer.from(hash(wasm)),
    salt: salt ?? Buffer.from(hash(Buffer.from(`${name}-${Date.now()}-${Math.random()}`))),
    constructorArgs,
  });
  const res = await submitSoroban(server, signer.secret, create, `create ${name}`);
  return Address.fromScVal(res.returnValue!).toString();
}

export interface UpgradeResult {
  wasmHash: string;
  layout: string;
  proposeTx: string | null;
  executeTx: string;
  version: number;
}

/**
 * Upgrade a deployed Landed contract in place, through its timelock:
 * upload the new WASM, announce it (`propose_upgrade`), wait out the delay, then
 * `execute_upgrade`. The contract address, its checks, deposits and balances stay.
 * Afterwards it checks the new code can still read the stored data.
 */
export async function upgradeContract(
  server: rpc.Server,
  admin: KeyPair,
  contractId: string,
  opts: { wasm?: Buffer; log?: (m: string) => void } = {},
): Promise<UpgradeResult> {
  const log = opts.log ?? (() => undefined);
  const wasm = opts.wasm ?? readWasm();
  const wasmHash = Buffer.from(hash(wasm)).toString("hex");
  const chain = new LandedChain(TESTNET_RPC, NETWORK_PASSPHRASE, contractId);
  chain.setViewSource(admin.public);

  // Refuse before anything is announced: code that stores its records differently would leave
  // every existing check and checker unreadable.
  if (dataLayout(wasm) !== (await deployedDataLayout(server, contractId))) {
    throw new Error(
      "The new code stores its records differently from the deployed contract, so an in-place upgrade would break reading every existing check and checker. Write a migration, or deploy a new contract (npm run setup does that by itself). See docs/UPGRADING.md.",
    );
  }

  const before = await chain.view<number>("version").catch(() => null);
  await chain.view<bigint>("get_upgrade_delay").catch(() => {
    throw new Error("This contract has no upgrade function.");
  });
  log(`uploading the new code (${wasmHash.slice(0, 12)}…)`);
  await submitSoroban(server, admin.secret, Operation.uploadContractWasm({ wasm }), "upload wasm");

  let pending = await chain.view<{ wasm_hash: Uint8Array; executable_at: bigint } | undefined>("get_pending_upgrade");
  let proposeTx: string | null = null;
  if (pending && Buffer.from(pending.wasm_hash).toString("hex") !== wasmHash) {
    throw new Error("A different upgrade is already announced. Cancel it first (npm run upgrade -- --cancel).");
  }
  if (!pending) {
    proposeTx = (await chain.invoke(admin.secret, "propose_upgrade", bytes(Buffer.from(wasmHash, "hex")))).hash;
    pending = await chain.view("get_pending_upgrade");
    log(`announced; it can run after the timelock`);
  }
  const executableAt = Number(pending!.executable_at);
  for (;;) {
    const left = executableAt - (await chain.chainTime());
    if (left < 0) break;
    log(`timelock: ${left + 1}s left`);
    await sleep(Math.min(10_000, (left + 1) * 1000));
  }
  const executeTx = (await chain.invoke(admin.secret, "execute_upgrade")).hash;

  // The new code must still be able to read what the old code stored.
  const version = Number(await chain.view<number>("version"));
  await chain.getRules();
  await chain.getTotals();
  log(`upgraded: version ${before ?? "?"} -> ${version}; stored data is readable`);
  return { wasmHash, layout: dataLayout(wasm), proposeTx, executeTx, version };
}
