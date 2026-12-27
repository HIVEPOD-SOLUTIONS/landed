// npm run setup [-- --fresh] [-- --new-contract]
//
//   --fresh         new accounts, a new token and a new contract
//   --new-contract  a new contract, keeping the accounts and the token
//
// Prepares everything the demo needs on Stellar TESTNET, and is safe to re-run:
//   1. checks prerequisites (Node 22.12+, the contract WASM, testnet reachable)
//   2. creates throwaway testnet accounts and funds them with test XLM (friendbot)
//   3. creates the self-issued demo token tUSDC
//   4. deploys the Landed check contract, or reuses the one in the state folder. If the contract
//      code changed, it is upgraded in place through its timelock, unless the new code stores its
//      records differently: then a NEW contract is deployed with the same accounts and token
//   5. registers seven SIMULATED checkers in the demo zone, each with a statement from the simulated ID desk
//      and a draw chain, and funds their deposits; sets the ID desk the contract trusts
// Keys are throwaway testnet keys written to .landed-checks/state.json (gitignored).

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { Asset, Operation, hash } from "@stellar/stellar-sdk";
import {
  CHAIN_LENGTH,
  CHECKER_PORT_BASE,
  DEFAULT_PORTS,
  DEMO_RULES,
  DEMO_ZONES,
  LandedChain,
  NETWORK_PASSPHRASE,
  ONE,
  STATE_FILE,
  TESTNET_RPC,
  addr,
  dataLayout,
  deskPublicBytes,
  locateChain,
  personIdentity,
  signAttestation,
  simulatedChain,
  simulatedName,
  deployContract,
  deployedDataLayout,
  ensureAssetContract,
  errorText,
  handBackFromMultisig,
  multisigFor,
  u32,
  friendbot,
  newKeyPair,
  readWasm,
  rpcServer,
  saveState,
  setAsideContractFiles,
  setAsidePayoutState,
  sleep,
  submitClassic,
  tryLoadState,
  upgradeContract,
  wasmPath,
  type KeyPair,
  type LandedState,
  type SimulatedChecker,
} from "@landed/shared";

const log = (m: string) => console.log(`[setup] ${m}`);
const args = new Set(process.argv.slice(2));

/** The simulated checkers. Seven, so that an appeal's panel of three can be drawn from checkers who answered nothing before. */
const CHECKER_IDS = ["A", "B", "C", "D", "E", "F", "G"];
/** The ID desk's statement about a simulated checker lasts this long; each start renews it when it runs low. */
const SIMULATED_IDENTITY_SECONDS = 14n * 86_400n;

/** What each simulated checker keeps on deposit. Enough for ten checks at the demo fee at once. */
const CHECKER_DEPOSIT = BigInt(process.env.CHECKER_DEPOSIT ?? "100") * ONE;

export async function checkPrerequisites(): Promise<void> {
  const [maj, min] = process.versions.node.split(".").map(Number) as [number, number];
  if (maj < 22 || (maj === 22 && min < 12)) throw new Error(`Node 22.12 or newer is required (this is ${process.versions.node}).`);
  if (!existsSync(wasmPath())) {
    throw new Error(`Contract WASM not found at ${wasmPath()}.\nBuild it with: npm run build:contract   (needs Rust, the wasm32v1-none target and stellar-cli 30+)`);
  }
  const server = rpcServer();
  // The public testnet RPC is sometimes slow or rate-limited for a moment: one failed look is not "down".
  let h: Awaited<ReturnType<typeof server.getHealth>> | null = null;
  let why = "no answer";
  for (let i = 0; i < 4 && h?.status !== "healthy"; i++) {
    if (i > 0) await sleep(2000 * i);
    h = await server.getHealth().catch((e) => {
      why = errorText(e);
      return null;
    });
  }
  if (!h || h.status !== "healthy") throw new Error(`Stellar testnet RPC (${TESTNET_RPC}) is not reachable or not healthy (${h ? `it says ${h.status}` : why}).`);
  log(`testnet healthy at ledger ${h.latestLedger}`);
}

