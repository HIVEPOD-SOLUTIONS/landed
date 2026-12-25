//! One event per state change. Events never carry personal data: only check
//! IDs, addresses, answers, hashes and amounts. The question text is not here.

use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
pub struct Created {
    #[topic]
    pub check_id: BytesN<32>,
    pub requester: Address,
    pub zone: u32,
    pub fee: i128,
    pub stake: i128,
    pub deadline: u64,
}

/// A checker was picked. `sealed_round` is false for an extra answer given in the open.
#[contractevent]
pub struct Assigned {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
    pub sealed_round: bool,
    pub deadline: u64,
}

#[contractevent]
pub struct Sealed {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
}

/// Both answers are sealed; reveals are open until `deadline`.
#[contractevent]
pub struct RevealOpen {
    #[topic]
    pub check_id: BytesN<32>,
    pub deadline: u64,
}

#[contractevent]
pub struct Revealed {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
    pub yes: bool,
    pub evidence: BytesN<32>,
    pub sealed_round: bool,
}

/// A checker did not answer in time. `hid_answer` is true when it sealed and never revealed.
#[contractevent]
pub struct NoShow {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
    pub penalty: i128,
    pub hid_answer: bool,
    /// The contract also took this checker off duty (it was on duty until now).
    pub off_duty: bool,
}

/// `reason`: 0 = its answer lost, 1 = a hidden test proved it wrong.
#[contractevent]
pub struct Slashed {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
    pub amount: i128,
    pub reason: u32,
}

#[contractevent]
pub struct Paid {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Final {
    #[topic]
    pub check_id: BytesN<32>,
    pub yes: bool,
    pub protocol_fee: i128,
    /// Penalties and slashes shared by the two who were right.
    pub from_others: i128,
    pub release_after: u64,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub check_id: BytesN<32>,
    pub requester: Address,
    pub amount: i128,
    pub penalties_included: i128,
}

#[contractevent]
pub struct StakesReleased {
    #[topic]
    pub check_id: BytesN<32>,
}

#[contractevent]
pub struct TestRevealed {
    #[topic]
    pub check_id: BytesN<32>,
    pub yes: bool,
    pub failed: u32,
    pub to_insurance: i128,
}

/// A checker who was right, but lost to a wrong majority, got back what it lost.
#[contractevent]
pub struct Repaid {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
    pub amount: i128,
}

#[contractevent]
pub struct CheckerRegistered {
    #[topic]
    pub checker: Address,
    pub zone: u32,
}

#[contractevent]
pub struct Deposited {
    #[topic]
    pub checker: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub checker: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Availability {
    #[topic]
    pub checker: Address,
    pub available: bool,
}

#[contractevent]
pub struct Suspended {
    #[topic]
    pub checker: Address,
    pub suspended: bool,
}

/// A payment could not be delivered and waits to be claimed.
#[contractevent]
pub struct Claimable {
    #[topic]
    pub owner: Address,
    pub amount: i128,
}

#[contractevent]
pub struct UpgradeProposed {
    pub wasm_hash: BytesN<32>,
    pub executable_at: u64,
}

#[contractevent]
pub struct UpgradeCancelled {
    pub wasm_hash: BytesN<32>,
}

#[contractevent]
pub struct Upgraded {
    pub wasm_hash: BytesN<32>,
}
