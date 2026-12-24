extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{vec, Address, IntoVal};

fn keys(n: u8) -> std::vec::Vec<SigningKey> {
    (1..=n).map(|i| SigningKey::from_bytes(&[i; 32])).collect()
}

fn pk(env: &Env, k: &SigningKey) -> BytesN<32> {
    BytesN::from_array(env, &k.verifying_key().to_bytes())
}

fn account(env: &Env, ks: &[SigningKey], threshold: u32) -> Address {
    let signers = Vec::from_array(env, [pk(env, &ks[0]), pk(env, &ks[1]), pk(env, &ks[2])]);
    let _ = ks;
    env.register(MultisigAccount, (signers, threshold))
}

fn sig(env: &Env, k: &SigningKey, payload: &[u8; 32]) -> Sig {
    Sig { public_key: pk(env, k), signature: BytesN::from_array(env, &k.sign(payload).to_bytes()) }
}

fn check(env: &Env, id: &Address, payload: &[u8; 32], sigs: &[Sig]) -> Result<(), Result<Error, soroban_sdk::InvokeError>> {
    let v: Vec<Sig> = Vec::from_slice(env, sigs);
    env.try_invoke_contract_check_auth::<Error>(id, &BytesN::from_array(env, payload), v.into_val(env), &vec![env])
}

const P: [u8; 32] = [7u8; 32];

#[test]
fn two_of_three_accepts_any_two_distinct_signers() {
    let env = Env::default();
    let ks = keys(3);
    let id = account(&env, &ks, 2);
    for (a, b) in [(0, 1), (1, 2), (0, 2), (2, 0)] {
        assert!(check(&env, &id, &P, &[sig(&env, &ks[a], &P), sig(&env, &ks[b], &P)]).is_ok(), "pair {a},{b}");
    }
    // All three is fine too.
    assert!(check(&env, &id, &P, &[sig(&env, &ks[0], &P), sig(&env, &ks[1], &P), sig(&env, &ks[2], &P)]).is_ok());
}

#[test]
fn one_signature_is_not_enough_and_nor_is_none() {
    let env = Env::default();
    let ks = keys(3);
    let id = account(&env, &ks, 2);
    assert_eq!(check(&env, &id, &P, &[sig(&env, &ks[0], &P)]), Err(Ok(Error::NotEnoughSignatures)));
    assert_eq!(check(&env, &id, &P, &[]), Err(Ok(Error::NotEnoughSignatures)));
}

#[test]
fn the_same_key_twice_counts_once_and_is_refused() {
    let env = Env::default();
    let ks = keys(3);
    let id = account(&env, &ks, 2);
    let s = sig(&env, &ks[0], &P);
    assert_eq!(check(&env, &id, &P, &[s.clone(), s]), Err(Ok(Error::DuplicateSignature)));
}

#[test]
fn a_key_that_is_not_registered_is_refused_even_alongside_valid_ones() {
    let env = Env::default();
    let ks = keys(4);
    let id = account(&env, &ks, 2);
    assert_eq!(
        check(&env, &id, &P, &[sig(&env, &ks[0], &P), sig(&env, &ks[1], &P), sig(&env, &ks[3], &P)]),
        Err(Ok(Error::UnknownSigner))
    );
}

#[test]
fn a_signature_over_another_payload_or_with_the_wrong_key_does_not_verify() {
    let env = Env::default();
    let ks = keys(3);
    let id = account(&env, &ks, 2);
    // Signed for another authorisation: a replay.
    let other = [8u8; 32];
    assert!(check(&env, &id, &P, &[sig(&env, &ks[0], &other), sig(&env, &ks[1], &P)]).is_err());
    // A registered key's name on someone else's signature.
    let mut forged = sig(&env, &ks[0], &P);
    forged.signature = BytesN::from_array(&env, &ks[2].sign(&P).to_bytes());
    assert!(check(&env, &id, &P, &[forged, sig(&env, &ks[1], &P)]).is_err());
}

/// Does deploying with these arguments fail? (`Env` has no `try_register`, so catch the trap.)
fn refused(env: &Env, signers: Vec<BytesN<32>>, threshold: u32) -> bool {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(MultisigAccount, (signers, threshold));
    }))
    .is_err()
}

#[test]
fn the_constructor_refuses_bad_setups() {
    let env = Env::default();
    let ks = keys(3);
    let two = Vec::from_array(&env, [pk(&env, &ks[0]), pk(&env, &ks[1])]);
    assert!(refused(&env, two.clone(), 0)); // threshold 0
    assert!(refused(&env, two.clone(), 3)); // threshold above the signer count
    assert!(refused(&env, Vec::<BytesN<32>>::new(&env), 1)); // no signers
    assert!(refused(&env, Vec::from_array(&env, [pk(&env, &ks[0]), pk(&env, &ks[0])]), 1)); // duplicate signer
    let mut many = Vec::new(&env);
    for i in 0..11u8 {
        many.push_back(BytesN::from_array(&env, &[i + 1; 32]));
    }
    assert!(refused(&env, many, 1)); // more than 10
    assert!(!refused(&env, two, 2));
}

#[test]
fn views_report_the_setup() {
    let env = Env::default();
    let ks = keys(3);
    let id = account(&env, &ks, 2);
    let c = MultisigAccountClient::new(&env, &id);
    assert_eq!(c.threshold(), 2);
    assert_eq!(c.signers().len(), 3);
}
