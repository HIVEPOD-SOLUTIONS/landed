extern crate std;

use crate::{
    AppealState, Check, CheckOptions, Checker, Error, Geo, IdentityProof, LandedContract, LandedContractClient,
    Rules, Slot, SlotState, Status, Totals, ANSWER_NO, ANSWER_NONE, ANSWER_YES, APPEAL_PANEL, CLAIM_ROUNDS, ZONE_CAP,
};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, Address, BytesN, Env, Symbol,
};
use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::vec::Vec;

/// One whole token (7 decimals).
const U: i128 = 10_000_000;
const T0: u64 = 1_000_000;
const ZONE: u32 = 1;
const FEE: i128 = 2 * U;
/// 5 x the fee.
const STAKE: i128 = 10 * U;
/// 50% of the stake.
const WRONG: i128 = 5 * U;
/// 10% of the stake.
const NO_SHOW: i128 = U;
/// 10% of the fee.
const CUT: i128 = U / 5;
const DEPOSIT: i128 = 100 * U;

macro_rules! assert_err {
    ($e:expr, $err:expr) => {
        match $e {
            Err(Ok(e)) => assert_eq!(e, $err, "wrong contract error"),
            other => panic!("expected {:?}, got {:?}", $err, other),
        }
    };
}

/// For contract functions that come from a trait (OpenZeppelin's Ownable and Pausable) the client
/// reports a contract error as a plain `soroban_sdk::Error`, so compare against its code.
macro_rules! assert_trait_err {
    ($e:expr, $err:expr) => {
        match $e {
            Err(Ok(e)) => assert_eq!(e, soroban_sdk::Error::from_contract_error($err as u32), "wrong contract error"),
            other => panic!("expected {:?}, got {:?}", $err, other),
        }
    };
}

macro_rules! assert_fails {
    ($e:expr) => {
        assert!($e.is_err(), "expected the call to fail")
    };
}

// ---------------------------------------------------------------------------
// A token that can refuse transfers to chosen addresses (a missing trustline)
// ---------------------------------------------------------------------------
mod mock_token {
    use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

    #[contracttype]
    enum K {
        Bal(Address),
        Blocked(Address),
    }

    #[contract]
    pub struct BlockableToken;

    #[contractimpl]
    impl BlockableToken {
        pub fn mint(env: Env, to: Address, amount: i128) {
            let b: i128 = env.storage().persistent().get(&K::Bal(to.clone())).unwrap_or(0);
            env.storage().persistent().set(&K::Bal(to), &(b + amount));
        }
        pub fn balance(env: Env, id: Address) -> i128 {
            env.storage().persistent().get(&K::Bal(id)).unwrap_or(0)
        }
        pub fn block(env: Env, who: Address) {
            env.storage().persistent().set(&K::Blocked(who), &true);
        }
        pub fn unblock(env: Env, who: Address) {
            env.storage().persistent().remove(&K::Blocked(who));
        }
        pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
            from.require_auth();
            if env.storage().persistent().has(&K::Blocked(to.clone())) {
                panic!("no trustline");
            }
            let fb: i128 = env.storage().persistent().get(&K::Bal(from.clone())).unwrap_or(0);
            if fb < amount {
                panic!("insufficient balance");
            }
            env.storage().persistent().set(&K::Bal(from), &(fb - amount));
            let tb: i128 = env.storage().persistent().get(&K::Bal(to.clone())).unwrap_or(0);
            env.storage().persistent().set(&K::Bal(to), &(tb + amount));
        }
    }
}

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

fn demo_rules() -> Rules {
    Rules {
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
    }
}

struct F {
    env: Env,
    contract: Address,
    token: Address,
    mock: bool,
    owner: Address,
    examiner: Address,
    requester: Address,
    checkers: RefCell<Vec<Address>>,
    next: Cell<u32>,
    minted: Cell<i128>,
    /// Private draw: each checker's chain, as the links it will reveal in order, and how many it has used.
    chains: RefCell<BTreeMap<u8, (Vec<BytesN<32>>, usize)>>,
}

impl F {
    /// Five checkers in one zone, each with a deposit of 100.
    fn new() -> F {
        F::build(false, 5, demo_rules())
    }

    fn with(checkers: usize) -> F {
        F::build(false, checkers, demo_rules())
    }

    fn with_rules(rules: Rules) -> F {
        F::build(false, 5, rules)
    }

    fn with_mock_token() -> F {
        F::build(true, 5, demo_rules())
    }

    fn build(mock: bool, n: usize, rules: Rules) -> F {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(T0);
        let owner = Address::generate(&env);
        let examiner = Address::generate(&env);
        let requester = Address::generate(&env);
        let token = if mock {
            env.register(mock_token::BlockableToken, ())
        } else {
            env.register_stellar_asset_contract_v2(owner.clone()).address()
        };
        let contract =
            env.register(LandedContract, (owner.clone(), examiner.clone(), token.clone(), rules, 60u64));
        let f = F {
            env,
            contract,
            token,
            mock,
            owner,
            examiner,
            requester,
            checkers: RefCell::new(Vec::new()),
            next: Cell::new(1),
            minted: Cell::new(0),
            chains: RefCell::new(BTreeMap::new()),
        };
        for _ in 0..n {
            f.add_checker(ZONE, DEPOSIT);
        }
        f.mint(&f.requester, 10_000 * U);
        f
    }

