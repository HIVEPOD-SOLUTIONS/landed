//! One event per state change. Events never carry personal data: only check
//! IDs, addresses, answers, hashes and amounts. The question text is not here.

use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
pub struct Created {
    #[topic]
    pub check_id: BytesN<32>,
    pub requester: Address,
    /// Who is repaid and may appeal. The requester unless another was named.
    pub beneficiary: Address,
    pub zone: u32,
    pub fee: i128,
    pub stake: i128,
    pub deadline: u64,
    /// Nobody is picked yet: tickets decide who may claim a seat.
    pub private_draw: bool,
    /// Sealed answers wanted: 2, or 3 for an appeal panel.
    pub panel: u32,
    /// Set when this check is the panel of an appeal.
    pub appeal_of: Option<BytesN<32>>,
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
    /// The reading sealed with the answer. `accuracy_m == 0` means none was given.
    pub lat_e6: i32,
    pub lon_e6: i32,
    pub accuracy_m: u32,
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

/// `reason`: 0 = its answer lost, 1 = a hidden test proved it wrong, 2 = an appeal panel overturned it.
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
    /// Who was repaid: the check's beneficiary (the requester unless another was named).
    pub to: Address,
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

/// A seat in a private draw was taken. Only now does anyone learn who was picked.
#[contractevent]
pub struct Claimed {
    #[topic]
    pub check_id: BytesN<32>,
    pub checker: Address,
    /// The first 8 bytes of the checker's ticket. It was at or below the threshold for `round`.
    pub ticket: u64,
    pub round: u32,
    pub epoch: u32,
    pub sealed_round: bool,
}

/// A private draw opened its seats: for the sealed round (`deciding` false), or for the extra
/// answer given in the open. `epoch` counts the phases, and each has its own tickets.
#[contractevent]
pub struct ClaimsOpen {
    #[topic]
    pub check_id: BytesN<32>,
    pub deciding: bool,
    pub epoch: u32,
    pub deadline: u64,
}

/// Too few claimed: the threshold was widened and the window restarted.
#[contractevent]
pub struct DrawWidened {
    #[topic]
    pub check_id: BytesN<32>,
    pub round: u32,
    pub deadline: u64,
}

#[contractevent]
pub struct AttesterSet {
    pub attester: BytesN<32>,
}

/// An account now holds an identity until `expires_at`.
#[contractevent]
pub struct IdentityBound {
    #[topic]
    pub checker: Address,
    pub identity: BytesN<32>,
    pub expires_at: u64,
}

/// The ID desk withdrew an identity. The account that held it (if any) is suspended and off duty.
#[contractevent]
pub struct IdentityRevoked {
    #[topic]
    pub identity: BytesN<32>,
    pub checker: Option<Address>,
}

#[contractevent]
pub struct AppealOpened {
    #[topic]
    pub check_id: BytesN<32>,
    pub appeal_id: BytesN<32>,
    pub appellant: Address,
    pub bond: i128,
}

/// The panel is done. `state` is 1 upheld, 2 overturned, 3 unresolved. `answer` is the answer now on
/// the appealed check. `to_panel` is what the checkers on the wrong side lost for the panel;
/// `repaid` is what went back to anyone who had been penalised for being right.
#[contractevent]
pub struct AppealSettled {
    #[topic]
    pub check_id: BytesN<32>,
    pub appeal_id: BytesN<32>,
    pub state: u32,
    pub answer: u32,
    pub to_panel: i128,
    pub repaid: i128,
}
