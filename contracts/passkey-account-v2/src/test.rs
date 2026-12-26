extern crate std;

use super::*;
use ed25519_dalek::{Signer as _, SigningKey as EdKey};
use p256::ecdsa::{Signature as P256Signature, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::{
    auth::ContractContext,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    Address, IntoVal, Val,
};
use std::string::String;

/// A software passkey: a P-256 key and the id an authenticator would give it.
struct Passkey {
    sk: SigningKey,
    id: [u8; 32],
}

fn passkey() -> Passkey {
    let sk = SigningKey::random(&mut rand_core::OsRng);
    let mut raw = [0u8; 16];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut raw);
    Passkey { sk, id: Sha256::digest(raw).into() }
}

fn signer_of(env: &Env, p: &Passkey) -> Signer {
    let point = p.sk.verifying_key().to_encoded_point(false);
    Signer { id: BytesN::from_array(env, &p.id), key: BytesN::from_array(env, point.as_bytes().try_into().unwrap()) }
}

fn ed_key() -> EdKey {
    let mut seed = [0u8; 32];
    rand_core::RngCore::fill_bytes(&mut rand_core::OsRng, &mut seed);
    EdKey::from_bytes(&seed)
}

fn recovery_of(env: &Env, k: &EdKey, delay: u64) -> Recovery {
    Recovery { key: BytesN::from_array(env, k.verifying_key().as_bytes()), delay }
}

/// An account with `first` as its only passkey and `recovery` (if any) already set.
fn new_account<'a>(env: &'a Env, first: &Passkey, recovery: Option<Recovery>) -> (Address, PasskeyAccountV2Client<'a>) {
    let id = env.register(PasskeyAccountV2, (signer_of(env, first), recovery));
    let client = PasskeyAccountV2Client::new(env, &id);
    (id, client)
}

fn b64(raw: &[u8; 32]) -> String {
    String::from_utf8(b64url_32(raw).to_vec()).unwrap()
}

/// What an authenticator returns for `challenge`, built with a software key.
fn assertion(env: &Env, p: &Passkey, challenge: &[u8; 32], flags: u8, cdj_challenge: Option<&[u8; 32]>) -> Signature {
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
    let sig: P256Signature = p.sk.sign(&signed);
    let sig = sig.normalize_s().unwrap_or(sig);
    Signature::Passkey(PasskeySignature {
        key_id: BytesN::from_array(env, &p.id),
        authenticator_data: Bytes::from_slice(env, &auth),
        client_data_json: Bytes::from_slice(env, client_data.as_bytes()),
        signature: BytesN::from_array(env, &sig.to_bytes().into()),
    })
}

fn recovery_sig(env: &Env, k: &EdKey, payload: &[u8; 32]) -> Signature {
    Signature::Recovery(BytesN::from_array(env, &k.sign(payload).to_bytes()))
}

fn desk_sig(env: &Env, k: &EdKey, payload: &[u8; 32]) -> Signature {
    Signature::Desk(BytesN::from_array(env, &k.sign(payload).to_bytes()))
}

fn guardians_of(env: &Env, who: &[&Address], threshold: u32, delay: u64) -> GuardianSet {
    let mut guardians: Vec<Address> = Vec::new(env);
    for g in who {
        guardians.push_back((*g).clone());
    }
    GuardianSet { guardians, threshold, delay }
}

/// What the host hands `__check_auth`: one authorised call on `contract`.
fn call(env: &Env, contract: &Address, name: &str) -> Context {
    Context::Contract(ContractContext { contract: contract.clone(), fn_name: Symbol::new(env, name), args: Vec::<Val>::new(env) })
}

type Checked = Result<(), Result<Error, soroban_sdk::InvokeError>>;

fn check(env: &Env, id: &Address, payload: &[u8; 32], sig: &Signature, contexts: &[Context]) -> Checked {
    let mut cx: Vec<Context> = Vec::new(env);
    for c in contexts {
        cx.push_back(c.clone());
    }
    env.try_invoke_contract_check_auth::<Error>(id, &BytesN::from_array(env, payload), sig.clone().into_val(env), &cx)
}

