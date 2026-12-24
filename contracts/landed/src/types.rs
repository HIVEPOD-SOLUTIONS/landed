use soroban_sdk::{contracterror, contracttype, Address, BytesN, Symbol};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    Paused = 1,
    PayoutExists = 2,
    PayoutNotFound = 3,
    ProviderNotFound = 4,
    ProviderInactive = 5,
    ProviderExists = 6,
    SamePrimaryBackup = 7,
    ProviderIsSender = 8,
    AmountOutOfRange = 9,
    InvalidFee = 10,
    InvalidFiatAmount = 11,
    BadQuote = 12,
    QuoteExpired = 13,
    InsufficientDeposit = 14,
    WrongStatus = 15,
    TooLate = 16,
    TooEarly = 17,
    NotActiveProvider = 18,
    BadAttestation = 19,
    AttestationExpired = 20,
    PaidAtOutOfRange = 21,
    NotParty = 22,
    NothingClaimable = 23,
    InvalidAmount = 24,
    InvalidRules = 25,
    /// No longer returned: ownership transfers are OpenZeppelin's two-step flow now. Kept so codes do not move.
    NoPendingAdmin = 26,
    Overflow = 27,
    InsufficientProtocolFees = 28,
    InsufficientUnreserved = 29,
    DepositIdInvalid = 30,
    DepositIdUsed = 31,
    TxAlreadyUsed = 32,
    FundingMismatch = 33,
    FundsNotFound = 34,
    FundingClosed = 35,
    BadSignatureSet = 36,
    NotEnoughSignatures = 37,
    InvalidAttestorSet = 38,
    TbillNotConfigured = 39,
    StalePrice = 40,
    InvalidPrice = 41,
    NoUpgradePending = 42,
    UpgradeNotReady = 43,
    UpgradePending = 44,
    InvalidUpgradeDelay = 45,
    /// `migrate_to_openzeppelin` was already run, or there is nothing to migrate.
    AlreadyMigrated = 46,
    /// Renouncing ownership would leave nobody able to upgrade, pause or withdraw, so it is disabled.
    OwnershipCannotBeRenounced = 47,
    /// The `caller` argument of `pause` or `unpause` is not the owner.
    NotOwner = 48,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Status {
    ActivePrimary,
    ActiveBackup,
    ProofSubmitted,
    Disputed,
    Settled,
    Refunded,
    /// Deposit-address payouts only: created, waiting for the funding transfer.
    AwaitingFunds,
    /// Deposit-address payout whose funding window or quotes expired unfunded.
    Cancelled,
}

/// Windows are seconds, percentages are basis points (round down).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rules {
    pub primary_window: u64,
    pub backup_window: u64,
    pub proof_grace: u64,
    pub dispute_window: u64,
    pub arbiter_window: u64,
    /// Bond a disputer posts, in basis points of the payout amount (0 = no bond).
    pub dispute_bond_bps: u32,
    /// How long a deposit-address payout waits for its funding transfer.
    pub funding_window: u64,
    pub late_penalty_bps: u32,
    pub fraud_slash_bps: u32,
    pub protocol_fee_bps: u32,
    pub reserve_bps: u32,
    pub min_amount: i128,
    pub max_amount: i128,
}

/// Everything a caller supplies to open a payout. The sender is passed
/// separately because it is the address that authorises the call.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayoutRequest {
    pub id: BytesN<32>,
    pub confirmer: Option<Address>,
    pub primary: Address,
    pub backup: Address,
    pub amount: i128,
    pub fee: i128,
    pub fiat_minor: i128,
    pub currency: Symbol,
    pub terms_hash: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payout {
    pub id: BytesN<32>,
    pub sender: Address,
    pub confirmer: Option<Address>,
    pub primary: Address,
    pub backup: Address,
    pub attempt: u32,
    pub amount: i128,
    pub fee: i128,
    pub fiat_minor: i128,
    pub currency: Symbol,
    pub terms_hash: BytesN<32>,
    pub status: Status,
    pub attempt_started_at: u64,
    pub current_deadline: u64,
    pub dispute_deadline: u64,
    pub arbiter_deadline: u64,
    pub held_penalty: i128,
    pub rules: Rules,
    /// Receipt hash of the accepted proof (all zeroes until proof).
    pub receipt_hash: BytesN<32>,
    /// Whether each provider still has this payout's reserve locked.
    pub primary_reserved: bool,
    pub backup_reserved: bool,
    /// Deposit-address payouts: the 64-bit mux id of the payout's `W...` address (0 = none).
    pub deposit_id: u64,
    pub funding_deadline: u64,
    /// Earliest expiry of the two provider quotes: funding after this is refused.
    pub quotes_valid_until: u64,
    /// Dispute bond held while the payout is disputed, and who posted it.
    pub bond: i128,
    pub bond_holder: Option<Address>,
    /// T-bill collateral: which provider posted T-bills for this payout, the units
    /// reserved, the oracle price used (7 decimals), and any penalty held in T-bills.
    pub primary_tbill: bool,
    pub backup_tbill: bool,
    pub primary_res_t: i128,
    pub backup_res_t: i128,
    pub tbill_price: i128,
    pub held_penalty_t: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Provider {
    pub quote_key: BytesN<32>,
    pub active: bool,
    pub deposit: i128,
    pub reserved: i128,
    pub delivered: u32,
    pub missed: u32,
    pub disputes_lost: u32,
    /// mock T-bill collateral (P1-c): units of the T-bill token, and how much is reserved.
    pub tbill_deposit: i128,
    pub tbill_reserved: i128,
}

/// Running totals of every bucket the contract holds. Their sum is the
/// amount the token balance must always cover (invariant 1).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Totals {
    pub deposits: i128,
    pub active_funds: i128,
    pub held_penalties: i128,
    pub claimable: i128,
    pub protocol_fees: i128,
    pub insurance: i128,
    /// Dispute bonds held for open disputes.
    pub bonds: i128,
    pub tbill_deposits: i128,
    pub tbill_held: i128,
    pub tbill_claimable: i128,
    pub tbill_insurance: i128,
}

