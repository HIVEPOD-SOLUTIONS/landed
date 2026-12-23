extern crate std;

use super::*;
use p256::ecdsa::{signature::Signer, Signature as P256Signature, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::{vec, Address, IntoVal};
use std::string::String;

fn new_account(env: &Env) -> (Address, SigningKey) {
    let sk = SigningKey::random(&mut rand_core::OsRng);
    let point = sk.verifying_key().to_encoded_point(false);
    let pk = BytesN::<65>::from_array(env, point.as_bytes().try_into().unwrap());
    (env.register(PasskeyAccount, (pk,)), sk)
}

fn b64(raw: &[u8; 32]) -> String {
    String::from_utf8(b64url_32(raw).to_vec()).unwrap()
}

/// What an authenticator returns for `challenge`, built with a software key.
fn assertion(env: &Env, sk: &SigningKey, challenge: &[u8; 32], flags: u8, cdj_challenge: Option<&[u8; 32]>) -> Signature {
    let shown = cdj_challenge.unwrap_or(challenge);
    let client_data = std::format!(
        "{{\"type\":\"webauthn.get\",\"challenge\":\"{}\",\"origin\":\"https://landed.example\",\"crossOrigin\":false}}",
        b64(shown)
    );
    let mut auth = std::vec![0u8; 37];
    auth[..32].copy_from_slice(&Sha256::digest(b"landed.example"));
    auth[32] = flags;
    let mut signed = auth.clone();
    signed.extend_from_slice(&Sha256::digest(client_data.as_bytes()));
    let sig: P256Signature = sk.sign(&signed);
    let sig = sig.normalize_s().unwrap_or(sig);
    Signature {
        authenticator_data: Bytes::from_slice(env, &auth),
        client_data_json: Bytes::from_slice(env, client_data.as_bytes()),
        signature: BytesN::from_array(env, &sig.to_bytes().into()),
    }
}

fn check(env: &Env, id: &Address, payload: &[u8; 32], sig: &Signature) -> Result<(), Result<Error, soroban_sdk::InvokeError>> {
    env.try_invoke_contract_check_auth::<Error>(id, &BytesN::from_array(env, payload), sig.clone().into_val(env), &vec![env])
}

#[test]
fn base64url_matches_known_vectors() {
    assert_eq!(b64(&[0u8; 32]), "A".repeat(43));
    assert_eq!(b64(&[0xff; 32]), std::format!("{}8", "_".repeat(42)));
    let mut ramp = [0u8; 32];
    for (i, b) in ramp.iter_mut().enumerate() {
        *b = i as u8;
    }
    assert_eq!(b64(&ramp), "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8");
}

#[test]
fn accepts_a_valid_passkey_assertion() {
    let env = Env::default();
    let (id, sk) = new_account(&env);
    let payload = [7u8; 32];
    assert!(check(&env, &id, &payload, &assertion(&env, &sk, &payload, 0x01, None)).is_ok());
    // user verified (UV) as well as present is fine too
    assert!(check(&env, &id, &payload, &assertion(&env, &sk, &payload, 0x05, None)).is_ok());
}

#[test]
fn rejects_a_signature_for_a_different_authorisation() {
    let env = Env::default();
    let (id, sk) = new_account(&env);
    let signed_for = [7u8; 32];
    let sig = assertion(&env, &sk, &signed_for, 0x01, None);
    // The same assertion presented for a different payload is a replay: refused.
    assert_eq!(check(&env, &id, &[8u8; 32], &sig), Err(Ok(Error::BadChallenge)));
}

#[test]
fn rejects_a_client_data_that_lies_about_the_challenge() {
    let env = Env::default();
    let (id, sk) = new_account(&env);
    let payload = [7u8; 32];
    // Signed over a payload but advertising another challenge in clientDataJSON.
    let sig = assertion(&env, &sk, &payload, 0x01, Some(&[9u8; 32]));
    assert_eq!(check(&env, &id, &payload, &sig), Err(Ok(Error::BadChallenge)));
}

#[test]
fn requires_user_presence() {
    let env = Env::default();
    let (id, sk) = new_account(&env);
    let payload = [7u8; 32];
    assert_eq!(check(&env, &id, &payload, &assertion(&env, &sk, &payload, 0x00, None)), Err(Ok(Error::UserNotPresent)));
}

#[test]
fn rejects_short_authenticator_data() {
    let env = Env::default();
    let (id, sk) = new_account(&env);
    let payload = [7u8; 32];
    let mut sig = assertion(&env, &sk, &payload, 0x01, None);
    sig.authenticator_data = Bytes::from_slice(&env, &[0u8; 10]);
    assert_eq!(check(&env, &id, &payload, &sig), Err(Ok(Error::ShortAuthenticatorData)));
}

#[test]
fn rejects_a_signature_from_another_key_or_a_tampered_one() {
    let env = Env::default();
    let (id, _sk) = new_account(&env);
    let other = SigningKey::random(&mut rand_core::OsRng);
    let payload = [7u8; 32];
    assert!(check(&env, &id, &payload, &assertion(&env, &other, &payload, 0x01, None)).is_err());
    let (id2, sk2) = new_account(&env);
    let mut sig = assertion(&env, &sk2, &payload, 0x01, None);
    let mut raw = sig.signature.to_array();
    raw[10] ^= 1;
    sig.signature = BytesN::from_array(&env, &raw);
    assert!(check(&env, &id2, &payload, &sig).is_err());
    // changing authenticator data after signing invalidates it
    let mut sig3 = assertion(&env, &sk2, &payload, 0x01, None);
    let mut a = std::vec![0u8; 37];
    sig3.authenticator_data.copy_into_slice(&mut a);
    a[36] = 9; // a different signature counter
    sig3.authenticator_data = Bytes::from_slice(&env, &a);
    assert!(check(&env, &id2, &payload, &sig3).is_err());
}

#[test]
fn exposes_its_public_key() {
    let env = Env::default();
    let sk = SigningKey::random(&mut rand_core::OsRng);
    let point = sk.verifying_key().to_encoded_point(false);
    let pk = BytesN::<65>::from_array(&env, point.as_bytes().try_into().unwrap());
    let id = env.register(PasskeyAccount, (pk.clone(),));
    assert_eq!(PasskeyAccountClient::new(&env, &id).public_key(), pk);
}
