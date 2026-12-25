//! Tests for what was added after the first version of this contract: the ID desk, the private
//! draw, locations, appeals and the beneficiary. They use the same fixture and the same invariants
//! as the tests in the parent module.

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{xdr::ToXdr, Bytes};

const DAY: u64 = 86_400;
/// A place in Lagos (Lekki), in millionths of a degree.
const LAT: i32 = 6_450_000;
const LON: i32 = 3_390_000;

fn desk_key() -> SigningKey {
    SigningKey::from_bytes(&[7u8; 32])
}

impl F {
    // ----- The ID desk ----------------------------------------------------

    fn desk_public(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &desk_key().verifying_key().to_bytes())
    }

    fn set_desk(&self) {
        self.c().set_attester(&self.desk_public());
    }

    fn desk_sign(&self, msg: &Bytes) -> BytesN<64> {
        {
        let mut raw = std::vec![0u8; msg.len() as usize];
        msg.copy_into_slice(&mut raw);
        BytesN::from_array(&self.env, &desk_key().sign(&raw).to_bytes())
    }
    }

    /// A made-up person, as the desk would name them (a hash, never a name).
    fn person(&self, n: u8) -> BytesN<32> {
        self.b32(0xD0 + n)
    }

    fn attest(&self, who: &Address, identity: &BytesN<32>, expires_at: u64) -> IdentityProof {
        let mut m = Bytes::from_slice(&self.env, b"landed.identity.v1");
        m.append(&self.contract.clone().to_xdr(&self.env));
        m.append(&who.clone().to_xdr(&self.env));
        m.append(&Bytes::from(identity.clone()));
        m.extend_from_array(&expires_at.to_be_bytes());
        IdentityProof { identity: identity.clone(), expires_at, attestation: self.desk_sign(&m) }
    }

    fn revoke_signature(&self, identity: &BytesN<32>) -> BytesN<64> {
        let mut m = Bytes::from_slice(&self.env, b"landed.identity.revoke.v1");
        m.append(&self.contract.clone().to_xdr(&self.env));
        m.append(&Bytes::from(identity.clone()));
        self.desk_sign(&m)
    }

    /// A checker whose attestation (for person `n`) is good for a day.
    fn add_verified(&self, n: u8) -> Address {
        let a = Address::generate(&self.env);
        self.mint(&a, 1_000 * U);
        let proof = self.attest(&a, &self.person(n), self.now() + DAY);
        self.c().register_checker(&a, &ZONE, &Some(proof), &None);
        self.c().deposit(&a, &DEPOSIT);
        self.checkers.borrow_mut().push(a.clone());
        a
    }

    // ----- Options ---------------------------------------------------------

    fn no_geo(&self) -> Geo {
        Geo { lat_e6: 0, lon_e6: 0, radius_m: 0 }
    }

    fn private(&self) -> CheckOptions {
        CheckOptions { private_draw: true, geo: self.no_geo(), beneficiary: None }
    }

    fn at_place(&self, radius_m: u32) -> CheckOptions {
        CheckOptions { private_draw: false, geo: Geo { lat_e6: LAT, lon_e6: LON, radius_m }, beneficiary: None }
    }

    fn ask_with(&self, opts: CheckOptions) -> BytesN<32> {
        let id = self.id();
        self.c().create_check(&self.requester, &id, &ZONE, &self.b32(0x51), &self.b32(0x5E), &FEE, &opts);
        id
    }

    // ----- Locations -------------------------------------------------------

    fn seal_at(&self, id: &BytesN<32>, who: &Address, yes: bool, lat: i32, lon: i32, acc: u32) {
        let commitment = self.c().seal_hash(id, who, &yes, &self.salt(who), &self.photo(who), &lat, &lon, &acc);
        self.c().seal_answer(id, who, &commitment);
    }

    fn try_reveal_at(
        &self,
        id: &BytesN<32>,
        who: &Address,
        yes: bool,
        lat: i32,
        lon: i32,
        acc: u32,
    ) -> Result<(), Error> {
        match self.c().try_reveal_answer(id, who, &yes, &self.salt(who), &self.photo(who), &lat, &lon, &acc) {
            Ok(Ok(())) => Ok(()),
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result {:?}", other),
        }
    }

    // ----- The private draw: each checker's hash chain -----------------------

    /// A checker with a draw chain, on duty and funded like the others.
    fn add_chain_checker(&self) -> Address {
        let a = Address::generate(&self.env);
        self.mint(&a, 1_000 * U);
        let index = self.checkers.borrow().len() as u8;
        // links[0] is the checker's own secret; each next link is the hash of the one before.
        let mut links = std::vec![self.b32(0x80 + index)];
        for _ in 0..40 {
            let next = self.c().chain_hash(links.last().unwrap());
            links.push(next);
        }
        let end = links.pop().unwrap();
        links.reverse(); // the order of use: the link just below the end first
        self.c().register_checker(&a, &ZONE, &None, &Some(end));
        self.c().deposit(&a, &DEPOSIT);
        self.checkers.borrow_mut().push(a.clone());
        self.chains.borrow_mut().insert(index, (links, 0));
        a
    }

    fn secret(&self, who: &Address) -> BytesN<32> {
        let chains = self.chains.borrow();
        let (links, used) = &chains[&self.index_of(who)];
        links[*used].clone()
    }

    fn spend(&self, who: &Address) {
        self.chains.borrow_mut().get_mut(&self.index_of(who)).unwrap().1 += 1;
    }

    fn commitment(&self, id: &BytesN<32>, who: &Address, yes: bool) -> BytesN<32> {
        self.c().seal_hash(id, who, &yes, &self.salt(who), &self.photo(who), &0, &0, &0)
    }

    /// Does this checker hold a winning ticket for the check right now?
    fn holds_ticket(&self, id: &BytesN<32>, who: &Address) -> bool {
        self.c().ticket_for(id, &self.secret(who)) <= self.c().get_threshold(id)
    }

    /// Everyone with a winning ticket who has no seat on the check yet.
    fn holders(&self, id: &BytesN<32>) -> Vec<Address> {
        let seated: Vec<Address> = self.slots(id).into_iter().map(|s| s.checker).collect();
        self.checkers
            .borrow()
            .iter()
            .filter(|a| !seated.contains(a) && self.holds_ticket(id, a))
            .cloned()
            .collect()
    }

    /// Claim a seat in the sealed round, sealing `yes`. The secret is spent only if the claim worked.
    fn try_claim_seal(&self, id: &BytesN<32>, who: &Address, yes: bool) -> Result<(), Error> {
        let r = self.c().try_claim_seal(id, who, &self.secret(who), &self.commitment(id, who, yes));
        match r {
            Ok(Ok(())) => {
                self.spend(who);
                Ok(())
            }
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result {:?}", other),
        }
    }

    fn try_claim_decide(&self, id: &BytesN<32>, who: &Address, yes: bool) -> Result<(), Error> {
        let r = self.c().try_claim_decide(id, who, &self.secret(who), &yes, &self.photo(who), &0, &0, &0);
        match r {
            Ok(Ok(())) => {
                self.spend(who);
                Ok(())
            }
            Err(Ok(e)) => Err(e),
            other => panic!("unexpected result {:?}", other),
        }
    }

    /// Let the step run out, which widens the draw (or refunds after the last round).
    fn widen(&self, id: &BytesN<32>) {
        let deadline = self.check(id).deadline;
        self.set_time(deadline + 1);
        self.c().advance(id);
    }

    /// Two checkers with winning tickets claim the sealed round (widening the draw if too few hold
    /// one), the first sealing `first` and the second `second`.
    fn fill_private(&self, id: &BytesN<32>, first: bool, second: bool) -> (Address, Address) {
        for _ in 0..CLAIM_ROUNDS {
            let h = self.holders(id);
            if h.len() >= 2 {
                self.try_claim_seal(id, &h[0], first).unwrap();
                self.try_claim_seal(id, &h[1], second).unwrap();
                return (h[0].clone(), h[1].clone());
            }
            self.widen(id);
        }
        panic!("no two checkers ever held a ticket");
    }

    // ----- Appeals -----------------------------------------------------------

    /// The sealed round of a panel (or of any check): everyone in it who has not been replaced.
    fn panel(&self, id: &BytesN<32>) -> Vec<Address> {
        self.slots(id).into_iter().filter(|s| s.sealed_round && s.state != SlotState::NoShow).map(|s| s.checker).collect()
    }

    /// Every member of the panel seals and reveals `answers[i]`.
    fn panel_answers(&self, id: &BytesN<32>, answers: &[bool]) -> Vec<Address> {
        let panel = self.panel(id);
        assert_eq!(panel.len(), answers.len());
        for (w, yes) in panel.iter().zip(answers) {
            self.seal(id, w, *yes);
        }
        for (w, yes) in panel.iter().zip(answers) {
            self.reveal(id, w, *yes);
        }
        panel
    }

    /// A final answer on a fresh check, from the first two checkers drawn.
    fn finished(&self, first: bool, second: bool) -> (BytesN<32>, Address, Address) {
        let id = self.ask();
        let (a, b) = self.answer_both(&id, first, second);
        assert_eq!(self.check(&id).status, Status::Final);
        (id, a, b)
    }

    fn appeal(&self, id: &BytesN<32>) -> BytesN<32> {
        let aid = self.id();
        self.c().open_appeal(id, &self.requester, &aid);
        aid
    }
}

