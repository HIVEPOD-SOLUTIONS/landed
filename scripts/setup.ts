// npm run setup [-- --fresh] [-- --circle]
//
// Prepares everything the demo needs on Stellar TESTNET, and is safe to re-run:
//   1. checks prerequisites (Node 22.12+, the contract WASM, testnet reachable)
//   2. creates throwaway testnet accounts and funds them with test XLM (friendbot)
//   3. creates the self-issued demo token tUSDC (or, with --circle, uses Circle's
//      testnet USDC, which needs a manual faucet step: see README)
//   4. deploys the Fallback Pay contract, or reuses the one in .landed/state.json
//   5. registers providers A and B and funds their deposits
// Keys are throwaway testnet keys written to .landed/state.json (gitignored).

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { Asset, Operation, hash } from "@stellar/stellar-sdk";
import {
  CIRCLE_TESTNET_USDC_ISSUER,
  DEFAULT_PORTS,
  DEMO_RULES,
  LandedChain,
  NETWORK_PASSPHRASE,
  ONE,
  TESTNET_RPC,
  addr,
  bytes as bytesArg,
  deployContract,
  upgradeContract,
  deployOracle,
  u32,
  u64,
  ensureAssetContract,
  friendbot,
  i128,
  newKeyPair,
  rawPublicKey,
  readWasm,
  rpcServer,
  saveState,
  sleep,
  submitClassic,
  tryLoadState,
  wasmPath,
  type LandedState,
} from "@fallbackpay/shared";

const log = (m: string) => console.log(`[setup] ${m}`);
const args = new Set(process.argv.slice(2));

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

