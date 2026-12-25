// Shared types. Money is always a bigint in token base units (7 decimals) and
// travels as an integer string in JSON. Never a floating-point number.

export type Status = "Sealing" | "Revealing" | "Deciding" | "Final" | "Refunded";
export type SlotState = "Assigned" | "Sealed" | "Revealed" | "NoShow";
export type Answer = "yes" | "no" | null;
export type Tier = "New" | "Good" | "Fair" | "Poor";

/** Windows are seconds, percentages are basis points. Mirrors `Rules` in contracts/landed/src/types.rs. */
export interface Rules {
  minFee: bigint;
  maxFee: bigint;
  /** Stake reserved from each checker for one check = fee x this. */
  stakeMultiple: number;
  /** Of the stake: lost by a checker whose answer loses, or who seals and never reveals. */
  wrongBps: number;
  /** Of the stake: lost by a checker who never answers. */
  noShowBps: number;
  /** Of the stake: lost by a checker whose answer a hidden test proves wrong. */
  testFailBps: number;
  /** Of the fee: kept by the protocol when an answer is reached. */
  protocolFeeBps: number;
  sealWindow: bigint;
  revealWindow: bigint;
  decideWindow: bigint;
  /** After the answer, winners' stakes stay reserved this long. */
  holdPeriod: bigint;
  maxCheckers: number;
  maxFailedTests: number;
}

export interface SlotView {
  checker: string;
  state: SlotState;
  /** True for the two independent, sealed answers. False for an extra answer given in the open. */
  sealedRound: boolean;
  /** Hex. All zeros until sealed. */
  commitment: string;
  answer: Answer;
  /** Hex SHA-256 of the photo. All zeros until revealed. */
  evidence: string;
  lost: bigint;
  stakeHeld: boolean;
}

export interface CheckView {
  id: string;
  requester: string;
  zone: number;
  questionHash: string;
  seal: string;
  fee: bigint;
  stake: bigint;
  rules: Rules;
  status: Status;
  deadline: bigint;
  slots: SlotView[];
  answer: Answer;
  held: bigint;
  createdAt: bigint;
  decidedAt: bigint;
  releaseAfter: bigint;
  stakesReleased: boolean;
  testRevealed: boolean;
}

export interface CheckerView {
  zone: number;
  deposit: bigint;
  reserved: bigint;
  /** On duty: in the zone's list and so in the draw. The contract takes a checker who misses a check off duty. */
  available: boolean;
  suspended: boolean;
  right: number;
  wrong: number;
  noShows: number;
  testsPassed: number;
  /** Every hidden test ever failed. Never reset. */
  testsFailed: number;
  /** Hidden tests failed since the last reinstatement. Reaching the rules' limit suspends. */
  strikes: number;
}

/** Every token the contract holds is in exactly one of these. */
export interface Totals {
  deposits: bigint;
  activeFees: bigint;
  held: bigint;
  protocolFees: bigint;
  insurance: bigint;
  claimable: bigint;
}

/** What a requester asks. Public: checkers have to read it. Its SHA-256 goes on chain. */
export interface QuestionRecord {
  v: 1;
  zone: number;
  /** Where to go, in words. */
  place: string;
  /** Set only for the demo's made-up places, so simulated checkers can look up a made-up truth. */
  place_id?: string;
  /** A yes/no question. */
  question: string;
}