/// An authorisation of something unrelated to the account, as a passkey would sign.
fn any_call(env: &Env) -> Context {
    call(env, &Address::generate(env), "deposit")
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
fn exposes_its_state() {
    let env = Env::default();
    let p = passkey();
    let k = ed_key();
    let (_, a) = new_account(&env, &p, Some(recovery_of(&env, &k, 3600)));
    assert_eq!(a.version(), 2);
    assert_eq!(a.signers(), Vec::from_array(&env, [signer_of(&env, &p)]));
    assert_eq!(a.recovery(), Some(recovery_of(&env, &k, 3600)));
    assert_eq!(a.pending(), None);
    let (_, bare) = new_account(&env, &p, None);
    assert_eq!(bare.recovery(), None);
    // `status` is the three reads in one.
    assert_eq!(a.status(), (a.signers(), a.recovery(), a.pending()));
    assert_eq!(bare.status().1, None);
}

// ---------------------------------------------------------------- passkeys

#[test]
fn accepts_a_valid_passkey_assertion() {
    let env = Env::default();
    let p = passkey();
    let (id, _) = new_account(&env, &p, None);
    let payload = [7u8; 32];
    assert!(check(&env, &id, &payload, &assertion(&env, &p, &payload, 0x01, None), &[any_call(&env)]).is_ok());
    // user verified (UV) as well as present is fine too
    assert!(check(&env, &id, &payload, &assertion(&env, &p, &payload, 0x05, None), &[any_call(&env)]).is_ok());
}

#[test]
fn a_passkey_may_authorise_a_call_on_the_account_itself() {
    let env = Env::default();
    let p = passkey();
    let (id, _) = new_account(&env, &p, None);
    let payload = [7u8; 32];
    for f in ["add_signer", "remove_signer", "set_recovery", "cancel_recovery"] {
        assert!(check(&env, &id, &payload, &assertion(&env, &p, &payload, 0x01, None), &[call(&env, &id, f)]).is_ok(), "{f}");
    }
}

#[test]
fn every_passkey_the_account_holds_can_sign() {
    let env = Env::default();
    env.mock_all_auths();
    let (p1, p2, p3) = (passkey(), passkey(), passkey());
    let (id, a) = new_account(&env, &p1, None);
    a.add_signer(&signer_of(&env, &p2));
    a.add_signer(&signer_of(&env, &p3));
    let payload = [3u8; 32];
    for p in [&p1, &p2, &p3] {
        assert!(check(&env, &id, &payload, &assertion(&env, p, &payload, 0x01, None), &[any_call(&env)]).is_ok());
    }
}

#[test]
fn rejects_a_passkey_the_account_does_not_have_or_no_longer_has() {
    let env = Env::default();
    env.mock_all_auths();
    let (p1, p2, stranger) = (passkey(), passkey(), passkey());
    let (id, a) = new_account(&env, &p1, None);
    let payload = [7u8; 32];
    assert_eq!(check(&env, &id, &payload, &assertion(&env, &stranger, &payload, 0x01, None), &[any_call(&env)]), Err(Ok(Error::UnknownSigner)));
    // Added, then removed: its signature stops working.
    a.add_signer(&signer_of(&env, &p2));
    assert!(check(&env, &id, &payload, &assertion(&env, &p2, &payload, 0x01, None), &[any_call(&env)]).is_ok());
    a.remove_signer(&BytesN::from_array(&env, &p2.id));
    assert_eq!(check(&env, &id, &payload, &assertion(&env, &p2, &payload, 0x01, None), &[any_call(&env)]), Err(Ok(Error::UnknownSigner)));
}

#[test]
fn rejects_a_signature_for_a_different_authorisation() {
    let env = Env::default();
    let p = passkey();
    let (id, _) = new_account(&env, &p, None);
    let sig = assertion(&env, &p, &[7u8; 32], 0x01, None);
    // The same assertion presented for a different payload is a replay: refused.
    assert_eq!(check(&env, &id, &[8u8; 32], &sig, &[any_call(&env)]), Err(Ok(Error::BadChallenge)));
}

#[test]
fn rejects_a_client_data_that_lies_about_the_challenge() {
    let env = Env::default();
    let p = passkey();
    let (id, _) = new_account(&env, &p, None);
    let payload = [7u8; 32];
    // Signed over a payload but advertising another challenge in clientDataJSON.
    let sig = assertion(&env, &p, &payload, 0x01, Some(&[9u8; 32]));
    assert_eq!(check(&env, &id, &payload, &sig, &[any_call(&env)]), Err(Ok(Error::BadChallenge)));
}

#[test]
fn requires_user_presence() {
    let env = Env::default();
    let p = passkey();
    let (id, _) = new_account(&env, &p, None);
    let payload = [7u8; 32];
    assert_eq!(check(&env, &id, &payload, &assertion(&env, &p, &payload, 0x00, None), &[any_call(&env)]), Err(Ok(Error::UserNotPresent)));
}

#[test]
fn rejects_short_authenticator_data() {
    let env = Env::default();
    let p = passkey();
    let (id, _) = new_account(&env, &p, None);
    let payload = [7u8; 32];
    let Signature::Passkey(mut sig) = assertion(&env, &p, &payload, 0x01, None) else { unreachable!() };
    sig.authenticator_data = Bytes::from_slice(&env, &[0u8; 10]);
    assert_eq!(check(&env, &id, &payload, &Signature::Passkey(sig), &[any_call(&env)]), Err(Ok(Error::ShortAuthenticatorData)));
}

#[test]
fn rejects_a_signature_from_another_key_or_a_tampered_one() {
    let env = Env::default();
    let p = passkey();
    let (id, _) = new_account(&env, &p, None);
    let payload = [7u8; 32];
    // Another key claiming to be this account's passkey (its id, but not its key).
    let imposter = Passkey { sk: SigningKey::random(&mut rand_core::OsRng), id: p.id };
    assert!(check(&env, &id, &payload, &assertion(&env, &imposter, &payload, 0x01, None), &[any_call(&env)]).is_err());
    // A flipped bit in the signature.
    let Signature::Passkey(mut sig) = assertion(&env, &p, &payload, 0x01, None) else { unreachable!() };
    let mut raw = sig.signature.to_array();
    raw[10] ^= 1;
    sig.signature = BytesN::from_array(&env, &raw);
    assert!(check(&env, &id, &payload, &Signature::Passkey(sig), &[any_call(&env)]).is_err());
    // Changing authenticator data after signing invalidates it (a different signature counter).
    let Signature::Passkey(mut sig3) = assertion(&env, &p, &payload, 0x01, None) else { unreachable!() };
    let mut a = std::vec![0u8; 37];
    sig3.authenticator_data.copy_into_slice(&mut a);
    a[36] = 9;
    sig3.authenticator_data = Bytes::from_slice(&env, &a);
    assert!(check(&env, &id, &payload, &Signature::Passkey(sig3), &[any_call(&env)]).is_err());
}

// ---------------------------------------------------------------- managing passkeys

#[test]
fn adds_and_removes_passkeys_within_limits() {
    let env = Env::default();
    env.mock_all_auths();
    let first = passkey();
    let (_, a) = new_account(&env, &first, None);
    let mut extra = std::vec::Vec::new();
    for _ in 1..MAX_SIGNERS {
        let p = passkey();
        a.add_signer(&signer_of(&env, &p));
        extra.push(p);
    }
    assert_eq!(a.signers().len(), MAX_SIGNERS);
    // A sixth is refused, and so is a repeat.
    assert_eq!(a.try_add_signer(&signer_of(&env, &passkey())), Err(Ok(Error::TooManySigners)));
    assert_eq!(a.try_add_signer(&signer_of(&env, &extra[0])), Err(Ok(Error::DuplicateSigner)));
    // Same key under a different id is a duplicate too.
    let mut same_key = signer_of(&env, &extra[0]);
    same_key.id = BytesN::from_array(&env, &[0xAB; 32]);
    assert_eq!(a.try_add_signer(&same_key), Err(Ok(Error::DuplicateSigner)));
    // Remove one: there is room again, and removing what is not there is refused.
    a.remove_signer(&BytesN::from_array(&env, &extra[0].id));
    assert_eq!(a.signers().len(), MAX_SIGNERS - 1);
    assert_eq!(a.try_remove_signer(&BytesN::from_array(&env, &extra[0].id)), Err(Ok(Error::NoSuchSigner)));
    a.add_signer(&signer_of(&env, &passkey()));
}

#[test]
fn the_last_passkey_cannot_be_removed() {
    let env = Env::default();
    env.mock_all_auths();
    let p = passkey();
    let (_, a) = new_account(&env, &p, None);
    assert_eq!(a.try_remove_signer(&BytesN::from_array(&env, &p.id)), Err(Ok(Error::LastSigner)));
    assert_eq!(a.signers().len(), 1);
}

#[test]
fn changes_need_the_accounts_own_authorisation() {
    // Without mock_all_auths the account's own `require_auth` has nobody to ask: the call fails.
    let env = Env::default();
    let p = passkey();
    let (_, a) = new_account(&env, &p, None);
    assert!(a.try_add_signer(&signer_of(&env, &passkey())).is_err());
    assert!(a.try_set_recovery(&None).is_err());
    assert!(a.try_cancel_recovery().is_err());
}

// ---------------------------------------------------------------- recovery

#[test]
fn a_recovery_waits_for_its_delay_and_then_replaces_every_passkey() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);
    let (old1, old2, fresh) = (passkey(), passkey(), passkey());
    let code = ed_key();
    let (id, a) = new_account(&env, &old1, Some(recovery_of(&env, &code, 3600)));
    a.add_signer(&signer_of(&env, &old2));

    a.start_recovery(&signer_of(&env, &fresh));
    let pending = a.pending().unwrap();
    assert_eq!(pending.ready_at, 1_000_000 + 3600);
    assert_eq!(pending.signer, signer_of(&env, &fresh));
    // Not yet: one second short.
    env.ledger().set_timestamp(1_000_000 + 3599);
    assert_eq!(a.try_finish_recovery(), Err(Ok(Error::NotReady)));
    // The old passkeys still work, the new one does not yet.
    let payload = [5u8; 32];
    assert!(check(&env, &id, &payload, &assertion(&env, &old1, &payload, 0x01, None), &[any_call(&env)]).is_ok());
    assert_eq!(check(&env, &id, &payload, &assertion(&env, &fresh, &payload, 0x01, None), &[any_call(&env)]), Err(Ok(Error::UnknownSigner)));

    // Time is up: anyone can finish it.
    env.ledger().set_timestamp(1_000_000 + 3600);
    a.finish_recovery();
    assert_eq!(a.signers(), Vec::from_array(&env, [signer_of(&env, &fresh)]));
    assert_eq!(a.pending(), None);
    // The recovery key is cleared: the code that was just used cannot be used again.
    assert_eq!(a.recovery(), None);
    // The new passkey works; both old ones are gone.
    assert!(check(&env, &id, &payload, &assertion(&env, &fresh, &payload, 0x01, None), &[any_call(&env)]).is_ok());
    for old in [&old1, &old2] {
        assert_eq!(check(&env, &id, &payload, &assertion(&env, old, &payload, 0x01, None), &[any_call(&env)]), Err(Ok(Error::UnknownSigner)));
    }
    // There is nothing left to finish.
    assert_eq!(a.try_finish_recovery(), Err(Ok(Error::NoPending)));
}

