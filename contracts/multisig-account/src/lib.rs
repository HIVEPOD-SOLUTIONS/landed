//! An M-of-N multisig account: an authorisation is accepted only if at least `threshold`
//! DIFFERENT registered ed25519 keys signed it.
//!
//! Its address can be the owner (admin) of the Landed contract, so that upgrading, pausing,
//! changing rules and withdrawing fees all need M keys instead of one. A transaction names this
//! contract as the authoriser and `__check_auth` verifies the signatures over the authorisation
//! payload, which already binds the exact call, the nonce and the expiry.
//!
//! Deliberately small:
//!   - the signer set and threshold are FIXED at deployment. To change them, deploy a new account
//!     and hand the Landed ownership to it (two steps, the new account accepts);
//!   - it authorises any call its signers agree on; it has no spending policy of its own;
//!   - up to 10 signers.
//!
//! NOT AUDITED. Testnet only.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    BytesN, Env, Vec,
};

pub const MAX_SIGNERS: u32 = 10;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    /// No signers, or more than `MAX_SIGNERS`.
    BadSignerCount = 1,
    /// The threshold is zero or larger than the number of signers.
    BadThreshold = 2,
    /// The same public key was registered twice.
    DuplicateSigner = 3,
    /// A signature is from a key that is not registered.
    UnknownSigner = 4,
    /// The same key signed twice: it counts once.
    DuplicateSignature = 5,
    /// Fewer than `threshold` valid signatures.
    NotEnoughSignatures = 6,
}

/// One signer's signature over the authorisation payload (the 32 payload bytes, ed25519).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sig {
    pub public_key: BytesN<32>,
    pub signature: BytesN<64>,
}

#[contracttype]
enum Key {
    Signers,
    Threshold,
}

#[contract]
pub struct MultisigAccount;

#[contractimpl]
impl MultisigAccount {
    pub fn __constructor(env: Env, signers: Vec<BytesN<32>>, threshold: u32) -> Result<(), Error> {
        let n = signers.len();
        if n == 0 || n > MAX_SIGNERS {
            return Err(Error::BadSignerCount);
        }
        if threshold == 0 || threshold > n {
            return Err(Error::BadThreshold);
        }
        for i in 0..n {
            for j in (i + 1)..n {
                if signers.get(i).unwrap() == signers.get(j).unwrap() {
                    return Err(Error::DuplicateSigner);
                }
            }
        }
        env.storage().instance().set(&Key::Signers, &signers);
        env.storage().instance().set(&Key::Threshold, &threshold);
        Ok(())
    }

    pub fn signers(env: Env) -> Vec<BytesN<32>> {
        env.storage().instance().get(&Key::Signers).unwrap()
    }

    pub fn threshold(env: Env) -> u32 {
        env.storage().instance().get(&Key::Threshold).unwrap()
    }
}

#[contractimpl]
impl CustomAccountInterface for MultisigAccount {
    type Signature = Vec<Sig>;
    type Error = Error;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signatures: Vec<Sig>,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let signers: Vec<BytesN<32>> = env.storage().instance().get(&Key::Signers).unwrap();
        let threshold: u32 = env.storage().instance().get(&Key::Threshold).unwrap();
        let payload = signature_payload.to_bytes();
        let mut seen: Vec<BytesN<32>> = Vec::new(&env);
        for s in signatures.iter() {
            if !signers.contains(&s.public_key) {
                return Err(Error::UnknownSigner);
            }
            if seen.contains(&s.public_key) {
                return Err(Error::DuplicateSignature);
            }
            // Traps (and so fails the authorisation) if the signature is not valid.
            env.crypto().ed25519_verify(&s.public_key, &payload.clone().into(), &s.signature);
            seen.push_back(s.public_key);
        }
        if seen.len() < threshold {
            return Err(Error::NotEnoughSignatures);
        }
        Ok(())
    }
}

#[cfg(test)]
mod test;