fn wallet(f: &F, who: &Address) -> i128 {
    f.bal(who)
}

// ===========================================================================
// The ID desk
// ===========================================================================

#[test]
fn an_id_desk_decides_who_can_join_and_one_identity_holds_one_account() {
    let f = F::with(0);
    // Before a desk is set, registration is open.
    f.add_checker(ZONE, DEPOSIT);
    assert_eq!(f.c().get_attester(), None);
    f.set_desk();
    assert_eq!(f.c().get_attester(), Some(f.desk_public()));

    let a = Address::generate(&f.env);
    assert_err!(f.c().try_register_checker(&a, &ZONE, &None, &None), Error::IdentityRequired);
    let proof = f.attest(&a, &f.person(1), f.now() + DAY);
    f.c().register_checker(&a, &ZONE, &Some(proof.clone()), &None);
    let rec = f.checker(&a);
    assert_eq!(rec.identity, f.person(1));
    assert_eq!(rec.identity_expires, f.now() + DAY);
    assert_eq!(f.c().get_identity(&f.person(1)).unwrap().owner, Some(a.clone()));

    // The same person cannot hold a second account.
    let b = Address::generate(&f.env);
    let again = f.attest(&b, &f.person(1), f.now() + DAY);
    assert_err!(f.c().try_register_checker(&b, &ZONE, &Some(again), &None), Error::IdentityTaken);
    // A statement the desk made for one account is worthless for another.
    assert_fails!(f.c().try_register_checker(&b, &ZONE, &Some(proof), &None));
    // So is one the desk did not sign.
    let mut forged = f.attest(&b, &f.person(2), f.now() + DAY);
    forged.attestation = BytesN::from_array(&f.env, &[9u8; 64]);
    assert_fails!(f.c().try_register_checker(&b, &ZONE, &Some(forged), &None));
    // And one that has already run out.
    let stale = f.attest(&b, &f.person(2), f.now());
    assert_err!(f.c().try_register_checker(&b, &ZONE, &Some(stale), &None), Error::IdentityExpired);
    // A different person registers without trouble.
    let ok = f.attest(&b, &f.person(2), f.now() + DAY);
    f.c().register_checker(&b, &ZONE, &Some(ok), &None);
}

#[test]
fn only_the_owner_sets_the_desk() {
    let f = F::with(0);
    f.set_desk();
    let auths = f.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, f.owner);
}

#[test]
fn an_attestation_that_runs_out_takes_a_checker_out_of_the_draw_until_it_is_renewed() {
    let f = F::with(0);
    // One checker joined before the desk existed: it has no attestation at all.
    let early = f.add_checker(ZONE, DEPOSIT);
    f.set_desk();
    let w: Vec<Address> = (1..=3).map(|n| f.add_verified(n)).collect();
    let id = f.ask();
    let (x, y) = f.pair(&id);
    assert!(x != early && y != early, "a checker without an attestation was drawn");
    f.answer_both(&id, true, true);

    // A day later every attestation has run out.
    f.adv(DAY + 1);
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    // A checker cannot swap to another identity when it renews.
    let swap = f.attest(&w[0], &f.person(9), f.now() + DAY);
    assert_err!(f.c().try_verify_identity(&w[0], &swap), Error::IdentityTaken);
    // Renewing the same one brings it back. Two are needed.
    f.c().verify_identity(&w[0], &f.attest(&w[0], &f.person(1), f.now() + DAY));
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    f.c().verify_identity(&w[1], &f.attest(&w[1], &f.person(2), f.now() + DAY));
    let again = f.ask();
    let (p, q) = f.pair(&again);
    assert!(p != w[2] && q != w[2], "an expired checker was drawn");
    // The early checker brings its first attestation and is a full member.
    f.c().verify_identity(&early, &f.attest(&early, &f.person(5), f.now() + DAY));
    assert_eq!(f.checker(&early).identity, f.person(5));
    f.check_invariants(&[id, again]);
}

#[test]
fn going_on_duty_needs_a_valid_attestation() {
    let f = F::with(0);
    f.set_desk();
    let a = f.add_verified(1);
    f.c().set_available(&a, &false);
    f.adv(DAY + 1);
    assert_err!(f.c().try_set_available(&a, &true), Error::IdentityExpired);
    f.c().verify_identity(&a, &f.attest(&a, &f.person(1), f.now() + DAY));
    f.c().set_available(&a, &true);
    assert!(f.checker(&a).available);
}

