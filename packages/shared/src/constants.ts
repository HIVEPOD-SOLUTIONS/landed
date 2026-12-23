import { ONE } from "./money.js";
import type { Rules } from "./types.js";

/** Production-style defaults from PRD section 7. Starting assumptions, not validated pricing. */
export const PRODUCTION_RULES: Rules = {
  primaryWindow: 600n,
  backupWindow: 600n,
  proofGrace: 60n,
  disputeWindow: 86_400n,
  arbiterWindow: 172_800n,
  fundingWindow: 1_800n,
  disputeBondBps: 500,
  latePenaltyBps: 200,
  fraudSlashBps: 2_000,
  protocolFeeBps: 20,
  reserveBps: 10_000,
  minAmount: 1n * ONE,
  maxAmount: 100n * ONE,
};

/** Short windows so a whole payout fits inside a two-minute demo. */
export const DEMO_RULES: Rules = {
  ...PRODUCTION_RULES,
  primaryWindow: 45n,
  backupWindow: 60n,
  proofGrace: 15n,
  disputeWindow: 30n,
  arbiterWindow: 300n,
  fundingWindow: 180n,
};

export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const TESTNET_RPC = "https://soroban-testnet.stellar.org";
export const TESTNET_HORIZON = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const EXPLORER_TX = "https://stellar.expert/explorer/testnet/tx/";
export const EXPLORER_CONTRACT = "https://stellar.expert/explorer/testnet/contract/";
export const EXPLORER_ACCOUNT = "https://stellar.expert/explorer/testnet/account/";

/** The provider must have at least this many seconds left before it sends naira. */
export const MIN_SECONDS_LEFT_TO_SEND = 15;

/** Circle's testnet USDC issuer as listed in their docs. Re-check before use. */
export const CIRCLE_TESTNET_USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

/** Fixed demo exchange rate: kobo per 1 USDC (7-decimals unit scaled in code). Mock. */
export const MOCK_NGN_KOBO_PER_USDC = 1_600_00n; // 1,600.00 NGN
