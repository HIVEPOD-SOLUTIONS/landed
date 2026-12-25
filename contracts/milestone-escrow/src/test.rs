extern crate std;

use crate::{Error, MilestoneEscrow, MilestoneEscrowClient, Outcome};
use landed::{CheckOptions, Geo, LandedContract, LandedContractClient, Rules};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, Address, BytesN, Env,
};

const U: i128 = 10_000_000;
const ZONE: u32 = 1;
const FEE: i128 = 2 * U;
const PRICE: i128 = 500 * U;

struct F {
    env: Env,
    landed: Address,
    escrow: Address,
    token: Address,
    buyer: Address,
    seller: Address,
}

impl F {
    /// The REAL Landed contract with `n` checkers, and the example escrow beside it.
    fn new(n: usize) -> F {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_000_000);
        let owner = Address::generate(&env);
        let token = env.register_stellar_asset_contract_v2(owner.clone()).address();
        let rules = Rules {
            min_fee: U,
            max_fee: 100 * U,
            stake_multiple: 5,
            wrong_bps: 5_000,
            no_show_bps: 1_000,
            test_fail_bps: 10_000,
            protocol_fee_bps: 1_000,
            seal_window: 120,
            reveal_window: 45,
            decide_window: 90,
            hold_period: 45,
            max_checkers: 5,
            max_failed_tests: 3,
            appeal_bond_multiple: 3,
        };
        let landed = env.register(LandedContract, (owner.clone(), Address::generate(&env), token.clone(), rules, 60u64));
        let escrow = env.register(MilestoneEscrow, ());
        let mint = token::StellarAssetClient::new(&env, &token);
        let l = LandedContractClient::new(&env, &landed);
        for _ in 0..n {
            let c = Address::generate(&env);
            mint.mint(&c, &(100 * U));
            l.register_checker(&c, &ZONE, &None, &None);
            l.deposit(&c, &(100 * U));
        }
        let buyer = Address::generate(&env);
        mint.mint(&buyer, &(1_000 * U));
        F { seller: Address::generate(&env), env, landed, escrow, token, buyer }
    }

    fn l(&self) -> LandedContractClient<'_> {
        LandedContractClient::new(&self.env, &self.landed)
    }

    fn e(&self) -> MilestoneEscrowClient<'_> {
        MilestoneEscrowClient::new(&self.env, &self.escrow)
    }

    fn bal(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.token).balance(who)
    }

    fn id(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }

    fn b(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }

    fn open(&self, id: &BytesN<32>) {
        self.e().open(&self.buyer, &self.seller, &self.token, &PRICE, &self.landed, id);
    }

    fn ask(&self, id: &BytesN<32>) {
        let opts = CheckOptions { private_draw: false, geo: Geo { lat_e6: 0, lon_e6: 0, radius_m: 0 }, beneficiary: None };
        self.l().create_check(&self.buyer, id, &ZONE, &self.b(0x51), &self.b(0x5E), &FEE, &opts);
    }

    /// Both picked checkers seal and reveal `yes`.
    fn answer(&self, id: &BytesN<32>, yes: bool) {
        let slots = self.l().get_check(id).slots;
        for s in slots.iter() {
            let seal = self.l().seal_hash(id, &s.checker, &yes, &self.b(7), &self.b(8), &0, &0, &0);
            self.l().seal_answer(id, &s.checker, &seal);
        }
        for s in slots.iter() {
            self.l().reveal_answer(id, &s.checker, &yes, &self.b(7), &self.b(8), &0, &0, &0);
        }
    }

    /// Let the time pass in which the requester could still appeal (the hold period).
    fn wait_out_appeals(&self) {
        let now = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(now + 46);
    }
}

macro_rules! assert_err {
    ($e:expr, $err:expr) => {
        match $e {
            Err(Ok(e)) => assert_eq!(e, $err, "wrong contract error"),
            other => panic!("expected {:?}, got {:?}", $err, other),
        }
    };
}