#[test]
fn a_revoked_identity_is_suspended_and_can_never_come_back() {
    let f = F::with(0);
    f.set_desk();
    let a = f.add_verified(1);
    f.add_verified(2);
    f.add_verified(3);
    assert_eq!(f.c().get_zone(&ZONE).len(), 3);

    f.c().revoke_identity(&f.person(1), &f.revoke_signature(&f.person(1)));
    let rec = f.checker(&a);
    assert!(rec.suspended && !rec.available);
    assert_eq!(f.c().get_zone(&ZONE).len(), 2, "a revoked checker still holds a seat");
    assert!(f.c().get_identity(&f.person(1)).unwrap().revoked);
    assert_err!(f.c().try_set_available(&a, &true), Error::Suspended);
    // The owner cannot lift what the desk withdrew.
    assert_err!(f.c().try_reinstate_checker(&a), Error::IdentityRevoked);
    // Nor can the person come back on a new account.
    let b = Address::generate(&f.env);
    let proof = f.attest(&b, &f.person(1), f.now() + DAY);
    assert_err!(f.c().try_register_checker(&b, &ZONE, &Some(proof), &None), Error::IdentityRevoked);
    // An identity can be withdrawn before anyone has used it, and is then closed to everyone.
    f.c().revoke_identity(&f.person(7), &f.revoke_signature(&f.person(7)));
    let c = Address::generate(&f.env);
    let proof = f.attest(&c, &f.person(7), f.now() + DAY);
    assert_err!(f.c().try_register_checker(&c, &ZONE, &Some(proof), &None), Error::IdentityRevoked);
    // Only the desk can withdraw one.
    assert_fails!(f.c().try_revoke_identity(&f.person(2), &f.revoke_signature(&f.person(3))));
    assert!(f.c().get_identity(&f.person(2)).map(|r| !r.revoked).unwrap_or(true));
}

#[test]
fn a_revoked_checker_still_answers_the_check_it_already_has() {
    let f = F::with(0);
    f.set_desk();
    for n in 1..=3 {
        f.add_verified(n);
    }
    let id = f.ask();
    let (a, b) = f.pair(&id);
    let n = f.index_of(&a) + 1;
    f.c().revoke_identity(&f.person(n), &f.revoke_signature(&f.person(n)));
    f.seal(&id, &a, true);
    f.seal(&id, &b, true);
    f.reveal(&id, &a, true);
    f.reveal(&id, &b, true);
    assert_eq!(f.check(&id).status, Status::Final);
    f.check_invariants(&[id]);
}

// ===========================================================================
// Locations
// ===========================================================================

#[test]
fn a_check_that_asks_for_a_location_only_opens_answers_with_a_close_and_precise_reading() {
    let f = F::new();
    let id = f.ask_with(f.at_place(150));
    let (a, b) = f.pair(&id);
    // `a` was 550 m away. `b` was about 80 m away with a precise reading.
    f.seal_at(&id, &a, true, LAT, LON + 5_000, 20);
    f.seal_at(&id, &b, true, LAT + 500, LON + 500, 20);
    assert_eq!(f.try_reveal_at(&id, &a, true, LAT, LON + 5_000, 20), Err(Error::BadLocation));
    // The reading is sealed with the answer: another one does not open it.
    assert_eq!(f.try_reveal_at(&id, &a, true, LAT, LON, 20), Err(Error::BadReveal));
    assert_eq!(f.try_reveal_at(&id, &b, true, LAT + 500, LON + 500, 20), Ok(()));
    let slot = f.slot(&id, &b);
    assert_eq!((slot.lat_e6, slot.lon_e6, slot.accuracy_m), (LAT + 500, LON + 500, 20));

    // `a` could not open its answer, so it is treated as one who sealed and hid it.
    f.adv(46);
    f.c().advance(&id);
    let s = f.slot(&id, &a);
    assert_eq!(s.state, SlotState::NoShow);
    assert_eq!(s.lost, WRONG);
    assert!(!f.checker(&a).available);
    f.check_invariants(&[id]);
}

#[test]
fn a_reading_that_is_missing_or_too_vague_does_not_count() {
    let f = F::new();
    let id = f.ask_with(f.at_place(150));
    let (a, b) = f.pair(&id);
    // No reading at all, and a reading that is right on the spot but only good to 500 m.
    f.seal_at(&id, &a, true, 0, 0, 0);
    f.seal_at(&id, &b, true, LAT, LON, 500);
    assert_eq!(f.try_reveal_at(&id, &a, true, 0, 0, 0), Err(Error::BadLocation));
    assert_eq!(f.try_reveal_at(&id, &b, true, LAT, LON, 500), Err(Error::BadLocation));
    // 200 m is the limit.
    assert_eq!(f.c().get_check(&id).slots.len(), 2);
}

#[test]
fn a_check_that_does_not_ask_accepts_any_reading_and_records_it() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal_at(&id, &a, true, 40_000_000, -74_000_000, 35); // New York, far from anywhere that matters
    f.seal(&id, &b, true); // no reading
    assert_eq!(f.try_reveal_at(&id, &a, true, 40_000_000, -74_000_000, 35), Ok(()));
    f.reveal(&id, &b, true);
    assert_eq!(f.check(&id).status, Status::Final);
    assert_eq!(f.slot(&id, &a).accuracy_m, 35);
    assert_eq!(f.slot(&id, &b).accuracy_m, 0);
    // But nonsense is not a reading.
    let id2 = f.ask();
    let (c, d) = f.pair(&id2);
    f.seal_at(&id2, &c, true, 95_000_000, 0, 20);
    f.seal(&id2, &d, true);
    assert_eq!(f.try_reveal_at(&id2, &c, true, 95_000_000, 0, 20), Err(Error::BadLocation));
}

#[test]
fn a_place_has_to_be_on_the_map() {
    let f = F::new();
    let bad = |lat: i32, lon: i32, radius: u32| CheckOptions {
        private_draw: false,
        geo: Geo { lat_e6: lat, lon_e6: lon, radius_m: radius },
        beneficiary: None,
    };
    for opts in [bad(LAT, LON, 10), bad(LAT, LON, 20_000), bad(91_000_000, LON, 100), bad(LAT, 181_000_000, 100)] {
        assert_err!(
            f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &opts),
            Error::BadLocation
        );
    }
    assert_eq!(f.totals().active_fees, 0, "a refused check locked something");
    f.c().create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &bad(LAT, LON, 25));
}

#[test]
fn the_distance_is_right_at_the_scale_that_matters() {
    // 100 m is inside a 150 m circle, 300 m is not, in every direction.
    let f = F::new();
    let one_degree_m = 111_195i64;
    let d = |metres: i64| (metres * 1_000_000 / one_degree_m) as i32;
    let east = |metres: i64| (metres * 1_000_000 * 10_000 / (one_degree_m * 9_937)) as i32; // cos(6.45 deg) is about 0.9937
    for (dlat, dlon, inside) in [
        (d(100), 0, true),
        (-d(100), 0, true),
        (0, east(100), true),
        (0, -east(100), true),
        (d(300), 0, false),
        (0, east(300), false),
        (d(110), east(110), false), // 155 m on the diagonal, with no accuracy to spare
    ] {
        let id = f.ask_with(f.at_place(150));
        let (a, b) = f.pair(&id);
        f.seal_at(&id, &a, true, LAT + dlat, LON + dlon, 1);
        f.seal_at(&id, &b, true, LAT, LON, 1);
        let r = f.try_reveal_at(&id, &a, true, LAT + dlat, LON + dlon, 1);
        assert_eq!(r.is_ok(), inside, "offset ({dlat}, {dlon}) should be inside: {inside}");
    }
}