    fn c(&self) -> LandedContractClient<'_> {
        LandedContractClient::new(&self.env, &self.contract)
    }

    fn add_checker(&self, zone: u32, deposit: i128) -> Address {
        let a = Address::generate(&self.env);
        self.mint(&a, 1_000 * U);
        self.c().register_checker(&a, &zone, &None, &None);
        if deposit > 0 {
            self.c().deposit(&a, &deposit);
        }
        self.checkers.borrow_mut().push(a.clone());
        a
    }

    fn mint(&self, to: &Address, amount: i128) {
        if self.mock {
            mock_token::BlockableTokenClient::new(&self.env, &self.token).mint(to, &amount);
        } else {
            token::StellarAssetClient::new(&self.env, &self.token).mint(to, &amount);
        }
        self.minted.set(self.minted.get() + amount);
    }

    fn bal(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.token).balance(who)
    }

    fn now(&self) -> u64 {
        self.env.ledger().timestamp()
    }

    fn set_time(&self, t: u64) {
        self.env.ledger().set_timestamp(t);
    }

    fn adv(&self, secs: u64) {
        self.set_time(self.now() + secs);
    }

    fn b32(&self, fill: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[fill; 32])
    }

    /// An ordinary check: public draw, no location asked for, repaid to the requester.
    fn plain(&self) -> CheckOptions {
        CheckOptions { private_draw: false, geo: Geo { lat_e6: 0, lon_e6: 0, radius_m: 0 }, beneficiary: None }
    }

    /// A fresh 32-byte id.
    fn id(&self) -> BytesN<32> {
        let n = self.next.get();
        self.next.set(n + 1);
        let mut a = [0u8; 32];
        a[..4].copy_from_slice(&n.to_be_bytes());
        a[31] = 0xC1;
        BytesN::from_array(&self.env, &a)
    }

    /// Ask a real question (random-looking seal) with the default fee.
    fn ask(&self) -> BytesN<32> {
        let id = self.id();
        self.c().create_check(&self.requester, &id, &ZONE, &self.b32(0x51), &self.b32(0x5E), &FEE, &self.plain());
        id
    }

    /// Ask a hidden test whose known answer is `truth`. Returns the id and the salt that opens it.
    fn ask_test(&self, truth: bool) -> (BytesN<32>, BytesN<32>) {
        let id = self.id();
        let salt = self.b32(0x7A);
        let seal = self.c().test_seal_hash(&id, &truth, &salt);
        self.c().create_check(&self.requester, &id, &ZONE, &self.b32(0x51), &seal, &FEE, &self.plain());
        (id, salt)
    }

    fn check(&self, id: &BytesN<32>) -> Check {
        self.c().get_check(id)
    }

    fn slots(&self, id: &BytesN<32>) -> Vec<Slot> {
        self.check(id).slots.iter().collect()
    }

    fn slot(&self, id: &BytesN<32>, who: &Address) -> Slot {
        self.slots(id).into_iter().find(|s| s.checker == *who).expect("no slot for that checker")
    }

    /// The two checkers currently in the sealed round (waiting to seal, sealed or revealed).
    fn pair(&self, id: &BytesN<32>) -> (Address, Address) {
        let live: Vec<Address> = self
            .slots(id)
            .into_iter()
            .filter(|s| s.sealed_round && s.state != SlotState::NoShow)
            .map(|s| s.checker)
            .collect();
        assert_eq!(live.len(), 2, "expected two live sealed-round checkers");
        (live[0].clone(), live[1].clone())
    }

    /// The extra checker waiting to answer in the open.
    fn extra(&self, id: &BytesN<32>) -> Address {
        let open: Vec<Address> = self
            .slots(id)
            .into_iter()
            .filter(|s| !s.sealed_round && s.state == SlotState::Assigned)
            .map(|s| s.checker)
            .collect();
        assert_eq!(open.len(), 1, "expected one checker waiting to answer in the open");
        open[0].clone()
    }

    fn index_of(&self, who: &Address) -> u8 {
        self.checkers.borrow().iter().position(|a| a == who).expect("unknown checker") as u8
    }

    fn salt(&self, who: &Address) -> BytesN<32> {
        self.b32(0xA0 + self.index_of(who))
    }

    fn photo(&self, who: &Address) -> BytesN<32> {
        self.b32(0x10 + self.index_of(who))
    }

    fn seal(&self, id: &BytesN<32>, who: &Address, yes: bool) {
        let commitment = self.c().seal_hash(id, who, &yes, &self.salt(who), &self.photo(who), &0, &0, &0);
        self.c().seal_answer(id, who, &commitment);
    }

    fn reveal(&self, id: &BytesN<32>, who: &Address, yes: bool) {
        self.c().reveal_answer(id, who, &yes, &self.salt(who), &self.photo(who), &0, &0, &0);
    }

    /// Both seal, both reveal.
    fn answer_both(&self, id: &BytesN<32>, first: bool, second: bool) -> (Address, Address) {
        let (a, b) = self.pair(id);
        self.seal(id, &a, first);
        self.seal(id, &b, second);
        self.reveal(id, &a, first);
        self.reveal(id, &b, second);
        (a, b)
    }

    fn checker(&self, who: &Address) -> Checker {
        self.c().get_checker(who)
    }

    fn totals(&self) -> Totals {
        self.c().get_totals()
    }

    /// Everything that must always be true, checked against every check ever created.
    fn check_invariants(&self, ids: &[BytesN<32>]) {
        let t = self.totals();
        assert_eq!(
            self.bal(&self.contract),
            t.deposits + t.active_fees + t.held + t.protocol_fees + t.insurance + t.claimable,
            "the contract's balance is not fully accounted for"
        );
        for v in [t.deposits, t.active_fees, t.held, t.protocol_fees, t.insurance, t.claimable] {
            assert!(v >= 0, "a total went negative");
        }
        let mut fees = 0i128;
        let mut held = 0i128;
        let mut reserved: BTreeMap<u8, i128> = BTreeMap::new();
        for id in ids {
            let ck = self.check(id);
            let live = matches!(ck.status, Status::Sealing | Status::Revealing | Status::Deciding);
            if live {
                fees += ck.fee;
                held += ck.held;
                assert_eq!(ck.answer, ANSWER_NONE);
            } else {
                assert_eq!(ck.held, 0, "a finished check still holds penalties");
            }
            assert!(ck.slots.len() <= ck.rules.max_checkers, "more checkers than the rules allow");
            let mut seen: Vec<Address> = Vec::new();
            let mut matching = 0;
            for s in ck.slots.iter() {
                assert!(s.checker != ck.requester, "the requester was picked for their own check");
                assert!(!seen.contains(&s.checker), "a checker was picked twice for one check");
                seen.push(s.checker.clone());
                if s.stake_held {
                    *reserved.entry(self.index_of(&s.checker)).or_insert(0) += ck.stake;
                    assert!(s.state != SlotState::NoShow, "a penalised checker still has its stake held");
                }
                if s.state == SlotState::Revealed && s.answer == ck.answer {
                    matching += 1;
                }
                assert!(s.lost >= 0);
            }
            match ck.status {
                Status::Final => {
                    assert!(ck.answer == ANSWER_YES || ck.answer == ANSWER_NO);
                    // An answer a panel replaced is backed by the panel's check, not by its own slots.
                    let replaced = matches!(self.c().get_appeal(id), Some(a) if a.state == AppealState::Overturned);
                    assert!(replaced || matching >= 2, "a final answer needs at least two matching checkers");
                    if ck.stakes_released {
                        assert!(ck.slots.iter().all(|s| !s.stake_held));
                    }
                }
                Status::Refunded => {
                    assert_eq!(ck.answer, ANSWER_NONE);
                    assert!(ck.slots.iter().all(|s| !s.stake_held), "a refunded check still holds a stake");
                }
                _ => {}
            }
        }
        assert_eq!(fees, t.active_fees, "locked fees drifted");
        assert_eq!(held, t.held, "held penalties drifted");
        let mut deposits = 0i128;
        let mut wallets = 0i128;
        for (i, a) in self.checkers.borrow().iter().enumerate() {
            let p = self.checker(a);
            deposits += p.deposit;
            // The requester can be a checker too; its wallet is counted once, below.
            if *a != self.requester {
                wallets += self.bal(a);
            }
            assert!(p.reserved >= 0 && p.reserved <= p.deposit, "reserved is outside 0..=deposit");
            assert_eq!(p.reserved, *reserved.get(&(i as u8)).unwrap_or(&0), "reserved does not match the stakes held");
        }
        assert_eq!(deposits, t.deposits, "deposits drifted");
        // A zone's list is exactly its checkers who are on duty, and nobody suspended is on duty.
        let mut on_duty: BTreeMap<u32, Vec<Address>> = BTreeMap::new();
        for a in self.checkers.borrow().iter() {
            let p = self.checker(a);
            assert!(!(p.suspended && p.available), "a suspended checker is on duty");
            let list = on_duty.entry(p.zone).or_default();
            if p.available {
                list.push(a.clone());
            }
        }
        for (zone, expected) in on_duty.iter() {
            let listed: Vec<Address> = self.c().get_zone(zone).iter().collect();
            assert!(listed.len() as u32 <= ZONE_CAP, "a zone holds more than its seats");
            assert_eq!(listed.len(), expected.len(), "zone {} does not list exactly the checkers on duty", zone);
            for a in expected {
                assert!(listed.contains(a), "a checker on duty is missing from its zone's list");
            }
        }
        // No token is created or lost anywhere.
        assert_eq!(
            wallets + self.bal(&self.requester) + self.bal(&self.owner) + self.bal(&self.contract),
            self.minted.get(),
            "tokens were created or lost"
        );
    }
}

// ---------------------------------------------------------------------------
// The main paths
// ---------------------------------------------------------------------------

#[test]
fn two_matching_answers_settle_and_pay_at_once() {
    let f = F::new();
    let before = f.bal(&f.requester);
    let id = f.ask();
    assert_eq!(f.bal(&f.requester), before - FEE);
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.fee, ck.stake, ck.deadline), (Status::Sealing, FEE, STAKE, T0 + 120));
    assert_eq!(f.totals().active_fees, FEE);
    let (a, b) = f.pair(&id);
    assert_eq!((f.checker(&a).reserved, f.checker(&b).reserved), (STAKE, STAKE));
    let (wa, wb) = (f.bal(&a), f.bal(&b));

    f.seal(&id, &a, true);
    assert_eq!(f.check(&id).status, Status::Sealing);
    f.adv(10);
    f.seal(&id, &b, true);
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.deadline), (Status::Revealing, T0 + 10 + 45));
    // A sealed answer says nothing about the answer itself.
    assert_eq!(f.slot(&id, &a).answer, ANSWER_NONE);

    f.reveal(&id, &a, true);
    assert_eq!(f.check(&id).status, Status::Revealing);
    f.reveal(&id, &b, true);

    let ck = f.check(&id);
    assert_eq!((ck.status, ck.answer, ck.decided_at), (Status::Final, ANSWER_YES, T0 + 10));
    // Paid at once: each gets half of the fee less the 10% cut.
    assert_eq!(f.bal(&a) - wa, (FEE - CUT) / 2);
    assert_eq!(f.bal(&b) - wb, (FEE - CUT) / 2);
    let t = f.totals();
    assert_eq!((t.active_fees, t.protocol_fees, t.held), (0, CUT, 0));
    assert_eq!((f.checker(&a).right, f.checker(&b).right), (1, 1));
    // Deposits are untouched.
    assert_eq!((f.checker(&a).deposit, f.checker(&b).deposit), (DEPOSIT, DEPOSIT));

    let r = f.c().get_result(&id);
    assert!(r.decided && r.yes && r.status == Status::Final && r.decided_at == T0 + 10);
    assert_eq!(f.c().is_yes(&id), Some(true));
    f.check_invariants(&[id]);
}

#[test]
fn a_no_answer_is_a_result_too() {
    let f = F::new();
    let id = f.ask();
    f.answer_both(&id, false, false);
    let r = f.c().get_result(&id);
    assert!(r.decided && !r.yes);
    assert_eq!(f.c().is_yes(&id), Some(false));
    assert_eq!(f.check(&id).answer, ANSWER_NO);
}

#[test]
fn a_result_is_none_until_it_is_final() {
    let f = F::new();
    assert_eq!(f.c().is_yes(&f.b32(9)), None); // unknown check
    assert_err!(f.c().try_get_result(&f.b32(9)), Error::CheckNotFound);
    let id = f.ask();
    assert_eq!(f.c().is_yes(&id), None);
    assert!(!f.c().get_result(&id).decided);
}

#[test]
fn winners_stakes_stay_reserved_through_the_hold_period() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.answer_both(&id, true, true);
    assert_eq!(f.check(&id).release_after, T0 + 45);
    assert_eq!(f.checker(&a).reserved, STAKE);
    // Only the free part of the deposit can leave.
    assert_err!(f.c().try_withdraw(&a, &(DEPOSIT - STAKE + 1)), Error::InsufficientUnreserved);
    f.c().withdraw(&a, &(DEPOSIT - STAKE));
    assert_eq!(f.checker(&a).deposit, STAKE);

    f.adv(44);
    assert_err!(f.c().try_release_stakes(&id), Error::TooEarly);
    f.adv(1);
    f.c().release_stakes(&id); // anyone may call it
    assert!(f.check(&id).stakes_released);
    assert_eq!((f.checker(&a).reserved, f.checker(&b).reserved), (0, 0));
    assert_err!(f.c().try_release_stakes(&id), Error::NothingToRelease);
    f.c().withdraw(&a, &STAKE);
    assert_eq!(f.checker(&a).deposit, 0);
    f.check_invariants(&[id]);
}

