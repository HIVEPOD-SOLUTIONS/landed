//! MOCK price oracle for the mock T-bill. Not a real oracle: the admin sets the
//! price by hand. The price is the value of one T-bill unit in the main token,
//! with 7 decimals, and carries the ledger time it was set at.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

#[contracttype]
enum Key {
    Admin,
    Price,
}

#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn __constructor(env: Env, admin: Address, price: i128) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Price, &(price, env.ledger().timestamp()));
    }

    /// Set a new price; it is stamped with the current ledger time.
    pub fn set_price(env: Env, price: i128) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&Key::Price, &(price, env.ledger().timestamp()));
    }

    pub fn price(env: Env) -> (i128, u64) {
        env.storage().instance().get(&Key::Price).unwrap()
    }
}
