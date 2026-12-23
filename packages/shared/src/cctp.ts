// Circle CCTP V2 helpers for moving USDC INTO a Landed sender wallet from another chain.
//
// Route: burn USDC on a source chain (Arc Testnet in the script) with a hook, Circle attests
// the burn, then `mint_and_forward` on Stellar's CctpForwarder mints and pays the sender's
// Stellar account. After that the sender uses Landed as usual.
//
// Facts here come from Circle's CCTP-on-Stellar reference and Arc/Stellar quickstart
// (developers.circle.com/cctp). Contract addresses are Circle's, not ours.
// Honest limits: the forwarder accepts G, C or M recipients. Landed's W... deposit
// addresses are not documented as accepted, so CCTP funds the sender's WALLET, not a deposit address.
// Only works with the Circle-USDC instance (the self-issued demo token is not Circle USDC).

import { StrKey } from "@stellar/stellar-sdk";

export const CCTP = {
  stellarDomain: 27,
  arcTestnetDomain: 26,
  /** Stellar testnet contracts (Circle). */
  stellar: {
    tokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
    messageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
    forwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
    usdc: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  },
  /** Arc Testnet (EVM). USDC is also its gas token. */
  arc: {
    usdc: "0x3600000000000000000000000000000000000000",
    tokenMessenger: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
    messageTransmitter: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
  },
  irisSandbox: "https://iris-api-sandbox.circle.com",
} as const;

export const isForwardRecipient = (s: string): boolean => StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s) || StrKey.isValidMed25519PublicKey(s);

/** Hook data for the CctpForwarder: 24 zero bytes, version 0, strkey length, then the strkey as UTF-8. */
export function buildForwarderHookData(forwardRecipient: string): `0x${string}` {
  if (!isForwardRecipient(forwardRecipient)) throw new Error(`forward recipient must be a Stellar G..., C... or M... address, got ${forwardRecipient}`);
  const who = Buffer.from(forwardRecipient, "utf8");
  const b = Buffer.alloc(32 + who.length);
  b.writeUInt32BE(0, 24);
  b.writeUInt32BE(who.length, 28);
  who.copy(b, 32);
  return `0x${b.toString("hex")}`;
}

/** The inverse, for checking a burn message before relying on it. Returns null for anything malformed. */
export function decodeForwarderHookData(hex: string): { version: number; forwardRecipient: string } | null {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (!/^([0-9a-f]{2})+$/i.test(h)) return null;
  const b = Buffer.from(h, "hex");
  if (b.length < 32 || !b.subarray(0, 24).every((x) => x === 0)) return null;
  const len = b.readUInt32BE(28);
  if (b.length < 32 + len) return null;
  const who = b.subarray(32, 32 + len).toString("utf8");
  return isForwardRecipient(who) ? { version: b.readUInt32BE(24), forwardRecipient: who } : null;
}

/** A Stellar contract address as the 0x-prefixed bytes32 an EVM burn expects (mintRecipient, destinationCaller). */
export function contractToBytes32(strkey: string): `0x${string}` {
  if (!StrKey.isValidContract(strkey)) throw new Error(`not a contract address: ${strkey}`);
  return `0x${Buffer.from(StrKey.decodeContract(strkey)).toString("hex")}`;
}

/** USDC has 6 decimals on EVM chains and 7 on Stellar. */
export const evmToStellarUnits = (evm: bigint): bigint => evm * 10n;
export const stellarToEvmUnits = (stellar: bigint): bigint => stellar / 10n; // the 7th decimal cannot cross

export interface CctpPlan {
  source: "Arc Testnet";
  recipient: string;
  hook_data: `0x${string}`;
  steps: string[];
  contracts: { arc_token_messenger: string; arc_usdc: string; stellar_forwarder: string };
  caveats: string[];
}

/** What the sender must do, with the exact hook data for their wallet. Pure: it moves nothing. */
export function cctpPlan(recipient: string): CctpPlan {
  return {
    source: "Arc Testnet",
    recipient,
    hook_data: buildForwarderHookData(recipient),
    steps: [
      "Get Arc Testnet USDC from faucet.circle.com (it is also Arc's gas token).",
      `Run: npm run cctp:in -- --amount 5 --to ${recipient}  (needs EVM_PRIVATE_KEY and STELLAR_SECRET_KEY in the environment).`,
      "The script burns on Arc, waits for Circle's attestation, then mints and forwards on Stellar.",
      "When the USDC shows in your wallet, use Landed as normal.",
    ],
    contracts: { arc_token_messenger: CCTP.arc.tokenMessenger, arc_usdc: CCTP.arc.usdc, stellar_forwarder: CCTP.stellar.forwarder },
    caveats: [
      "A G... recipient needs a USDC trustline first, or the mint fails.",
      "mintRecipient and destinationCaller must both be the Stellar CctpForwarder or the funds are stuck for good (Circle's warning).",
      "Works with the Circle-USDC instance only, not the self-issued demo token.",
    ],
  };
}

export interface IrisMessage {
  message: string;
  attestation: string;
  status: string;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** One poll of Circle's sandbox attestation API. Returns the message once it is complete, else null. */
export async function pollAttestation(sourceDomain: number, txHash: string, fetchImpl: FetchLike = fetch as unknown as FetchLike, base: string = CCTP.irisSandbox): Promise<IrisMessage | null> {
  const r = await fetchImpl(`${base}/v2/messages/${sourceDomain}?transactionHash=${encodeURIComponent(txHash)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`attestation service answered ${r.status}`);
  const m = ((await r.json()) as { messages?: IrisMessage[] }).messages?.[0];
  return m && m.status === "complete" ? m : null;
}