#[test]
fn when_answers_differ_a_third_checker_decides_and_the_wrong_one_pays() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.seal(&id, &b, false);
    f.reveal(&id, &a, true);
    f.adv(5);
    f.reveal(&id, &b, false);

    let ck = f.check(&id);
    assert_eq!((ck.status, ck.deadline, ck.slots.len()), (Status::Deciding, T0 + 5 + 90, 3));
    let third = f.extra(&id);
    assert!(third != a && third != b && third != f.requester);
    assert_eq!(f.checker(&third).reserved, STAKE);
    // Nobody is paid or slashed until two answers match.
    assert_eq!((f.checker(&a).deposit, f.checker(&b).deposit), (DEPOSIT, DEPOSIT));
    // The sealed pair cannot answer again, and nobody else can decide.
    assert_err!(f.c().try_decide(&id, &a, &true, &f.photo(&a), &0, &0, &0), Error::AlreadyAnswered);

    let (wa, wb, w3) = (f.bal(&a), f.bal(&b), f.bal(&third));
    f.c().decide(&id, &third, &true, &f.photo(&third), &0, &0, &0);

    let ck = f.check(&id);
    assert_eq!((ck.status, ck.answer), (Status::Final, ANSWER_YES));
    // B was wrong: it loses half its stake, and its stake is freed.
    let pb = f.checker(&b);
    assert_eq!((pb.deposit, pb.reserved, pb.wrong, pb.right), (DEPOSIT - WRONG, 0, 1, 0));
    assert_eq!(f.bal(&b), wb);
    assert_eq!(f.slot(&id, &b).lost, WRONG);
    // The two who were right share the fee less the cut, plus what B lost.
    let each = (FEE - CUT + WRONG) / 2;
    assert_eq!((f.bal(&a) - wa, f.bal(&third) - w3), (each, each));
    assert_eq!((f.checker(&a).right, f.checker(&third).right), (1, 1));
    assert_eq!(f.totals().deposits, 5 * DEPOSIT - WRONG);
    f.check_invariants(&[id]);
}

#[test]
fn the_third_checker_can_side_with_either_answer() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.answer_both(&id, true, false);
    let third = f.extra(&id);
    f.c().decide(&id, &third, &false, &f.photo(&third), &0, &0, &0);
    assert_eq!(f.check(&id).answer, ANSWER_NO);
    assert_eq!((f.checker(&a).wrong, f.checker(&b).right, f.checker(&third).right), (1, 1, 1));
    assert_eq!(f.checker(&a).deposit, DEPOSIT - WRONG);
    f.check_invariants(&[id]);
}

// ---------------------------------------------------------------------------
// Checkers who do not act
// ---------------------------------------------------------------------------

#[test]
fn a_checker_who_does_not_show_up_is_penalised_and_replaced() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.adv(121);
    f.c().advance(&id); // anyone may call it

    let ck = f.check(&id);
    assert_eq!((ck.status, ck.deadline, ck.held, ck.slots.len()), (Status::Sealing, T0 + 121 + 120, NO_SHOW, 3));
    let pb = f.checker(&b);
    assert_eq!((pb.deposit, pb.reserved, pb.no_shows), (DEPOSIT - NO_SHOW, 0, 1));
    // Whoever missed a check is taken off duty, so it is not drawn for the next one either.
    assert!(!pb.available);
    assert!(!f.c().get_zone(&ZONE).contains(&b));
    let sb = f.slot(&id, &b);
    assert_eq!((sb.state, sb.lost, sb.stake_held), (SlotState::NoShow, NO_SHOW, false));
    // A's sealed answer stays sealed.
    assert_eq!(f.slot(&id, &a).state, SlotState::Sealed);
    // B is out: it cannot seal any more.
    assert_err!(f.c().try_seal_answer(&id, &b, &f.b32(1)), Error::NotAssigned);

    let (x, y) = f.pair(&id);
    let newcomer = if x == a { y } else { x };
    assert!(newcomer != b);
    let (wa, wn) = (f.bal(&a), f.bal(&newcomer));
    f.seal(&id, &newcomer, true);
    assert_eq!(f.check(&id).status, Status::Revealing);
    f.reveal(&id, &a, true);
    f.reveal(&id, &newcomer, true);

    assert_eq!(f.check(&id).status, Status::Final);
    // The no-show's penalty goes to the two who finished the job.
    let each = (FEE - CUT + NO_SHOW) / 2;
    assert_eq!((f.bal(&a) - wa, f.bal(&newcomer) - wn), (each, each));
    f.check_invariants(&[id]);
}

#[test]
fn if_neither_shows_up_both_are_replaced() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.adv(121);
    f.c().advance(&id);
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.held, ck.slots.len()), (Status::Sealing, 2 * NO_SHOW, 4));
    let (x, y) = f.pair(&id);
    assert!(![a.clone(), b.clone()].contains(&x) && ![a, b].contains(&y));
    let (wx, wy) = (f.bal(&x), f.bal(&y));
    f.answer_both(&id, true, true);
    let each = (FEE - CUT + 2 * NO_SHOW) / 2;
    assert_eq!((f.bal(&x) - wx, f.bal(&y) - wy), (each, each));
    f.check_invariants(&[id]);
}

#[test]
fn sealing_and_then_hiding_costs_the_same_as_being_wrong() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.seal(&id, &b, false);
    f.reveal(&id, &a, true);
    // B sees it would lose and stays silent.
    f.adv(46);
    f.c().advance(&id);

    let pb = f.checker(&b);
    assert_eq!((pb.deposit, pb.reserved, pb.no_shows, pb.available), (DEPOSIT - WRONG, 0, 1, false));
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.held), (Status::Deciding, WRONG));
    // One answer is public, so the next opinion is given in the open.
    let extra = f.extra(&id);
    let (wa, we) = (f.bal(&a), f.bal(&extra));
    f.c().decide(&id, &extra, &true, &f.photo(&extra), &0, &0, &0);
    assert_eq!(f.check(&id).status, Status::Final);
    let each = (FEE - CUT + WRONG) / 2;
    assert_eq!((f.bal(&a) - wa, f.bal(&extra) - we), (each, each));
    f.check_invariants(&[id]);
}

#[test]
fn if_nobody_reveals_a_fresh_sealed_round_starts() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.seal(&id, &b, true);
    f.adv(46);
    f.c().advance(&id);

    let ck = f.check(&id);
    // Nothing was made public, so the new pair still answers independently.
    assert_eq!((ck.status, ck.held, ck.slots.len(), ck.deadline), (Status::Sealing, 2 * WRONG, 4, T0 + 46 + 120));
    assert_eq!((f.checker(&a).deposit, f.checker(&b).deposit), (DEPOSIT - WRONG, DEPOSIT - WRONG));
    let (x, y) = f.pair(&id);
    let (wx, wy) = (f.bal(&x), f.bal(&y));
    f.answer_both(&id, false, false);
    let each = (FEE - CUT + 2 * WRONG) / 2;
    assert_eq!((f.bal(&x) - wx, f.bal(&y) - wy), (each, each));
    assert_eq!(f.check(&id).answer, ANSWER_NO);
    f.check_invariants(&[id]);
}

#[test]
fn one_public_answer_and_a_disagreeing_extra_need_another_opinion() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.seal(&id, &b, true);
    f.reveal(&id, &a, true);
    f.adv(46);
    f.c().advance(&id); // B hid its answer
    let e1 = f.extra(&id);
    f.c().decide(&id, &e1, &false, &f.photo(&e1), &0, &0, &0);
    // One yes, one no: still undecided.
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.slots.len()), (Status::Deciding, 4));
    let e2 = f.extra(&id);
    assert!(e2 != e1);
    let (w1, w2) = (f.bal(&e1), f.bal(&e2));
    f.c().decide(&id, &e2, &false, &f.photo(&e2), &0, &0, &0);

    let ck = f.check(&id);
    assert_eq!((ck.status, ck.answer), (Status::Final, ANSWER_NO));
    // A's yes lost. The pot holds B's and A's losses.
    assert_eq!(f.checker(&a).deposit, DEPOSIT - WRONG);
    let each = (FEE - CUT + 2 * WRONG) / 2;
    assert_eq!((f.bal(&e1) - w1, f.bal(&e2) - w2), (each, each));
    f.check_invariants(&[id]);
}

#[test]
fn an_extra_checker_who_stays_away_is_penalised_and_replaced() {
    let f = F::new();
    let id = f.ask();
    let (a, _b) = f.answer_both(&id, true, false);
    let e1 = f.extra(&id);
    f.adv(91);
    f.c().advance(&id);
    let p1 = f.checker(&e1);
    assert_eq!((p1.deposit, p1.reserved, p1.no_shows, p1.available), (DEPOSIT - NO_SHOW, 0, 1, false));
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.held, ck.slots.len()), (Status::Deciding, NO_SHOW, 4));
    let e2 = f.extra(&id);
    assert!(e2 != e1);
    let (wa, w2) = (f.bal(&a), f.bal(&e2));
    f.c().decide(&id, &e2, &true, &f.photo(&e2), &0, &0, &0);
    let each = (FEE - CUT + NO_SHOW + WRONG) / 2;
    assert_eq!((f.bal(&a) - wa, f.bal(&e2) - w2), (each, each));
    f.check_invariants(&[id]);
}

#[test]
fn a_checker_who_misses_a_check_stays_off_duty_until_it_comes_back() {
    let f = F::with(3);
    let mut ids = Vec::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.adv(121);
    f.c().advance(&id);
    assert_eq!(f.env.auths().len(), 0, "the contract took it off duty: nobody signed for that");
    assert!(!f.checker(&b).available);
    assert_eq!(f.c().get_zone(&ZONE).len(), 2);
    let (x, y) = f.pair(&id);
    let third = if x == a { y } else { x };
    f.seal(&id, &third, true);
    f.reveal(&id, &a, true);
    f.reveal(&id, &third, true);
    f.adv(45);
    f.c().release_stakes(&id);
    ids.push(id);

    // While it is away, every new check goes to the other two.
    for _ in 0..6 {
        let id = f.ask();
        let (p, q) = f.pair(&id);
        assert!(p != b && q != b, "a checker who is off duty was picked");
        f.answer_both(&id, true, true);
        f.adv(45);
        f.c().release_stakes(&id);
        ids.push(id);
    }
    assert_eq!(f.checker(&b).right, 0);

    // It comes back by itself, and is picked again.
    f.c().set_available(&b, &true);
    assert!(f.checker(&b).available && f.c().get_zone(&ZONE).contains(&b));
    f.c().set_available(&a, &false);
    let id = f.ask();
    let (p, q) = f.pair(&id);
    assert!(p == b || q == b);
    ids.push(id);
    f.check_invariants(&ids);
}