export async function setup(opts: { fresh?: boolean; circle?: boolean } = {}): Promise<LandedState> {
  await checkPrerequisites();
  const server = rpcServer();

  let existing = opts.fresh ? null : tryLoadState();
  // The contract has no upgrade function: if the committed WASM changed, the saved deployment is old code.
  const currentWasmHash = Buffer.from(hash(readWasm())).toString("hex");
  if (existing && existing.wasmHash !== currentWasmHash) {
    if (existing.upgradeable) {
      // Keep the contract, its payouts and its deposits: upgrade the code in place.
      log("the contract code changed since the saved deployment: upgrading it in place (timelocked)");
      const up = await upgradeContract(server, existing.admin, existing.contractId, { log: (m) => log(`  ${m}`) });
      existing = { ...existing, wasmHash: up.wasmHash };
      saveState(existing);
    } else {
      log("the contract code changed, and this deployment predates upgrades, so a new contract will be deployed");
      existing = null;
    }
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
    arbiter: newKeyPair(),
    keeper: newKeyPair(),
    keeper2: newKeyPair(),
    sponsor: newKeyPair(),
    issuer: newKeyPair(),
    sender: newKeyPair(),
    confirmer: newKeyPair(),
    a: newKeyPair(),
    b: newKeyPair(),
  };
  // Several attestors (P2): each checks the bank on its own, and `threshold` of them must sign.
  // The upgrade timelock (seconds): short for the demo, days for real money. It can only be raised later.
  const upgradeDelaySeconds = Number(process.env.UPGRADE_DELAY_S ?? 60);
  const attestorCount = Number(process.env.ATTESTORS ?? 3);
  const attestorThreshold = Number(process.env.ATTESTOR_THRESHOLD ?? Math.floor(attestorCount / 2) + 1);
  const attestors = Array.from({ length: attestorCount }, () => newKeyPair());
  const quoteA = newKeyPair();
  const quoteB = newKeyPair();

  log("creating throwaway testnet accounts (friendbot)");
  for (const [name, kp] of Object.entries(accounts)) {
    await friendbot(kp.public, server);
    log(`  funded ${name.padEnd(9)} ${kp.public}`);
    await sleep(300);
  }

  let tokenCode = "tUSDC";
  let issuer = accounts.issuer.public;
  let mode: LandedState["tokenMode"] = "self-issued";
  if (opts.circle) {
    tokenCode = "USDC";
    issuer = CIRCLE_TESTNET_USDC_ISSUER;
    mode = "circle";
  }
  const asset = new Asset(tokenCode, issuer);
  log(`token: ${tokenCode}:${issuer.slice(0, 8)}… (${mode})`);

  // Trustlines for everyone who holds the token as a classic account.
  for (const kp of [accounts.a, accounts.b, accounts.sender, accounts.confirmer, accounts.admin]) {
    await submitClassic(server, kp.secret, [Operation.changeTrust({ asset })], "trustline");
  }
  if (mode === "self-issued") {
    for (const [kp, amt] of [[accounts.a, "2000"], [accounts.b, "2000"], [accounts.sender, "5000"]] as const) {
      await submitClassic(server, accounts.issuer.secret, [Operation.payment({ destination: kp.public, asset, amount: amt })], "mint");
    }
    log("minted tUSDC to providers A, B and the demo sender");
  } else {
    log("Circle USDC: get test USDC from https://faucet.circle.com (Stellar testnet) for provider A, B and the sender, then re-run.");
  }

  const tokenId = await ensureAssetContract(server, accounts.admin.secret, asset);
  log(`token contract ${tokenId}`);

  const dep = await deployContract(server, {
    admin: accounts.admin,
    arbiter: accounts.arbiter.public,
    tokenId,
    attestorPublicRaw: attestors.map((k) => rawPublicKey(k.secret)),
    attestorThreshold,
    rules: DEMO_RULES,
    upgradeDelaySeconds,
  });
  log(`deployed Fallback Pay contract ${dep.contractId} (wasm ${dep.wasmHash.slice(0, 12)}…); ${attestorThreshold}-of-${attestorCount} attestors`);

  // Mock T-bill collateral (P1-c): a self-issued mTBILL, a hand-set oracle, and provider A posts it instead of USDC.
  let tbill: LandedState["tbill"];
  if (mode === "self-issued" && process.env.TBILL !== "0") {
    const tAsset = new Asset("mTBILL", accounts.issuer.public);
    // Anyone who can be paid a T-bill penalty needs a trustline: the backup provider and the sender (refunds).
    for (const kp of [accounts.a, accounts.b, accounts.sender, accounts.confirmer]) {
      await submitClassic(server, kp.secret, [Operation.changeTrust({ asset: tAsset })], "mTBILL trustline");
    }
    await submitClassic(server, accounts.issuer.secret, [Operation.payment({ destination: accounts.a.public, asset: tAsset, amount: "1000" })], "mint mTBILL");
    const tTokenId = await ensureAssetContract(server, accounts.admin.secret, tAsset);
    const oracleId = await deployOracle(server, accounts.admin, 10_500_000n); // 1 mTBILL = 1.05 tUSDC (mock)
    const maxAge = 900;
    await chainFor(dep.contractId).invoke(accounts.admin.secret, "set_tbill", addr(tTokenId), addr(oracleId), u32(9_500), u64(BigInt(maxAge)));
    tbill = { tokenId: tTokenId, code: "mTBILL", issuer: accounts.issuer.public, oracleId, haircutBps: 9_500, maxAge, collateralProvider: "A" };
    log(`mock T-bill ${tTokenId} with oracle ${oracleId}; provider A will post it as collateral`);
  }

  const state: LandedState = {
    version: 1,
    network: { rpc: TESTNET_RPC, passphrase: NETWORK_PASSPHRASE },
    contractId: dep.contractId,
    tokenId,
    tokenCode,
    tokenIssuer: issuer,
    tokenMode: mode,
    wasmHash: dep.wasmHash,
    upgradeable: true,
    upgradeDelaySeconds,
    deployedLedger: dep.ledger,
    deployTx: dep.tx,
    rules: Object.fromEntries(Object.entries(DEMO_RULES).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])),
    admin: accounts.admin,
    arbiter: accounts.arbiter,
    attestors,
    attestorThreshold,
    ...(tbill ? { tbill } : {}),
    keeper: accounts.keeper,
    keeper2: accounts.keeper2,
    sponsor: accounts.sponsor,
    issuer: accounts.issuer,
    sender: accounts.sender,
    confirmer: accounts.confirmer,
    providers: {
      A: { account: accounts.a, quote: quoteA, name: "Provider A", rateKoboPerUsdc: "160000", port: DEFAULT_PORTS.providerA },
      B: { account: accounts.b, quote: quoteB, name: "Provider B", rateKoboPerUsdc: "159000", port: DEFAULT_PORTS.providerB },
    },
    internalToken: randomBytes(24).toString("hex"),
    encryptionKey: randomBytes(32).toString("hex"),
    ports: DEFAULT_PORTS,
  };
  saveState(state);

  const chain = new LandedChain(state.network.rpc, state.network.passphrase, state.contractId);
  chain.setViewSource(state.keeper.public);
  for (const id of ["A", "B"] as const) {
    const p = state.providers[id];
    await chain.invoke(accounts.admin.secret, "add_provider", addr(p.account.public), bytesArg(rawPublicKey(p.quote.secret)));
    log(`registered ${p.name}`);
  }
  await topUp(state, chain);
  log("setup complete");
  return state;
}


