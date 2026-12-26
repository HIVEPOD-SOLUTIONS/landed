//! A smart account controlled by passkeys (WebAuthn, ES256 / P-256), with recovery. Version 2.
//!
//! Version 1 (`contracts/passkey-account`) has one key and no way to change it: lose the passkey and the
//! account, with everything it holds, is gone. This version keeps what that one does (a transaction names
//! this contract as the authoriser, and `__check_auth` accepts it only if a passkey signed exactly that
//! authorisation) and adds three ways back in:
//!
//!   1. UP TO FIVE PASSKEYS. Any of them can do anything the account can do, including adding or removing
//!      another. Add a second device or a security key while the first still works.
//!   2. A RECOVERY KEY. An ed25519 public key whose secret the owner keeps offline (a printed code). It
//!      can do exactly one thing: `start_recovery(new_passkey)`. Nothing else it signs is accepted.
//!   3. A DELAY. A started recovery takes effect only after `delay` seconds, and any passkey of the
//!      account can cancel it until then. Anyone may finish it once the time has passed. Finishing
//!      REPLACES every passkey with the new one and clears the recovery key, because the code was just used
//!      somewhere and the owner should make a new one.
//!
//! What this does not do: it does not help anyone who has lost every passkey AND the recovery code, and the
//! recovery code is a bearer secret (whoever holds it can start a recovery; the delay and the cancel are
//! what stand in their way). The account address does not change, so everything held under it stays.
//!
//! NOT AUDITED. Like version 1 it does not check the relying-party id hash or the origin. Testnet only.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Symbol, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadChallenge = 1,
    UserNotPresent = 2,
    ShortAuthenticatorData = 3,
    /// The signature names a passkey this account does not have (or no longer has).
    UnknownSigner = 4,
    NoRecovery = 5,
    /// The recovery key signed something other than starting a recovery of this account.
    RecoveryNotAllowed = 6,
    DuplicateSigner = 7,
    TooManySigners = 8,
    /// The only passkey cannot be removed: the account would have none.
    LastSigner = 9,
    NoSuchSigner = 10,
    NoPending = 11,
    NotReady = 12,
    DelayTooShort = 13,
}

/// Most passkeys one account can hold. `__check_auth` looks one up by id, so this only bounds storage.
pub const MAX_SIGNERS: u32 = 5;
/// The shortest recovery delay, in seconds. A delay of nothing would make the recovery key a second owner key.
pub const MIN_DELAY: u64 = 60;
const TTL_THRESHOLD: u32 = 100_000; // about 5.8 days of ledgers
const TTL_EXTEND: u32 = 535_680; // about 31 days of ledgers

/// One passkey: `id` is SHA-256 of the WebAuthn credential id (the raw bytes the authenticator returns),
/// `key` the uncompressed SEC1 point 0x04 || x || y (65 bytes).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signer {
    pub id: BytesN<32>,
    pub key: BytesN<65>,
}

/// The recovery key (ed25519) and how long a started recovery waits before it can finish.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Recovery {
    pub key: BytesN<32>,
    pub delay: u64,
}