#[test]
fn going_off_duty_does_not_excuse_a_check_already_assigned() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    // B is picked, then goes off duty by itself: the job still counts.
    f.c().set_available(&b, &false);
    assert_eq!(f.checker(&b).reserved, STAKE);
    f.seal(&id, &a, true);
    f.adv(121);
    f.c().advance(&id);
    let pb = f.checker(&b);
    assert_eq!((pb.deposit, pb.reserved, pb.no_shows, pb.available), (DEPOSIT - NO_SHOW, 0, 1, false));
    // And it can still answer a check it was picked for while off duty.
    let (x, y) = f.pair(&id);
    let c = if x == a { y } else { x };
    f.c().set_available(&c, &false);
    f.seal(&id, &c, true);
    f.reveal(&id, &a, true);
    f.reveal(&id, &c, true);
    assert_eq!(f.check(&id).status, Status::Final);
    assert_eq!(f.checker(&c).right, 1);
    f.check_invariants(&[id]);
}

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

#[test]
fn a_check_needs_two_eligible_checkers_or_nothing_is_locked() {
    let f = F::with(1);
    let only = f.checkers.borrow()[0].clone();
    let before = f.bal(&f.requester);
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    assert_eq!(f.bal(&f.requester), before);
    assert_eq!(f.checker(&only).reserved, 0);
    assert_eq!(f.totals().active_fees, 0);
    // An empty zone is the same.
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &77, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
}

#[test]
fn with_nobody_left_to_replace_a_no_show_the_requester_is_repaid_with_the_penalty() {
    let f = F::with(2);
    let before = f.bal(&f.requester);
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.adv(121);
    f.c().advance(&id);

    let ck = f.check(&id);
    assert_eq!((ck.status, ck.answer, ck.held, ck.stakes_released), (Status::Refunded, ANSWER_NONE, 0, true));
    // Fee back, plus B's penalty.
    assert_eq!(f.bal(&f.requester), before + NO_SHOW);
    // A did its part: no penalty, stake freed, but no pay either.
    let pa = f.checker(&a);
    assert_eq!((pa.deposit, pa.reserved, pa.right, pa.wrong), (DEPOSIT, 0, 0, 0));
    assert_eq!(f.checker(&b).deposit, DEPOSIT - NO_SHOW);
    assert_eq!(f.totals().protocol_fees, 0); // no cut when there is no answer
    assert_eq!(f.c().is_yes(&id), None);
    assert_err!(f.c().try_advance(&id), Error::WrongStatus);
    assert_err!(f.c().try_release_stakes(&id), Error::WrongStatus);
    f.check_invariants(&[id]);
}

#[test]
fn a_disagreement_with_no_third_checker_is_refunded_and_nobody_is_slashed() {
    let f = F::with(2);
    let before = f.bal(&f.requester);
    let id = f.ask();
    let (a, b) = f.answer_both(&id, true, false);
    let ck = f.check(&id);
    assert_eq!(ck.status, Status::Refunded);
    assert_eq!(f.bal(&f.requester), before);
    // Nobody was shown to be wrong.
    assert_eq!((f.checker(&a).deposit, f.checker(&b).deposit), (DEPOSIT, DEPOSIT));
    assert_eq!((f.checker(&a).reserved, f.checker(&b).reserved), (0, 0));
    f.check_invariants(&[id]);
}

#[test]
fn a_check_stops_at_the_most_checkers_the_rules_allow() {
    let mut rules = demo_rules();
    rules.max_checkers = 3;
    let f = F::with_rules(rules);
    let before = f.bal(&f.requester);
    let id = f.ask();
    f.adv(121);
    // Both stayed away. Two replacements are needed but only one slot is left.
    f.c().advance(&id);
    let ck = f.check(&id);
    assert_eq!((ck.status, ck.slots.len()), (Status::Refunded, 3));
    assert_eq!(f.bal(&f.requester), before + 2 * NO_SHOW);
    // The one replacement that was picked gets its stake back untouched.
    f.check_invariants(&[id]);
    for a in f.checkers.borrow().iter() {
        assert_eq!(f.checker(a).reserved, 0);
    }
}

// ---------------------------------------------------------------------------
// Deadlines and guards
// ---------------------------------------------------------------------------

#[test]
fn every_step_works_at_its_deadline_and_fails_one_second_later() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.set_time(T0 + 120);
    assert_err!(f.c().try_advance(&id), Error::TooEarly);
    f.seal(&id, &a, true); // at the deadline: still fine
    f.set_time(T0 + 121);
    assert_err!(f.c().try_seal_answer(&id, &b, &f.b32(1)), Error::TooLate);
    f.c().advance(&id);
    let (x, y) = f.pair(&id);
    let n = if x == a { y } else { x };
    f.seal(&id, &n, false);

    let deadline = f.check(&id).deadline;
    f.set_time(deadline);
    assert_err!(f.c().try_advance(&id), Error::TooEarly);
    f.reveal(&id, &a, true);
    f.set_time(deadline + 1);
    assert_err!(f.c().try_reveal_answer(&id, &n, &false, &f.salt(&n), &f.photo(&n), &0, &0, &0), Error::TooLate);
    f.c().advance(&id);

    let extra = f.extra(&id);
    let deadline = f.check(&id).deadline;
    f.set_time(deadline + 1);
    assert_err!(f.c().try_decide(&id, &extra, &true, &f.photo(&extra), &0, &0, &0), Error::TooLate);
    f.set_time(deadline);
    f.c().decide(&id, &extra, &true, &f.photo(&extra), &0, &0, &0);
    assert_eq!(f.check(&id).status, Status::Final);
    assert_err!(f.c().try_advance(&id), Error::WrongStatus);
    f.check_invariants(&[id]);
}

#[test]
fn a_reveal_must_match_the_seal_exactly() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    // Reveals are closed until both are sealed.
    f.seal(&id, &a, true);
    assert_err!(f.c().try_reveal_answer(&id, &a, &true, &f.salt(&a), &f.photo(&a), &0, &0, &0), Error::WrongStatus);
    assert_err!(f.c().try_seal_answer(&id, &a, &f.b32(1)), Error::AlreadyAnswered);
    f.seal(&id, &b, false);

    assert_err!(f.c().try_reveal_answer(&id, &a, &false, &f.salt(&a), &f.photo(&a), &0, &0, &0), Error::BadReveal); // other answer
    assert_err!(f.c().try_reveal_answer(&id, &a, &true, &f.b32(0), &f.photo(&a), &0, &0, &0), Error::BadReveal); // other salt
    assert_err!(f.c().try_reveal_answer(&id, &a, &true, &f.salt(&a), &f.b32(0), &0, &0, &0), Error::BadReveal); // other photo
    f.reveal(&id, &a, true);
    assert_err!(f.c().try_reveal_answer(&id, &a, &true, &f.salt(&a), &f.photo(&a), &0, &0, &0), Error::AlreadyAnswered);
    // A stranger has no slot.
    let stranger = Address::generate(&f.env);
    assert_err!(f.c().try_reveal_answer(&id, &stranger, &true, &f.salt(&a), &f.photo(&a), &0, &0, &0), Error::NotAssigned);
    assert_err!(f.c().try_seal_answer(&id, &stranger, &f.b32(1)), Error::WrongStatus);
}

#[test]
fn copying_another_checkers_seal_cannot_be_revealed() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    // B copies A's seal off the chain.
    let stolen = f.slot(&id, &a).commitment;
    f.c().seal_answer(&id, &b, &stolen);
    f.reveal(&id, &a, true);
    // Even knowing A's now-public salt and photo hash, B cannot open it: the seal names A.
    assert_err!(f.c().try_reveal_answer(&id, &b, &true, &f.salt(&a), &f.photo(&a), &0, &0, &0), Error::BadReveal);
    f.adv(46);
    f.c().advance(&id);
    assert_eq!(f.checker(&b).deposit, DEPOSIT - WRONG);
}

#[test]
fn only_a_picked_checker_can_answer() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    let outsider = f.checkers.borrow().iter().find(|c| **c != a && **c != b).unwrap().clone();
    assert_err!(f.c().try_seal_answer(&id, &outsider, &f.b32(1)), Error::NotAssigned);
    assert_err!(f.c().try_decide(&id, &a, &true, &f.b32(1), &0, &0, &0), Error::WrongStatus);
    assert_err!(f.c().try_seal_answer(&f.b32(0xEE), &a, &f.b32(1)), Error::CheckNotFound);
    f.answer_both(&id, true, false);
    let extra = f.extra(&id);
    let other = f.checkers.borrow().iter().find(|c| **c != a && **c != b && **c != extra).unwrap().clone();
    assert_err!(f.c().try_decide(&id, &other, &true, &f.b32(1), &0, &0, &0), Error::NotAssigned);
}