export async function setup(opts: { fresh?: boolean; newContract?: boolean } = {}): Promise<LandedState> {
  await checkPrerequisites();
  const server = rpcServer();

  // A state folder from the payout product must never be read as check state, and its contract
  // must never be "upgraded" to this one. Set it aside untouched.
  setAsidePayoutState(log);

  let existing = opts.fresh ? null : tryLoadState();
  const wasm = readWasm();
  const currentWasmHash = Buffer.from(hash(wasm)).toString("hex");
  const currentLayout = dataLayout(wasm);
  /** Accounts and token of a deployment whose contract is being replaced by a new one. */
  let keep: LandedState | null = null;
  if (existing && existing.wasmHash !== currentWasmHash) {
    const deployedLayout = existing.layout ?? (await retry(() => deployedDataLayout(server, existing!.contractId)));
    if (deployedLayout === currentLayout) {
      // Keep the contract, its checks and its deposits: upgrade the code in place.
      log("the contract code changed since the saved deployment: upgrading it in place (timelocked)");
      const up = await upgradeContract(server, existing.admin, existing.contractId, { log: (m) => log(`  ${m}`) });
      existing = { ...existing, wasmHash: up.wasmHash, layout: up.layout };
      saveState(existing);
    } else {
      // The new code cannot read the records the deployed contract holds (docs/UPGRADING.md), so
      // an in-place upgrade would break every existing check. The old contract stays on chain,
      // untouched; this deployment moves to a new one and keeps its accounts and its token.
      log("the new contract code stores its records differently: it cannot replace the deployed contract in place");
      log(`deploying a NEW contract instead (the old one, ${existing.contractId}, stays on chain as it is)`);
      await leaveOldContract(existing);
      keep = existing;
      existing = null;
    }
  } else if (existing && !existing.layout) {
    existing = { ...existing, layout: currentLayout };
    saveState(existing);
  }
  if (existing && opts.newContract) {
    log(`a new contract was asked for (the old one, ${existing.contractId}, stays on chain as it is)`);
    await leaveOldContract(existing);
    keep = existing;
    existing = null;
  }
  if (existing) {
    const chain = new LandedChain(existing.network.rpc, existing.network.passphrase, existing.contractId);
    chain.setViewSource(existing.keeper.public);
    let usable = false;
    try {
      await retry(() => chain.getRules());
      usable = true;
    } catch (e) {
      log(`saved contract is not usable (${(e as Error).message.slice(0, 80)}). Deploying a new one.`);
    }
    if (usable) {
      if (await ownerIsOurs(existing, chain)) {
        if (await chain.view<boolean>("paused")) {
          await chain.invoke(existing.admin.secret, "unpause", addr(existing.admin.public));
          log("the contract was left paused by an interrupted run: unpaused");
        }
        log(`reusing contract ${existing.contractId}`);
        // Safe to do again from the top: each step first reads what is already there.
        await retry(() => topUp(existing!, chain), 3);
        return existing;
      }
      // Nobody here can pause it, lift a suspension or upgrade it any more. The demo needs a contract it can look after.
      log(`deploying a NEW contract instead (the old one, ${existing.contractId}, stays on chain as it is)`);
      await leaveOldContract(existing);
      keep = existing;
    }
  }

  // A new contract for an existing deployment reuses its funded accounts and its token.
  const accounts = keep
    ? { admin: keep.admin, examiner: keep.examiner, keeper: keep.keeper, keeper2: keep.keeper2, sponsor: keep.sponsor, issuer: keep.issuer, requester: keep.requester, tester1: keep.testers[0]!, tester2: keep.testers[1]!, gateway: keep.gateway ?? newKeyPair() }
    : {
        admin: newKeyPair(),
        examiner: newKeyPair(),
        keeper: newKeyPair(),
        keeper2: newKeyPair(),
        sponsor: newKeyPair(),
        issuer: newKeyPair(),
        requester: newKeyPair(),
        tester1: newKeyPair(),
        tester2: newKeyPair(),
        gateway: newKeyPair(),
      };
  // The ID desk only signs; it holds no funds, so it needs no account on the network.
  const desk = keep?.desk ?? newKeyPair();
  const deskSalt = keep?.deskSalt ?? randomBytes(16).toString("hex");
  const checkerKeys = CHECKER_IDS.map((id) => ({ id, kp: keep?.checkers.find((c) => c.id === id)?.account ?? newKeyPair() }));
  // The upgrade timelock (seconds): short for the demo, days for real money. It can only be raised later.
  const upgradeDelaySeconds = Number(process.env.UPGRADE_DELAY_S ?? keep?.upgradeDelaySeconds ?? 60);
  const tokenCode = keep?.tokenCode ?? "tUSDC";
  const asset = new Asset(tokenCode, accounts.issuer.public);
  let tokenId: string;

  if (keep) {
    tokenId = keep.tokenId;
    log(`keeping the accounts and the token ${tokenCode} (${tokenId})`);
    // Accounts this deployment did not have before: more simulated checkers, and the x402 gateway.
    const known = new Set([keep.gateway?.public, ...keep.checkers.map((c) => c.account.public)]);
    const fresh: [string, KeyPair, string][] = [
      ...checkerKeys.filter((c) => !known.has(c.kp.public)).map((c) => [`checker ${c.id}`, c.kp, "1000"] as [string, KeyPair, string]),
      ...(known.has(accounts.gateway.public) ? [] : ([["gateway", accounts.gateway, "2000"]] as [string, KeyPair, string][])),
    ];
    for (const [name, kp, amount] of fresh) {
      await friendbot(kp.public, server);
      await submitClassic(server, kp.secret, [Operation.changeTrust({ asset })], "trustline");
      await submitClassic(server, accounts.issuer.secret, [Operation.payment({ destination: kp.public, asset, amount })], "mint");
      log(`  funded the new account ${name} ${kp.public}`);
      await sleep(300);
    }
  } else {
    log("creating throwaway testnet accounts (friendbot)");
    for (const [name, kp] of [...Object.entries(accounts), ...checkerKeys.map((c) => [`checker ${c.id}`, c.kp] as [string, KeyPair])]) {
      await friendbot(kp.public, server);
      log(`  funded ${name.padEnd(10)} ${kp.public}`);
      await sleep(300);
    }

    log(`token: ${tokenCode}:${accounts.issuer.public.slice(0, 8)}… (self-issued test token, not Circle's USDC)`);

    // Trustlines for every classic account that holds the token, then mint.
    const holders: [KeyPair, string][] = [
      ...checkerKeys.map((c) => [c.kp, "1000"] as [KeyPair, string]),
      [accounts.requester, "5000"],
      [accounts.tester1, "1000"],
      [accounts.tester2, "1000"],
      [accounts.gateway, "2000"],
      [accounts.admin, "0"],
    ];
    for (const [kp, amount] of holders) {
      await submitClassic(server, kp.secret, [Operation.changeTrust({ asset })], "trustline");
      if (amount !== "0") await submitClassic(server, accounts.issuer.secret, [Operation.payment({ destination: kp.public, asset, amount })], "mint");
    }
    log("minted tUSDC to the simulated checkers, the demo requester and the examiner's accounts");

    tokenId = await ensureAssetContract(server, accounts.admin.secret, asset);
    log(`token contract ${tokenId}`);
  }

  const dep = await deployContract(server, { admin: accounts.admin, examiner: accounts.examiner.public, tokenId, rules: DEMO_RULES, upgradeDelaySeconds });
  log(`deployed the Landed check contract ${dep.contractId} (wasm ${dep.wasmHash.slice(0, 12)}…)`);

  const checkers: SimulatedChecker[] = checkerKeys.map((c, i) => ({ id: c.id, name: simulatedName(c.id), account: c.kp, zone: DEMO_ZONES[0]!.id, port: CHECKER_PORT_BASE + i }));
  const state: LandedState = {
    version: 2,
    product: "checks",
    network: { rpc: TESTNET_RPC, passphrase: NETWORK_PASSPHRASE },
    contractId: dep.contractId,
    tokenId,
    tokenCode,
    tokenIssuer: accounts.issuer.public,
    tokenMode: "self-issued",
    wasmHash: dep.wasmHash,
    layout: dep.layout,
    upgradeable: true,
    upgradeDelaySeconds,
    deployedLedger: dep.ledger,
    deployTx: dep.tx,
    rules: Object.fromEntries(Object.entries(DEMO_RULES).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])),
    admin: accounts.admin,
    examiner: accounts.examiner,
    keeper: accounts.keeper,
    keeper2: accounts.keeper2,
    sponsor: accounts.sponsor,
    issuer: accounts.issuer,
    desk,
    deskSalt,
    gateway: accounts.gateway,
    requester: accounts.requester,
    testers: [accounts.tester1, accounts.tester2],
    checkers,
    zones: DEMO_ZONES,
    internalToken: keep?.internalToken ?? randomBytes(24).toString("hex"),
    ports: keep?.ports ?? DEFAULT_PORTS,
  };
  saveState(state);
  log(`state saved to ${STATE_FILE}`);

  const chain = new LandedChain(state.network.rpc, state.network.passphrase, state.contractId);
  chain.setViewSource(state.keeper.public);
  await retry(() => topUp(state, chain), 3);
  log("setup complete");
  return state;
}