#[test]
fn the_extra_checker_has_to_be_there_too() {
    let f = F::new();
    let id = f.ask_with(f.at_place(150));
    let (a, b) = f.pair(&id);
    f.seal_at(&id, &a, true, LAT, LON, 10);
    f.seal_at(&id, &b, false, LAT, LON, 10);
    f.try_reveal_at(&id, &a, true, LAT, LON, 10).unwrap();
    f.try_reveal_at(&id, &b, false, LAT, LON, 10).unwrap();
    assert_eq!(f.check(&id).status, Status::Deciding);
    let c = f.extra(&id);
    assert_err!(f.c().try_decide(&id, &c, &true, &f.photo(&c), &LAT, &(LON + 9_000), &10), Error::BadLocation);
    assert_err!(f.c().try_decide(&id, &c, &true, &f.photo(&c), &0, &0, &0), Error::BadLocation);
    f.c().decide(&id, &c, &true, &f.photo(&c), &(LAT + 100), &LON, &10);
    assert_eq!(f.check(&id).status, Status::Final);
    f.check_invariants(&[id]);
}

// ===========================================================================
// The private draw
// ===========================================================================

#[test]
fn a_private_check_picks_nobody_until_checkers_claim_their_seats() {
    let f = F::with(0);
    for _ in 0..8 {
        f.add_chain_checker();
    }
    let id = f.ask_with(f.private());
    let ck = f.check(&id);
    assert!(ck.private_draw);
    assert_eq!((ck.slots.len(), ck.pool, ck.round, ck.epoch), (0, 8, 0, 0));
    assert_eq!(ck.status, Status::Sealing);
    assert!(ck.seed != f.b32(0), "the seed is empty");
    for a in f.checkers.borrow().iter() {
        assert_eq!(f.checker(a).reserved, 0, "a stake was reserved before anybody claimed");
    }

    let (a, b) = f.fill_private(&id, true, true);
    assert_eq!(f.check(&id).status, Status::Revealing);
    assert_eq!(f.checker(&a).reserved, STAKE);
    // A third holder finds the seats taken.
    let spare = f.holders(&id).into_iter().next();
    if let Some(c) = spare {
        assert_eq!(f.try_claim_seal(&id, &c, true), Err(Error::WrongStatus));
    }
    f.reveal(&id, &a, true);
    f.reveal(&id, &b, true);
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.answer), (Status::Final, ANSWER_YES));
    assert_eq!(f.bal(&a), 900 * U + (FEE - CUT) / 2);
    f.check_invariants(&[id]);
}

#[test]
fn only_a_checker_holding_a_winning_ticket_can_claim() {
    let f = F::with(0);
    for _ in 0..20 {
        f.add_chain_checker();
    }
    let id = f.ask_with(f.private());
    assert!(f.c().get_threshold(&id) < u64::MAX, "with 20 checkers not everyone should win");
    let all: Vec<Address> = f.checkers.borrow().clone();
    let (winners, losers): (Vec<Address>, Vec<Address>) = all.into_iter().partition(|a| f.holds_ticket(&id, a));
    assert!(!losers.is_empty());
    for l in &losers {
        assert_eq!(f.try_claim_seal(&id, l, true), Err(Error::NotEligible));
        // A failed claim spends nothing: the same secret is still the next link.
        assert!(!f.holds_ticket(&id, l));
    }
    assert!(f.check(&id).slots.is_empty());
    // Nobody knew in advance: a ticket is only a number until it is used. Claiming proves it.
    if let Some(w) = winners.first() {
        f.try_claim_seal(&id, w, true).unwrap();
        assert_eq!(f.check(&id).slots.len(), 1);
    }
}

#[test]
fn a_secret_works_once_and_only_in_order() {
    let f = F::with(0);
    for _ in 0..6 {
        f.add_chain_checker();
    }
    let id = f.ask_with(f.private());
    let id2 = f.ask_with(f.private());
    // Widen both until somebody holds a ticket for the first.
    let who = loop {
        if let Some(w) = f.holders(&id).first() {
            break w.clone();
        }
        f.widen(&id);
    };
    let used = f.secret(&who);
    f.try_claim_seal(&id, &who, true).unwrap();
    // The link just used is now the end of the chain: it does not hash to itself.
    let r = f.c().try_claim_seal(&id2, &who, &used, &f.commitment(&id2, &who, true));
    assert_err!(r, Error::BadChainSecret);
    // A link further down the chain is not the next one either.
    let skipped = {
        let chains = f.chains.borrow();
        let (links, n) = &chains[&f.index_of(&who)];
        links[*n + 1].clone()
    };
    let r = f.c().try_claim_seal(&id2, &who, &skipped, &f.commitment(&id2, &who, true));
    assert_err!(r, Error::BadChainSecret);
    // The honest next link is accepted whenever it is a winner.
    let _ = f.holds_ticket(&id2, &who);
}

#[test]
fn a_checker_without_a_chain_cannot_claim_and_does_not_count_in_the_pool() {
    let f = F::with(3); // three ordinary checkers
    f.add_chain_checker();
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.private()),
        Error::NotEnoughCheckers
    );
    f.add_chain_checker();
    let id = f.ask_with(f.private());
    assert_eq!(f.check(&id).pool, 2);
    let plain = f.checkers.borrow()[0].clone();
    let r = f.c().try_claim_seal(&id, &plain, &f.b32(1), &f.commitment(&id, &plain, true));
    assert_err!(r, Error::NoDrawChain);
}

#[test]
fn nobody_claims_so_the_draw_widens_and_in_the_end_the_fee_comes_back() {
    let f = F::with(0);
    for _ in 0..6 {
        f.add_chain_checker();
    }
    let before = f.bal(&f.requester);
    let id = f.ask_with(f.private());
    let mut last = f.c().get_threshold(&id);
    for round in 1..CLAIM_ROUNDS {
        f.widen(&id);
        let ck = f.check(&id);
        assert_eq!((ck.status, ck.round), (Status::Sealing, round));
        let now = f.c().get_threshold(&id);
        assert!(now >= last, "the threshold shrank");
        last = now;
    }
    // In the last round everybody holds a ticket.
    assert_eq!(f.c().get_threshold(&id), u64::MAX);
    assert_eq!(f.holders(&id).len(), 6);
    f.widen(&id);
    assert_eq!(f.check(&id).status, Status::Refunded);
    assert_eq!(f.bal(&f.requester), before);
    f.check_invariants(&[id]);
}

