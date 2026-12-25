use soroban_sdk::{contracterror, contracttype, Address, BytesN, Vec};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    Paused = 1,
    CheckExists = 2,
    CheckNotFound = 3,
    CheckerNotFound = 4,
    CheckerExists = 5,
    /// The zone already has all the checkers it can hold ON DUTY.
    ZoneFull = 6,
    /// The zone has fewer than two eligible checkers for this check.
    NotEnoughCheckers = 7,
    FeeOutOfRange = 8,
    WrongStatus = 9,
    TooLate = 10,
    TooEarly = 11,
    /// This address has no open slot on the check for this step.
    NotAssigned = 12,
    AlreadyAnswered = 13,
    /// The revealed answer, salt and photo hash do not match the sealed answer.
    BadReveal = 14,
    /// The answer and salt do not match the check's seal, so this is not the hidden test it claims to be.
    BadTestSeal = 15,
    TestAlreadyRevealed = 16,
    NothingClaimable = 17,
    InvalidAmount = 18,
    InvalidRules = 19,
    Overflow = 20,
    InsufficientProtocolFees = 21,
    InsufficientUnreserved = 22,
    NothingToRelease = 23,
    InvalidZone = 24,
    /// A suspended checker cannot go on duty. Only the owner lifts a suspension.
    Suspended = 25,
    NoUpgradePending = 42,
    UpgradeNotReady = 43,
    UpgradePending = 44,
    InvalidUpgradeDelay = 45,
    /// Renouncing ownership would leave nobody able to upgrade, pause or withdraw, so it is disabled.
    OwnershipCannotBeRenounced = 47,
    /// The `caller` argument of `pause` or `unpause` is not the owner.
    NotOwner = 48,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Status {
    /// Two checkers must send sealed answers.
    Sealing,
    /// Both sealed; they must reveal.
    Revealing,
    /// One more checker answers in the open.
    Deciding,
    /// The answer is on chain and the two matching checkers are paid.
    Final,
    /// No answer was reached; the requester was repaid.
    Refunded,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum SlotState {
    /// Picked, has not answered yet.
    Assigned,
    /// Sent a sealed answer.
    Sealed,
    /// Its answer is public.
    Revealed,
    /// Did not answer in time (or sealed and never revealed) and was penalised.
    NoShow,
}

/// No answer yet.
pub const ANSWER_NONE: u32 = 0;
pub const ANSWER_YES: u32 = 1;
pub const ANSWER_NO: u32 = 2;

/// Windows are seconds, percentages are basis points (rounded down).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    pub min_fee: i128,
    pub max_fee: i128,
    /// Stake reserved from each checker for one check = fee x this.
    pub stake_multiple: u32,
    /// Of the stake: lost by a checker whose answer loses, or who seals and never reveals.
    pub wrong_bps: u32,
    /// Of the stake: lost by a checker who never answers.
    pub no_show_bps: u32,
    /// Of the stake: lost by a checker whose answer a hidden test proves wrong.
    pub test_fail_bps: u32,
    /// Of the fee: kept by the protocol when an answer is reached.
    pub protocol_fee_bps: u32,
    pub seal_window: u64,
    pub reveal_window: u64,
    pub decide_window: u64,
    /// After the answer, winners' stakes stay reserved this long so a hidden test can still be revealed.
    pub hold_period: u64,
    /// Most checkers ever assigned to one check.
    pub max_checkers: u32,
    /// A checker is suspended at this many failed hidden tests (since it was last reinstated).
    pub max_failed_tests: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Checker {
    pub zone: u32,
    pub deposit: i128,
    /// Part of the deposit reserved as stake for live checks. Never more than the deposit.
    pub reserved: i128,
    /// On duty when true: in the zone's list and so in the draw. A checker who misses a check is
    /// taken off duty and has to come back by itself.
    pub available: bool,
    /// Set after too many failed hidden tests. Only the owner can lift it.
    pub suspended: bool,
    pub right: u32,
    pub wrong: u32,
    pub no_shows: u32,
    pub tests_passed: u32,
    /// Every hidden test ever failed. Never reset: it is part of the public record.
    pub tests_failed: u32,
    /// Hidden tests failed since the last reinstatement. Reaching `max_failed_tests` suspends.
    pub strikes: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Slot {
    pub checker: Address,
    pub state: SlotState,
    /// True for the two independent, sealed answers. False for an extra answer given in the open.
    pub sealed_round: bool,
    /// All zeros until sealed.
    pub commitment: BytesN<32>,
    /// `ANSWER_NONE` until revealed.
    pub answer: u32,
    /// SHA-256 of the photo. All zeros until revealed.
    pub evidence: BytesN<32>,
    /// What this checker has lost on this check.
    pub lost: i128,
    /// The stake for this check is still reserved in the checker's deposit.
    pub stake_held: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Check {
    pub id: BytesN<32>,
    pub requester: Address,
    pub zone: u32,
    /// SHA-256 of the question record (question, place, zone). The text itself is public off chain.
    pub question_hash: BytesN<32>,
    /// Random for a real check. For a hidden test: a commitment to the known answer. They look the same.
    pub seal: BytesN<32>,
    pub fee: i128,
    /// Reserved from each assigned checker.
    pub stake: i128,
    /// The rules this check started with. Later rule changes do not touch it.
    pub rules: Rules,
    pub status: Status,
    /// End of the current step.
    pub deadline: u64,
    pub slots: Vec<Slot>,
    /// `ANSWER_NONE` until final.
    pub answer: u32,
    /// Penalties taken on this check, held for the two who get it right (or the requester on a refund).
    pub held: i128,
    pub created_at: u64,
    pub decided_at: u64,
    /// Winners' stakes can be released from this time.
    pub release_after: u64,
    pub stakes_released: bool,
    pub test_revealed: bool,
}

/// The short form another contract reads.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CheckResult {
    pub status: Status,
    /// True once the answer is final.
    pub decided: bool,
    /// The answer. Only meaningful when `decided` is true.
    pub yes: bool,
    pub decided_at: u64,
}

/// Every token the contract holds is in exactly one of these.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Totals {
    pub deposits: i128,
    /// Fees of checks that are not final or refunded yet.
    pub active_fees: i128,
    /// Penalties held inside live checks.
    pub held: i128,
    pub protocol_fees: i128,
    /// From failed hidden tests. Not withdrawable in this version.
    pub insurance: i128,
    /// Payments that could not be delivered (for example a missing trustline), waiting to be claimed.
    pub claimable: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingUpgrade {
    pub wasm_hash: BytesN<32>,
    pub executable_at: u64,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Token,
    Examiner,
    Rules,
    Totals,
    UpgradeDelay,
    PendingUpgrade,
    Check(BytesN<32>),
    Checker(Address),
    /// The checkers ON DUTY in a zone: the list the draw picks from.
    Zone(u32),
    Claimable(Address),
}