async function retry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1500 * i);
    }
  }
}

/**
 * The demo has to hold the key of whoever owns its contract: the owner lifts suspensions, pauses
 * and upgrades. A run that moves ownership (the `ownership` and `multisig` scenarios) and is
 * interrupted can leave it somewhere else. Bring it back if the key is saved here. If it is not,
 * say so: nothing more can be done for that contract.
 */
async function ownerIsOurs(s: LandedState, chain: LandedChain): Promise<boolean> {
  const owner = await retry(() => chain.view<string | null>("get_owner"));
  if (owner === s.admin.public) return true;
  const multisig = owner ? multisigFor(owner) : null;
  if (multisig) {
    log(`the contract is owned by the saved multisig account ${multisig.contractId} (an interrupted run): handing it back to the admin key`);
    await handBackFromMultisig(chain, multisig, s.admin, s.admin);
    return true;
  }
  const held = [s.keeper, s.keeper2, s.requester, s.examiner, ...s.testers].find((k) => k.public === owner);
  if (held) {
    log("the contract is owned by another of this deployment's accounts (an interrupted run): handing it back to the admin key");
    await chain.invoke(held.secret, "transfer_ownership", addr(s.admin.public), u32((await chain.latestLedger()) + 500));
    await chain.invoke(s.admin.secret, "accept_ownership");
    return true;
  }
  log(`the contract's owner is ${owner}, and no key for that account is saved here: nobody can pause this contract, lift a suspension or upgrade it`);
  return false;
}

