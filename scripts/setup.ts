// npm run setup [-- --fresh]
//
// Prepares everything the demo needs on Stellar TESTNET, and is safe to re-run:
//   1. checks prerequisites (Node 22.12+, the contract WASM, testnet reachable)
//   2. creates throwaway testnet accounts and funds them with test XLM (friendbot)
//   3. creates the self-issued demo token tUSDC
//   4. deploys the Landed check contract, or reuses the one in the state folder
//      (and upgrades it in place, through its timelock, if the contract code changed)
//   5. registers four SIMULATED checkers in the demo zone and funds their deposits
// Keys are throwaway testnet keys written to .landed-checks/state.json (gitignored).

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { Asset, Operation, hash } from "@stellar/stellar-sdk";
import {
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
  deployContract,
  ensureAssetContract,
  friendbot,
  newKeyPair,
  readWasm,
  rpcServer,
  saveState,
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

/** What each simulated checker keeps on deposit. Enough for ten checks at the demo fee at once. */
const CHECKER_DEPOSIT = BigInt(process.env.CHECKER_DEPOSIT ?? "100") * ONE;

export async function checkPrerequisites(): Promise<void> {
  const [maj, min] = process.versions.node.split(".").map(Number) as [number, number];
  if (maj < 22 || (maj === 22 && min < 12)) throw new Error(`Node 22.12 or newer is required (this is ${process.versions.node}).`);
  if (!existsSync(wasmPath())) {
    throw new Error(`Contract WASM not found at ${wasmPath()}.\nBuild it with: npm run build:contract   (needs Rust, the wasm32v1-none target and stellar-cli 30+)`);
  }
  const server = rpcServer();
  const h = await server.getHealth().catch(() => null);
  if (!h || h.status !== "healthy") throw new Error(`Stellar testnet RPC (${TESTNET_RPC}) is not reachable or not healthy.`);
  log(`testnet healthy at ledger ${h.latestLedger}`);
}

export async function setup(opts: { fresh?: boolean } = {}): Promise<LandedState> {
  await checkPrerequisites();
  const server = rpcServer();

  // A state folder from the payout product must never be read as check state, and its contract
  // must never be "upgraded" to this one. Set it aside untouched.
  setAsidePayoutState(log);

  let existing = opts.fresh ? null : tryLoadState();
  const currentWasmHash = Buffer.from(hash(readWasm())).toString("hex");
  if (existing && existing.wasmHash !== currentWasmHash) {
    // Keep the contract, its checks and its deposits: upgrade the code in place.
    log("the contract code changed since the saved deployment: upgrading it in place (timelocked)");
    const up = await upgradeContract(server, existing.admin, existing.contractId, { log: (m) => log(`  ${m}`) });
    existing = { ...existing, wasmHash: up.wasmHash };
    saveState(existing);
  }
  if (existing) {
    const chain = new LandedChain(existing.network.rpc, existing.network.passphrase, existing.contractId);
    chain.setViewSource(existing.keeper.public);
    try {
      await chain.getRules();
      log(`reusing contract ${existing.contractId}`);
      await topUp(existing, chain);
      return existing;
    } catch (e) {
      log(`saved contract is not usable (${(e as Error).message.slice(0, 80)}). Deploying a new one.`);
    }
  }

  const accounts = {
    admin: newKeyPair(),
    examiner: newKeyPair(),
    keeper: newKeyPair(),
    keeper2: newKeyPair(),
    sponsor: newKeyPair(),
    issuer: newKeyPair(),
    requester: newKeyPair(),
    tester1: newKeyPair(),
    tester2: newKeyPair(),
  };
  const checkerKeys = ["A", "B", "C", "D"].map((id) => ({ id, kp: newKeyPair() }));
  // The upgrade timelock (seconds): short for the demo, days for real money. It can only be raised later.
  const upgradeDelaySeconds = Number(process.env.UPGRADE_DELAY_S ?? 60);

  log("creating throwaway testnet accounts (friendbot)");
  for (const [name, kp] of [...Object.entries(accounts), ...checkerKeys.map((c) => [`checker ${c.id}`, c.kp] as [string, KeyPair])]) {
    await friendbot(kp.public, server);
    log(`  funded ${name.padEnd(10)} ${kp.public}`);
    await sleep(300);
  }

  const tokenCode = "tUSDC";
  const asset = new Asset(tokenCode, accounts.issuer.public);
  log(`token: ${tokenCode}:${accounts.issuer.public.slice(0, 8)}… (self-issued test token, not Circle's USDC)`);

  // Trustlines for every classic account that holds the token, then mint.
  const holders: [KeyPair, string][] = [
    ...checkerKeys.map((c) => [c.kp, "1000"] as [KeyPair, string]),
    [accounts.requester, "5000"],
    [accounts.tester1, "1000"],
    [accounts.tester2, "1000"],
    [accounts.admin, "0"],
  ];
  for (const [kp, amount] of holders) {
    await submitClassic(server, kp.secret, [Operation.changeTrust({ asset })], "trustline");
    if (amount !== "0") await submitClassic(server, accounts.issuer.secret, [Operation.payment({ destination: kp.public, asset, amount })], "mint");
  }
  log("minted tUSDC to the simulated checkers, the demo requester and the examiner's accounts");

  const tokenId = await ensureAssetContract(server, accounts.admin.secret, asset);
  log(`token contract ${tokenId}`);

  const dep = await deployContract(server, { admin: accounts.admin, examiner: accounts.examiner.public, tokenId, rules: DEMO_RULES, upgradeDelaySeconds });
  log(`deployed the Landed check contract ${dep.contractId} (wasm ${dep.wasmHash.slice(0, 12)}…)`);

  const checkers: SimulatedChecker[] = checkerKeys.map((c, i) => ({ id: c.id, name: `Checker ${c.id} (simulated)`, account: c.kp, zone: DEMO_ZONES[0]!.id, port: CHECKER_PORT_BASE + i }));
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
    requester: accounts.requester,
    testers: [accounts.tester1, accounts.tester2],
    checkers,
    zones: DEMO_ZONES,
    internalToken: randomBytes(24).toString("hex"),
    ports: DEFAULT_PORTS,
  };
  saveState(state);
  log(`state saved to ${STATE_FILE}`);

  const chain = new LandedChain(state.network.rpc, state.network.passphrase, state.contractId);
  chain.setViewSource(state.keeper.public);
  await topUp(state, chain);
  log("setup complete");
  return state;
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
  for (const c of s.checkers) {
    let view = await chain.getChecker(c.account.public);
    if (!view) {
      await chain.registerChecker(c.account.secret, c.zone);
      log(`registered ${c.name} in ${s.zones.find((z) => z.id === c.zone)?.name ?? `zone ${c.zone}`}`);
      view = (await chain.getChecker(c.account.public))!;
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
  for (const [who, min] of [[s.requester, 200n], ...s.testers.map((t) => [t, 50n] as [KeyPair, bigint])] as [KeyPair, bigint][]) {
    if ((await chain.tokenBalance(s.tokenId, who.public)) < min * ONE) await mint(who.public, 1000n * ONE);
  }
}

// Run directly: `npm run setup`
if (import.meta.url === `file://${process.argv[1]}`) {
  setup({ fresh: args.has("--fresh") })
    .then((s) => console.log(`\nContract: ${s.contractId}\nToken:    ${s.tokenId}`))
    .catch((e) => {
      console.error(`\n[setup] failed: ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    });
}