/** Make sure both providers have a 300-token deposit on chain. */
/** Fallback Pay client for a contract that has just been deployed (before state is saved). */
function chainFor(contractId: string): LandedChain {
  const c = new LandedChain(TESTNET_RPC, NETWORK_PASSPHRASE, contractId);
  return c;
}

async function topUp(s: LandedState, chain: LandedChain): Promise<void> {
  for (const id of ["A", "B"] as const) {
    const p = s.providers[id];
    const view = await chain.getProvider(p.account.public).catch(() => null);
    if (!view) {
      await chain.invoke(s.admin.secret, "add_provider", addr(p.account.public), bytesArg(rawPublicKey(p.quote.secret)));
    }
    if (s.tbill && s.tbill.collateralProvider === id) {
      // This provider posts mock T-bills instead of the main token.
      const haveT = view?.tbillDeposit ?? 0n;
      const wantT = BigInt(process.env.PROVIDER_TBILL_DEPOSIT ?? "320") * ONE;
      if (haveT < wantT) {
        const topT = wantT - haveT;
        const balT = await chain.tokenBalance(s.tbill.tokenId, p.account.public);
        if (balT < topT) {
          log(`  ${p.name} wallet has only ${balT / ONE} ${s.tbill.code}; cannot top up (needs ${topT / ONE}).`);
        } else {
          await chain.invoke(p.account.secret, "deposit_tbill", addr(p.account.public), i128(topT));
          log(`  ${p.name} collateral topped up by ${topT / ONE} ${s.tbill.code} (valued at 95% of the oracle price)`);
        }
      }
      continue;
    }
    const have = view?.deposit ?? 0n;
    const want = BigInt(process.env.PROVIDER_DEPOSIT_USDC ?? "300") * ONE;
    if (have < want) {
      const bal = await chain.tokenBalance(s.tokenId, p.account.public);
      const top = want - have;
      if (bal < top) {
        log(`  ${p.name} wallet has only ${bal / ONE} ${s.tokenCode}; cannot top up the deposit (needs ${top / ONE}).`);
        continue;
      }
      await chain.invoke(p.account.secret, "deposit", addr(p.account.public), i128(top));
      log(`  ${p.name} deposit topped up by ${top / ONE} ${s.tokenCode}`);
    }
  }
}

// Run directly: `npm run setup`
if (import.meta.url === `file://${process.argv[1]}`) {
  setup({ fresh: args.has("--fresh"), circle: args.has("--circle") })
    .then((s) => console.log(`\nContract: ${s.contractId}\nToken:    ${s.tokenId}`))
    .catch((e) => {
      console.error(`\n[setup] failed: ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    });
}