#[test]
fn signatures_are_required_where_they_matter() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    let seal_a = f.c().seal_hash(&id, &a, &true, &f.salt(&a), &f.photo(&a), &0, &0, &0);
    let seal_b = f.c().seal_hash(&id, &b, &true, &f.salt(&b), &f.photo(&b), &0, &0, &0);

    f.env.set_auths(&[]); // nothing is signed from here on
    assert_fails!(f.c().try_create_check(&f.requester, &f.b32(0x33), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()));
    assert_fails!(f.c().try_seal_answer(&id, &a, &seal_a));
    assert_fails!(f.c().try_deposit(&a, &U));
    assert_fails!(f.c().try_withdraw(&a, &U));
    assert_fails!(f.c().try_set_available(&a, &false));
    assert_fails!(f.c().try_set_rules(&demo_rules()));
    assert_fails!(f.c().try_set_examiner(&a));
    assert_fails!(f.c().try_withdraw_protocol_fees(&a, &1));
    assert_fails!(f.c().try_propose_upgrade(&f.b32(1)));
    assert_fails!(f.c().try_pause(&f.owner));

    f.env.mock_all_auths();
    f.c().seal_answer(&id, &a, &seal_a);
    f.c().seal_answer(&id, &b, &seal_b);
    f.env.set_auths(&[]);
    // A reveal needs no signature: knowing the salt is the proof. Time-based calls need none either.
    f.c().reveal_answer(&id, &a, &true, &f.salt(&a), &f.photo(&a), &0, &0, &0);
    f.c().reveal_answer(&id, &b, &true, &f.salt(&b), &f.photo(&b), &0, &0, &0);
    assert_eq!(f.check(&id).status, Status::Final);
    f.adv(45);
    f.c().release_stakes(&id);

    // The examiner's signature is needed to open a hidden test.
    f.env.mock_all_auths();
    let (tid, salt) = f.ask_test(true);
    f.answer_both(&tid, true, true);
    f.env.set_auths(&[]);
    assert_fails!(f.c().try_reveal_test(&tid, &true, &salt));
    f.env.mock_all_auths();
    f.c().reveal_test(&tid, &true, &salt);
    assert_eq!(f.env.auths()[0].0, f.examiner);
}

// ---------------------------------------------------------------------------
// The draw
// ---------------------------------------------------------------------------

#[test]
fn the_draw_skips_the_requester_and_anyone_off_duty_suspended_or_short_of_deposit() {
    let f = F::with(0);
    // The requester is also a checker in this zone.
    f.c().register_checker(&f.requester, &ZONE, &None, &None);
    f.c().deposit(&f.requester, &DEPOSIT);
    f.checkers.borrow_mut().push(f.requester.clone());
    let off_duty = f.add_checker(ZONE, DEPOSIT);
    f.c().set_available(&off_duty, &false);
    let short = f.add_checker(ZONE, STAKE - 1);
    let other_zone = f.add_checker(2, DEPOSIT);
    let good1 = f.add_checker(ZONE, DEPOSIT);
    // With one eligible checker there is no check.
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    let good2 = f.add_checker(ZONE, DEPOSIT);

    let mut ids = Vec::new();
    for _ in 0..8 {
        let id = f.ask();
        let (a, b) = f.pair(&id);
        for picked in [&a, &b] {
            assert!(*picked == good1 || *picked == good2, "an ineligible checker was picked");
        }
        f.answer_both(&id, true, true);
        f.adv(45);
        f.c().release_stakes(&id);
        ids.push(id);
    }
    for never in [&f.requester, &off_duty, &short, &other_zone] {
        assert_eq!(f.checker(never).reserved, 0);
        assert_eq!(f.checker(never).right, 0);
    }
    // Back on duty, it can be picked again.
    f.c().set_available(&off_duty, &true);
    f.c().set_available(&good1, &false);
    let id = f.ask();
    let (a, b) = f.pair(&id);
    assert!([a.clone(), b.clone()].contains(&off_duty) && [a, b].contains(&good2));
    ids.push(id);
    f.check_invariants(&ids);
}

#[test]
fn a_checker_whose_free_deposit_is_used_up_is_not_picked() {
    let f = F::with(0);
    // Each has room for exactly one stake.
    let a = f.add_checker(ZONE, STAKE);
    let b = f.add_checker(ZONE, STAKE);
    let id = f.ask();
    assert_eq!((f.checker(&a).reserved, f.checker(&b).reserved), (STAKE, STAKE));
    // Both are fully reserved, so a second check finds nobody.
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    // Still reserved during the hold period after the answer.
    f.answer_both(&id, true, true);
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    f.adv(45);
    f.c().release_stakes(&id);
    f.ask();
}

#[test]
fn over_many_checks_the_draw_reaches_every_checker() {
    let f = F::new();
    let mut ids = Vec::new();
    let mut first_slot: BTreeMap<u8, u32> = BTreeMap::new();
    for _ in 0..60 {
        let id = f.ask();
        let (a, b) = f.pair(&id);
        assert!(a != b);
        *first_slot.entry(f.index_of(&a)).or_insert(0) += 1;
        f.answer_both(&id, true, true);
        f.adv(45);
        f.c().release_stakes(&id);
        ids.push(id);
    }
    for a in f.checkers.borrow().iter() {
        assert!(f.checker(a).right > 0, "a checker was never picked in 60 checks");
    }
    // Not always the same checker first.
    assert!(first_slot.len() >= 3, "the first pick barely varies: {:?}", first_slot);
    f.check_invariants(&ids);
}

// ---------------------------------------------------------------------------
// Hidden tests
// ---------------------------------------------------------------------------

#[test]
fn a_hidden_test_looks_like_any_check_and_catches_two_who_agree_on_a_wrong_answer() {
    let f = F::new();
    let (id, salt) = f.ask_test(false); // the known answer is NO
    let real = f.ask();
    // Same shape on chain: nothing marks it as a test.
    let (t, r) = (f.check(&id), f.check(&real));
    assert_eq!((t.status, t.fee, t.stake, t.test_revealed), (r.status, r.fee, r.stake, r.test_revealed));

    let (a, b) = f.pair(&id);
    let (wa, wb) = (f.bal(&a), f.bal(&b));
    // Both answer yes without going. They match, so they are paid.
    f.seal(&id, &a, true);
    f.seal(&id, &b, true);
    f.reveal(&id, &a, true);
    f.reveal(&id, &b, true);
    assert_eq!(f.check(&id).answer, ANSWER_YES);
    assert_eq!((f.bal(&a) - wa, f.bal(&b) - wb), ((FEE - CUT) / 2, (FEE - CUT) / 2));
    let (da, db) = (f.checker(&a).deposit, f.checker(&b).deposit);

    f.c().reveal_test(&id, &false, &salt);

    // Each loses the whole stake for that job, to the insurance pool.
    assert_eq!((f.checker(&a).deposit, f.checker(&b).deposit), (da - STAKE, db - STAKE));
    assert_eq!((f.checker(&a).tests_failed, f.checker(&b).tests_failed), (1, 1));
    assert_eq!(f.totals().insurance, 2 * STAKE);
    let ck = f.check(&id);
    assert!(ck.test_revealed && ck.stakes_released);
    assert_eq!(f.slot(&id, &a).lost, STAKE);
    assert_err!(f.c().try_release_stakes(&id), Error::NothingToRelease);
    assert_err!(f.c().try_reveal_test(&id, &false, &salt), Error::TestAlreadyRevealed);
    f.check_invariants(&[id, real]);
}

#[test]
fn a_hidden_test_repays_the_honest_checker_who_lost_to_a_wrong_majority() {
    let f = F::new();
    let (id, salt) = f.ask_test(false);
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, false); // A went and looked
    f.seal(&id, &b, true); // B guessed
    f.reveal(&id, &a, false);
    f.reveal(&id, &b, true);
    let third = f.extra(&id);
    f.c().decide(&id, &third, &true, &f.photo(&third), &0, &0, &0); // the third sides with B

    // The wrong answer won, and the honest checker was slashed.
    assert_eq!(f.check(&id).answer, ANSWER_YES);
    let pa = f.checker(&a);
    assert_eq!((pa.deposit, pa.wrong, pa.right), (DEPOSIT - WRONG, 1, 0));
    let (db, d3) = (f.checker(&b).deposit, f.checker(&third).deposit);

    f.c().reveal_test(&id, &false, &salt);

    // B and the third fail and lose their stakes. A gets back what it lost, and its record is put right.
    assert_eq!((f.checker(&b).deposit, f.checker(&third).deposit), (db - STAKE, d3 - STAKE));
    let pa = f.checker(&a);
    assert_eq!((pa.deposit, pa.wrong, pa.right, pa.tests_passed, pa.tests_failed), (DEPOSIT, 0, 1, 1, 0));
    assert_eq!(f.slot(&id, &a).lost, 0);
    assert_eq!(f.totals().insurance, 2 * STAKE - WRONG);
    for who in [&a, &b, &third] {
        assert_eq!(f.checker(who).reserved, 0);
    }
    f.check_invariants(&[id]);
}

#[test]
fn a_hidden_test_that_everyone_passes_costs_nobody_anything() {
    let f = F::new();
    let (id, salt) = f.ask_test(true);
    let (a, b) = f.answer_both(&id, true, false);
    let third = f.extra(&id);
    f.c().decide(&id, &third, &true, &f.photo(&third), &0, &0, &0);
    let deposits = [f.checker(&a).deposit, f.checker(&b).deposit, f.checker(&third).deposit];
    f.c().reveal_test(&id, &true, &salt);
    assert_eq!(deposits, [f.checker(&a).deposit, f.checker(&b).deposit, f.checker(&third).deposit]);
    // B was wrong and already paid for it when the check settled: it fails the test with no second penalty.
    assert_eq!((f.checker(&a).tests_passed, f.checker(&third).tests_passed), (1, 1));
    assert_eq!((f.checker(&b).tests_failed, f.checker(&b).deposit), (1, DEPOSIT - WRONG));
    assert_eq!(f.totals().insurance, 0);
    f.check_invariants(&[id]);
}

