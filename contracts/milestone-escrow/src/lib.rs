//! EXAMPLE: an escrow that pays on what Landed finds.
//!
//! A buyer locks a payment for a seller against one Landed check, for example
//! "Is the roof on the building at plot 14?". Once the check has an answer,
//! anyone can call `settle`:
//!
//!   * yes       -> the seller is paid;
//!   * no        -> the buyer is refunded;
//!   * no answer -> nothing moves yet;
//!   * the check was refunded (no answer will ever come) -> the buyer is refunded.
//!
//! It shows that another contract can act on a Landed answer with one
//! cross-contract call. It is an example, not a product: it is not audited, a
//! "no" is final (there is no second check), and the buyer picks the question,
//! so a seller should read it before agreeing. Testnet only.
#![no_std]

use soroban_sdk::{contract, contractclient, contracterror, contractimpl, contracttype, token, Address, BytesN, Env};

#[cfg(test)]
mod test;

/// The part of Landed this contract reads. The names and shapes must match Landed's
/// `Status` and `CheckResult` (contracts/landed/src/types.rs).
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Sealing,
    Revealing,
    Deciding,
    Final,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CheckResult {
    pub status: Status,
    pub decided: bool,
    pub yes: bool,
    pub decided_at: u64,
    pub appeal: u32,
    pub settled: bool,
}

#[contractclient(name = "LandedClient")]
pub trait LandedInterface {
    fn get_result(env: Env, check_id: BytesN<32>) -> CheckResult;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    EscrowExists = 1,
    EscrowNotFound = 2,
    InvalidAmount = 3,
    AlreadySettled = 4,
    /// The check is still running. Try again when it has an answer.
    NoAnswerYet = 5,
}

/// How an escrow ended.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Outcome {
    Open,
    PaidSeller,
    RefundedBuyer,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    pub buyer: Address,
    pub seller: Address,
    pub token: Address,
    pub amount: i128,
    /// The Landed contract whose answer decides this escrow.
    pub landed: Address,
    pub check_id: BytesN<32>,
    pub outcome: Outcome,
}

#[contracttype]
enum Key {
    /// One escrow per check.
    Escrow(BytesN<32>),
}

#[contract]
pub struct MilestoneEscrow;

#[contractimpl]
impl MilestoneEscrow {
    /// The buyer locks `amount` for the seller, to be released by the answer to `check_id` on `landed`.
    /// The check does not have to exist yet: the buyer can open the escrow first and ask afterwards.
    pub fn open(
        env: Env,
        buyer: Address,
        seller: Address,
        token: Address,
        amount: i128,
        landed: Address,
        check_id: BytesN<32>,
    ) -> Result<(), Error> {
        buyer.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let key = Key::Escrow(check_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::EscrowExists);
        }
        token::Client::new(&env, &token).transfer(&buyer, &env.current_contract_address(), &amount);
        env.storage().persistent().set(
            &key,
            &Escrow { buyer, seller, token, amount, landed, check_id, outcome: Outcome::Open },
        );
        env.storage().persistent().extend_ttl(&key, 100_000, 535_680);
        Ok(())
    }

    /// Anyone may call this. It asks Landed for the check's result and moves the money accordingly.
    pub fn settle(env: Env, check_id: BytesN<32>) -> Result<Outcome, Error> {
        let key = Key::Escrow(check_id.clone());
        let mut e: Escrow = env.storage().persistent().get(&key).ok_or(Error::EscrowNotFound)?;
        if e.outcome != Outcome::Open {
            return Err(Error::AlreadySettled);
        }
        // An unknown check makes this call fail, so nothing moves until the check exists.
        let result = LandedClient::new(&env, &e.landed).get_result(&check_id);
        // A final answer can still be replaced by an appeal until it is `settled`, so wait for that.
        let (to, outcome) = match result.status {
            Status::Final if !result.settled => return Err(Error::NoAnswerYet),
            Status::Final if result.yes => (e.seller.clone(), Outcome::PaidSeller),
            // A "no", or a check that ended with no answer: the money goes back.
            Status::Final | Status::Refunded => (e.buyer.clone(), Outcome::RefundedBuyer),
            _ => return Err(Error::NoAnswerYet),
        };
        e.outcome = outcome;
        env.storage().persistent().set(&key, &e);
        token::Client::new(&env, &e.token).transfer(&env.current_contract_address(), &to, &e.amount);
        Ok(outcome)
    }

    pub fn get(env: Env, check_id: BytesN<32>) -> Result<Escrow, Error> {
        env.storage().persistent().get(&Key::Escrow(check_id)).ok_or(Error::EscrowNotFound)
    }
}
