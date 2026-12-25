// Owning the Landed contract with an M-of-N multisig account (contracts/multisig-account).
//
// The multisig account is a contract; its "signature" is a list of (public key, ed25519 signature)
// over the authorisation payload. These helpers deploy one, sign for it, and move the Landed
// ownership to it and back (two steps each way: the current owner offers, the new owner accepts).
//
// The signer keys are saved to STATE_DIR/multisig.json BEFORE ownership moves, so a run that dies
// halfway can still hand ownership back (`npm run multisig -- handback`). That file holds secret
// keys for a TESTNET account: it lives in the git-ignored state directory. A key file is never
// overwritten: when a new account is made, the older file is kept under a name with its account's
// id. (An earlier version overwrote it. A run that failed after ownership had moved was run again,
// the second run wrote new keys over the first ones, and that contract was left with an owner
// nobody could sign for.)
// NOT AUDITED. Testnet only.

import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  buildAuthorizationEntryPreimage,
  hash,
  inspectAuthEntry,
  xdr,
} from "@stellar/stellar-sdk";
import { addr, bytes, u32 } from "./encoding.js";
import { LandedChain, ChainError } from "./chain.js";
import { STATE_DIR, deployWasm, rpcServer, type KeyPair } from "./node.js";
import { getAccountSteady } from "./submit.js";

export const MULTISIG_FILE = join(STATE_DIR, "multisig.json");

export interface MultisigFile {
  contractId: string;
  threshold: number;
  signers: KeyPair[];
}

/** `Vec<Sig>` as the contract expects it: each Sig is a map { public_key, signature } (keys in name order). */
export function multisigSignatureScVal(sigs: { publicKey: Uint8Array; signature: Uint8Array }[]): xdr.ScVal {
  return xdr.ScVal.scvVec(
    sigs.map((s) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"), val: bytes(s.publicKey) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: bytes(s.signature) }),
      ]),
    ),
  );
}

export function loadMultisig(): MultisigFile | null {
  return existsSync(MULTISIG_FILE) ? (JSON.parse(readFileSync(MULTISIG_FILE, "utf8")) as MultisigFile) : null;
}

/** The saved keys of one multisig account, wherever they are kept: the latest file or an older one. */
export function multisigFor(contractId: string): MultisigFile | null {
  if (!existsSync(STATE_DIR)) return null;
  for (const name of readdirSync(STATE_DIR)) {
    if (!/^multisig(-.+)?\.json$/.test(name)) continue;
    try {
      const f = JSON.parse(readFileSync(join(STATE_DIR, name), "utf8")) as MultisigFile;
      if (f.contractId === contractId) return f;
    } catch {
      /* not a key file */
    }
  }
  return null;
}

/** Save a new account's keys as the latest file, keeping whatever file was there under its own name. */
function saveMultisig(file: MultisigFile): void {
  const old = loadMultisig();
  if (old && old.contractId !== file.contractId) renameSync(MULTISIG_FILE, join(STATE_DIR, `multisig-${old.contractId.slice(0, 12)}.json`));
  writeFileSync(MULTISIG_FILE, JSON.stringify(file, null, 2), { mode: 0o600 });
}

/** Deploy a fixed-signer M-of-N account. The deployer only pays the fee; it has no power over the account. */
export async function deployMultisig(deployer: KeyPair, signerPublicRaw: Uint8Array[], threshold: number): Promise<string> {
  return deployWasm(rpcServer(), deployer, "multisig_account", [xdr.ScVal.scvVec(signerPublicRaw.map((k) => bytes(k))), u32(threshold)]);
}

/**
 * Call `method` on the Landed contract with the multisig account as the authoriser, signed by
 * `signers`. `feePayer` is any funded account: it is only the transaction source.
 */