#[test]
fn a_passkey_can_cancel_a_recovery_before_it_finishes() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(500);
    let (owner, thief) = (passkey(), passkey());
    let (_, a) = new_account(&env, &owner, Some(recovery_of(&env, &ed_key(), 120)));
    assert_eq!(a.try_cancel_recovery(), Err(Ok(Error::NoPending)));
    a.start_recovery(&signer_of(&env, &thief));
    a.cancel_recovery();
    assert_eq!(a.pending(), None);
    env.ledger().set_timestamp(500 + 10_000);
    assert_eq!(a.try_finish_recovery(), Err(Ok(Error::NoPending)));
    // The owner's passkey and recovery key are untouched.
    assert_eq!(a.signers().len(), 1);
    assert!(a.recovery().is_some());
}

#[test]
fn replacing_the_recovery_key_stops_a_recovery_the_old_key_started() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(500);
    let (owner, thief) = (passkey(), passkey());
    let (_, a) = new_account(&env, &owner, Some(recovery_of(&env, &ed_key(), 120)));
    a.start_recovery(&signer_of(&env, &thief));
    let new_code = ed_key();
    a.set_recovery(&Some(recovery_of(&env, &new_code, 7200)));
    assert_eq!(a.pending(), None);
    assert_eq!(a.recovery(), Some(recovery_of(&env, &new_code, 7200)));
    // And removing it entirely leaves no way to start one.
    a.set_recovery(&None);
    assert_eq!(a.recovery(), None);
    assert_eq!(a.try_start_recovery(&signer_of(&env, &thief)), Err(Ok(Error::NoRecovery)));
}