#[test]
fn a_private_check_with_split_answers_opens_a_seat_for_a_third_who_answers_in_the_open() {
    let f = F::with(0);
    for _ in 0..10 {
        f.add_chain_checker();
    }
    let id = f.ask_with(f.private());
    let (a, b) = f.fill_private(&id, true, false);
    f.reveal(&id, &a, true);
    f.reveal(&id, &b, false);
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.epoch, ck.round), (Status::Deciding, 1, 0));
    assert_eq!(ck.slots.len(), 2, "nobody should have been picked for the open seat yet");

    let c = loop {
        if let Some(w) = f.holders(&id).first() {
            break w.clone();
        }
        f.widen(&id);
    };
    f.try_claim_decide(&id, &c, true).unwrap();
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.answer), (Status::Final, ANSWER_YES));
    // `b` was the odd one out and paid for it.
    assert_eq!(f.slot(&id, &b).lost, WRONG);
    f.check_invariants(&[id]);
}

#[test]
fn claims_need_a_private_check_and_an_open_window() {
    let f = F::with(0);
    for _ in 0..5 {
        f.add_chain_checker();
    }
    let who = f.checkers.borrow()[0].clone();
    let public = f.ask();
    assert_err!(f.c().try_claim_seal(&public, &who, &f.secret(&who), &f.commitment(&public, &who, true)), Error::NotPrivate);
    let id = f.ask_with(f.private());
    f.adv(121);
    assert_err!(f.c().try_claim_seal(&id, &who, &f.secret(&who), &f.commitment(&id, &who, true)), Error::TooLate);
    assert_err!(f.c().try_claim_decide(&id, &who, &f.secret(&who), &true, &f.photo(&who), &0, &0, &0), Error::WrongStatus);
}

#[test]
fn private_claimants_who_hide_their_answer_are_penalised_and_a_fresh_round_starts() {
    let f = F::with(0);
    for _ in 0..8 {
        f.add_chain_checker();
    }
    let id = f.ask_with(f.private());
    let (a, b) = f.fill_private(&id, true, true);
    f.adv(46); // nobody reveals
    f.c().advance(&id);
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.epoch, ck.round), (Status::Sealing, 1, 0));
    assert_eq!(f.slot(&id, &a).lost, WRONG);
    assert_eq!(f.slot(&id, &b).lost, WRONG);
    // The two who failed cannot claim again, whatever their tickets.
    assert_eq!(f.try_claim_seal(&id, &a, true), Err(Error::NotEligible));
    let (c, d) = f.fill_private(&id, true, true);
    assert!(c != a && c != b && d != a && d != b);
    f.reveal(&id, &c, true);
    f.reveal(&id, &d, true);
    assert_eq!(f.check(&id).status, Status::Final);
    // Both penalties go to the two who were right, on top of the fee.
    assert_eq!(f.bal(&c), 900 * U + (FEE - CUT + 2 * WRONG) / 2);
    f.check_invariants(&[id]);
}

// ===========================================================================
// Appeals
// ===========================================================================

#[test]
fn an_appeal_the_panel_rejects_pays_the_panel_from_the_bond() {
    let f = F::with(8);
    let (id, a, b) = f.finished(true, true);
    let before = wallet(&f, &f.requester);
    let aid = f.appeal(&id);
    assert_eq!(wallet(&f, &f.requester), before - 3 * FEE, "the bond is three times the fee");
    let ap = f.c().get_appeal(&id).unwrap();
    assert_eq!((ap.state, ap.bond, ap.original_answer, ap.appeal_check.clone()), (AppealState::Open, 3 * FEE, ANSWER_YES, aid.clone()));
    assert_eq!(f.c().get_result(&id).appeal, 1);

    let panel = f.panel(&aid);
    assert_eq!(panel.len() as u32, APPEAL_PANEL);
    for w in &panel {
        assert!(*w != a && *w != b && *w != f.requester, "the panel must be fresh");
        assert_eq!(f.checker(w).reserved, 5 * 3 * FEE, "a panellist stakes five times the bond");
    }
    // The first answer's stakes stay held while the panel works.
    assert_eq!(f.checker(&a).reserved, STAKE);
    assert_err!(f.c().try_release_stakes(&id), Error::AppealOpen);
    assert_err!(f.c().try_open_appeal(&id, &f.requester, &f.id()), Error::AlreadyAppealed);

    f.panel_answers(&aid, &[true, true, true]);
    let pc = f.check(&aid);
    assert_eq!((pc.status, pc.answer), (Status::Final, ANSWER_YES));
    assert_eq!(f.c().get_appeal(&id).unwrap().state, AppealState::Upheld);
    assert_eq!(f.c().get_result(&id).appeal, 2);
    // The bond paid the panel like a fee: 10% to the protocol, the rest shared.
    let pot = 3 * FEE - (3 * FEE) / 10;
    for w in &panel {
        assert_eq!(f.bal(w), 900 * U + pot / 3);
    }
    assert_eq!(f.totals().protocol_fees, CUT + (3 * FEE) / 10);
    // The first answer stands and its stakes are free.
    let original = f.check(&id);
    assert_eq!(original.answer, ANSWER_YES);
    assert!(original.stakes_released);
    assert_eq!(f.checker(&a).reserved, 0);
    f.check_invariants(&[id, aid]);
}

#[test]
fn an_appeal_that_overturns_the_answer_replaces_it_and_the_wrong_checkers_pay_the_panel() {
    let f = F::with(8);
    let (id, a, b) = f.finished(true, true);
    let before = wallet(&f, &f.requester);
    let aid = f.appeal(&id);
    let panel = f.panel_answers(&aid, &[false, false, false]);

    let original = f.check(&id);
    assert_eq!((original.status, original.answer), (Status::Final, ANSWER_NO), "the answer was not replaced");
    assert!(original.stakes_released);
    let ap = f.c().get_appeal(&id).unwrap();
    assert_eq!(ap.state, AppealState::Overturned);
    let res = f.c().get_result(&id);
    assert!(!res.yes && res.appeal == 3);
    // The bond came back whole, and the protocol took nothing from it.
    assert_eq!(wallet(&f, &f.requester), before);
    assert_eq!(f.totals().protocol_fees, CUT);
    // The two who gave the old answer lost half their stake, as for any wrong answer.
    for w in [&a, &b] {
        let c = f.checker(w);
        assert_eq!((c.deposit, c.reserved, c.wrong, c.right), (DEPOSIT - WRONG, 0, 1, 0));
    }
    // The panel shares what they lost, and nothing else.
    let paid: i128 = panel.iter().map(|w| f.bal(w) - 900 * U).sum();
    assert_eq!(paid, 2 * WRONG);
    for w in &panel {
        assert!(f.bal(w) - 900 * U >= (2 * WRONG) / 3);
    }
    f.check_invariants(&[id, aid]);
}