export async function invokeAsMultisig(
  chain: LandedChain,
  feePayer: KeyPair,
  multisigId: string,
  signers: Keypair[],
  method: string,
  ...args: xdr.ScVal[]
): Promise<{ hash: string; ledger?: number }> {
  const server = chain.server;
  const passphrase = chain.passphrase;
  const kp = Keypair.fromSecret(feePayer.secret);
  const account = await getAccountSteady(server, kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(new Contract(chain.contractId).call(method, ...args))
    .setTimeout(120)
    .build();
  let assembled;
  try {
    assembled = await server.prepareTransaction(tx);
  } catch (e) {
    throw new ChainError(method, e instanceof Error ? e.message : String(e));
  }
  const op = assembled.operations[0] as { func: xdr.HostFunction; auth?: xdr.SorobanAuthorizationEntry[] };
  const validUntil = (await server.getLatestLedger()).sequence + 100;
  const auth: xdr.SorobanAuthorizationEntry[] = [];
  let signedOne = false;
  for (const entry of op.auth ?? []) {
    if (inspectAuthEntry(entry).address !== multisigId) {
      auth.push(entry);
      continue;
    }
    const payload = Buffer.from(hash(buildAuthorizationEntryPreimage(entry, validUntil, passphrase).toXDR()));
    const sigs = signers.map((k) => ({ publicKey: k.rawPublicKey(), signature: k.sign(payload) }));
    auth.push(await authorizeEntry(entry, async () => ({ signatureScVal: multisigSignatureScVal(sigs) }), validUntil, passphrase));
    signedOne = true;
  }
  if (!signedOne) throw new ChainError(method, `the multisig account ${multisigId} is not asked to authorise ${method}`);
  const rebuilt = new TransactionBuilder(await getAccountSteady(server, kp.publicKey()), { fee: BASE_FEE, networkPassphrase: passphrase })
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth }))
    .setTimeout(120)
    .build();
  let prepared;
  try {
    // Simulating again, now that the signatures are attached, runs the account's __check_auth:
    // too few or wrong signatures fail HERE, before anything is sent.
    prepared = await server.prepareTransaction(rebuilt);
  } catch (e) {
    throw new ChainError(method, e instanceof Error ? e.message : String(e));
  }
  prepared.sign(kp);
  return chain.submitSigned(prepared.toXDR());
}

const ledgerPlus = async (chain: LandedChain, n: number): Promise<number> => (await chain.latestLedger()) + n;

/** Make a new multisig account, save its keys, and move the Landed ownership to it (admin offers, the account accepts). */
export async function adoptMultisig(
  chain: LandedChain,
  owner: KeyPair,
  feePayer: KeyPair,
  opts: { signers?: number; threshold?: number; log?: (m: string) => void } = {},
): Promise<{ file: MultisigFile; txs: { kind: string; hash: string }[] }> {
  const log = opts.log ?? (() => undefined);
  const n = opts.signers ?? 3;
  const threshold = opts.threshold ?? 2;
  // Only the current owner can offer ownership. Say so now, before any key is made or saved.
  const current = await chain.view<string | null>("get_owner");
  if (current !== owner.public) throw new Error(`the contract is owned by ${current}, not by ${owner.public}. Hand it back first: npm run multisig -- handback`);
  const keys = Array.from({ length: n }, () => Keypair.random());
  const contractId = await deployMultisig(owner, keys.map((k) => k.rawPublicKey()), threshold);
  const file: MultisigFile = { contractId, threshold, signers: keys.map((k) => ({ public: k.publicKey(), secret: k.secret() })) };
  // Save first: if anything below fails, the keys are not lost.
  saveMultisig(file);
  log(`multisig account ${contractId} (${threshold} of ${n}); keys saved to ${MULTISIG_FILE}`);

  const txs: { kind: string; hash: string }[] = [];
  const offer = await chain.invoke(owner.secret, "transfer_ownership", addr(contractId), u32(await ledgerPlus(chain, 500)));
  txs.push({ kind: "transfer_ownership: the admin offers ownership to the multisig account", hash: offer.hash });
  const accept = await invokeAsMultisig(chain, feePayer, contractId, keys.slice(0, threshold), "accept_ownership");
  txs.push({ kind: `accept_ownership: signed by ${threshold} of ${n} keys`, hash: accept.hash });
  const now = await chain.view<string | null>("get_owner");
  if (now !== contractId) throw new Error(`ownership did not move: owner is ${now}`);
  return { file, txs };
}

/** Give the ownership back from the saved multisig account to `newOwner` (the multisig offers, `newOwner` accepts). */
export async function handBackFromMultisig(chain: LandedChain, file: MultisigFile, newOwner: KeyPair, feePayer: KeyPair): Promise<{ kind: string; hash: string }[]> {
  const keys = file.signers.slice(0, file.threshold).map((s) => Keypair.fromSecret(s.secret));
  const txs: { kind: string; hash: string }[] = [];
  const offer = await invokeAsMultisig(chain, feePayer, file.contractId, keys, "transfer_ownership", addr(newOwner.public), u32(await ledgerPlus(chain, 500)));
  txs.push({ kind: `transfer_ownership back: signed by ${file.threshold} of ${file.signers.length} keys`, hash: offer.hash });
  const accept = await chain.invoke(newOwner.secret, "accept_ownership");
  txs.push({ kind: "accept_ownership: the admin takes it back", hash: accept.hash });
  const now = await chain.view<string | null>("get_owner");
  if (now !== newOwner.public) throw new Error(`ownership did not return: owner is ${now}`);
  return txs;
}