#[test]
fn a_recovery_needs_a_key_and_a_delay_that_is_not_nothing() {
    let env = Env::default();
    env.mock_all_auths();
    let p = passkey();
    let (_, bare) = new_account(&env, &p, None);
    assert_eq!(bare.try_start_recovery(&signer_of(&env, &passkey())), Err(Ok(Error::NoRecovery)));
    assert_eq!(bare.try_set_recovery(&Some(recovery_of(&env, &ed_key(), MIN_DELAY - 1))), Err(Ok(Error::DelayTooShort)));
    bare.set_recovery(&Some(recovery_of(&env, &ed_key(), MIN_DELAY)));
}

#[test]
#[should_panic(expected = "#13")]
fn the_constructor_holds_the_same_line_on_the_delay() {
    let env = Env::default();
    let _ = env.register(PasskeyAccountV2, (signer_of(&env, &passkey()), Some(recovery_of(&env, &ed_key(), MIN_DELAY - 1))));
}

// ---------------------------------------------------------------- the recovery key's signature

#[test]
fn the_recovery_key_may_start_a_recovery_and_nothing_else() {
    let env = Env::default();
    let p = passkey();
    let code = ed_key();
    let (id, _) = new_account(&env, &p, Some(recovery_of(&env, &code, 600)));
    let payload = [4u8; 32];
    let sig = recovery_sig(&env, &code, &payload);
    // Starting a recovery of THIS account: accepted.
    assert!(check(&env, &id, &payload, &sig, &[call(&env, &id, "start_recovery")]).is_ok());
    // Everything else the account can do is refused, even with a perfect signature.
    for f in ["add_signer", "remove_signer", "set_recovery", "cancel_recovery", "finish_recovery"] {
        assert_eq!(check(&env, &id, &payload, &sig, &[call(&env, &id, f)]), Err(Ok(Error::RecoveryNotAllowed)), "{f}");
    }
    // A call on another contract (a transfer, a deposit) is refused.
    assert_eq!(check(&env, &id, &payload, &sig, &[any_call(&env)]), Err(Ok(Error::RecoveryNotAllowed)));
    assert_eq!(check(&env, &id, &payload, &sig, &[call(&env, &Address::generate(&env), "start_recovery")]), Err(Ok(Error::RecoveryNotAllowed)));
    // More than one authorised call in one signature (a bundle) is refused, and so is none.
    assert_eq!(check(&env, &id, &payload, &sig, &[call(&env, &id, "start_recovery"), any_call(&env)]), Err(Ok(Error::RecoveryNotAllowed)));
    assert_eq!(check(&env, &id, &payload, &sig, &[]), Err(Ok(Error::RecoveryNotAllowed)));
}

