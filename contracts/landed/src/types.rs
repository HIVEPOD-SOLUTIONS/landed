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
    /// The check asked for a location, and the reading given is missing, too vague or too far.
    BadLocation = 26,
    /// An ID desk is set, and this account has no valid attestation from it.
    IdentityRequired = 27,
    /// The attestation has run out.
    IdentityExpired = 28,
    /// Another account already holds this identity.
    IdentityTaken = 29,
    /// The ID desk withdrew this identity. It cannot be used again, by any account.
    IdentityRevoked = 30,
    /// No ID desk key is set, so there is nothing to check an attestation against.
    NoAttester = 31,
    /// An appeal is open on this check, so its stakes stay reserved until the panel decides.
    AppealOpen = 32,
    /// Only the person who asked can appeal, once, while the winners' stakes are still held.
    NotAppealable = 33,
    AlreadyAppealed = 34,
    /// The ticket is above this round's threshold: this checker was not picked.
    NotEligible = 35,
    /// The seats of this round are taken.
    SlotsTaken = 36,
    /// The secret does not extend the checker's draw chain by one step.
    BadChainSecret = 37,
    /// This checker has not set up a draw chain, so it cannot be picked in a private draw.
    NoDrawChain = 38,
    /// This check does not use the private draw.
    NotPrivate = 39,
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
    /// An appeal locks the check's fee x this as its bond.
    pub appeal_bond_multiple: u32,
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
    /// The identity the ID desk attested for this account (zeros if none). One identity, one account.
    pub identity: BytesN<32>,
    /// The attestation is good until this time. Zero if there is none.
    pub identity_expires: u64,
    /// The end of the checker's hash chain for the private draw: the next secret it reveals must
    /// hash to this. Zeros if it has no chain (it can still be picked in a public draw).
    pub chain: BytesN<32>,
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
    /// Where the checker was when it took the photo: millionths of a degree, and the reading's
    /// accuracy in metres. `accuracy_m == 0` means no location was given. It is part of the sealed
    /// answer, so it cannot be changed after sealing.
    pub lat_e6: i32,
    pub lon_e6: i32,
    pub accuracy_m: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Check {
    pub id: BytesN<32>,
    /// Who locked the fee and signed for it.
    pub requester: Address,
    /// Who is repaid, and may appeal. The requester unless another was named.
    pub beneficiary: Address,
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
    /// Checkers are not picked at creation. Whoever holds a winning ticket claims a seat.
    pub private_draw: bool,
    /// Random at creation (private draw only). Every ticket is made from it.
    pub seed: BytesN<32>,
    /// How many on-duty checkers could hold a ticket when the check was created (private draw).
    pub pool: u32,
    /// Private draw: how many times the threshold has been widened because too few claimed.
    pub round: u32,
    /// Private draw: how many times a fresh claiming phase has started (new tickets each time).
    pub epoch: u32,
    /// Where the photo has to be taken. `radius_m == 0`: a location is welcome but not required.
    pub geo: Geo,
    /// Sealed answers wanted: 2 for a check, 3 for an appeal panel.
    pub panel: u32,
    /// Set when this check is the panel of an appeal: the check being appealed.
    pub appeal_of: Option<BytesN<32>>,
    /// Checkers who may not serve here: those who answered the check being appealed.
    pub barred: Vec<Address>,
}

/// A place and how close the photo has to be. Millionths of a degree, metres. A `radius_m` of zero
/// means no place: nothing is required.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Geo {
    pub lat_e6: i32,
    pub lon_e6: i32,
    pub radius_m: u32,
}

/// What a requester chooses when asking, beyond the question and the fee.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CheckOptions {
    pub private_draw: bool,
    pub geo: Geo,
    /// Who is repaid if no answer is reached, gets a bond back, and may appeal. `None`: the
    /// requester. A gateway that fronts the fee for an agent names the agent here, so a refund
    /// goes straight to the agent and the gateway never holds it.
    pub beneficiary: Option<Address>,
}

/// The ID desk's signed statement that `identity` belongs to one checker account until `expires_at`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IdentityProof {
    pub identity: BytesN<32>,
    pub expires_at: u64,
    pub attestation: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IdentityRecord {
    /// The account holding this identity. `None` if the desk revoked it before anyone used it.
    pub owner: Option<Address>,
    pub revoked: bool,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum AppealState {
    /// A panel is deciding.
    Open,
    /// The panel agreed with the first answer.
    Upheld,
    /// The panel gave the other answer, and it replaced the first.
    Overturned,
    /// The panel could not reach an answer; the first answer stands.
    Unresolved,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Appeal {
    /// The check that was appealed is the key. This is the panel's check.
    pub appeal_check: BytesN<32>,
    pub appellant: Address,
    pub bond: i128,
    pub state: AppealState,
    /// The answer before the appeal (`ANSWER_YES` or `ANSWER_NO`).
    pub original_answer: u32,
    pub opened_at: u64,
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
    /// 0 none, 1 open (the answer may still change), 2 upheld, 3 overturned (the answer shown is the new one), 4 unresolved.
    pub appeal: u32,
    /// The answer can no longer change: it is final, no appeal is open, and either an appeal has
    /// run its course or the time to open one has passed. Use this, not `decided`, to move money.
    pub settled: bool,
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
    /// The ID desk's ed25519 public key (instance). Absent until the owner sets it.
    Attester,
    Identity(BytesN<32>),
    /// The appeal of a check, keyed by the check that was appealed.
    Appeal(BytesN<32>),
}