#[test]
fn a_yes_from_landed_pays_the_seller() {
    let f = F::new(4);
    let id = f.id(1);
    f.open(&id);
    assert_eq!(f.bal(&f.escrow), PRICE);
    f.ask(&id);
    // While the checkers are still out, nothing can move.
    assert_err!(f.e().try_settle(&id), Error::NoAnswerYet);
    f.answer(&id, true);
    // The answer is in, but an appeal could still replace it, so the escrow waits.
    assert_eq!(f.l().is_yes(&id), Some(true));
    assert_err!(f.e().try_settle(&id), Error::NoAnswerYet);
    f.wait_out_appeals();

    assert_eq!(f.e().settle(&id), Outcome::PaidSeller); // anyone may call it
    assert_eq!((f.bal(&f.seller), f.bal(&f.escrow)), (PRICE, 0));
    assert_eq!(f.e().get(&id).outcome, Outcome::PaidSeller);
    assert_err!(f.e().try_settle(&id), Error::AlreadySettled);
}

#[test]
fn a_no_from_landed_refunds_the_buyer() {
    let f = F::new(4);
    let id = f.id(2);
    let before = f.bal(&f.buyer);
    f.open(&id);
    f.ask(&id);
    f.answer(&id, false);
    f.wait_out_appeals();
    assert_eq!(f.e().settle(&id), Outcome::RefundedBuyer);
    assert_eq!((f.bal(&f.seller), f.bal(&f.buyer)), (0, before - FEE));
}

#[test]
fn a_check_that_ends_with_no_answer_refunds_the_buyer() {
    // Two checkers and nobody answers: Landed refunds the check, so no answer will ever come.
    let f = F::new(2);
    let id = f.id(3);
    let before = f.bal(&f.buyer);
    f.open(&id);
    f.ask(&id);
    f.env.ledger().set_timestamp(1_000_000 + 121);
    f.l().advance(&id);
    assert_eq!(f.l().is_yes(&id), None);
    assert_eq!(f.e().settle(&id), Outcome::RefundedBuyer);
    // The escrowed price is back, and so is the check fee (plus the two no-show penalties).
    assert_eq!(f.bal(&f.buyer), before + 2 * U);
    assert_eq!(f.bal(&f.seller), 0);
}

#[test]
fn the_escrow_can_be_opened_before_the_question_is_asked() {
    let f = F::new(4);
    let id = f.id(4);
    f.open(&id);
    // The check does not exist yet: settling fails and the money stays put.
    assert!(f.e().try_settle(&id).is_err());
    assert_eq!(f.bal(&f.escrow), PRICE);
    f.ask(&id);
    f.answer(&id, true);
    f.wait_out_appeals();
    assert_eq!(f.e().settle(&id), Outcome::PaidSeller);
}

#[test]
fn an_appeal_that_overturns_the_answer_changes_who_is_paid() {
    // Six checkers: two answer, and a panel of three fresh ones is needed for the appeal.
    let f = F::new(6);
    let id = f.id(6);
    f.open(&id);
    f.ask(&id);
    f.answer(&id, true); // the first answer says yes, which would pay the seller
    let appeal = f.id(60);
    f.l().open_appeal(&id, &f.buyer, &appeal);
    // While the panel is out the escrow must not pay, even after the hold period.
    f.wait_out_appeals();
    assert_err!(f.e().try_settle(&id), Error::NoAnswerYet);
    f.answer(&appeal, false);
    assert!(!f.l().get_result(&id).yes);
    assert!(f.l().get_result(&id).settled);
    assert_eq!(f.e().settle(&id), Outcome::RefundedBuyer);
    assert_eq!(f.bal(&f.seller), 0);
}

#[test]
fn guards() {
    let f = F::new(4);
    let id = f.id(5);
    assert_err!(f.e().try_settle(&id), Error::EscrowNotFound);
    assert_err!(f.e().try_get(&id), Error::EscrowNotFound);
    assert_err!(f.e().try_open(&f.buyer, &f.seller, &f.token, &0, &f.landed, &id), Error::InvalidAmount);
    f.open(&id);
    assert_err!(f.e().try_open(&f.buyer, &f.seller, &f.token, &PRICE, &f.landed, &id), Error::EscrowExists);
    // Only the buyer's signature can lock the buyer's money.
    f.env.set_auths(&[]);
    assert!(f.e().try_open(&f.buyer, &f.seller, &f.token, &PRICE, &f.landed, &f.id(6)).is_err());
}