#[test]
fn only_a_real_test_can_be_opened_and_only_in_time() {
    let f = F::new();
    let (id, salt) = f.ask_test(true);
    // Not before the check is final.
    assert_err!(f.c().try_reveal_test(&id, &true, &salt), Error::WrongStatus);
    f.answer_both(&id, true, true);
    assert_err!(f.c().try_reveal_test(&id, &false, &salt), Error::BadTestSeal); // not the committed answer
    assert_err!(f.c().try_reveal_test(&id, &true, &f.b32(0)), Error::BadTestSeal); // not the salt

    // A real check has a random seal: the examiner cannot turn it into a test after the fact.
    let real = f.ask();
    f.answer_both(&real, true, true);
    assert_err!(f.c().try_reveal_test(&real, &false, &salt), Error::BadTestSeal);
    assert_err!(f.c().try_reveal_test(&real, &true, &salt), Error::BadTestSeal);

    // After the hold period someone releases the stakes: too late to open the test.
    f.adv(45);
    f.c().release_stakes(&id);
    assert_err!(f.c().try_reveal_test(&id, &true, &salt), Error::TooLate);

    // A refunded check has no answers to test.
    let two = F::with(2);
    let (rid, rsalt) = two.ask_test(true);
    two.answer_both(&rid, true, false);
    assert_eq!(two.check(&rid).status, Status::Refunded);
    assert_err!(two.c().try_reveal_test(&rid, &true, &rsalt), Error::WrongStatus);
}

#[test]
fn three_failed_tests_suspend_a_checker_until_the_owner_reinstates_it() {
    let f = F::with(2);
    let (a, b) = (f.checkers.borrow()[0].clone(), f.checkers.borrow()[1].clone());
    for round in 1..=3u32 {
        let (id, salt) = f.ask_test(false);
        f.answer_both(&id, true, true);
        f.c().reveal_test(&id, &false, &salt);
        assert_eq!(f.checker(&a).tests_failed, round);
        assert_eq!(f.checker(&a).suspended, round == 3);
    }
    assert!(f.checker(&b).suspended);
    assert_eq!(f.checker(&a).deposit, DEPOSIT - 3 * STAKE);
    // Suspended means off duty: out of the zone's list, and it cannot put itself back.
    assert!(!f.checker(&a).available && !f.checker(&b).available);
    assert_eq!(f.c().get_zone(&ZONE).len(), 0);
    assert_err!(f.c().try_set_available(&a, &true), Error::Suspended);
    // Suspended checkers are not picked.
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    // But they can still take their free deposit out.
    f.c().withdraw(&a, &U);

    f.c().reinstate_checker(&a);
    f.c().reinstate_checker(&b);
    assert_eq!(f.env.auths()[0].0, f.owner);
    // The suspension is lifted and the count to the next one starts again, but the record of
    // failed tests stays, and so does what it does to the reliability score.
    let pa = f.checker(&a);
    assert_eq!((pa.suspended, pa.strikes, pa.tests_failed, pa.available), (false, 0, 3, false));
    // right 3 (it was on the winning side each time), tests_failed 3: round(100 * 4 / (3 + 6 + 2)) = 36.
    // Wiping the failed tests would have made that 80.
    assert_eq!(f.c().get_reliability(&a).0, 36);
    // Back on duty is the checker's own step.
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()),
        Error::NotEnoughCheckers
    );
    f.c().set_available(&a, &true);
    f.c().set_available(&b, &true);
    let (id, salt) = f.ask_test(false);
    f.answer_both(&id, true, true);
    f.c().reveal_test(&id, &false, &salt);
    let pa = f.checker(&a);
    assert_eq!((pa.suspended, pa.strikes, pa.tests_failed), (false, 1, 4));
    f.check_invariants(&[id]);
}

// ---------------------------------------------------------------------------
// Checker accounts
// ---------------------------------------------------------------------------

#[test]
fn checkers_register_deposit_and_withdraw() {
    let f = F::with(0);
    let a = Address::generate(&f.env);
    f.mint(&a, 50 * U);
    assert_err!(f.c().try_deposit(&a, &U), Error::CheckerNotFound);
    assert_err!(f.c().try_register_checker(&a, &0, &None, &None), Error::InvalidZone);
    f.c().register_checker(&a, &7, &None, &None);
    f.checkers.borrow_mut().push(a.clone());
    assert_err!(f.c().try_register_checker(&a, &7, &None, &None), Error::CheckerExists);
    assert_err!(f.c().try_register_checker(&a, &8, &None, &None), Error::CheckerExists);
    let p = f.checker(&a);
    assert!(p.available && !p.suspended && p.zone == 7 && p.deposit == 0);
    assert_eq!(f.c().get_zone(&7).len(), 1);

    assert_err!(f.c().try_deposit(&a, &0), Error::InvalidAmount);
    assert_err!(f.c().try_deposit(&a, &-1), Error::InvalidAmount);
    f.c().deposit(&a, &(30 * U));
    assert_eq!((f.checker(&a).deposit, f.bal(&a), f.totals().deposits), (30 * U, 20 * U, 30 * U));
    assert_err!(f.c().try_withdraw(&a, &0), Error::InvalidAmount);
    assert_err!(f.c().try_withdraw(&a, &(30 * U + 1)), Error::InsufficientUnreserved);
    f.c().withdraw(&a, &(30 * U));
    assert_eq!((f.checker(&a).deposit, f.bal(&a), f.totals().deposits), (0, 50 * U, 0));
    f.check_invariants(&[]);
}

#[test]
fn a_zone_has_a_limited_number_of_seats_and_only_checkers_on_duty_take_one() {
    let f = F::with(0);
    for _ in 0..ZONE_CAP {
        f.add_checker(3, 0);
    }
    let all: Vec<Address> = f.checkers.borrow().clone();
    let late = Address::generate(&f.env);
    assert_err!(f.c().try_register_checker(&late, &3, &None, &None), Error::ZoneFull);
    // Another zone is unaffected.
    f.add_checker(4, 0);
    assert_eq!(f.c().get_zone(&3).len(), ZONE_CAP);

    // A seat frees when someone goes off duty, and a newcomer can take it.
    f.c().set_available(&all[0], &false);
    assert_eq!(f.c().get_zone(&3).len(), ZONE_CAP - 1);
    f.c().register_checker(&late, &3, &None, &None);
    f.checkers.borrow_mut().push(late.clone());
    // The one who left cannot come back until a seat is free again.
    assert_err!(f.c().try_set_available(&all[0], &true), Error::ZoneFull);
    assert!(!f.checker(&all[0]).available);
    f.c().set_available(&all[1], &false);
    f.c().set_available(&all[0], &true);
    assert!(f.checker(&all[0]).available);
    // Going on duty twice takes one seat, and going off duty twice is harmless.
    f.c().set_available(&all[0], &true);
    f.c().set_available(&all[1], &false);
    assert_eq!(f.c().get_zone(&3).len(), ZONE_CAP);
    f.check_invariants(&[]);
}

#[test]
fn a_no_show_frees_its_seat_for_someone_else() {
    // The zone is full. One checker misses a check, and that alone makes room for a newcomer.
    let f = F::with(0);
    for _ in 0..ZONE_CAP {
        f.add_checker(ZONE, DEPOSIT);
    }
    let late = Address::generate(&f.env);
    assert_err!(f.c().try_register_checker(&late, &ZONE, &None, &None), Error::ZoneFull);
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.seal(&id, &a, true);
    f.adv(121);
    f.c().advance(&id);
    assert!(!f.checker(&b).available);
    // One left the list and nobody new joined it: the replacement was already on duty.
    assert_eq!(f.c().get_zone(&ZONE).len(), ZONE_CAP - 1);
    f.c().register_checker(&late, &ZONE, &None, &None);
    f.checkers.borrow_mut().push(late);
    assert_err!(f.c().try_set_available(&b, &true), Error::ZoneFull);
    f.check_invariants(&[id]);
}

#[test]
fn reliability_starts_at_fifty_and_follows_the_record() {
    let f = F::with(2);
    let a = f.checkers.borrow()[0].clone();
    let label = |s: &str| Symbol::new(&f.env, s);
    assert_eq!(f.c().get_reliability(&a), (50, 0, label("New")));
    for _ in 0..5 {
        let id = f.ask();
        f.answer_both(&id, true, true);
        f.adv(45);
        f.c().release_stakes(&id);
    }
    // round(100 * 6 / 7) = 86
    assert_eq!(f.c().get_reliability(&a), (86, 5, label("Fair")));
    for _ in 0..13 {
        let id = f.ask();
        f.answer_both(&id, true, true);
        f.adv(45);
        f.c().release_stakes(&id);
    }
    // round(100 * 19 / 20) = 95
    assert_eq!(f.c().get_reliability(&a), (95, 18, label("Good")));
    // A failed hidden test counts double.
    let (id, salt) = f.ask_test(false);
    f.answer_both(&id, true, true);
    f.c().reveal_test(&id, &false, &salt);
    // right 19, jobs 19, tests_failed 1: round(100 * 20 / 23) = 87
    assert_eq!(f.c().get_reliability(&a), (87, 19, label("Fair")));
    assert_err!(f.c().try_get_reliability(&Address::generate(&f.env)), Error::CheckerNotFound);
}

// ---------------------------------------------------------------------------
// Creating a check
// ---------------------------------------------------------------------------

#[test]
fn the_fee_must_be_inside_the_rules_and_the_id_unused() {
    let f = F::new();
    let mk = |fee: i128| f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &fee, &f.plain());
    assert_err!(mk(U - 1), Error::FeeOutOfRange);
    assert_err!(mk(100 * U + 1), Error::FeeOutOfRange);
    assert_err!(mk(0), Error::FeeOutOfRange);
    assert_err!(mk(-U), Error::FeeOutOfRange);
    assert!(mk(U).is_ok());
    let id = f.ask();
    assert_err!(f.c().try_create_check(&f.requester, &id, &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()), Error::CheckExists);
}

#[test]
fn the_stake_follows_the_fee() {
    let f = F::new();
    let id = f.id();
    f.c().create_check(&f.requester, &id, &ZONE, &f.b32(1), &f.b32(2), &(7 * U), &f.plain());
    assert_eq!(f.check(&id).stake, 35 * U);
    let (a, b) = f.pair(&id);
    assert_eq!((f.checker(&a).reserved, f.checker(&b).reserved), (35 * U, 35 * U));
    // A fee whose stake is more than anyone's free deposit finds nobody.
    assert_err!(
        f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &(21 * U), &f.plain()),
        Error::NotEnoughCheckers
    );
}

