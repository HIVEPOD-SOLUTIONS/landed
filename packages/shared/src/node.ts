// Node-only helpers: persisted run state, testnet funding and deployment.
// Everything here is testnet only. A secret key lives only in .landed/state.json
// (gitignored), and only throwaway testnet keys are ever put there.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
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
  hash,
  rpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { addr, bytes, i128, u32, u64 } from "./encoding.js";
import { submitAndConfirm } from "./submit.js";
import { FRIENDBOT, NETWORK_PASSPHRASE, TESTNET_RPC } from "./constants.js";
import { LandedChain, rulesScVal } from "./chain.js";
import type { Rules } from "./types.js";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const STATE_DIR = process.env.LANDED_STATE_DIR ?? join(REPO_ROOT, ".landed");
export const STATE_FILE = join(STATE_DIR, "state.json");

export interface KeyPair {
  secret: string;
  public: string;
}

export interface Ports {
  api: number;
  bank: number;
  attestor: number;
  providerA: number;
  providerB: number;
  web: number;
}

export interface LandedState {
  version: 1;
  network: { rpc: string; passphrase: string };
  contractId: string;
  tokenId: string;
  tokenCode: string;
  tokenIssuer: string;
  tokenMode: "self-issued" | "circle";
  wasmHash: string;
  /** True when the deployed contract has the timelocked upgrade functions (deployments before that cannot be upgraded). */
  upgradeable?: boolean;
  upgradeDelaySeconds?: number;
  deployedLedger: number;
  deployTx: string;
  rules: Record<string, string | number>;
  admin: KeyPair;
  arbiter: KeyPair;
  /** Attestor signing keys (ed25519 only, no account needed) and how many must sign. */
  attestors: KeyPair[];
  attestorThreshold: number;
  /** Mock T-bill collateral (P1-c), when enabled. */
  tbill?: { tokenId: string; code: string; issuer: string; oracleId: string; haircutBps: number; maxAge: number; collateralProvider: "A" | "B" };
  keeper: KeyPair;
  keeper2: KeyPair;
  /** Pays the fees of sponsored transactions (a recipient with no XLM can still confirm). Falls back to `confirmer`. */
  sponsor?: KeyPair;
  issuer: KeyPair;
  sender: KeyPair;
  confirmer: KeyPair;
  providers: {
    A: { account: KeyPair; quote: KeyPair; name: string; rateKoboPerUsdc: string; port: number };
    B: { account: KeyPair; quote: KeyPair; name: string; rateKoboPerUsdc: string; port: number };
  };
  internalToken: string;
  encryptionKey: string; // hex, 32 bytes
  ports: Ports;
  evidence?: Record<string, unknown>;
}

/** Attestor i listens on `ports.attestor + i`. */
export const attestorPort = (s: { ports: Ports }, i: number): number => s.ports.attestor + i;

export const DEFAULT_PORTS: Ports = { api: 4000, bank: 4001, attestor: 4002, providerA: 4101, providerB: 4102, web: 5173 };

export function loadState(): LandedState {
  if (!existsSync(STATE_FILE)) throw new Error(`No ${STATE_FILE}. Run \`npm run demo\` (or \`npm run setup\`) first.`);
  return JSON.parse(readFileSync(STATE_FILE, "utf8")) as LandedState;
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
  process.on("uncaughtException", (e) => console.error(`[${name}] uncaught error (kept running): ${e instanceof Error ? e.stack ?? e.message : e}`));
  process.on("unhandledRejection", (e) => console.error(`[${name}] unhandled rejection (kept running): ${e instanceof Error ? e.stack ?? e.message : e}`));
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
  const account = await server.getAccount(kp.publicKey());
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
  const account = await server.getAccount(kp.publicKey());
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

export interface DeployArgs {
  admin: KeyPair;
  arbiter: string;
  tokenId: string;
  attestorPublicRaw: Buffer[];
  attestorThreshold: number;
  rules: Rules;
  upgradeDelaySeconds: number;
}

export async function deployContract(server: rpc.Server, a: DeployArgs): Promise<{ contractId: string; wasmHash: string; tx: string; ledger: number }> {
  const wasm = readWasm();
  const wasmHash = Buffer.from(hash(wasm)).toString("hex");
  await submitSoroban(server, a.admin.secret, Operation.uploadContractWasm({ wasm }), "upload wasm");
  const create = Operation.createCustomContract({
    address: new Address(a.admin.public),
    wasmHash: Buffer.from(wasmHash, "hex"),
    salt: Buffer.from(hash(Buffer.from(`landed-${Date.now()}-${Math.random()}`))),
    constructorArgs: [addr(a.admin.public), addr(a.arbiter), addr(a.tokenId), xdr.ScVal.scvVec(a.attestorPublicRaw.map((k) => bytes(k))), u32(a.attestorThreshold), rulesScVal(a.rules), u64(BigInt(a.upgradeDelaySeconds))],
  });
  const res = await submitSoroban(server, a.admin.secret, create, "create contract");
  const contractId = Address.fromScVal(res.returnValue!).toString();
  return { contractId, wasmHash, tx: res.hash, ledger: res.ledger };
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

/** Deploy the mock T-bill price oracle (admin sets the price by hand). */
export async function deployOracle(server: rpc.Server, admin: KeyPair, price: bigint): Promise<string> {
  const wasm = readWasm("mock_oracle");
  await submitSoroban(server, admin.secret, Operation.uploadContractWasm({ wasm }), "upload oracle wasm");
  const wasmHash = Buffer.from(hash(wasm));
  const create = Operation.createCustomContract({
    address: new Address(admin.public),
    wasmHash,
    salt: Buffer.from(hash(Buffer.from(`oracle-${Date.now()}-${Math.random()}`))),
    constructorArgs: [addr(admin.public), i128(price)],
  });
  const res = await submitSoroban(server, admin.secret, create, "create oracle");
  return Address.fromScVal(res.returnValue!).toString();
}

/** Deploy any contract from artifacts/<name>.wasm with constructor args; returns its id. */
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
  proposeTx: string | null;
  executeTx: string;
  version: number;
  /** Set when the admin was moved into OpenZeppelin ownership (contracts older than version 3). */
  migrateTx: string | null;
}

/**
 * Upgrade a deployed Landed contract in place, through its timelock:
 * upload the new WASM, announce it (`propose_upgrade`), wait out the delay, then
 * `execute_upgrade`. The contract address, its payouts, deposits and balances stay.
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

  const before = await chain.view<number>("version").catch(() => null);
  await chain.view<bigint>("get_upgrade_delay").catch(() => {
    throw new Error("This contract has no upgrade function (it was deployed before upgrades existed). Redeploy it once; after that it can be upgraded in place.");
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
  await chain.getAttestors();
  log(`upgraded: version ${before ?? "?"} -> ${version}; stored data is readable`);

  // Code from version 3 on uses OpenZeppelin's Ownable. A contract that was deployed before that still
  // holds its admin under the legacy key, so move it once (it needs the admin's signature).
  let migrateTx: string | null = null;
  if (version >= 3) {
    const owner = await chain.view<string | null | undefined>("get_owner").catch(() => undefined);
    if (!owner) {
      log("moving the admin into OpenZeppelin ownership");
      migrateTx = (await chain.invoke(admin.secret, "migrate_to_openzeppelin")).hash;
      const now = await chain.view<string | null | undefined>("get_owner");
      if (now !== admin.public) throw new Error(`migration finished but the owner is ${now}, expected ${admin.public}`);
    }
  }
  return { wasmHash, proposeTx, executeTx, version, migrateTx };
}
