// Bridge USDC from Arc Testnet into a Stellar wallet with Circle CCTP, driven from the browser.
//
//   1. the person's own EVM wallet (MetaMask or any EIP-1193 wallet) signs two Arc transactions:
//      approve, then depositForBurnWithHook. No private key ever reaches this app or the server.
//   2. the API fetches Circle's attestation for the burn (so the browser makes no cross-origin call);
//   3. the API submits `mint_and_forward` on Stellar and pays that fee, so the recipient needs no XLM.
//
// Testnet only; funds go to the Stellar address named in the burn's hook data.
// Run for real, this needs Arc Testnet USDC (faucet.circle.com), so the flow is tested here with a
// stand-in wallet and Circle's attestation service replaced by a fake (npm run ui-tour -- --only cctp).

import { CCTP, DEPOSIT_FOR_BURN_WITH_HOOK_ABI, ERC20_APPROVE_ABI, buildBurnCall, parseEvmUsdc } from "@landed/shared-browser";
import { api } from "./api";

/** The part of an EIP-1193 provider that this flow uses. */
export interface Eip1193 {
  request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
}

export const evmProvider = (): Eip1193 | null => (typeof window !== "undefined" ? ((window as unknown as { ethereum?: Eip1193 }).ethereum ?? null) : null);

export interface BurnResult {
  account: `0x${string}`;
  approveHash: `0x${string}`;
  burnHash: `0x${string}`;
  explorer: (hash: string) => string;
}

export type Step = "wallet" | "network" | "approve" | "burn" | "attest" | "mint";

/**
 * Sign and send the two Arc transactions. `recipient` is the Stellar address that gets the USDC.
 * `onStep` is told which step is waiting, so the UI can show it.
 */
export async function burnOnArc(provider: Eip1193, amountText: string, recipient: string, onStep: (s: Step) => void = () => undefined): Promise<BurnResult> {
  const amount = parseEvmUsdc(amountText);
  const call = buildBurnCall(amount, recipient); // validates the amount and the Stellar recipient
  const { createPublicClient, createWalletClient, custom } = await import("viem");
  const { arcTestnet } = await import("viem/chains");

  onStep("wallet");
  const wallet = createWalletClient({ chain: arcTestnet, transport: custom(provider) });
  const reader = createPublicClient({ chain: arcTestnet, transport: custom(provider) });
  const [account] = await wallet.requestAddresses();
  if (!account) throw new Error("the wallet did not share an account");

  onStep("network");
  try {
    await wallet.switchChain({ id: arcTestnet.id });
  } catch (e) {
    // 4902: the wallet does not know Arc Testnet yet. Add it, then switch.
    if ((e as { code?: number }).code !== 4902 && !/unrecognized chain|not been added/i.test(String((e as Error).message))) throw e;
    await wallet.addChain({ chain: arcTestnet });
    await wallet.switchChain({ id: arcTestnet.id });
  }

  onStep("approve");
  const approveHash = await wallet.writeContract({ account, chain: arcTestnet, address: call.approve.address, abi: ERC20_APPROVE_ABI, functionName: "approve", args: [call.approve.spender, call.approve.amount] });
  await reader.waitForTransactionReceipt({ hash: approveHash });

  onStep("burn");
  const burnHash = await wallet.writeContract({ account, chain: arcTestnet, address: call.burn.address, abi: DEPOSIT_FOR_BURN_WITH_HOOK_ABI, functionName: "depositForBurnWithHook", args: call.burn.args });
  await reader.waitForTransactionReceipt({ hash: burnHash });
  const base = arcTestnet.blockExplorers?.default.url ?? "";
  return { account, approveHash, burnHash, explorer: (h) => `${base}/tx/${h}` };
}

/** Poll the API until Circle has attested the burn. Standard transfers can take several minutes. */
export async function waitForAttestation(burnHash: string, opts: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal; onTick?: (waitedMs: number) => void } = {}): Promise<{ message: string; attestation: string }> {
  const interval = opts.intervalMs ?? 5000;
  const timeout = opts.timeoutMs ?? 30 * 60_000;
  const start = Date.now();
  for (;;) {
    if (opts.signal?.aborted) throw new Error("cancelled");
    const r = await api.cctpAttestation(burnHash);
    if (r.status === "complete" && r.message && r.attestation) return { message: r.message, attestation: r.attestation };
    const waited = Date.now() - start;
    if (waited > timeout) throw new Error("Circle has not attested the burn yet. Your USDC is not lost: come back and press the button again with the same burn hash.");
    opts.onTick?.(waited);
    await new Promise((res) => setTimeout(res, interval));
  }
}

/** Ask the API to mint and forward on Stellar (the fee is paid by the API's sponsor account). */
export const mintOnStellar = (message: string, attestation: string) => api.cctpMint(message, attestation);

export { CCTP };