/// A recovery that has been started: this passkey replaces all others at `ready_at` (ledger time, seconds).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pending {
    pub signer: Signer,
    pub ready_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PasskeySignature {
    /// Which of the account's passkeys signed: SHA-256 of the credential id.
    pub key_id: BytesN<32>,
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    /// Raw r || s, 64 bytes, with a low s value (WebAuthn gives DER; convert off chain).
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Signature {
    Passkey(PasskeySignature),
    /// ed25519 by the recovery key over the 32-byte authorisation payload.
    Recovery(BytesN<64>),
}

#[contracttype]
enum Key {
    Signers,
    Recovery,
    Pending,
}

#[contractevent]
pub struct SignerAdded {
    pub id: BytesN<32>,
}

#[contractevent]
pub struct SignerRemoved {
    pub id: BytesN<32>,
}

/// `delay` is 0 when the recovery key was removed.
#[contractevent]
pub struct RecoverySet {
    pub enabled: bool,
    pub delay: u64,
}

#[contractevent]
pub struct RecoveryStarted {
    pub signer: BytesN<32>,
    pub ready_at: u64,
}

#[contractevent]
pub struct RecoveryCancelled {}

#[contractevent]
pub struct RecoveryFinished {
    pub signer: BytesN<32>,
}

fn extend(env: &Env) {
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn read_signers(env: &Env) -> Vec<Signer> {
    env.storage().instance().get(&Key::Signers).unwrap()
}

fn find_signer(env: &Env, id: &BytesN<32>) -> Option<Signer> {
    read_signers(env).iter().find(|s| &s.id == id)
}

/// Only the account itself (through `__check_auth`) may change the account.
fn own_auth(env: &Env) {
    env.current_contract_address().require_auth();
}

#[contract]
pub struct PasskeyAccountV2;

#[contractimpl]
impl PasskeyAccountV2 {
    /// `signer` is the first passkey. `recovery` may be left out and set later.
    pub fn __constructor(env: Env, signer: Signer, recovery: Option<Recovery>) {
        let mut v: Vec<Signer> = Vec::new(&env);
        v.push_back(signer);
        env.storage().instance().set(&Key::Signers, &v);
        if let Some(r) = recovery {
            if r.delay < MIN_DELAY {
                soroban_sdk::panic_with_error!(&env, Error::DelayTooShort);
            }
            env.storage().instance().set(&Key::Recovery, &r);
        }
        extend(&env);
    }

    /// 2 for this contract. (Version 1 has no `version` function.)
    pub fn version(_env: Env) -> u32 {
        2
    }

    pub fn signers(env: Env) -> Vec<Signer> {
        read_signers(&env)
    }

    /// Signers, recovery key and any started recovery together: one read instead of three.
    pub fn status(env: Env) -> (Vec<Signer>, Option<Recovery>, Option<Pending>) {
        (read_signers(&env), env.storage().instance().get(&Key::Recovery), env.storage().instance().get(&Key::Pending))
    }

    pub fn recovery(env: Env) -> Option<Recovery> {
        env.storage().instance().get(&Key::Recovery)
    }

    pub fn pending(env: Env) -> Option<Pending> {
        env.storage().instance().get(&Key::Pending)
    }

    /// Add a passkey (a second device, a security key). Signed by any passkey the account already has.
    pub fn add_signer(env: Env, signer: Signer) -> Result<(), Error> {
        own_auth(&env);
        let mut v = read_signers(&env);
        if v.iter().any(|s| s.id == signer.id || s.key == signer.key) {
            return Err(Error::DuplicateSigner);
        }
        if v.len() >= MAX_SIGNERS {
            return Err(Error::TooManySigners);
        }
        let id = signer.id.clone();
        v.push_back(signer);
        env.storage().instance().set(&Key::Signers, &v);
        extend(&env);
        SignerAdded { id }.publish(&env);
        Ok(())
    }

    /// Remove a passkey (a lost device). The last one cannot be removed.
    pub fn remove_signer(env: Env, id: BytesN<32>) -> Result<(), Error> {
        own_auth(&env);
        let v = read_signers(&env);
        let at = v.iter().position(|s| s.id == id).ok_or(Error::NoSuchSigner)?;
        if v.len() <= 1 {
            return Err(Error::LastSigner);
        }
        let mut v = v;
        v.remove(at as u32);
        env.storage().instance().set(&Key::Signers, &v);
        extend(&env);
        SignerRemoved { id }.publish(&env);
        Ok(())
    }

    /// Set a new recovery key, or remove it with `None`. Only a passkey can: the recovery key cannot replace
    /// itself. A recovery that was already started stops, because the key that started it may be the old one.
    pub fn set_recovery(env: Env, recovery: Option<Recovery>) -> Result<(), Error> {
        own_auth(&env);
        match &recovery {
            Some(r) => {
                if r.delay < MIN_DELAY {
                    return Err(Error::DelayTooShort);
                }
                env.storage().instance().set(&Key::Recovery, r);
            }
            None => env.storage().instance().remove(&Key::Recovery),
        }
        env.storage().instance().remove(&Key::Pending);
        extend(&env);
        RecoverySet { enabled: recovery.is_some(), delay: recovery.map(|r| r.delay).unwrap_or(0) }.publish(&env);
        Ok(())
    }

    /// Start replacing every passkey with `signer`. The recovery key may sign this (and nothing else).
    /// Takes effect after the recovery's delay; any passkey can cancel until then.
    pub fn start_recovery(env: Env, signer: Signer) -> Result<(), Error> {
        own_auth(&env);
        let r: Recovery = env.storage().instance().get(&Key::Recovery).ok_or(Error::NoRecovery)?;
        let ready_at = env.ledger().timestamp() + r.delay;
        let id = signer.id.clone();
        env.storage().instance().set(&Key::Pending, &Pending { signer, ready_at });
        extend(&env);
        RecoveryStarted { signer: id, ready_at }.publish(&env);
        Ok(())
    }

    /// Stop a started recovery. Signed by a passkey.
    pub fn cancel_recovery(env: Env) -> Result<(), Error> {
        own_auth(&env);
        if !env.storage().instance().has(&Key::Pending) {
            return Err(Error::NoPending);
        }
        env.storage().instance().remove(&Key::Pending);
        extend(&env);
        RecoveryCancelled {}.publish(&env);
        Ok(())
    }

    /// Complete a recovery whose time has come. Anyone may call it: it can only do what the owner's recovery
    /// key already started and no passkey cancelled. The new passkey becomes the only one, and the recovery
    /// key is cleared (make a new one).
    pub fn finish_recovery(env: Env) -> Result<(), Error> {
        let p: Pending = env.storage().instance().get(&Key::Pending).ok_or(Error::NoPending)?;
        if env.ledger().timestamp() < p.ready_at {
            return Err(Error::NotReady);
        }
        let mut v: Vec<Signer> = Vec::new(&env);
        let id = p.signer.id.clone();
        v.push_back(p.signer);
        env.storage().instance().set(&Key::Signers, &v);
        env.storage().instance().remove(&Key::Pending);
        env.storage().instance().remove(&Key::Recovery);
        extend(&env);
        RecoveryFinished { signer: id }.publish(&env);
        Ok(())
    }
}

const B64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// base64url (no padding) of 32 bytes is always 43 characters.
fn b64url_32(raw: &[u8; 32]) -> [u8; 43] {
    let mut out = [0u8; 43];
    let mut o = 0;
    let mut i = 0;
    while i + 3 <= 32 {
        let n = ((raw[i] as u32) << 16) | ((raw[i + 1] as u32) << 8) | raw[i + 2] as u32;
        out[o] = B64URL[((n >> 18) & 63) as usize];
        out[o + 1] = B64URL[((n >> 12) & 63) as usize];
        out[o + 2] = B64URL[((n >> 6) & 63) as usize];
        out[o + 3] = B64URL[(n & 63) as usize];
        o += 4;
        i += 3;
    }
    // 32 = 10 * 3 + 2: two bytes left over become three characters.
    let n = ((raw[30] as u32) << 16) | ((raw[31] as u32) << 8);
    out[o] = B64URL[((n >> 18) & 63) as usize];
    out[o + 1] = B64URL[((n >> 12) & 63) as usize];
    out[o + 2] = B64URL[((n >> 6) & 63) as usize];
    out
}

/// Does `haystack` contain `needle`?
fn contains(haystack: &Bytes, needle: &[u8]) -> bool {
    let (h, n) = (haystack.len() as usize, needle.len());
    if n == 0 || h < n {
        return false;
    }
    let mut start = 0;
    while start + n <= h {
        let mut ok = true;
        let mut j = 0;
        while j < n {
            if haystack.get((start + j) as u32).unwrap() != needle[j] {
                ok = false;
                break;
            }
            j += 1;
        }
        if ok {
            return true;
        }
        start += 1;
    }
    false
}

/// The same three checks version 1 makes, against the passkey the signature names.
fn check_passkey(env: &Env, payload: &Hash<32>, sig: &PasskeySignature) -> Result<(), Error> {
    let signer = find_signer(env, &sig.key_id).ok_or(Error::UnknownSigner)?;
    // 1. The challenge the authenticator signed is this exact authorisation payload.
    let challenge = b64url_32(&payload.to_array());
    let mut want = [0u8; 13 + 43 + 1];
    want[..13].copy_from_slice(b"\"challenge\":\"");
    want[13..56].copy_from_slice(&challenge);
    want[56] = b'"';
    if !contains(&sig.client_data_json, &want) {
        return Err(Error::BadChallenge);
    }
    // 2. authenticatorData = rpIdHash(32) | flags(1) | counter(4) | ...; bit 0 = user present.
    if sig.authenticator_data.len() < 37 {
        return Err(Error::ShortAuthenticatorData);
    }
    if sig.authenticator_data.get(32).unwrap() & 1 == 0 {
        return Err(Error::UserNotPresent);
    }
    // 3. P-256 over authenticatorData || SHA-256(clientDataJSON).
    let client_hash = env.crypto().sha256(&sig.client_data_json);
    let mut signed = sig.authenticator_data.clone();
    signed.append(&Bytes::from(client_hash.to_bytes()));
    let digest = env.crypto().sha256(&signed);
    env.crypto().secp256r1_verify(&signer.key, &digest, &sig.signature);
    Ok(())
}

#[contractimpl]
impl CustomAccountInterface for PasskeyAccountV2 {
    type Signature = Signature;
    type Error = Error;

    #[allow(non_snake_case)]
    fn __check_auth(env: Env, signature_payload: Hash<32>, signature: Signature, auth_contexts: Vec<Context>) -> Result<(), Error> {
        match signature {
            // A passkey may authorise anything the account does.
            Signature::Passkey(sig) => check_passkey(&env, &signature_payload, &sig),
            // The recovery key may authorise exactly one call: this account's `start_recovery`.
            Signature::Recovery(sig) => {
                let r: Recovery = env.storage().instance().get(&Key::Recovery).ok_or(Error::NoRecovery)?;
                if auth_contexts.len() != 1 {
                    return Err(Error::RecoveryNotAllowed);
                }
                match auth_contexts.get(0).unwrap() {
                    Context::Contract(c) if c.contract == env.current_contract_address() && c.fn_name == Symbol::new(&env, "start_recovery") => {}
                    _ => return Err(Error::RecoveryNotAllowed),
                }
                env.crypto().ed25519_verify(&r.key, &Bytes::from(signature_payload.to_bytes()), &sig);
                Ok(())
            }
        }
    }
}

#[cfg(test)]
mod test;