#[test]
fn the_recovery_signature_must_be_the_current_keys_over_this_payload() {
    let env = Env::default();
    env.mock_all_auths();
    let p = passkey();
    let code = ed_key();
    let (id, a) = new_account(&env, &p, Some(recovery_of(&env, &code, 600)));
    let payload = [4u8; 32];
    let start = [call(&env, &id, "start_recovery")];
    // A different payload, a different key.
    assert!(check(&env, &id, &[5u8; 32], &recovery_sig(&env, &code, &payload), &start).is_err());
    assert!(check(&env, &id, &payload, &recovery_sig(&env, &ed_key(), &payload), &start).is_err());
    // Once the key is replaced, the old code is dead.
    a.set_recovery(&Some(recovery_of(&env, &ed_key(), 600)));
    assert!(check(&env, &id, &payload, &recovery_sig(&env, &code, &payload), &start).is_err());
    // And with no recovery key at all there is nothing to sign with.
    a.set_recovery(&None);
    assert_eq!(check(&env, &id, &payload, &recovery_sig(&env, &code, &payload), &start), Err(Ok(Error::NoRecovery)));
}

// ---------------------------------------------------------------- guardians

#[test]
fn guardians_are_named_by_a_passkey_and_checked() {
    let env = Env::default();
    env.mock_all_auths();
    let (id, a) = new_account(&env, &passkey(), None);
    let (g1, g2, g3) = (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2, &g3], 2, 3600)));
    assert_eq!(a.guardians(), Some(guardians_of(&env, &[&g1, &g2, &g3], 2, 3600)));
    assert_eq!(a.status_ext().3, a.guardians());

    // None, too many, a repeat, the account itself, a threshold nobody can meet.
    assert_eq!(a.try_set_guardians(&Some(guardians_of(&env, &[], 1, 3600))), Err(Ok(Error::BadGuardians)));
    let six: std::vec::Vec<Address> = (0..6).map(|_| Address::generate(&env)).collect();
    let refs: std::vec::Vec<&Address> = six.iter().collect();
    assert_eq!(a.try_set_guardians(&Some(guardians_of(&env, &refs, 2, 3600))), Err(Ok(Error::BadGuardians)));
    assert_eq!(a.try_set_guardians(&Some(guardians_of(&env, &[&g1, &g1], 1, 3600))), Err(Ok(Error::BadGuardians)));
    assert_eq!(a.try_set_guardians(&Some(guardians_of(&env, &[&g1, &id], 1, 3600))), Err(Ok(Error::BadGuardians)));
    assert_eq!(a.try_set_guardians(&Some(guardians_of(&env, &[&g1, &g2], 0, 3600))), Err(Ok(Error::BadGuardians)));
    assert_eq!(a.try_set_guardians(&Some(guardians_of(&env, &[&g1, &g2], 3, 3600))), Err(Ok(Error::BadGuardians)));
    // A delay of nothing would let the guardians act at once.
    assert_eq!(a.try_set_guardians(&Some(guardians_of(&env, &[&g1], 1, MIN_DELAY - 1))), Err(Ok(Error::DelayTooShort)));
    // Five is allowed, and so is removing them all.
    let five: std::vec::Vec<Address> = (0..5).map(|_| Address::generate(&env)).collect();
    let refs: std::vec::Vec<&Address> = five.iter().collect();
    a.set_guardians(&Some(guardians_of(&env, &refs, 5, MIN_DELAY)));
    a.set_guardians(&None);
    assert_eq!(a.guardians(), None);
}

#[test]
fn guardian_and_desk_changes_need_the_accounts_own_authorisation() {
    let env = Env::default();
    let (_, a) = new_account(&env, &passkey(), None);
    let g = Address::generate(&env);
    assert!(a.try_set_guardians(&Some(guardians_of(&env, &[&g], 1, 3600))).is_err());
    assert!(a.try_set_desk(&Some(recovery_of(&env, &ed_key(), 3600))).is_err());
}

#[test]
fn guardians_who_agree_start_a_recovery_that_waits_and_then_replaces_every_passkey() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(2_000_000);
    let (old, fresh) = (passkey(), passkey());
    let code = ed_key();
    let (id, a) = new_account(&env, &old, Some(recovery_of(&env, &code, 3600)));
    let (g1, g2, g3) = (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2, &g3], 2, 7200)));
    let want = signer_of(&env, &fresh);

    // One of two is not enough, and it is visible.
    a.approve_recovery(&g1, &want);
    assert_eq!(a.pending(), None);
    let open = a.status_ext().4;
    assert_eq!(open.len(), 1);
    assert_eq!(open.get(0).unwrap(), Approval { guardian: g1.clone(), signer: want.clone(), at: 2_000_000 });

    // The second starts it, with the guardians' delay (not the recovery code's), and clears the open approvals.
    env.ledger().set_timestamp(2_000_100);
    a.approve_recovery(&g2, &want);
    assert_eq!(a.pending(), Some(Pending { signer: want.clone(), ready_at: 2_000_100 + 7200 }));
    assert_eq!(a.status_ext().4.len(), 0);

    env.ledger().set_timestamp(2_000_100 + 7199);
    assert_eq!(a.try_finish_recovery(), Err(Ok(Error::NotReady)));
    env.ledger().set_timestamp(2_000_100 + 7200);
    a.finish_recovery();
    assert_eq!(a.signers(), Vec::from_array(&env, [want.clone()]));
    // The recovery code is cleared by any recovery; the guardians stay, they are the owner's standing choice.
    assert_eq!(a.recovery(), None);
    assert!(a.guardians().is_some());
    let payload = [6u8; 32];
    assert!(check(&env, &id, &payload, &assertion(&env, &fresh, &payload, 0x01, None), &[any_call(&env)]).is_ok());
    assert_eq!(check(&env, &id, &payload, &assertion(&env, &old, &payload, 0x01, None), &[any_call(&env)]), Err(Ok(Error::UnknownSigner)));
}