#[test]
fn an_overturned_answer_repays_the_checker_who_was_penalised_for_being_right() {
    let f = F::with(10);
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.seal(&id, &b, false);
    f.reveal(&id, &a, true);
    f.reveal(&id, &b, false);
    let c = f.extra(&id);
    f.c().decide(&id, &c, &true, &f.photo(&c), &0, &0, &0);
    assert_eq!((f.check(&id).answer, f.slot(&id, &b).lost), (ANSWER_YES, WRONG));
    assert_eq!(f.checker(&b).deposit, DEPOSIT - WRONG);

    let aid = f.appeal(&id);
    f.panel_answers(&aid, &[false, false, false]);
    assert_eq!(f.c().get_appeal(&id).unwrap().state, AppealState::Overturned);
    // `b` said no, as the panel did: it gets back what it lost, and its record is corrected.
    let rb = f.checker(&b);
    assert_eq!((rb.deposit, rb.wrong, rb.right, rb.reserved), (DEPOSIT, 0, 1, 0));
    // `a` and `c` said yes and lose half a stake each.
    for w in [&a, &c] {
        assert_eq!(f.checker(w).deposit, DEPOSIT - WRONG);
    }
    // What is left after repaying `b` is what the panel earned: 2 x 5 - 5.
    let panel = f.panel(&aid);
    let earned: i128 = panel.iter().map(|w| f.bal(w) - 900 * U).sum();
    assert_eq!(earned, WRONG);
    f.check_invariants(&[id, aid]);
}

#[test]
fn only_the_requester_can_appeal_once_and_only_while_the_stakes_are_held() {
    let f = F::with(8);
    let stranger = Address::generate(&f.env);
    f.mint(&stranger, 100 * U);
    // Not final yet.
    let open = f.ask();
    assert_err!(f.c().try_open_appeal(&open, &f.requester, &f.id()), Error::NotAppealable);

    let (id, _a, _b) = f.finished(true, true);
    assert_err!(f.c().try_open_appeal(&id, &stranger, &f.id()), Error::NotAppealable);
    // A panel's answer cannot itself be appealed.
    let aid = f.appeal(&id);
    f.panel_answers(&aid, &[true, true, true]);
    assert_err!(f.c().try_open_appeal(&aid, &f.requester, &f.id()), Error::NotAppealable);
    assert_err!(f.c().try_open_appeal(&id, &f.requester, &f.id()), Error::TooLate); // stakes are released now

    // Too late: the hold period is over.
    let (late, _, _) = f.finished(true, true);
    f.adv(46);
    assert_err!(f.c().try_open_appeal(&late, &f.requester, &f.id()), Error::TooLate);
    // And a check that was a hidden test, once opened, cannot be appealed.
    let (test, salt) = f.ask_test(true);
    f.answer_both(&test, false, false);
    f.c().reveal_test(&test, &true, &salt);
    assert_err!(f.c().try_open_appeal(&test, &f.requester, &f.id()), Error::TooLate);
}

#[test]
fn stakes_cannot_be_released_or_tested_while_an_appeal_is_open() {
    let f = F::with(8);
    let (test, salt) = f.ask_test(true);
    f.answer_both(&test, false, false);
    let aid = f.appeal(&test);
    f.adv(100); // well past the hold period
    assert_err!(f.c().try_release_stakes(&test), Error::AppealOpen);
    assert_err!(f.c().try_reveal_test(&test, &true, &salt), Error::AppealOpen);
    f.panel_answers(&aid, &[true, true, true]);
    // The panel overturned it, so the stakes were released with the verdict.
    assert!(f.check(&test).stakes_released);
    f.check_invariants(&[test, aid]);
}

#[test]
fn an_appeal_nobody_can_answer_returns_the_bond_and_leaves_the_first_answer() {
    let f = F::with(8);
    let (id, a, _b) = f.finished(true, true);
    let before = wallet(&f, &f.requester);
    let aid = f.appeal(&id);
    // The panel never shows up: three no-shows, replacements run out, the bond is repaid with the penalties.
    f.adv(121);
    f.c().advance(&aid);
    let pc = f.check(&aid);
    assert_eq!(pc.status, Status::Refunded);
    let no_show = 3 * FEE * 5 / 10; // 10% of a stake of 30
    assert_eq!(wallet(&f, &f.requester), before + 3 * no_show);
    assert_eq!(f.c().get_appeal(&id).unwrap().state, AppealState::Unresolved);
    assert_eq!(f.c().get_result(&id).appeal, 4);
    let original = f.check(&id);
    assert_eq!(original.answer, ANSWER_YES);
    assert!(original.stakes_released);
    assert_eq!(f.checker(&a).reserved, 0);
    f.check_invariants(&[id, aid]);
}

#[test]
fn an_appeal_needs_three_fresh_checkers_or_nothing_is_locked() {
    let f = F::with(4); // two answer, two are left
    let (id, a, _b) = f.finished(true, true);
    let before = wallet(&f, &f.requester);
    assert_err!(f.c().try_open_appeal(&id, &f.requester, &f.id()), Error::NotEnoughCheckers);
    assert_eq!(wallet(&f, &f.requester), before);
    assert_eq!(f.c().get_appeal(&id), None);
    assert_eq!(f.check(&id).status, Status::Final);
    assert_eq!(f.checker(&a).reserved, STAKE, "a failed appeal released a stake");
    f.check_invariants(&[id]);
}

#[test]
fn an_appeal_of_a_private_check_is_private_too_and_keeps_its_place_rule() {
    let f = F::with(0);
    for _ in 0..12 {
        f.add_chain_checker();
    }
    let id = f.ask_with(f.private());
    let (a, b) = f.fill_private(&id, true, true);
    f.reveal(&id, &a, true);
    f.reveal(&id, &b, true);
    assert_eq!(f.check(&id).status, Status::Final);
    let aid = f.appeal(&id);
    let ck = f.check(&aid);
    assert!(ck.private_draw && ck.slots.is_empty());
    assert_eq!((ck.panel, ck.appeal_of.clone()), (APPEAL_PANEL, Some(id.clone())));
    // Three claim, none of them one of the first two.
    let mut seated = Vec::new();
    for _ in 0..CLAIM_ROUNDS {
        for w in f.holders(&aid) {
            if seated.len() < 3 && f.try_claim_seal(&aid, &w, false).is_ok() {
                seated.push(w);
            }
        }
        if seated.len() == 3 {
            break;
        }
        f.widen(&aid);
    }
    assert_eq!(seated.len(), 3, "the panel was never filled");
    assert!(seated.iter().all(|w| *w != a && *w != b));
    for w in &seated {
        f.reveal(&aid, w, false);
    }
    assert_eq!(f.c().get_appeal(&id).unwrap().state, AppealState::Overturned);
    assert_eq!(f.check(&id).answer, ANSWER_NO);
    f.check_invariants(&[id, aid]);
}

#[test]
fn a_result_is_settled_only_when_no_appeal_can_change_it() {
    let f = F::with(8);
    let (id, _, _) = f.finished(true, true);
    let r = f.c().get_result(&id);
    assert!(r.decided && !r.settled && r.appeal == 0, "an appeal could still be opened");
    f.adv(46);
    assert!(f.c().get_result(&id).settled, "nobody can appeal any more");

    let (id2, _, _) = f.finished(true, true);
    let aid = f.appeal(&id2);
    f.adv(100);
    let r = f.c().get_result(&id2);
    assert!(r.decided && !r.settled && r.appeal == 1, "an open appeal can still change the answer");
    f.panel_answers(&aid, &[false, false, false]);
    let r = f.c().get_result(&id2);
    assert!(r.settled && r.appeal == 3 && !r.yes);
    // The panel's own answer cannot be appealed, so it is settled as soon as it is final.
    let p = f.c().get_result(&aid);
    assert!(p.decided && p.settled && !p.yes);

    // A check that ended with no answer is not decided, so it is not settled either.
    let open = f.ask();
    for _ in 0..2 {
        f.adv(121);
        f.c().advance(&open);
    }
    let r = f.c().get_result(&open);
    assert!(!r.decided && !r.settled);
}

