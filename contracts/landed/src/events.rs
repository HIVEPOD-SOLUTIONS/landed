//! One event per state change. Events never carry personal data: only
//! payout IDs, provider addresses, attempts and amounts.

use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
pub struct Created {
    #[topic]
    pub payout_id: BytesN<32>,
    pub sender: Address,
    pub primary: Address,
    pub backup: Address,
    pub amount: i128,
    pub fee: i128,
    pub deadline: u64,
}

#[contractevent]
pub struct FailedOver {
    #[topic]
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub penalty: i128,
    pub new_deadline: u64,
}

#[contractevent]
pub struct Proof {
    #[topic]
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub receipt_hash: BytesN<32>,
    pub dispute_deadline: u64,
}

#[contractevent]
pub struct Confirmed {
    #[topic]
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub by: Address,
}

#[contractevent]
pub struct Disputed {
    #[topic]
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub by: Address,
    pub reason_hash: BytesN<32>,
    pub arbiter_deadline: u64,
}

#[contractevent]
pub struct Resolved {
    #[topic]
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub provider_wins: bool,
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub to_provider: i128,
    pub protocol_fee: i128,
    pub bonus: i128,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub payout_id: BytesN<32>,
    pub sender: Address,
    pub attempt: u32,
    pub to_sender: i128,
    pub penalties_included: i128,
    pub reason: u32,
}

#[contractevent]
pub struct Penalized {
    #[topic]
    pub payout_id: BytesN<32>,
    pub provider: Address,
    pub attempt: u32,
    pub amount: i128,
    /// 0 = late penalty, 1 = fraud slash to the insurance pool.
    pub kind: u32,
    /// true when `amount` is in the T-bill token instead of the main token.
    pub tbill: bool,
}

#[contractevent]
pub struct Claimable {
    #[topic]
    pub owner: Address,
    pub amount: i128,
}

#[contractevent]
pub struct DepositCreated {
    #[topic]
    pub payout_id: BytesN<32>,
    pub deposit_id: u64,
    pub sender: Address,
    pub amount: i128,
    pub fee: i128,
    pub funding_deadline: u64,
}

#[contractevent]
pub struct Funded {
    #[topic]
    pub payout_id: BytesN<32>,
    pub deposit_id: u64,
    pub tx_hash: BytesN<32>,
    pub amount: i128,
    pub deadline: u64,
}

#[contractevent]
pub struct Cancelled {
    #[topic]
    pub payout_id: BytesN<32>,
    pub deposit_id: u64,
}

#[contractevent]
pub struct StrayRefunded {
    #[topic]
    pub tx_hash: BytesN<32>,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct BondReleased {
    #[topic]
    pub payout_id: BytesN<32>,
    pub to: Address,
    pub amount: i128,
    /// true = the dispute was rejected and the bond went to the provider.
    pub forfeited: bool,
}

#[contractevent]
pub struct TbillPaid {
    #[topic]
    pub payout_id: BytesN<32>,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct UpgradeProposed {
    #[topic]
    pub wasm_hash: BytesN<32>,
    pub executable_at: u64,
}

#[contractevent]
pub struct UpgradeCancelled {
    #[topic]
    pub wasm_hash: BytesN<32>,
}

#[contractevent]
pub struct Upgraded {
    #[topic]
    pub wasm_hash: BytesN<32>,
}