#[test]
fn only_a_guardian_can_approve_and_only_when_there_are_guardians() {
    let env = Env::default();
    env.mock_all_auths();
    let (_, a) = new_account(&env, &passkey(), None);
    let (g, stranger) = (Address::generate(&env), Address::generate(&env));
    let want = signer_of(&env, &passkey());
    assert_eq!(a.try_approve_recovery(&g, &want), Err(Ok(Error::NoGuardians)));
    a.set_guardians(&Some(guardians_of(&env, &[&g], 1, 3600)));
    assert_eq!(a.try_approve_recovery(&stranger, &want), Err(Ok(Error::NotGuardian)));
    // The account itself is not a guardian either.
    assert_eq!(a.try_approve_recovery(&a.address, &want), Err(Ok(Error::NotGuardian)));
    a.approve_recovery(&g, &want);
    assert!(a.pending().is_some());
}

#[test]
fn an_approval_needs_the_guardians_own_authorisation_not_the_accounts() {
    let env = Env::default();
    let (id, a) = new_account(&env, &passkey(), None);
    let (g1, g2) = (Address::generate(&env), Address::generate(&env));
    env.mock_all_auths();
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2], 1, 3600)));
    let want = signer_of(&env, &passkey());
    // Nobody authorised anything: refused.
    env.set_auths(&[]);
    assert!(a.try_approve_recovery(&g1, &want).is_err());
    // Guardian 2 authorising a call that names guardian 1: refused.
    let args = (g1.clone(), want.clone()).into_val(&env);
    env.mock_auths(&[MockAuth { address: &g2, invoke: &MockAuthInvoke { contract: &id, fn_name: "approve_recovery", args, sub_invokes: &[] } }]);
    assert!(a.try_approve_recovery(&g1, &want).is_err());
    // Guardian 1 authorising exactly this call: accepted.
    let args = (g1.clone(), want.clone()).into_val(&env);
    env.mock_auths(&[MockAuth { address: &g1, invoke: &MockAuthInvoke { contract: &id, fn_name: "approve_recovery", args, sub_invokes: &[] } }]);
    a.approve_recovery(&g1, &want);
    assert!(a.pending().is_some());
}

#[test]
fn a_guardian_has_one_live_approval_and_it_moves_when_they_approve_another_passkey() {
    let env = Env::default();
    env.mock_all_auths();
    let (_, a) = new_account(&env, &passkey(), None);
    let (g1, g2, g3) = (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2, &g3], 2, 3600)));
    let (mine, theirs) = (signer_of(&env, &passkey()), signer_of(&env, &passkey()));

    a.approve_recovery(&g1, &theirs);
    assert_eq!(a.try_approve_recovery(&g1, &theirs), Err(Ok(Error::AlreadyApproved)));
    // g1 changes its mind: the approval for `theirs` is gone, one for `mine` stands.
    a.approve_recovery(&g1, &mine);
    assert_eq!(a.status_ext().4.len(), 1);
    // g2 approves `theirs`: only g2 stands for it, so nothing starts.
    a.approve_recovery(&g2, &theirs);
    assert_eq!(a.pending(), None);
    // g3 approves `mine`: now two stand for `mine`.
    a.approve_recovery(&g3, &mine);
    assert_eq!(a.pending().unwrap().signer, mine);
}

#[test]
fn approvals_for_the_same_id_with_another_key_are_not_the_same_approval() {
    // A guardian who wants its own key in place must not be able to ride on honest approvals of the same passkey id.
    let env = Env::default();
    env.mock_all_auths();
    let (_, a) = new_account(&env, &passkey(), None);
    let (g1, g2) = (Address::generate(&env), Address::generate(&env));
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2], 2, 3600)));
    let honest = signer_of(&env, &passkey());
    let mut swapped = signer_of(&env, &passkey());
    swapped.id = honest.id.clone();
    a.approve_recovery(&g1, &honest);
    a.approve_recovery(&g2, &swapped);
    assert_eq!(a.pending(), None);
    assert_eq!(a.status_ext().4.len(), 2);
}