// ===========================================================================
// The beneficiary
// ===========================================================================

#[test]
fn a_named_beneficiary_is_repaid_and_appeals_in_place_of_the_requester() {
    let f = F::with(12);
    let agent = Address::generate(&f.env);
    f.mint(&agent, 100 * U);
    // The agent is a checker too, to show it is never drawn for its own check.
    f.c().register_checker(&agent, &ZONE, &None, &None);
    f.c().deposit(&agent, &(50 * U));
    f.checkers.borrow_mut().push(agent.clone());
    let opts = CheckOptions { private_draw: false, geo: f.no_geo(), beneficiary: Some(agent.clone()) };

    // 1. Nobody answers: the agent, not the gateway that signed, is repaid.
    let gateway_before = f.bal(&f.requester);
    let agent_before = f.bal(&agent);
    let id = f.ask_with(opts.clone());
    let ck = f.check(&id);
    assert_eq!((ck.requester.clone(), ck.beneficiary.clone()), (f.requester.clone(), agent.clone()));
    assert!(f.slots(&id).iter().all(|s| s.checker != agent), "the beneficiary was drawn");
    for _ in 0..2 {
        f.adv(121);
        f.c().advance(&id);
    }
    assert_eq!(f.check(&id).status, Status::Refunded);
    assert_eq!(f.bal(&f.requester), gateway_before - FEE, "the gateway got a refund it was not owed");
    assert_eq!(f.bal(&agent), agent_before + FEE + 4 * NO_SHOW, "the agent was not repaid with the penalties");
    for a in f.checkers.borrow().iter() {
        let _ = f.c().try_set_available(a, &true); // the no-shows come back on duty
    }

    // 2. A final answer: only the agent may appeal, and it pays the bond.
    let id2 = f.ask_with(opts);
    f.answer_both(&id2, true, true);
    assert_eq!(f.check(&id2).status, Status::Final);
    assert_err!(f.c().try_open_appeal(&id2, &f.requester, &f.id()), Error::NotAppealable);
    let agent_mid = f.bal(&agent);
    let aid = f.id();
    f.c().open_appeal(&id2, &agent, &aid);
    assert_eq!(f.bal(&agent), agent_mid - 3 * FEE);
    let panel = f.check(&aid);
    assert_eq!((panel.requester.clone(), panel.beneficiary.clone()), (agent.clone(), agent.clone()));
    assert!(f.slots(&aid).iter().all(|s| s.checker != agent && s.checker != f.requester));
    f.check_invariants(&[id, id2, aid]);
}

// ===========================================================================
// Everything at once, in random order
// ===========================================================================

/// A reading a few tens of metres from the place.
fn near_reading(rng: &mut Rng) -> (i32, i32, u32) {
    (LAT + rng.below(600) as i32 - 300, LON + rng.below(600) as i32 - 300, 5 + rng.below(40) as u32)
}

impl F {
    fn claim_seal_at(&self, id: &BytesN<32>, who: &Address, yes: bool, lat: i32, lon: i32, acc: u32) -> bool {
        let commitment = self.c().seal_hash(id, who, &yes, &self.salt(who), &self.photo(who), &lat, &lon, &acc);
        let ok = matches!(self.c().try_claim_seal(id, who, &self.secret(who), &commitment), Ok(Ok(())));
        if ok {
            self.spend(who);
        }
        ok
    }

    fn claim_decide_at(&self, id: &BytesN<32>, who: &Address, yes: bool, lat: i32, lon: i32, acc: u32) -> bool {
        let r = self.c().try_claim_decide(id, who, &self.secret(who), &yes, &self.photo(who), &lat, &lon, &acc);
        let ok = matches!(r, Ok(Ok(())));
        if ok {
            self.spend(who);
        }
        ok
    }
}