#[test]
fn a_rule_change_applies_to_new_checks_only() {
    let f = F::new();
    let old = f.ask();
    let mut r = demo_rules();
    r.stake_multiple = 2;
    r.protocol_fee_bps = 0;
    r.seal_window = 999;
    f.c().set_rules(&r);
    assert_eq!(f.env.auths()[0].0, f.owner);
    let new = f.ask();
    assert_eq!((f.check(&old).stake, f.check(&old).rules.seal_window), (STAKE, 120));
    assert_eq!((f.check(&new).stake, f.check(&new).deadline), (2 * FEE, T0 + 999));

    let (a, b) = f.pair(&old);
    let (wa, wb) = (f.bal(&a), f.bal(&b));
    f.answer_both(&old, true, true);
    // The old check still pays under the old cut. (A and B may also be on the new check; only wallets are compared.)
    assert_eq!(f.bal(&a) - wa + f.bal(&b) - wb, FEE - CUT);
    f.check_invariants(&[old, new]);
}

#[test]
fn rules_that_make_no_sense_are_refused() {
    let f = F::new();
    let bad: [fn(&mut Rules); 12] = [
        |r| r.min_fee = 0,
        |r| r.max_fee = r.min_fee - 1,
        |r| r.stake_multiple = 0,
        |r| r.wrong_bps = 10_001,
        |r| r.no_show_bps = r.wrong_bps + 1, // staying away must not cost more than hiding a sealed answer
        |r| r.test_fail_bps = 10_001,
        |r| r.protocol_fee_bps = 10_001,
        |r| r.seal_window = 0,
        |r| r.reveal_window = 0,
        |r| r.hold_period = 0,
        |r| r.max_checkers = 2,
        |r| r.max_failed_tests = 0,
    ];
    for change in bad {
        let mut r = demo_rules();
        change(&mut r);
        assert_fails!(f.c().try_set_rules(&r));
    }
    assert_eq!(f.c().get_rules(), demo_rules());
}

// ---------------------------------------------------------------------------
// Payments that cannot be delivered
// ---------------------------------------------------------------------------

#[test]
fn a_payment_that_cannot_be_delivered_waits_to_be_claimed() {
    let f = F::with_mock_token();
    let tok = mock_token::BlockableTokenClient::new(&f.env, &f.token);
    let id = f.ask();
    let (a, b) = f.pair(&id);
    tok.block(&a); // as if A removed its trustline
    let (wa, wb) = (f.bal(&a), f.bal(&b));
    f.answer_both(&id, true, true);

    // The check still settles. A's share waits; B is paid.
    let each = (FEE - CUT) / 2;
    assert_eq!(f.check(&id).status, Status::Final);
    assert_eq!((f.bal(&a) - wa, f.bal(&b) - wb), (0, each));
    assert_eq!((f.c().get_claimable(&a), f.totals().claimable), (each, each));
    f.check_invariants(&[id.clone()]);
    assert_fails!(f.c().try_claim(&a)); // still blocked
    tok.unblock(&a);
    assert_eq!(f.c().claim(&a), each);
    assert_eq!((f.bal(&a) - wa, f.c().get_claimable(&a), f.totals().claimable), (each, 0, 0));
    assert_err!(f.c().try_claim(&a), Error::NothingClaimable);
    f.check_invariants(&[id]);
}

#[test]
fn a_refund_that_cannot_be_delivered_waits_too() {
    let f = F::build(true, 2, demo_rules());
    let tok = mock_token::BlockableTokenClient::new(&f.env, &f.token);
    let before = f.bal(&f.requester);
    let id = f.ask();
    tok.block(&f.requester);
    f.adv(121);
    f.c().advance(&id);
    assert_eq!(f.check(&id).status, Status::Refunded);
    assert_eq!(f.c().get_claimable(&f.requester), FEE + 2 * NO_SHOW);
    tok.unblock(&f.requester);
    f.c().claim(&f.requester);
    assert_eq!(f.bal(&f.requester), before + 2 * NO_SHOW);
    f.check_invariants(&[id]);
}

// ---------------------------------------------------------------------------
// Owner powers
// ---------------------------------------------------------------------------

#[test]
fn pause_stops_new_business_but_never_a_check_in_flight() {
    let f = F::new();
    let id = f.ask();
    let (a, b) = f.pair(&id);
    f.c().pause(&f.owner);
    assert!(f.c().paused());
    assert_err!(f.c().try_create_check(&f.requester, &f.id(), &ZONE, &f.b32(1), &f.b32(2), &FEE, &f.plain()), Error::Paused);
    assert_err!(f.c().try_register_checker(&Address::generate(&f.env), &ZONE, &None, &None), Error::Paused);
    assert_err!(f.c().try_deposit(&a, &U), Error::Paused);

    // Everything that finishes a check, or lets people take their money out, still works.
    f.seal(&id, &a, true);
    f.adv(121);
    f.c().advance(&id);
    let (x, y) = f.pair(&id);
    let n = if x == a { y } else { x };
    f.seal(&id, &n, false);
    f.reveal(&id, &a, true);
    f.reveal(&id, &n, false);
    let third = f.extra(&id);
    f.c().decide(&id, &third, &true, &f.photo(&third), &0, &0, &0);
    assert_eq!(f.check(&id).status, Status::Final);
    f.adv(45);
    f.c().release_stakes(&id);
    f.c().withdraw(&b, &U);
    f.c().set_available(&b, &false);

    f.c().unpause(&f.owner);
    assert!(!f.c().paused());
    let again = f.ask();
    f.check_invariants(&[id, again]);
}

#[test]
fn only_the_owner_can_pause() {
    let f = F::new();
    let stranger = Address::generate(&f.env);
    assert_trait_err!(f.c().try_pause(&stranger), Error::NotOwner);
    f.c().pause(&f.owner);
    assert_trait_err!(f.c().try_unpause(&stranger), Error::NotOwner);
    assert!(f.c().paused());
}

#[test]
fn ownership_moves_in_two_steps_and_cannot_be_renounced() {
    let f = F::new();
    let new_owner = Address::generate(&f.env);
    assert_eq!(f.c().get_owner(), Some(f.owner.clone()));
    assert_fails!(f.c().try_accept_ownership()); // nothing offered yet
    f.c().transfer_ownership(&new_owner, &(f.env.ledger().sequence() + 100));
    assert_eq!(f.c().get_owner(), Some(f.owner.clone())); // not until accepted
    f.c().accept_ownership();
    assert_eq!(f.c().get_owner(), Some(new_owner.clone()));
    // The new owner has the powers; the old one has none.
    assert_trait_err!(f.c().try_pause(&f.owner), Error::NotOwner);
    f.c().pause(&new_owner);
    f.c().unpause(&new_owner);
    assert_trait_err!(f.c().try_renounce_ownership(), Error::OwnershipCannotBeRenounced);
    assert_eq!(f.c().get_owner(), Some(new_owner));
}

#[test]
fn the_owner_takes_protocol_fees_and_nothing_else() {
    let f = F::new();
    let id = f.ask();
    f.answer_both(&id, true, true);
    assert_eq!(f.totals().protocol_fees, CUT);
    assert_err!(f.c().try_withdraw_protocol_fees(&f.owner, &(CUT + 1)), Error::InsufficientProtocolFees);
    assert_err!(f.c().try_withdraw_protocol_fees(&f.owner, &0), Error::InvalidAmount);
    f.c().withdraw_protocol_fees(&f.owner, &CUT);
    assert_eq!((f.bal(&f.owner), f.totals().protocol_fees), (CUT, 0));
    // Deposits and locked fees are out of reach: there is nothing left to take.
    assert_err!(f.c().try_withdraw_protocol_fees(&f.owner, &1), Error::InsufficientProtocolFees);
    f.check_invariants(&[id]);
}

#[test]
fn the_examiner_can_be_replaced_by_the_owner() {
    let f = F::new();
    let new_examiner = Address::generate(&f.env);
    assert_eq!(f.c().get_examiner(), f.examiner);
    f.c().set_examiner(&new_examiner);
    assert_eq!(f.c().get_examiner(), new_examiner);
    let (id, salt) = f.ask_test(true);
    f.answer_both(&id, true, true);
    f.c().reveal_test(&id, &true, &salt);
    assert_eq!(f.env.auths()[0].0, new_examiner);
}

#[test]
fn an_upgrade_is_announced_first_and_waits_out_the_delay() {
    let f = F::new();
    let c = f.c();
    assert_eq!((c.version(), c.get_upgrade_delay(), c.get_pending_upgrade()), (3, 60, None));
    assert_err!(c.try_execute_upgrade(), Error::NoUpgradePending);
    assert_err!(c.try_cancel_upgrade(), Error::NoUpgradePending);

    let hash = f.b32(0xAB);
    c.propose_upgrade(&hash);
    let p = c.get_pending_upgrade().unwrap();
    assert_eq!((p.wasm_hash.clone(), p.executable_at), (hash.clone(), T0 + 60));
    assert_err!(c.try_propose_upgrade(&f.b32(0xCD)), Error::UpgradePending);
    f.adv(59);
    assert_err!(c.try_execute_upgrade(), Error::UpgradeNotReady);
    c.cancel_upgrade();
    assert_eq!(c.get_pending_upgrade(), None);

    // The delay only ever grows.
    assert_err!(c.try_raise_upgrade_delay(&60), Error::InvalidUpgradeDelay);
    assert_err!(c.try_raise_upgrade_delay(&10), Error::InvalidUpgradeDelay);
    c.raise_upgrade_delay(&3_600);
    c.propose_upgrade(&hash);
    assert_eq!(c.get_pending_upgrade().unwrap().executable_at, f.now() + 3_600);
}