#[test]
fn approvals_count_for_a_week() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000);
    let (_, a) = new_account(&env, &passkey(), None);
    let (g1, g2) = (Address::generate(&env), Address::generate(&env));
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2], 2, 3600)));
    let want = signer_of(&env, &passkey());
    a.approve_recovery(&g1, &want);
    // A moment before the week is out it still counts, and shows.
    env.ledger().set_timestamp(1_000 + APPROVAL_WINDOW - 1);
    assert_eq!(a.status_ext().4.len(), 1);
    // At the week it no longer does: a second approval now is the only one, and starts nothing.
    env.ledger().set_timestamp(1_000 + APPROVAL_WINDOW);
    assert_eq!(a.status_ext().4.len(), 0);
    a.approve_recovery(&g2, &want);
    assert_eq!(a.pending(), None);
    // g1 can approve again, and now both are live.
    a.approve_recovery(&g1, &want);
    assert!(a.pending().is_some());
}

#[test]
fn a_passkey_can_stop_guardians_before_or_after_they_reach_the_threshold() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(500);
    let (owner, thief) = (passkey(), passkey());
    let (_, a) = new_account(&env, &owner, None);
    let (g1, g2) = (Address::generate(&env), Address::generate(&env));
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2], 2, 3600)));
    let want = signer_of(&env, &thief);
    // Nothing to stop yet.
    assert_eq!(a.try_cancel_recovery(), Err(Ok(Error::NoPending)));
    // One approval is stopped by a cancel, and the second guardian then starts from nothing.
    a.approve_recovery(&g1, &want);
    a.cancel_recovery();
    assert_eq!(a.status_ext().4.len(), 0);
    a.approve_recovery(&g2, &want);
    assert_eq!(a.pending(), None);
    // A recovery that did start is stopped the same way, and stays stopped.
    a.approve_recovery(&g1, &want);
    assert!(a.pending().is_some());
    a.cancel_recovery();
    assert_eq!(a.pending(), None);
    env.ledger().set_timestamp(500 + 100_000);
    assert_eq!(a.try_finish_recovery(), Err(Ok(Error::NoPending)));
    assert_eq!(a.signers(), Vec::from_array(&env, [signer_of(&env, &owner)]));
}

#[test]
fn changing_the_guardians_stops_open_approvals_and_a_recovery_they_started() {
    let env = Env::default();
    env.mock_all_auths();
    let (_, a) = new_account(&env, &passkey(), None);
    let (g1, g2, g3) = (Address::generate(&env), Address::generate(&env), Address::generate(&env));
    a.set_guardians(&Some(guardians_of(&env, &[&g1, &g2], 1, 3600)));
    let want = signer_of(&env, &passkey());
    a.approve_recovery(&g1, &want);
    assert!(a.pending().is_some());
    a.set_guardians(&Some(guardians_of(&env, &[&g2, &g3], 2, 3600)));
    assert_eq!(a.pending(), None);
    a.approve_recovery(&g2, &want);
    assert_eq!(a.status_ext().4.len(), 1);
    a.set_guardians(&None);
    assert_eq!(a.status_ext().4.len(), 0);
    assert_eq!(a.try_approve_recovery(&g2, &want), Err(Ok(Error::NoGuardians)));
}

#[test]
fn the_whole_account_in_one_read() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(42);
    let p = passkey();
    let code = ed_key();
    let (_, a) = new_account(&env, &p, Some(recovery_of(&env, &code, 3600)));
    let (signers, recovery, pending, guardians, approvals, desk) = a.status_ext();
    assert_eq!(signers, a.signers());
    assert_eq!(recovery, a.recovery());
    assert_eq!((pending, guardians, desk), (None, None, None));
    assert_eq!(approvals.len(), 0);
    let (g, desk) = (Address::generate(&env), ed_key());
    a.set_guardians(&Some(guardians_of(&env, &[&g], 1, 3600)));
    a.set_desk(&Some(recovery_of(&env, &desk, 900)));
    let full = a.status_ext();
    assert_eq!(full.3, Some(guardians_of(&env, &[&g], 1, 3600)));
    assert_eq!(full.5, Some(recovery_of(&env, &desk, 900)));
    assert_eq!(a.desk(), full.5);
}

// ---------------------------------------------------------------- the ID desk

#[test]
fn the_id_desk_key_may_start_a_desk_recovery_and_nothing_else() {
    let env = Env::default();
    let p = passkey();
    let (id, a) = new_account(&env, &p, Some(recovery_of(&env, &ed_key(), 600)));
    let desk = ed_key();
    env.mock_all_auths();
    a.set_desk(&Some(recovery_of(&env, &desk, 900)));
    let payload = [4u8; 32];
    let sig = desk_sig(&env, &desk, &payload);
    // Starting a desk recovery of THIS account: accepted.
    assert!(check(&env, &id, &payload, &sig, &[call(&env, &id, "start_desk_recovery")]).is_ok());
    // Everything else, even with a perfect signature: refused. That includes the recovery code's own call.
    for f in ["start_recovery", "add_signer", "remove_signer", "set_recovery", "set_desk", "set_guardians", "cancel_recovery", "finish_recovery", "approve_recovery"] {
        assert_eq!(check(&env, &id, &payload, &sig, &[call(&env, &id, f)]), Err(Ok(Error::DeskNotAllowed)), "{f}");
    }
    assert_eq!(check(&env, &id, &payload, &sig, &[any_call(&env)]), Err(Ok(Error::DeskNotAllowed)));
    assert_eq!(check(&env, &id, &payload, &sig, &[call(&env, &Address::generate(&env), "start_desk_recovery")]), Err(Ok(Error::DeskNotAllowed)));
    assert_eq!(check(&env, &id, &payload, &sig, &[call(&env, &id, "start_desk_recovery"), any_call(&env)]), Err(Ok(Error::DeskNotAllowed)));
    assert_eq!(check(&env, &id, &payload, &sig, &[]), Err(Ok(Error::DeskNotAllowed)));
}