/// Public and private draws, checks that ask for a location, hidden tests, appeals, no-shows, lies,
/// deposits and withdrawals, in random order, with every invariant checked after each step.
fn random_run_v2(seed: u64, steps: usize, checkers: usize, rules: Rules) {
    let f = F::build(false, 0, rules);
    for _ in 0..checkers {
        f.add_chain_checker();
    }
    let mut rng = Rng(seed);
    let mut ids: Vec<BytesN<32>> = Vec::new();
    let mut tests: BTreeMap<usize, (bool, BytesN<32>)> = BTreeMap::new();
    // (check index, checker index) -> what it sealed: the answer and its reading
    let mut sealed: BTreeMap<(usize, u8), (bool, i32, i32, u32)> = BTreeMap::new();
    let mut open: Vec<usize> = Vec::new();
    let (mut privates, mut located, mut appeals) = (0u32, 0u32, 0u32);

    for _ in 0..steps {
        let snapshot: Vec<(usize, Check)> = open.iter().map(|k| (*k, f.check(&ids[*k]))).collect();
        open = snapshot
            .iter()
            .filter(|(_, ck)| !(matches!(ck.status, Status::Final | Status::Refunded) && ck.stakes_released))
            .map(|(k, _)| *k)
            .collect();
        let live: Vec<&(usize, Check)> =
            snapshot.iter().filter(|(_, ck)| matches!(ck.status, Status::Sealing | Status::Revealing | Status::Deciding)).collect();
        match rng.below(16) {
            0 | 1 => {
                if live.len() >= 4 {
                    continue;
                }
                let id = f.id();
                let fee = (1 + rng.below(4) as i128) * U;
                let private = rng.chance(40);
                let wants_place = rng.chance(40);
                let is_test = rng.chance(20);
                let truth = rng.chance(50);
                let salt = f.b32(rng.below(250) as u8);
                let seal = if is_test { f.c().test_seal_hash(&id, &truth, &salt) } else { f.b32(rng.below(250) as u8) };
                let geo = if wants_place {
                    Geo { lat_e6: LAT, lon_e6: LON, radius_m: 100 + rng.below(200) as u32 }
                } else {
                    f.no_geo()
                };
                let opts = CheckOptions { private_draw: private, geo, beneficiary: None };
                if matches!(f.c().try_create_check(&f.requester, &id, &ZONE, &f.b32(3), &seal, &fee, &opts), Ok(Ok(()))) {
                    if is_test {
                        tests.insert(ids.len(), (truth, salt));
                    }
                    privates += private as u32;
                    located += wants_place as u32;
                    open.push(ids.len());
                    ids.push(id);
                }
            }
            2 | 3 => {
                // Someone holding a winning ticket for a private check claims a seat.
                let cands: Vec<&&(usize, Check)> = live
                    .iter()
                    .filter(|(_, ck)| ck.private_draw && f.now() <= ck.deadline && matches!(ck.status, Status::Sealing | Status::Deciding))
                    .collect();
                if cands.is_empty() {
                    continue;
                }
                let (k, ck) = cands[rng.below(cands.len() as u64) as usize];
                let id = ids[*k].clone();
                let holders = f.holders(&id);
                if holders.is_empty() || rng.chance(15) {
                    continue;
                }
                let who = holders[rng.below(holders.len() as u64) as usize].clone();
                let yes = rng.chance(75);
                let (lat, lon, acc) = if ck.geo.radius_m > 0 {
                    if rng.chance(85) {
                        near_reading(&mut rng)
                    } else {
                        (LAT + 80_000, LON, 20)
                    }
                } else if rng.chance(50) {
                    near_reading(&mut rng)
                } else {
                    (0, 0, 0)
                };
                if ck.status == Status::Sealing {
                    if f.claim_seal_at(&id, &who, yes, lat, lon, acc) {
                        sealed.insert((*k, f.index_of(&who)), (yes, lat, lon, acc));
                    }
                } else {
                    let _ = f.claim_decide_at(&id, &who, rng.chance(70), lat, lon, acc);
                }
            }
            4..=7 => {
                // A checker who was picked acts: seals, opens, or answers in the open.
                let mut can_act: Vec<(usize, Slot, Status, bool)> = Vec::new();
                for (k, ck) in live.iter() {
                    if f.now() > ck.deadline {
                        continue;
                    }
                    for s in ck.slots.iter() {
                        let ready = matches!(
                            (ck.status, s.state, s.sealed_round),
                            (Status::Sealing, SlotState::Assigned, true)
                                | (Status::Revealing, SlotState::Sealed, true)
                                | (Status::Deciding, SlotState::Assigned, false)
                        );
                        if ready {
                            can_act.push((*k, s, ck.status, ck.geo.radius_m > 0));
                        }
                    }
                }
                if can_act.is_empty() || rng.chance(12) {
                    continue;
                }
                let (k, s, status, needs_place) = can_act[rng.below(can_act.len() as u64) as usize].clone();
                let id = ids[k].clone();
                let who = s.checker.clone();
                let key = (k, f.index_of(&who));
                let reading = if needs_place {
                    if rng.chance(85) {
                        near_reading(&mut rng)
                    } else {
                        (0, 0, 0)
                    }
                } else if rng.chance(50) {
                    near_reading(&mut rng)
                } else {
                    (0, 0, 0)
                };
                match status {
                    Status::Sealing => {
                        let yes = rng.chance(75);
                        f.seal_at(&id, &who, yes, reading.0, reading.1, reading.2);
                        sealed.insert(key, (yes, reading.0, reading.1, reading.2));
                    }
                    Status::Revealing => {
                        let (yes, lat, lon, acc) = sealed[&key];
                        let _ = f.try_reveal_at(&id, &who, yes, lat, lon, acc);
                    }
                    _ => {
                        let _ = f.c().try_decide(&id, &who, &rng.chance(70), &f.photo(&who), &reading.0, &reading.1, &reading.2);
                    }
                }
            }
            8 => f.adv(rng.below(60)),
            9 | 10 => {
                if !ids.is_empty() {
                    let _ = f.c().try_advance(&ids[rng.below(ids.len() as u64) as usize]);
                }
            }
            11 => {
                if !ids.is_empty() {
                    let k = rng.below(ids.len() as u64) as usize;
                    if let Some((truth, salt)) = tests.get(&k) {
                        if rng.chance(80) {
                            let _ = f.c().try_reveal_test(&ids[k], truth, salt);
                        }
                    }
                    let _ = f.c().try_release_stakes(&ids[k]);
                }
            }
            12 => {
                // The requester disputes a final answer, if it still can.
                if live.len() >= 5 || ids.is_empty() {
                    continue;
                }
                let k = rng.below(ids.len() as u64) as usize;
                let aid = f.id();
                if matches!(f.c().try_open_appeal(&ids[k], &f.requester, &aid), Ok(Ok(()))) {
                    appeals += 1;
                    open.push(ids.len());
                    ids.push(aid);
                }
            }
            13 => {
                let who = f.checkers.borrow()[rng.below(checkers as u64) as usize].clone();
                match rng.below(5) {
                    0 | 1 => {
                        let _ = f.c().try_deposit(&who, &((1 + rng.below(60) as i128) * U));
                    }
                    2 => {
                        let _ = f.c().try_withdraw(&who, &((1 + rng.below(30) as i128) * U));
                    }
                    3 => {
                        let _ = f.c().try_set_available(&who, &rng.chance(80));
                    }
                    _ => {
                        if f.checker(&who).suspended {
                            f.c().reinstate_checker(&who);
                        }
                    }
                }
            }
            14 => {
                let who = f.checkers.borrow()[rng.below(checkers as u64) as usize].clone();
                if !f.checker(&who).available {
                    let _ = f.c().try_set_available(&who, &true);
                }
            }
            _ => f.adv(rng.below(8)),
        }
        let open_ids: Vec<BytesN<32>> = open.iter().map(|k| ids[*k].clone()).collect();
        f.check_invariants(&open_ids);
    }

    // Drain: let every deadline pass until every check has ended, then release every stake.
    for a in f.checkers.borrow().iter() {
        f.c().set_available(a, &false);
    }
    for _ in 0..60 {
        f.adv(200);
        for id in ids.iter() {
            let _ = f.c().try_advance(id);
            let _ = f.c().try_release_stakes(id);
        }
    }
    f.check_invariants(&ids);
    for id in ids.iter() {
        let ck = f.check(id);
        assert!(matches!(ck.status, Status::Final | Status::Refunded), "a check never ended: {:?}", ck.status);
        assert!(ck.stakes_released);
        if let Some(a) = f.c().get_appeal(id) {
            assert!(a.state != AppealState::Open, "an appeal never ended");
        }
    }
    let t = f.totals();
    assert_eq!((t.active_fees, t.held), (0, 0));
    for a in f.checkers.borrow().iter() {
        assert_eq!(f.checker(a).reserved, 0, "a stake is still reserved after everything ended");
    }
    assert!(privates > 0 && located > 0, "the run never made a private or a located check: {privates} {located}");
    assert!(appeals > 0, "the run never opened an appeal");
}

#[test]
fn random_sequences_with_every_feature_keep_every_invariant() {
    for seed in [7u64, 99, 2027] {
        random_run_v2(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1, 300, 12, demo_rules());
    }
}

#[test]
fn random_sequences_with_every_feature_and_tight_rules_keep_every_invariant() {
    let mut rules = demo_rules();
    rules.max_checkers = 4;
    rules.stake_multiple = 6;
    rules.wrong_bps = 10_000;
    rules.no_show_bps = 10_000;
    rules.protocol_fee_bps = 3_333;
    rules.max_failed_tests = 2;
    rules.appeal_bond_multiple = 2;
    for seed in [11u64, 6174] {
        random_run_v2(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1, 300, 9, rules.clone());
    }
}