/**
 * Before this deployment moves to a new contract: the simulated checkers take the free part of
 * their deposits out of the old one, and the services' databases (which describe the old
 * contract's checks) are set aside. Nothing on the old contract is changed by anyone but them.
 */
async function leaveOldContract(old: LandedState): Promise<void> {
  const chain = new LandedChain(old.network.rpc, old.network.passphrase, old.contractId);
  chain.setViewSource(old.keeper.public);
  for (const c of old.checkers) {
    try {
      const view = await chain.getChecker(c.account.public);
      const free = view ? view.deposit - view.reserved : 0n;
      if (free > 0n) {
        await chain.withdraw(c.account.secret, free);
        log(`  ${c.name} took its free deposit (${free / ONE} ${old.tokenCode}) out of the old contract`);
      }
    } catch (e) {
      log(`  ${c.name} could not withdraw from the old contract (${(e as Error).message.slice(0, 80)}); it stays there`);
    }
  }
  setAsideContractFiles(old.contractId, (m) => log(`  ${m}`));
}

/**
 * Make sure every simulated checker is registered, on duty and has its full deposit, and that the
 * accounts that pay fees have test tokens. Deposits shrink when a demo makes a checker misbehave,
 * so this runs on every start.
 */
export async function topUp(s: LandedState, chain: LandedChain): Promise<void> {
  const server = rpcServer();
  const asset = new Asset(s.tokenCode, s.tokenIssuer);
  const mint = (to: string, units: bigint) => submitClassic(server, s.issuer.secret, [Operation.payment({ destination: to, asset, amount: (units / ONE).toString() })], "mint");

  // The contract trusts one ID desk key, set once by the owner. Every registration below needs it.
  const deskKey = deskPublicBytes(s.desk);
  if ((await chain.getAttester()) !== deskKey.toString("hex")) {
    await chain.setAttester(s.admin.secret, deskKey);
    log("the contract now trusts this deployment's ID desk (SIMULATED: it checks nothing)");
  }
  const now = BigInt(await chain.chainTime());

  for (const c of s.checkers) {
    const secret = c.account.secret;
    const identity = personIdentity(s.deskSalt, `simulated-checker-${c.id}`);
    const proofFor = (expires: bigint) => {
      const a = signAttestation(s.desk, s.contractId, c.account.public, identity, expires);
      return { identity: a.identity, expiresAt: a.expiresAt, attestation: a.attestation };
    };
    let view = await chain.getChecker(c.account.public);
    if (!view) {
      await chain.registerChecker(secret, c.zone, proofFor(now + SIMULATED_IDENTITY_SECONDS), simulatedChain(secret, 0).end);
      log(`registered ${c.name} in ${s.zones.find((z) => z.id === c.zone)?.name ?? `zone ${c.zone}`}, with an ID desk statement and a draw chain`);
      view = (await chain.getChecker(c.account.public))!;
    } else {
      if (view.identityExpires < now + 2n * 86_400n) {
        await chain.verifyIdentity(secret, proofFor(now + SIMULATED_IDENTITY_SECONDS));
        log(`  ${c.name}: ID desk statement renewed`);
      }
      // A draw chain that is missing, unknown or nearly used up is replaced by the next generation:
      // never by an old one, whose links are already public.
      const anchor = view.chainEnd ? Buffer.from(view.chainEnd, "hex") : null;
      const where = anchor ? locateChain(secret, anchor) : null;
      if (!anchor || !where || where.used >= CHAIN_LENGTH - 5) {
        const generation = where ? where.generation + 1 : 0;
        await chain.setChain(secret, simulatedChain(secret, generation).end);
        log(`  ${c.name}: draw chain ${anchor ? "replaced" : "set up"} (generation ${generation})`);
      }
    }
    if (view.suspended) {
      // The demo's hidden tests can suspend a simulated checker; the owner lifts it for the next run.
      await chain.invoke(s.admin.secret, "reinstate_checker", addr(c.account.public));
      log(`  ${c.name} was suspended by failed hidden tests: reinstated`);
    }
    if (!view.available) await chain.setAvailable(c.account.secret, true);
    if (view.deposit < CHECKER_DEPOSIT) {
      const need = CHECKER_DEPOSIT - view.deposit;
      const wallet = await chain.tokenBalance(s.tokenId, c.account.public);
      if (wallet < need) await mint(c.account.public, need - wallet + 100n * ONE);
      await chain.deposit(c.account.secret, need);
      log(`  ${c.name} deposit topped up by ${need / ONE} ${s.tokenCode}`);
    }
  }
  for (const [who, min] of [[s.requester, 200n], [s.gateway, 300n], ...s.testers.map((t) => [t, 50n] as [KeyPair, bigint])] as [KeyPair, bigint][]) {
    if ((await chain.tokenBalance(s.tokenId, who.public)) < min * ONE) await mint(who.public, 1000n * ONE);
  }
}

// Run directly: `npm run setup`
if (import.meta.url === `file://${process.argv[1]}`) {
  setup({ fresh: args.has("--fresh"), newContract: args.has("--new-contract") })
    .then((s) => console.log(`\nContract: ${s.contractId}\nToken:    ${s.tokenId}`))
    .catch((e) => {
      console.error(`\n[setup] failed: ${errorText(e)}`);
      process.exit(1);
    });
}