#[test]
fn the_desk_and_the_recovery_code_cannot_stand_in_for_each_other() {
    let env = Env::default();
    env.mock_all_auths();
    let (id, a) = new_account(&env, &passkey(), None);
    let (code, desk) = (ed_key(), ed_key());
    a.set_recovery(&Some(recovery_of(&env, &code, 600)));
    a.set_desk(&Some(recovery_of(&env, &desk, 900)));
    let payload = [4u8; 32];
    // The code may not start a desk recovery; the desk may not start a code recovery.
    assert_eq!(check(&env, &id, &payload, &recovery_sig(&env, &code, &payload), &[call(&env, &id, "start_desk_recovery")]), Err(Ok(Error::RecoveryNotAllowed)));
    assert_eq!(check(&env, &id, &payload, &desk_sig(&env, &desk, &payload), &[call(&env, &id, "start_recovery")]), Err(Ok(Error::DeskNotAllowed)));
    // A key that is not the desk's, or a signature over another payload, is refused.
    let start = [call(&env, &id, "start_desk_recovery")];
    assert!(check(&env, &id, &payload, &desk_sig(&env, &ed_key(), &payload), &start).is_err());
    assert!(check(&env, &id, &[5u8; 32], &desk_sig(&env, &desk, &payload), &start).is_err());
    assert!(check(&env, &id, &payload, &desk_sig(&env, &code, &payload), &start).is_err());
    // Without an opt-in there is no desk to sign with, and after taking it away the old signature is dead.
    a.set_desk(&None);
    assert_eq!(check(&env, &id, &payload, &desk_sig(&env, &desk, &payload), &start), Err(Ok(Error::NoDesk)));
}

#[test]
fn a_desk_recovery_waits_its_delay_and_then_replaces_every_passkey() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(9_000);
    let (old, fresh) = (passkey(), passkey());
    let (id, a) = new_account(&env, &old, Some(recovery_of(&env, &ed_key(), 600)));
    assert_eq!(a.try_start_desk_recovery(&signer_of(&env, &fresh)), Err(Ok(Error::NoDesk)));
    a.set_desk(&Some(recovery_of(&env, &ed_key(), 300)));
    a.start_desk_recovery(&signer_of(&env, &fresh));
    assert_eq!(a.pending(), Some(Pending { signer: signer_of(&env, &fresh), ready_at: 9_300 }));
    env.ledger().set_timestamp(9_299);
    assert_eq!(a.try_finish_recovery(), Err(Ok(Error::NotReady)));
    env.ledger().set_timestamp(9_300);
    a.finish_recovery();
    assert_eq!(a.signers(), Vec::from_array(&env, [signer_of(&env, &fresh)]));
    assert_eq!(a.recovery(), None);
    // The opt-in is the owner's standing choice, and survives.
    assert!(a.desk().is_some());
    let payload = [8u8; 32];
    assert!(check(&env, &id, &payload, &assertion(&env, &fresh, &payload, 0x01, None), &[any_call(&env)]).is_ok());
}

#[test]
fn a_passkey_can_cancel_a_desk_recovery() {
    let env = Env::default();
    env.mock_all_auths();
    let (owner, thief) = (passkey(), passkey());
    let (_, a) = new_account(&env, &owner, None);
    a.set_desk(&Some(recovery_of(&env, &ed_key(), 120)));
    a.start_desk_recovery(&signer_of(&env, &thief));
    a.cancel_recovery();
    assert_eq!(a.pending(), None);
    assert_eq!(a.signers().len(), 1);
}

#[test]
fn opting_in_to_the_desk_needs_a_real_delay_and_taking_it_away_stops_a_recovery_it_started() {
    let env = Env::default();
    env.mock_all_auths();
    let (_, a) = new_account(&env, &passkey(), None);
    assert_eq!(a.try_set_desk(&Some(recovery_of(&env, &ed_key(), MIN_DELAY - 1))), Err(Ok(Error::DelayTooShort)));
    a.set_desk(&Some(recovery_of(&env, &ed_key(), MIN_DELAY)));
    a.start_desk_recovery(&signer_of(&env, &passkey()));
    assert!(a.pending().is_some());
    a.set_desk(&None);
    assert_eq!(a.pending(), None);
    assert_eq!(a.desk(), None);
    assert_eq!(a.try_start_desk_recovery(&signer_of(&env, &passkey())), Err(Ok(Error::NoDesk)));
}
