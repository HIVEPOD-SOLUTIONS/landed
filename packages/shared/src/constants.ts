import { ONE } from "./money.js";
import type { Rules } from "./types.js";

/** Starting assumptions for a real deployment (hours, not seconds). Not validated pricing. */
export const PRODUCTION_RULES: Rules = {
  minFee: 1n * ONE,
  maxFee: 100n * ONE,
  stakeMultiple: 5,
  wrongBps: 5_000,
  noShowBps: 1_000,
  testFailBps: 10_000,
  protocolFeeBps: 1_000,
  sealWindow: 6n * 3_600n,
  revealWindow: 3_600n,
  decideWindow: 6n * 3_600n,
  holdPeriod: 24n * 3_600n,
  maxCheckers: 5,
  maxFailedTests: 3,
  appealBondMultiple: 3,
};

/** Short windows so a whole check, even one with a replacement, fits in a few minutes. */
export const DEMO_RULES: Rules = {
  ...PRODUCTION_RULES,
  sealWindow: 120n,
  revealWindow: 45n,
  decideWindow: 90n,
  // Also the time the requester has to appeal, so long enough to read the answer and decide.
  holdPeriod: 90n,
};

/** Links in the hash chain a checker registers for the private draw. One link is used per claim. */
export const CHAIN_LENGTH = 2000;

/** The fee the demo suggests for one check. */
export const DEMO_FEE = 2n * ONE;

export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const TESTNET_RPC = "https://soroban-testnet.stellar.org";
export const TESTNET_HORIZON = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const EXPLORER_TX = "https://stellar.expert/explorer/testnet/tx/";
export const EXPLORER_CONTRACT = "https://stellar.expert/explorer/testnet/contract/";
export const EXPLORER_ACCOUNT = "https://stellar.expert/explorer/testnet/account/";

/** A checker must have at least this many seconds left before it sends an answer. */
export const MIN_SECONDS_LEFT_TO_ANSWER = 10;
