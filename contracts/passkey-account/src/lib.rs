//! A smart account controlled by one passkey (WebAuthn, ES256 / P-256).
//!
//! It lets a person act on Landed with a fingerprint or face scan and no seed phrase. A
//! transaction names this contract as the authoriser, and `__check_auth` accepts
//! it only if the passkey signed exactly that authorisation:
//!
//!   1. the WebAuthn `clientDataJSON` carries the authorisation payload as its
//!      `challenge` (so a signature cannot be replayed for anything else);
//!   2. the authenticator data says the user was present;
//!   3. the P-256 signature over `authenticatorData || SHA-256(clientDataJSON)`
//!      verifies under the registered public key.
//!
//! NOT AUDITED. It does not check the relying-party id hash or the origin, and
//! it has a single key with no recovery. Testnet only.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadChallenge = 1,
    UserNotPresent = 2,
    ShortAuthenticatorData = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signature {
    pub authenticator_data: Bytes,
    pub client_data_json: Bytes,
    /// Raw r || s, 64 bytes, with a low s value (WebAuthn gives DER; convert off chain).
    pub signature: BytesN<64>,
}

#[contracttype]
enum Key {
    PublicKey,
}

#[contract]
pub struct PasskeyAccount;

#[contractimpl]
impl PasskeyAccount {
    /// `public_key` is the uncompressed SEC1 point: 0x04 || x || y (65 bytes).
    pub fn __constructor(env: Env, public_key: BytesN<65>) {
        env.storage().instance().set(&Key::PublicKey, &public_key);
    }

    pub fn public_key(env: Env) -> BytesN<65> {
        env.storage().instance().get(&Key::PublicKey).unwrap()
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

#[contractimpl]
impl CustomAccountInterface for PasskeyAccount {
    type Signature = Signature;
    type Error = Error;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: Signature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        // 1. The challenge the authenticator signed is this exact authorisation payload.
        let challenge = b64url_32(&signature_payload.to_array());
        let mut want = [0u8; 13 + 43 + 1];
        want[..13].copy_from_slice(b"\"challenge\":\"");
        want[13..56].copy_from_slice(&challenge);
        want[56] = b'"';
        if !contains(&signature.client_data_json, &want) {
            return Err(Error::BadChallenge);
        }
        // 2. authenticatorData = rpIdHash(32) | flags(1) | counter(4) | ...; bit 0 = user present.
        if signature.authenticator_data.len() < 37 {
            return Err(Error::ShortAuthenticatorData);
        }
        if signature.authenticator_data.get(32).unwrap() & 1 == 0 {
            return Err(Error::UserNotPresent);
        }
        // 3. P-256 over authenticatorData || SHA-256(clientDataJSON).
        let client_hash = env.crypto().sha256(&signature.client_data_json);
        let mut signed = signature.authenticator_data.clone();
        signed.append(&Bytes::from(client_hash.to_bytes()));
        let digest = env.crypto().sha256(&signed);
        let key: BytesN<65> = env.storage().instance().get(&Key::PublicKey).unwrap();
        env.crypto().secp256r1_verify(&key, &digest, &signature.signature);
        Ok(())
    }
}

#[cfg(test)]
mod test;