/// An upgrade the admin has announced. It can run only after `executable_at`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingUpgrade {
    pub wasm_hash: BytesN<32>,
    pub executable_at: u64,
}

/// Accepted collateral besides the main token: a mock tokenized T-bill, valued by an oracle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TbillConfig {
    pub token: Address,
    pub oracle: Address,
    /// Collateral counts at this share of its oracle value (9,500 = 95%).
    pub haircut_bps: u32,
    /// A price older than this many seconds is refused when reserving.
    pub max_age: u64,
}

/// Signed by a provider's quote key. `kind` is "quote_v1".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    pub kind: Symbol,
    pub network_id: BytesN<32>,
    pub contract: Address,
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub sender: Address,
    pub amount: i128,
    pub fee: i128,
    pub fiat_minor: i128,
    pub currency: Symbol,
    pub terms_hash: BytesN<32>,
    pub expires_at: u64,
}

/// Signed by the attestor key. `kind` is "paid_v1" or "bad_dest_v1".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Attestation {
    pub kind: Symbol,
    pub network_id: BytesN<32>,
    pub contract: Address,
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub fiat_minor: i128,
    pub currency: Symbol,
    pub terms_hash: BytesN<32>,
    pub receipt_hash: BytesN<32>,
    pub paid_at: u64,
    pub expires_at: u64,
}

/// Signed by the attestor key: a transfer of exactly `amount` reached the
/// contract through this payout's deposit address. `kind` is "funded_v1".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Funding {
    pub kind: Symbol,
    pub network_id: BytesN<32>,
    pub contract: Address,
    pub payout_id: BytesN<32>,
    pub deposit_id: u64,
    pub amount: i128,
    pub tx_hash: BytesN<32>,
    pub expires_at: u64,
}

/// Signed by the attestor key: a transfer that reached the contract through a
/// deposit address but was not the accepted funding (wrong amount, late, or a
/// duplicate). It is sent back to `to`. `kind` is "stray_v1".
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Stray {
    pub kind: Symbol,
    pub network_id: BytesN<32>,
    pub contract: Address,
    pub tx_hash: BytesN<32>,
    pub to: Address,
    pub amount: i128,
    pub expires_at: u64,
}

#[contracttype]
pub enum DataKey {
    UpgradeDelay,
    PendingUpgrade,
    Tbill,
    ClaimableT(Address),
    Attestors,
    AttestorThreshold,
    Deposit(u64),
    UsedTx(BytesN<32>),
    /// LEGACY (versions 1 and 2): replaced by OpenZeppelin's owner storage. Read only until `migrate_to_openzeppelin` runs.
    Admin,
    /// LEGACY: dropped by the migration.
    PendingAdmin,
    Arbiter,
    Token,
    Rules,
    /// Same stored key as OpenZeppelin's `PausableStorageKey::Paused` (identical encoding), so it is
    /// still THE pause flag. Do not rename it.
    Paused,
    Totals,
    Provider(Address),
    /// Version 4: the reserve basis points taken from (primary, backup) for a payout, written when
    /// the reserve is taken. A payout without this key (made by version 1 to 3) used `rules.reserve_bps`.
    ReserveBps(BytesN<32>),
    /// Version 4: how often an address opened disputes and how they ended.
    Claimant(Address),
    /// Version 4: who opened the dispute on a payout, so the outcome can be recorded against them.
    Disputer(BytesN<32>),
    Payout(BytesN<32>),
    Claimable(Address),
}

/// Version 4. A running record of the disputes an address has opened. Informational: it is shown to
/// the arbiter and in the app, and it moves no money.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq, Default)]
pub struct ClaimantRecord {
    pub opened: u32,
    /// The arbiter ruled for the provider (the bond was forfeited).
    pub rejected: u32,
    /// The arbiter ruled for the disputer.
    pub upheld: u32,
}