// ---------------------------------------------------------------------------
// Hash vectors shared with the TypeScript client (packages/shared/test/golden.test.ts)
// ---------------------------------------------------------------------------

fn hex(b: &BytesN<32>) -> std::string::String {
    b.to_array().iter().map(|x| std::format!("{:02x}", x)).collect()
}

#[test]
fn golden_hashes_match_the_typescript_client() {
    let f = F::with(0);
    let id = f.b32(0x11);
    let salt = f.b32(0x22);
    let photo = f.b32(0x33);
    // The all-zero account and the all-zero contract: fixed, valid addresses.
    let account = Address::from_str(&f.env, "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF");
    let contract = Address::from_str(&f.env, "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM");
    let got = [
        hex(&f.c().seal_hash(&id, &account, &true, &salt, &photo, &0, &0, &0)),
        hex(&f.c().seal_hash(&id, &account, &false, &salt, &photo, &0, &0, &0)),
        hex(&f.c().seal_hash(&id, &contract, &true, &salt, &photo, &0, &0, &0)),
        hex(&f.c().test_seal_hash(&id, &true, &salt)),
        hex(&f.c().test_seal_hash(&id, &false, &salt)),
    ];
    assert_eq!(got, GOLDEN);

    // The same for what version 2 added: a seal that carries a location reading, the draw chain's
    // hash, and a ticket. The TypeScript client computes the same values.
    let secret = f.b32(0x44);
    let seed = f.b32(0x55);
    let link = f.b32(0x66);
    let got2 = [
        hex(&f.c().seal_hash(&id, &account, &true, &salt, &photo, &6_450_123, &3_390_456, &25)),
        hex(&f.c().seal_hash(&id, &account, &true, &salt, &photo, &-33_868_820, &151_209_290, &7)),
        hex(&f.c().chain_hash(&secret)),
        std::format!("{}", crate::ticket_of(&f.env, &id, &seed, 3, &link)),
    ];
    assert_eq!(got2, GOLDEN_V2);
}

const GOLDEN_V2: [&str; 4] = [
    "7d6b7c9c8426049dfbf3b5a6a0997190bf35764912a4fd9d89b54f0b187a27f7",
    "d4ce3d0c6a72c92b3589a8cbde1a27eb0040036a368fb0edc6a32c71d9f887de",
    "b57c8da1dbfffe379b1aec515c3c4c809ab7f37b1d033a8baf7a7976dba44159",
    "2252420769010936303",
];

const GOLDEN: [&str; 5] = [
    "cbe2fbc6e96f1aa9d9636396485db382bf45a397380fd7011e9918e0885f94d2",
    "33402e6d20763df20b5b3f9d9f269a4b6191de8f898f47ca340d0dc4715afa6b",
    "45cca45df87e039d6d7319bc6b12b98c2447b4e2357dbf8b4d5f2742f94ff501",
    "e5b2d00cadd74b1657a33c1813c708c0e8086ed7e2ed60a8c35046acfe7b1980",
    "dfa028394935c38fc26cb1ca1a0be73c81ad1496b4d84b6057b33cd2165809c6",
];

// ---------------------------------------------------------------------------
// Randomised sequences
// ---------------------------------------------------------------------------

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn chance(&mut self, percent: u64) -> bool {
        self.below(100) < percent
    }
}

/// Mixes every call in a random order, with checkers who lie, stay away or hide, hidden tests,
/// deposits and withdrawals, and checks every invariant after each step.
fn random_run(seed: u64, steps: usize, checkers: usize, rules: Rules) {
    let f = F::build(false, checkers, rules);
    let mut rng = Rng(seed);
    let mut ids: Vec<BytesN<32>> = Vec::new();
    let mut tests: BTreeMap<usize, (bool, BytesN<32>)> = BTreeMap::new();
    // (check index, checker index) -> the answer it sealed
    let mut sealed: BTreeMap<(usize, u8), bool> = BTreeMap::new();
    let mut outcomes = [0u32; 2];
    // Checks that are not completely over yet (still running, or stakes still held). Finished ones hold
    // nothing, so the per-step invariants only need to read these; the full set is checked at the end.
    let mut open: Vec<usize> = Vec::new();

    for _ in 0..steps {
        // Read each open check once per step.
        let snapshot: Vec<(usize, Check)> = open.iter().map(|k| (*k, f.check(&ids[*k]))).collect();
        open = snapshot
            .iter()
            .filter(|(_, ck)| !(matches!(ck.status, Status::Final | Status::Refunded) && ck.stakes_released))
            .map(|(k, _)| *k)
            .collect();
        let live: Vec<(usize, Check)> = snapshot
            .into_iter()
            .filter(|(_, ck)| matches!(ck.status, Status::Sealing | Status::Revealing | Status::Deciding))
            .collect();
        match rng.below(15) {
            0 | 1 => {
                // A few checks at a time, so each one gets enough attention to finish.
                if live.len() >= 4 {
                    continue;
                }
                let id = f.id();
                let fee = (1 + rng.below(4) as i128) * U;
                let is_test = rng.chance(25);
                let truth = rng.chance(50);
                let salt = f.b32(rng.below(250) as u8);
                let seal = if is_test { f.c().test_seal_hash(&id, &truth, &salt) } else { f.b32(rng.below(250) as u8) };
                if f.c().try_create_check(&f.requester, &id, &ZONE, &f.b32(3), &seal, &fee, &f.plain()).is_ok() {
                    if is_test {
                        tests.insert(ids.len(), (truth, salt));
                    }
                    open.push(ids.len());
                    ids.push(id);
                }
            }
            2..=7 => {
                // Every (check, checker) that can act right now.
                let mut can_act: Vec<(usize, Slot, Status)> = Vec::new();
                for (k, ck) in live.iter() {
                    if f.now() > ck.deadline {
                        continue;
                    }
                    for s in ck.slots.iter() {
                        let ready = match (ck.status, s.state, s.sealed_round) {
                            (Status::Sealing, SlotState::Assigned, true) => true,
                            (Status::Revealing, SlotState::Sealed, true) => true,
                            (Status::Deciding, SlotState::Assigned, false) => true,
                            _ => false,
                        };
                        if ready {
                            can_act.push((*k, s, ck.status));
                        }
                    }
                }
                if can_act.is_empty() {
                    continue;
                }
                let (k, s, status) = can_act[rng.below(can_act.len() as u64) as usize].clone();
                // Sometimes a checker just does not act: it stays away or hides its answer.
                if rng.chance(12) {
                    continue;
                }
                let id = ids[k].clone();
                let who = s.checker.clone();
                let key = (k, f.index_of(&who));
                match status {
                    Status::Sealing => {
                        // Mostly yes, sometimes not, so answers differ now and then.
                        let yes = rng.chance(75);
                        f.seal(&id, &who, yes);
                        sealed.insert(key, yes);
                    }
                    Status::Revealing => f.reveal(&id, &who, sealed[&key]),
                    _ => f.c().decide(&id, &who, &rng.chance(70), &f.photo(&who), &0, &0, &0),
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
                    // A hidden test is opened before its stakes are released, most of the time.
                    if let Some((truth, salt)) = tests.get(&k) {
                        if rng.chance(80) {
                            let _ = f.c().try_reveal_test(&ids[k], truth, salt);
                        }
                    }
                    let _ = f.c().try_release_stakes(&ids[k]);
                }
            }
            12 => {
                let who = f.checkers.borrow()[rng.below(checkers as u64) as usize].clone();
                match rng.below(5) {
                    0 | 1 => {
                        let _ = f.c().try_deposit(&who, &((1 + rng.below(60) as i128) * U));
                    }
                    2 => {
                        let _ = f.c().try_withdraw(&who, &((1 + rng.below(30) as i128) * U));
                    }
                    3 => {
                        // Refused when a suspended checker tries to go on duty.
                        let _ = f.c().try_set_available(&who, &rng.chance(80));
                    }
                    _ => {
                        if f.checker(&who).suspended {
                            f.c().reinstate_checker(&who);
                        }
                    }
                }
            }
            13 => {
                // A checker the contract took off duty comes back when it is free again.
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
    for _ in 0..40 {
        f.adv(200);
        for id in ids.iter() {
            let _ = f.c().try_advance(id);
            let _ = f.c().try_release_stakes(id);
        }
    }
    f.check_invariants(&ids);
    for id in ids.iter() {
        let ck = f.check(id);
        match ck.status {
            Status::Final => outcomes[0] += 1,
            Status::Refunded => outcomes[1] += 1,
            other => panic!("a check never ended: {:?}", other),
        }
        assert!(ck.stakes_released);
    }
    let t = f.totals();
    assert_eq!((t.active_fees, t.held), (0, 0));
    for a in f.checkers.borrow().iter() {
        assert_eq!(f.checker(a).reserved, 0, "a stake is still reserved after everything ended");
    }
    assert!(ids.len() > steps / 40, "too few checks were created to mean anything: {}", ids.len());
    assert!(!tests.is_empty(), "no hidden test was created");
    assert!(outcomes[0] > 0 && outcomes[1] > 0, "expected both final and refunded checks: {:?}", outcomes);
}

#[test]
fn random_sequences_keep_every_invariant() {
    for seed in [1u64, 42, 2026_12_25] {
        random_run(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1, 300, 6, demo_rules());
    }
}

#[test]
fn random_sequences_with_few_checkers_and_tight_rules_keep_every_invariant() {
    let mut rules = demo_rules();
    rules.max_checkers = 3;
    rules.stake_multiple = 6;
    rules.wrong_bps = 10_000;
    rules.no_show_bps = 10_000;
    rules.protocol_fee_bps = 3_333;
    rules.max_failed_tests = 2;
    for seed in [3u64, 5150] {
        random_run(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1, 300, 5, rules.clone());
    }
}

mod v2;
