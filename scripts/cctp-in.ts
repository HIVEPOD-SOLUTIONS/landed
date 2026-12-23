// npm run cctp:in -- --amount 5 [--to G...]
//
// Moves USDC from Arc Testnet into a Stellar wallet with Circle CCTP V2, so it can fund
// a Landed payout on the Circle-USDC instance. Burn on Arc, wait for Circle's attestation,
// then `mint_and_forward` on Stellar's CctpForwarder pays the wallet.
//
// Needs, in the environment (never commit them):
//   EVM_PRIVATE_KEY      0x... key of an Arc Testnet wallet holding testnet USDC (faucet.circle.com)
//   STELLAR_SECRET_KEY   S... key that pays the Stellar fee for the final step
// The --to wallet (default: the STELLAR_SECRET_KEY account) needs a USDC trustline first.
//
// Written from Circle's Arc to Stellar quickstart. It has NOT been run end to end by the
// author, because that needs funded accounts; see docs/CREDENTIALS.md.

import { Contract, Keypair, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { createPublicClient, createWalletClient, encodeFunctionData, http, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arcTestnet } from "viem/chains";
import { CCTP, buildForwarderHookData, contractToBytes32, pollAttestation } from "@landed/shared";

const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const log = (m: string) => console.log(`[cctp-in] ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const evmKey = process.env.EVM_PRIVATE_KEY;
const stellarSecret = process.env.STELLAR_SECRET_KEY;
if (!evmKey || !/^0x[0-9a-fA-F]{64}$/.test(evmKey)) throw new Error("Set EVM_PRIVATE_KEY (0x + 64 hex characters), the key of your Arc Testnet wallet.");
if (!stellarSecret) throw new Error("Set STELLAR_SECRET_KEY (S...), the Stellar account that pays the fee for the last step.");

const stellar = Keypair.fromSecret(stellarSecret);
const to = flag("to") ?? stellar.publicKey();
const amount = parseUnits(flag("amount") ?? "1", 6); // Arc USDC has 6 decimals
const maxFee = 500n; // 0.0005 USDC, as in Circle's quickstart
if (amount <= maxFee) throw new Error("amount is too small to cover the transfer fee");
const hookData = buildForwarderHookData(to); // throws for anything but G, C or M

const evm = privateKeyToAccount(evmKey as `0x${string}`);
const arcWallet = createWalletClient({ chain: arcTestnet, transport: http(), account: evm });
const arc = createPublicClient({ chain: arcTestnet, transport: http() });
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const PASSPHRASE = "Test SDF Network ; September 2015";

async function approve(): Promise<void> {
  log("approving Arc USDC for the TokenMessenger…");
  const hash = await arcWallet.sendTransaction({
    to: CCTP.arc.usdc,
    data: encodeFunctionData({
      abi: [{ type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ name: "", type: "bool" }] }],
      functionName: "approve",
      args: [CCTP.arc.tokenMessenger, amount],
    }),
  });
  await arc.waitForTransactionReceipt({ hash });
  log(`approve ${hash}`);
}

async function burn(): Promise<string> {
  log(`burning ${flag("amount") ?? "1"} USDC on Arc, forwarding to ${to}…`);
  const forwarder = contractToBytes32(CCTP.stellar.forwarder); // BOTH mintRecipient and destinationCaller, or funds are stuck
  const hash = await arcWallet.sendTransaction({
    to: CCTP.arc.tokenMessenger,
    data: encodeFunctionData({
      abi: [{ type: "function", name: "depositForBurnWithHook", stateMutability: "nonpayable", inputs: [{ name: "amount", type: "uint256" }, { name: "destinationDomain", type: "uint32" }, { name: "mintRecipient", type: "bytes32" }, { name: "burnToken", type: "address" }, { name: "destinationCaller", type: "bytes32" }, { name: "maxFee", type: "uint256" }, { name: "minFinalityThreshold", type: "uint32" }, { name: "hookData", type: "bytes" }], outputs: [] }],
      functionName: "depositForBurnWithHook",
      args: [amount, CCTP.stellarDomain, forwarder, CCTP.arc.usdc, forwarder, maxFee, 2000, hookData],
    }),
  });
  await arc.waitForTransactionReceipt({ hash });
  log(`burn ${hash}`);
  return hash;
}

async function attestation(hash: string) {
  log("waiting for Circle's attestation (standard transfers can take several minutes)…");
  for (;;) {
    const m = await pollAttestation(CCTP.arcTestnetDomain, hash).catch((e) => (log(`attestation poll: ${e instanceof Error ? e.message : e}`), null));
    if (m) return m;
    await sleep(5000);
  }
}

async function mintAndForward(message: string, att: string): Promise<string> {
  log("minting and forwarding on Stellar…");
  const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex.replace(/^0x/, ""), "hex"));
  const account = await server.getAccount(stellar.publicKey());
  const tx = new TransactionBuilder(account, { fee: "10000000", networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(CCTP.stellar.forwarder).call("mint_and_forward", bytes(message), bytes(att)))
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`mint_and_forward would fail: ${sim.error}`);
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(stellar);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
  let r = await server.getTransaction(sent.hash);
  while (r.status === "NOT_FOUND") {
    await sleep(2000);
    r = await server.getTransaction(sent.hash);
  }
  if (r.status !== "SUCCESS") throw new Error(`mint_and_forward failed on chain: ${sent.hash}`);
  return sent.hash;
}

async function main(): Promise<void> {
  await approve();
  const hash = await burn();
  const m = await attestation(hash);
  const stellarHash = await mintAndForward(m.message, m.attestation);
  log(`done: https://stellar.expert/explorer/testnet/tx/${stellarHash}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
