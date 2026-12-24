extern crate std;

use crate::types::{ClaimantRecord, DataKey, Provider};
use crate::{
    Attestation, Error, Funding, Stray, LandedContract, LandedContractClient, Payout, PayoutRequest, Quote, Rules,
    Status,
};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger},
    token,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, Symbol, Vec as SVec,
};
use std::cell::Cell;
use std::vec::Vec;

/// One whole token (7 decimals).
const U: i128 = 10_000_000;
const T0: u64 = 1_000_000;
const FIAT: i128 = 160_000_00; // kobo
const TERMS: [u8; 32] = [7u8; 32];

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

mod mock_oracle {
    use soroban_sdk::{contract, contractimpl, Env};

    #[contract]
    pub struct MockOracle;

    #[contractimpl]
    impl MockOracle {
        pub fn set(env: Env, price: i128, updated: u64) {
            env.storage().instance().set(&1u32, &(price, updated));
        }
        pub fn price(env: Env) -> (i128, u64) {
            env.storage().instance().get(&1u32).unwrap()
        }
    }
}

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

fn demo_rules() -> Rules {
    Rules {
        primary_window: 45,
        backup_window: 60,
        proof_grace: 15,
        dispute_window: 30,
        arbiter_window: 300,
        dispute_bond_bps: 0,
        funding_window: 120,
        late_penalty_bps: 200,
        fraud_slash_bps: 2_000,
        protocol_fee_bps: 20,
        reserve_bps: 10_000,
        min_amount: U,
        max_amount: 100 * U,
    }
}

fn key(seed: u8) -> SigningKey {
    SigningKey::from_bytes(&[seed; 32])
}

struct F {
    env: Env,
    contract: Address,
    token: Address,
    mock: bool,
    admin: Address,
    arbiter: Address,
    sender: Address,
    confirmer: Address,
    pa: Address,
    pb: Address,
    pc: Address,
    attestor: SigningKey,
    ka: SigningKey,
    kb: SigningKey,
    kc: SigningKey,
    next: Cell<u8>,
    /// (T-bill token, oracle) once `enable_tbill` has run.
    tbill: std::cell::RefCell<Option<(Address, Address)>>,
}

impl F {
    fn new() -> F {
        F::build(false)
    }

    fn with_mock_token() -> F {
        F::build(true)
    }

    fn build(mock: bool) -> F {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(T0);
        let admin = Address::generate(&env);
        let arbiter = Address::generate(&env);
        let sender = Address::generate(&env);
        let confirmer = Address::generate(&env);
        let pa = Address::generate(&env);
        let pb = Address::generate(&env);
        let pc = Address::generate(&env);
        let token = if mock {
            env.register(mock_token::BlockableToken, ())
        } else {
            env.register_stellar_asset_contract_v2(admin.clone()).address()
        };
        let attestor = key(9);
        let (ka, kb, kc) = (key(1), key(2), key(3));
        let contract = env.register(
            LandedContract,
            (
                admin.clone(),
                arbiter.clone(),
                token.clone(),
                SVec::from_array(&env, [BytesN::from_array(&env, &attestor.verifying_key().to_bytes())]),
                1u32,
                demo_rules(),
                60u64,
            ),
        );
        let f = F {
            env,
            contract,
            token,
            mock,
            admin,
            arbiter,
            sender,
            confirmer,
            pa,
            pb,
            pc,
            attestor,
            ka,
            kb,
            kc,
            next: Cell::new(1),
            tbill: std::cell::RefCell::new(None),
        };
        let c = f.c();
        for (p, k) in [(&f.pa, &f.ka), (&f.pb, &f.kb), (&f.pc, &f.kc)] {
            c.add_provider(p, &BytesN::from_array(&f.env, &k.verifying_key().to_bytes()));
            f.mint(p, 1_000 * U);
            c.deposit(p, &(300 * U));
        }
        f.mint(&f.sender, 10_000 * U);
        f
    }

    fn c(&self) -> LandedContractClient<'_> {
        LandedContractClient::new(&self.env, &self.contract)
    }

    fn mint(&self, to: &Address, amount: i128) {
        if self.mock {
            mock_token::BlockableTokenClient::new(&self.env, &self.token).mint(to, &amount);
        } else {
            token::StellarAssetClient::new(&self.env, &self.token).mint(to, &amount);
        }
    }

    fn bal(&self, who: &Address) -> i128 {
        token::Client::new(&self.env, &self.token).balance(who)
    }

    /// Wallet plus deposit: a provider's total position.
    fn net(&self, p: &Address) -> i128 {
        self.bal(p) + self.c().get_provider(p).deposit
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

    fn sign<T: ToXdr + Clone>(&self, k: &SigningKey, msg: &T) -> BytesN<64> {
        let xdr: Bytes = msg.clone().to_xdr(&self.env);
        let h = self.env.crypto().sha256(&xdr).to_array();
        BytesN::from_array(&self.env, &k.sign(&h).to_bytes())
    }

    /// Accept mock T-bills (price 1.05, haircut 95%, max age 600 s).
    fn enable_tbill(&self) {
        let token = self.env.register(mock_token::BlockableToken, ());
        let oracle = self.env.register(mock_oracle::MockOracle, ());
        mock_oracle::MockOracleClient::new(&self.env, &oracle).set(&10_500_000, &self.now());
        self.c().set_tbill(&token, &oracle, &9_500, &600);
        *self.tbill.borrow_mut() = Some((token, oracle));
    }

    fn tbill_token(&self) -> Address {
        self.tbill.borrow().as_ref().unwrap().0.clone()
    }

    fn set_price(&self, price: i128, updated: u64) {
        let o = self.tbill.borrow().as_ref().unwrap().1.clone();
        mock_oracle::MockOracleClient::new(&self.env, &o).set(&price, &updated);
    }

    fn tbal(&self, who: &Address) -> i128 {
        mock_token::BlockableTokenClient::new(&self.env, &self.tbill_token()).balance(who)
    }

    /// Provider `p` posts T-bills instead of the main token: its USDC deposit is withdrawn.
    fn collateral_in_tbills(&self, p: &Address, units: i128) {
        self.c().withdraw_deposit(p, &(300 * U));
        let t = mock_token::BlockableTokenClient::new(&self.env, &self.tbill_token());
        t.mint(p, &units);
        self.c().deposit_tbill(p, &units);
    }

    /// A signature set for a 1-of-1 attestor configuration.
    fn sigv<T: ToXdr + Clone>(&self, k: &SigningKey, msg: &T) -> SVec<BytesN<64>> {
        SVec::from_array(&self.env, [self.sign(k, msg)])
    }

    fn id(&self) -> BytesN<32> {
        let n = self.next.get();
        self.next.set(n + 1);
        BytesN::from_array(&self.env, &[n; 32])
    }

    fn terms(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &TERMS)
    }

    fn request(&self, id: &BytesN<32>) -> PayoutRequest {
        PayoutRequest {
            id: id.clone(),
            confirmer: Some(self.confirmer.clone()),
            primary: self.pa.clone(),
            backup: self.pb.clone(),
            amount: 100 * U,
            fee: U,
            fiat_minor: FIAT,
            currency: Symbol::new(&self.env, "NGN"),
            terms_hash: self.terms(),
        }
    }

    fn quote(&self, req: &PayoutRequest, provider: &Address, attempt: u32) -> Quote {
        Quote {
            kind: Symbol::new(&self.env, "quote_v1"),
            network_id: self.env.ledger().network_id(),
            contract: self.contract.clone(),
            payout_id: req.id.clone(),
            provider: provider.clone(),
            attempt,
            sender: self.sender.clone(),
            amount: req.amount,
            fee: req.fee,
            fiat_minor: req.fiat_minor,
            currency: req.currency.clone(),
            terms_hash: req.terms_hash.clone(),
            expires_at: self.now() + 3_600,
        }
    }

    /// Create a standard 100 USDC payout (fee 1) from A, backed by B.
    /// Writes a provider's job counters directly, to set up a reliability tier.
    fn set_record(&self, who: &Address, delivered: u32, missed: u32, lost: u32) {
        self.env.as_contract(&self.contract, || {
            let key = DataKey::Provider(who.clone());
            let mut p: Provider = self.env.storage().persistent().get(&key).unwrap();
            p.delivered = delivered;
            p.missed = missed;
            p.disputes_lost = lost;
            self.env.storage().persistent().set(&key, &p);
        });
    }

    fn create(&self) -> BytesN<32> {
        let id = self.id();
        let req = self.request(&id);
        let (pq, bq) = (self.quote(&req, &self.pa, 0), self.quote(&req, &self.pb, 1));
        let r = self.try_create(&req, &pq, &self.sign(&self.ka, &pq), &bq, &self.sign(&self.kb, &bq));
        assert!(matches!(r, Ok(Ok(()))), "create failed: {:?}", r);
        id
    }

    fn try_create(
        &self,
        req: &PayoutRequest,
        pq: &Quote,
        psig: &BytesN<64>,
        bq: &Quote,
        bsig: &BytesN<64>,
    ) -> Result<
        Result<(), soroban_sdk::ConversionError>,
        Result<Error, soroban_sdk::InvokeError>,
    > {
        self.c().try_create_payout(&self.sender, req, pq, psig, bq, bsig)
    }

    fn payout(&self, id: &BytesN<32>) -> Payout {
        self.c().get_payout(id)
    }

    fn att(&self, id: &BytesN<32>, kind: &str) -> Attestation {
        let p = self.payout(id);
        let provider = if p.attempt == 0 { p.primary.clone() } else { p.backup.clone() };
        let paid_at = self.now().min(p.current_deadline).max(p.attempt_started_at);
        Attestation {
            kind: Symbol::new(&self.env, kind),
            network_id: self.env.ledger().network_id(),
            contract: self.contract.clone(),
            payout_id: id.clone(),
            provider,
            attempt: p.attempt,
            fiat_minor: p.fiat_minor,
            currency: p.currency.clone(),
            terms_hash: p.terms_hash.clone(),
            receipt_hash: BytesN::from_array(&self.env, &[0xAB; 32]),
            paid_at,
            expires_at: self.now() + 3_600,
        }
    }

    /// An attestation shaped like a normal one, for a payout that has no attempt yet.
    fn att_for_awaiting(&self, id: &BytesN<32>) -> Attestation {
        let p = self.payout(id);
        Attestation {
            kind: Symbol::new(&self.env, "paid_v1"),
            network_id: self.env.ledger().network_id(),
            contract: self.contract.clone(),
            payout_id: id.clone(),
            provider: p.primary.clone(),
            attempt: 0,
            fiat_minor: p.fiat_minor,
            currency: p.currency.clone(),
            terms_hash: p.terms_hash.clone(),
            receipt_hash: BytesN::from_array(&self.env, &[0xAB; 32]),
            paid_at: self.now(),
            expires_at: self.now() + 3_600,
        }
    }

    fn signed_att(&self, id: &BytesN<32>, kind: &str) -> (Attestation, SVec<BytesN<64>>) {
        let a = self.att(id, kind);
        let s = self.sigv(&self.attestor, &a);
        (a, s)
    }

    fn proof(&self, id: &BytesN<32>) {
        let (a, s) = self.signed_att(id, "paid_v1");
        self.c().submit_proof(id, &a, &s);
    }

    fn end(&self, id: &BytesN<32>) -> u64 {
        let p = self.payout(id);
        p.current_deadline + p.rules.proof_grace
    }

    fn confirm(&self, id: &BytesN<32>) {
        self.c().confirm_received(id, &self.sender);
    }

    // ----- deposit-address payouts -----------------------------------------

    fn deposit_request_parts(&self, id: &BytesN<32>) -> (PayoutRequest, Quote, Quote) {
        let req = self.request(id);
        let (pq, bq) = (self.quote(&req, &self.pa, 0), self.quote(&req, &self.pb, 1));
        (req, pq, bq)
    }

    fn try_create_deposit(
        &self,
        id: &BytesN<32>,
        deposit_id: u64,
    ) -> Result<Result<(), soroban_sdk::ConversionError>, Result<Error, soroban_sdk::InvokeError>> {
        let (req, pq, bq) = self.deposit_request_parts(id);
        self.c().try_create_deposit_payout(
            &self.sender,
            &req,
            &deposit_id,
            &pq,
            &self.sign(&self.ka, &pq),
            &bq,
            &self.sign(&self.kb, &bq),
        )
    }

    /// A deposit payout waiting for funds, under a fresh id and deposit id.
    fn create_deposit(&self) -> (BytesN<32>, u64) {
        let id = self.id();
        let deposit_id = 1_000 + self.next.get() as u64;
        let r = self.try_create_deposit(&id, deposit_id);
        assert!(matches!(r, Ok(Ok(()))), "deposit create failed: {:?}", r);
        (id, deposit_id)
    }

    fn funding(&self, id: &BytesN<32>, deposit_id: u64, tx: u8, amount: i128) -> Funding {
        Funding {
            kind: Symbol::new(&self.env, "funded_v1"),
            network_id: self.env.ledger().network_id(),
            contract: self.contract.clone(),
            payout_id: id.clone(),
            deposit_id,
            amount,
            tx_hash: BytesN::from_array(&self.env, &[tx; 32]),
            expires_at: self.now() + 3_600,
        }
    }

    fn signed_funding(&self, id: &BytesN<32>, deposit_id: u64, tx: u8) -> (Funding, SVec<BytesN<64>>) {
        let f = self.funding(id, deposit_id, tx, 101 * U);
        let s = self.sigv(&self.attestor, &f);
        (f, s)
    }

    fn stray(&self, tx: u8, amount: i128) -> Stray {
        Stray {
            kind: Symbol::new(&self.env, "stray_v1"),
            network_id: self.env.ledger().network_id(),
            contract: self.contract.clone(),
            tx_hash: BytesN::from_array(&self.env, &[tx; 32]),
            to: self.sender.clone(),
            amount,
            expires_at: self.now() + 3_600,
        }
    }

    /// Simulate a wallet paying the deposit address: tokens arrive in the contract.
    fn pay_deposit_address(&self, amount: i128) {
        self.mint(&self.contract, amount);
    }

    fn reason(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &[5u8; 32])
    }

    /// One second past the end of the current attempt (deadline plus grace).
    fn pass_end(&self, id: &BytesN<32>) {
        self.set_time(self.end(id) + 1);
    }

    fn all_providers(&self) -> [&Address; 3] {
        [&self.pa, &self.pb, &self.pc]
    }

    /// Every invariant from PRD section 8, checked against the live contract.
    fn check_invariants(&self, ids: &[BytesN<32>]) {
        self.check_invariants_with(ids, 0);
    }

    /// `stray` is the amount legitimately held in the contract beyond every
    /// bucket (a deposit that has arrived but is not yet funding or refunded).
    fn check_invariants_with(&self, ids: &[BytesN<32>], stray: i128) {
        let c = self.c();
        let t = c.get_totals();
        let held_by_contract = self.bal(&self.contract);
        let accounted =
            t.deposits + t.active_funds + t.held_penalties + t.claimable + t.protocol_fees + t.insurance + t.bonds;
        assert!(held_by_contract >= accounted, "token balance below accounted funds");
        assert_eq!(held_by_contract, accounted + stray, "unexpected unaccounted funds");
        assert_eq!(c.get_unaccounted(), stray, "unaccounted view drifted");

        let mut deposits = 0;
        let mut reserved = [0i128; 3];
        for (i, p) in self.all_providers().iter().enumerate() {
            let pr = c.get_provider(p);
            assert!(pr.reserved >= 0 && pr.reserved <= pr.deposit, "reserved out of bounds");
            deposits += pr.deposit;
            reserved[i] = pr.reserved;
        }
        assert_eq!(deposits, t.deposits, "deposit total drifted");

        let mut active = 0;
        let mut held = 0;
        let mut bonds = 0;
        let mut want_reserved = [0i128; 3];
        let mut want_reserved_t = [0i128; 3];
        let mut held_t = 0;
        for id in ids {
            let p = self.payout(id);
            let live = matches!(
                p.status,
                Status::ActivePrimary | Status::ActiveBackup | Status::ProofSubmitted | Status::Disputed
            );
            bonds += p.bond;
            if p.bond > 0 {
                assert_eq!(p.status, Status::Disputed, "a bond is only held during a dispute");
            }
            if live {
                active += p.amount + p.fee;
                held += p.held_penalty;
                held_t += p.held_penalty_t;
            } else {
                assert_eq!(p.held_penalty, 0, "terminal payout still holds a penalty");
                assert!(!p.primary_reserved && !p.backup_reserved, "terminal payout still reserves");
            }
            let (a_bps, b_bps) = c.get_payout_reserve_bps(id);
            for (flag, who, in_t, units, bps) in [
                (p.primary_reserved, &p.primary, p.primary_tbill, p.primary_res_t, a_bps),
                (p.backup_reserved, &p.backup, p.backup_tbill, p.backup_res_t, b_bps),
            ] {
                let r = p.amount * bps as i128 / 10_000;
                if flag {
                    let idx = self.all_providers().iter().position(|a| *a == who).unwrap();
                    if in_t {
                        want_reserved_t[idx] += units;
                    } else {
                        want_reserved[idx] += r;
                    }
                }
            }
        }
        assert_eq!(active, t.active_funds, "active funds drifted");
        assert_eq!(held, t.held_penalties, "held penalties drifted");
        assert_eq!(held_t, t.tbill_held, "held T-bill penalties drifted");
        // The T-bill token has its own exact accounting.
        if self.tbill.borrow().is_some() {
            let mut dep_t = 0;
            let mut res_t = [0i128; 3];
            for (i, p) in self.all_providers().iter().enumerate() {
                let pr = c.get_provider(p);
                assert!(pr.tbill_reserved >= 0 && pr.tbill_reserved <= pr.tbill_deposit, "T-bill reserve out of bounds");
                dep_t += pr.tbill_deposit;
                res_t[i] = pr.tbill_reserved;
            }
            assert_eq!(dep_t, t.tbill_deposits, "T-bill deposit total drifted");
            assert_eq!(res_t, want_reserved_t, "T-bill reserves drifted");
            assert_eq!(
                self.tbal(&self.contract),
                t.tbill_deposits + t.tbill_held + t.tbill_claimable + t.tbill_insurance,
                "T-bill token balance does not match its buckets"
            );
        }
        assert_eq!(bonds, t.bonds, "bonds drifted");
        assert_eq!(reserved, want_reserved, "reserves drifted");
    }
}

// ---------------------------------------------------------------------------
// Worked examples (PRD section 7). Exact figures, in base units.
// ---------------------------------------------------------------------------

struct Snap {
    sender: i128,
    a: i128,
    b: i128,
}

fn snap(f: &F) -> Snap {
    Snap { sender: f.bal(&f.sender), a: f.net(&f.pa), b: f.net(&f.pb) }
}

#[test]
fn example_1_a_delivers() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.confirm(&id);
    let t = f.c().get_totals();
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U); // sender gets 0 back
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000); // +100.80
    assert_eq!(f.net(&f.pb) - s.b, 0);
    assert_eq!(t.protocol_fees, 2_000_000); // +0.20
    assert_eq!(t.insurance, 0);
    assert_eq!(f.payout(&id).status, Status::Settled);
    f.check_invariants(&[id]);
}

#[test]
fn example_2_a_fails_b_delivers() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    assert_eq!(f.payout(&id).status, Status::ActiveBackup);
    f.proof(&id);
    f.confirm(&id);
    let t = f.c().get_totals();
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U);
    assert_eq!(f.net(&f.pa) - s.a, -2 * U); // -2.00
    assert_eq!(f.net(&f.pb) - s.b, 1_028_000_000); // +102.80
    assert_eq!(t.protocol_fees, 2_000_000);
    assert_eq!(t.insurance, 0);
    f.check_invariants(&[id]);
}

#[test]
fn example_3_both_fail() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    f.pass_end(&id);
    f.c().refund_expired(&id);
    let t = f.c().get_totals();
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U + 105 * U); // +105.00 back
    assert_eq!(f.net(&f.pa) - s.a, -2 * U);
    assert_eq!(f.net(&f.pb) - s.b, -2 * U);
    assert_eq!(t.protocol_fees, 0);
    assert_eq!(t.insurance, 0);
    assert_eq!(f.payout(&id).status, Status::Refunded);
    f.check_invariants(&[id]);
}

#[test]
fn example_4_a_loses_a_dispute() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    f.c().resolve_dispute(&id, &false);
    let t = f.c().get_totals();
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U + 101 * U); // +101.00 back
    assert_eq!(f.net(&f.pa) - s.a, -20 * U); // -20.00
    assert_eq!(f.net(&f.pb) - s.b, 0);
    assert_eq!(t.protocol_fees, 0);
    assert_eq!(t.insurance, 20 * U); // +20.00 insurance
    assert_eq!(f.c().get_provider(&f.pa).disputes_lost, 1);
    f.check_invariants(&[id]);
}

#[test]
fn example_5_a_fails_b_loses_a_dispute() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    f.c().resolve_dispute(&id, &false);
    let t = f.c().get_totals();
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U + 103 * U); // +103.00 back
    assert_eq!(f.net(&f.pa) - s.a, -2 * U);
    assert_eq!(f.net(&f.pb) - s.b, -20 * U);
    assert_eq!(t.insurance, 20 * U);
    f.check_invariants(&[id]);
}

#[test]
fn example_6_bad_destination() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    let (a, sig) = f.signed_att(&id, "bad_dest_v1");
    f.c().report_bad_destination(&id, &a, &sig);
    let t = f.c().get_totals();
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U + 101 * U); // +101.00 back
    assert_eq!(f.net(&f.pa) - s.a, 0);
    assert_eq!(f.net(&f.pb) - s.b, 0);
    assert_eq!(t.protocol_fees, 0);
    assert_eq!(t.insurance, 0);
    assert_eq!(f.payout(&id).status, Status::Refunded);
    f.check_invariants(&[id]);
}

#[test]
fn bad_destination_after_failover_returns_a_penalty() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    assert_eq!(f.net(&f.pa) - s.a, -2 * U);
    let (a, sig) = f.signed_att(&id, "bad_dest_v1");
    f.c().report_bad_destination(&id, &a, &sig);
    // The miss was not A's fault: the penalty goes back to A.
    assert_eq!(f.net(&f.pa) - s.a, 0);
    assert_eq!(f.c().get_provider(&f.pa).missed, 0);
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U + 101 * U);
    f.check_invariants(&[id]);
}

#[test]
fn dispute_won_by_provider_settles_normally() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.confirmer, &f.reason());
    f.c().resolve_dispute(&id, &true);
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000);
    assert_eq!(f.c().get_provider(&f.pa).disputes_lost, 0);
    f.check_invariants(&[id]);
}

#[test]
fn arbiter_silence_favours_the_provider() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    assert_err!(f.c().try_resolve_timeout(&id), Error::TooEarly);
    let p = f.payout(&id);
    f.set_time(p.arbiter_deadline + 1);
    assert_err!(f.c().try_resolve_dispute(&id, &false), Error::TooLate);
    f.c().resolve_timeout(&id);
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000);
    assert_eq!(f.payout(&id).status, Status::Settled);
    f.check_invariants(&[id]);
}

#[test]
fn finalize_after_dispute_window() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    assert_err!(f.c().try_finalize(&id), Error::TooEarly);
    let d = f.payout(&id).dispute_deadline;
    f.set_time(d); // exactly at the deadline: still disputable, not finalizable
    assert_err!(f.c().try_finalize(&id), Error::TooEarly);
    f.set_time(d + 1);
    assert_err!(f.c().try_open_dispute(&id, &f.sender, &f.reason()), Error::TooLate);
    f.c().finalize(&id);
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000);
    f.check_invariants(&[id]);
}

#[test]
fn protocol_fee_is_capped_by_the_fee() {
    // fee 0.1 < 0.2% of 100: protocol fee = min(fee, cap) = fee
    let f = F::new();
    let id = f.id();
    let mut req = f.request(&id);
    req.fee = U / 10;
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    let r = f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq));
    assert!(matches!(r, Ok(Ok(()))));
    f.proof(&id);
    f.confirm(&id);
    assert_eq!(f.c().get_totals().protocol_fees, U / 10);
    f.check_invariants(&[id]);
}

// ---------------------------------------------------------------------------
// State machine: every row of the table, and every invalid move
// ---------------------------------------------------------------------------

#[test]
fn row_create_payout_makes_active_primary() {
    let f = F::new();
    let id = f.create();
    let p = f.payout(&id);
    assert_eq!(p.status, Status::ActivePrimary);
    assert_eq!(p.attempt, 0);
    assert_eq!(p.current_deadline, T0 + 45);
    assert_eq!(f.c().get_provider(&f.pa).reserved, 100 * U);
    assert_eq!(f.c().get_provider(&f.pb).reserved, 100 * U);
    assert_eq!(f.bal(&f.contract), 900 * U + 101 * U);
}

#[test]
fn row_proof_from_either_active_state() {
    let f = F::new();
    let id = f.create();
    f.proof(&id);
    let p = f.payout(&id);
    assert_eq!(p.status, Status::ProofSubmitted);
    assert_eq!(p.dispute_deadline, f.now() + 30);
    // B's reserve is released when A proves delivery.
    assert_eq!(f.c().get_provider(&f.pb).reserved, 0);
    assert_eq!(f.c().get_provider(&f.pa).reserved, 100 * U);

    let id2 = f.create();
    f.pass_end(&id2);
    f.c().fail_over(&id2);
    f.proof(&id2);
    assert_eq!(f.payout(&id2).status, Status::ProofSubmitted);
    f.check_invariants(&[id, id2]);
}

#[test]
fn row_fail_over_and_refund_expired_need_time() {
    let f = F::new();
    let id = f.create();
    assert_err!(f.c().try_fail_over(&id), Error::TooEarly);
    assert_err!(f.c().try_refund_expired(&id), Error::WrongStatus);
    f.pass_end(&id);
    f.c().fail_over(&id);
    let p = f.payout(&id);
    assert_eq!(p.attempt, 1);
    assert_eq!(p.attempt_started_at, f.now());
    assert_eq!(p.current_deadline, f.now() + 60);
    assert_eq!(p.held_penalty, 2 * U);
    assert_err!(f.c().try_fail_over(&id), Error::WrongStatus);
    assert_err!(f.c().try_refund_expired(&id), Error::TooEarly);
    f.pass_end(&id);
    f.c().refund_expired(&id);
    assert_eq!(f.payout(&id).status, Status::Refunded);
    f.check_invariants(&[id]);
}

#[test]
fn terminal_states_are_final() {
    let f = F::new();
    let settled = f.create();
    f.proof(&settled);
    f.confirm(&settled);
    let refunded = f.create();
    let (a, s) = f.signed_att(&refunded, "bad_dest_v1");
    f.c().report_bad_destination(&refunded, &a, &s);

    for id in [&settled, &refunded] {
        let (pa, ps) = f.signed_att(id, "paid_v1");
        assert_fails!(f.c().try_submit_proof(id, &pa, &ps));
        assert_fails!(f.c().try_report_bad_destination(id, &pa, &ps));
        assert_err!(f.c().try_fail_over(id), Error::WrongStatus);
        assert_err!(f.c().try_refund_expired(id), Error::WrongStatus);
        assert_err!(f.c().try_confirm_received(id, &f.sender), Error::WrongStatus);
        assert_err!(f.c().try_open_dispute(id, &f.sender, &f.reason()), Error::WrongStatus);
        assert_err!(f.c().try_finalize(id), Error::WrongStatus);
        assert_err!(f.c().try_resolve_dispute(id, &true), Error::WrongStatus);
        assert_err!(f.c().try_resolve_timeout(id), Error::WrongStatus);
        f.adv(100_000);
        assert_err!(f.c().try_finalize(id), Error::WrongStatus);
    }
    f.check_invariants(&[settled, refunded]);
}

#[test]
fn confirmation_requires_proof_and_the_right_caller() {
    let f = F::new();
    let id = f.create();
    // Not before proof: a late payment from A must not be mistaken for B's.
    assert_err!(f.c().try_confirm_received(&id, &f.sender), Error::WrongStatus);
    assert_err!(f.c().try_open_dispute(&id, &f.sender, &f.reason()), Error::WrongStatus);
    f.proof(&id);
    let stranger = Address::generate(&f.env);
    assert_err!(f.c().try_confirm_received(&id, &stranger), Error::NotParty);
    assert_err!(f.c().try_open_dispute(&id, &stranger, &f.reason()), Error::NotParty);
    f.c().confirm_received(&id, &f.confirmer); // the named confirmer may confirm
    assert_eq!(f.payout(&id).status, Status::Settled);
}

#[test]
fn only_the_arbiter_resolves() {
    let f = F::new();
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    f.env.set_auths(&[]); // no auth mocked: the arbiter's signature is required
    assert_fails!(f.c().try_resolve_dispute(&id, &false));
    f.env.mock_all_auths();
    f.c().resolve_dispute(&id, &false);
}

// ---------------------------------------------------------------------------
// Time boundaries
// ---------------------------------------------------------------------------

#[test]
fn at_exactly_end_proof_works_and_failover_fails() {
    let f = F::new();
    let id = f.create();
    f.set_time(f.end(&id));
    assert_err!(f.c().try_fail_over(&id), Error::TooEarly);
    f.proof(&id); // paid_at is capped at current_deadline, inside the window
    assert_eq!(f.payout(&id).status, Status::ProofSubmitted);
}

#[test]
fn one_second_after_end_failover_works_and_proof_fails() {
    let f = F::new();
    let id = f.create();
    let (a, s) = f.signed_att(&id, "paid_v1");
    f.set_time(f.end(&id) + 1);
    assert_err!(f.c().try_submit_proof(&id, &a, &s), Error::TooLate);
    f.c().fail_over(&id);
    assert_eq!(f.payout(&id).status, Status::ActiveBackup);
}

#[test]
fn backup_boundary_is_the_same() {
    let f = F::new();
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    f.set_time(f.end(&id));
    assert_err!(f.c().try_refund_expired(&id), Error::TooEarly);
    let (a, s) = f.signed_att(&id, "paid_v1");
    f.c().submit_proof(&id, &a, &s);
    // And the reverse on a second payout.
    let id2 = f.create();
    f.pass_end(&id2);
    f.c().fail_over(&id2);
    let (a2, s2) = f.signed_att(&id2, "paid_v1");
    f.pass_end(&id2);
    assert_err!(f.c().try_submit_proof(&id2, &a2, &s2), Error::TooLate);
    f.c().refund_expired(&id2);
}

#[test]
fn payment_in_the_grace_period_does_not_count() {
    // paid_at must be <= current_deadline. The grace is only for getting
    // the proof on chain.
    let f = F::new();
    let id = f.create();
    let p = f.payout(&id);
    let mut a = f.att(&id, "paid_v1");
    a.paid_at = p.current_deadline + 1;
    let s = f.sigv(&f.attestor, &a);
    f.set_time(p.current_deadline + 2);
    assert_err!(f.c().try_submit_proof(&id, &a, &s), Error::PaidAtOutOfRange);
}

#[test]
fn a_late_transfer_from_a_cannot_prove_b() {
    let f = F::new();
    let id = f.create();
    f.pass_end(&id);
    let stale = f.att(&id, "paid_v1");
    let stale_sig = f.sigv(&f.attestor, &stale);
    f.c().fail_over(&id);
    assert_err!(f.c().try_submit_proof(&id, &stale, &stale_sig), Error::BadAttestation);
    // Even with the attempt rewritten, paid_at predates B's attempt.
    let mut forged = stale.clone();
    forged.attempt = 1;
    forged.provider = f.pb.clone();
    let forged_sig = f.sigv(&f.attestor, &forged);
    assert_err!(f.c().try_submit_proof(&id, &forged, &forged_sig), Error::PaidAtOutOfRange);
}

// ---------------------------------------------------------------------------
// Signatures: quotes and attestations
// ---------------------------------------------------------------------------

fn expect_create_err(f: &F, req: &PayoutRequest, pq: &Quote, bq: &Quote, expect: Error) {
    let r = f.try_create(req, pq, &f.sign(&f.ka, pq), bq, &f.sign(&f.kb, bq));
    assert_err!(r, expect);
}

#[test]
fn create_rejects_every_wrong_quote_term() {
    let f = F::new();
    let id = f.id();
    let req = f.request(&id);
    let good_p = f.quote(&req, &f.pa, 0);
    let good_b = f.quote(&req, &f.pb, 1);

    let mut q = good_p.clone();
    q.kind = Symbol::new(&f.env, "quote_v2");
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.network_id = BytesN::from_array(&f.env, &[1u8; 32]);
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.contract = Address::generate(&f.env);
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.payout_id = BytesN::from_array(&f.env, &[99u8; 32]);
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.provider = f.pb.clone();
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.attempt = 1;
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.sender = f.confirmer.clone();
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.amount += 1;
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.fee += 1;
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.fiat_minor += 1;
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.currency = Symbol::new(&f.env, "KES");
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    let mut q = good_p.clone();
    q.terms_hash = BytesN::from_array(&f.env, &[8u8; 32]);
    expect_create_err(&f, &req, &q, &good_b, Error::BadQuote);

    // A backup quote that disagrees is rejected too.
    let mut b = good_b.clone();
    b.fiat_minor -= 1;
    let r = f.try_create(&req, &good_p, &f.sign(&f.ka, &good_p), &b, &f.sign(&f.kb, &b));
    assert_err!(r, Error::BadQuote);

    // Expired quote.
    let mut q = good_p.clone();
    q.expires_at = f.now();
    expect_create_err(&f, &req, &q, &good_b, Error::QuoteExpired);

    // Right terms, wrong signer.
    let r = f.try_create(&req, &good_p, &f.sign(&f.kc, &good_p), &good_b, &f.sign(&f.kb, &good_b));
    assert_fails!(r);
    // Right terms, signature over different content.
    let mut tampered = good_p.clone();
    tampered.fee += 5;
    let r = f.try_create(&req, &good_p, &f.sign(&f.ka, &tampered), &good_b, &f.sign(&f.kb, &good_b));
    assert_fails!(r);

    // Nothing was created by any failed attempt.
    assert_err!(f.c().try_get_payout(&id), Error::PayoutNotFound);
    assert_eq!(f.c().get_totals().active_funds, 0);
    // The honest one still works.
    let r = f.try_create(&req, &good_p, &f.sign(&f.ka, &good_p), &good_b, &f.sign(&f.kb, &good_b));
    assert!(matches!(r, Ok(Ok(()))));
}

#[test]
fn attestations_with_any_wrong_field_are_rejected() {
    let f = F::new();
    let id = f.create();
    let good = f.att(&id, "paid_v1");
    let check = |a: Attestation, signer: &SigningKey, expect: Option<Error>| {
        let s = f.sigv(signer, &a);
        let r = f.c().try_submit_proof(&id, &a, &s);
        match expect {
            Some(e) => assert_err!(r, e),
            None => assert_fails!(r),
        }
    };
    let bad = Some(Error::BadAttestation);
    let mut a = good.clone();
    a.kind = Symbol::new(&f.env, "bad_dest_v1");
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.network_id = BytesN::from_array(&f.env, &[2u8; 32]);
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.contract = Address::generate(&f.env);
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.payout_id = BytesN::from_array(&f.env, &[77u8; 32]);
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.provider = f.pb.clone();
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.attempt = 1;
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.fiat_minor += 1;
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.currency = Symbol::new(&f.env, "GHS");
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.terms_hash = BytesN::from_array(&f.env, &[1u8; 32]);
    check(a, &f.attestor, bad);
    let mut a = good.clone();
    a.expires_at = f.now();
    check(a, &f.attestor, Some(Error::AttestationExpired));
    let mut a = good.clone();
    a.paid_at = T0 - 1;
    check(a, &f.attestor, Some(Error::PaidAtOutOfRange));
    // A provider cannot sign its own attestation, nor can anyone else.
    check(good.clone(), &f.ka, None);
    check(good.clone(), &key(77), None);
    assert_eq!(f.payout(&id).status, Status::ActivePrimary);
    // The honest one works.
    let s = f.sigv(&f.attestor, &good);
    f.c().submit_proof(&id, &good, &s);
}

#[test]
fn only_the_active_provider_may_submit_proof() {
    let f = F::new();
    let id = f.create();
    let (a, s) = f.signed_att(&id, "paid_v1");
    f.env.set_auths(&[]);
    assert_fails!(f.c().try_submit_proof(&id, &a, &s));
}

#[test]
fn replayed_proof_is_rejected() {
    let f = F::new();
    let id = f.create();
    let (a, s) = f.signed_att(&id, "paid_v1");
    f.c().submit_proof(&id, &a, &s);
    assert_err!(f.c().try_submit_proof(&id, &a, &s), Error::WrongStatus);
}

// ---------------------------------------------------------------------------
// create_payout checks
// ---------------------------------------------------------------------------

#[test]
fn create_payout_input_checks() {
    let f = F::new();
    let go = |edit: &dyn Fn(&mut PayoutRequest)| {
        let id = f.id();
        let mut req = f.request(&id);
        edit(&mut req);
        let (pq, bq) = (f.quote(&req, &req.primary, 0), f.quote(&req, &req.backup, 1));
        let keyfor = |a: &Address| if *a == f.pa { &f.ka } else if *a == f.pb { &f.kb } else { &f.kc };
        f.try_create(&req, &pq, &f.sign(keyfor(&req.primary), &pq), &bq, &f.sign(keyfor(&req.backup), &bq))
    };
    assert_err!(go(&|r| r.backup = r.primary.clone()), Error::SamePrimaryBackup);
    assert_err!(go(&|r| r.amount = U - 1), Error::AmountOutOfRange);
    assert_err!(go(&|r| r.amount = 100 * U + 1), Error::AmountOutOfRange);
    assert_err!(go(&|r| r.fee = -1), Error::InvalidFee);
    assert_err!(go(&|r| r.fiat_minor = 0), Error::InvalidFiatAmount);
    assert_err!(go(&|r| r.primary = Address::generate(&f.env)), Error::ProviderNotFound);
    // Boundaries are inclusive.
    assert!(matches!(go(&|r| r.amount = U), Ok(Ok(()))));
    assert!(matches!(go(&|r| r.amount = 100 * U), Ok(Ok(()))));
    // A provider cannot be its own sender.
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    f.mint(&f.pa, 1_000 * U);
    let r = f.c().try_create_payout(&f.pa, &req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq));
    assert_err!(r, Error::ProviderIsSender);
}

#[test]
fn duplicate_ids_are_rejected_even_after_settlement() {
    let f = F::new();
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    let (ps, bs) = (f.sign(&f.ka, &pq), f.sign(&f.kb, &bq));
    assert!(matches!(f.try_create(&req, &pq, &ps, &bq, &bs), Ok(Ok(()))));
    assert_err!(f.try_create(&req, &pq, &ps, &bq, &bs), Error::PayoutExists);
    f.proof(&id);
    f.confirm(&id);
    assert_err!(f.try_create(&req, &pq, &ps, &bq, &bs), Error::PayoutExists);
}

#[test]
fn inactive_providers_cannot_be_chosen() {
    let f = F::new();
    f.c().set_provider_active(&f.pa, &false);
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert_err!(
        f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)),
        Error::ProviderInactive
    );
}

// ---------------------------------------------------------------------------
// Deposits and reserves
// ---------------------------------------------------------------------------

#[test]
fn reserved_deposit_cannot_be_withdrawn_and_capacity_is_capped() {
    let f = F::new();
    let c = f.c();
    let a = f.create();
    // A holds 300, 100 reserved: 200 free.
    assert_err!(c.try_withdraw_deposit(&f.pa, &(200 * U + 1)), Error::InsufficientUnreserved);
    let b = f.create();
    let d = f.create();
    // Three payouts reserve all 300 of A's deposit: a fourth is refused.
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert_err!(
        f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)),
        Error::InsufficientDeposit
    );
    assert_err!(c.try_withdraw_deposit(&f.pa, &1), Error::InsufficientUnreserved);
    // Settle one; its reserve frees up.
    f.proof(&a);
    f.confirm(&a);
    c.withdraw_deposit(&f.pa, &(100 * U));
    assert_eq!(c.get_provider(&f.pa).deposit, 200 * U + 1_008_000_000 * 0 + 0);
    f.check_invariants(&[a, b, d]);
}

#[test]
fn deposits_and_withdrawals_move_real_tokens() {
    let f = F::new();
    let before = f.bal(&f.pc);
    f.c().deposit(&f.pc, &(50 * U));
    assert_eq!(f.bal(&f.pc), before - 50 * U);
    f.c().withdraw_deposit(&f.pc, &(350 * U));
    assert_eq!(f.bal(&f.pc), before + 300 * U);
    assert_err!(f.c().try_withdraw_deposit(&f.pc, &1), Error::InsufficientUnreserved);
    assert_err!(f.c().try_deposit(&f.pc, &0), Error::InvalidAmount);
    f.check_invariants(&[]);
}

// ---------------------------------------------------------------------------
// Pause
// ---------------------------------------------------------------------------

#[test]
fn pause_blocks_only_creation_and_deposit() {
    let f = F::new();
    let c = f.c();
    // Four live payouts at 100% reserve need more than the default deposit.
    c.deposit(&f.pa, &(100 * U));
    c.deposit(&f.pb, &(100 * U));
    let live = f.create(); // proof -> dispute -> resolve
    let to_fail = f.create(); // fail_over -> refund
    let to_settle = f.create();
    let to_final = f.create();
    c.pause(&f.admin);
    assert!(c.is_paused());

    // Blocked.
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert_err!(
        f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)),
        Error::Paused
    );
    assert_err!(c.try_deposit(&f.pc, &U), Error::Paused);

    // Everything else keeps working.
    f.proof(&live);
    c.open_dispute(&live, &f.sender, &f.reason());
    c.resolve_dispute(&live, &true);

    f.proof(&to_settle);
    f.confirm(&to_settle);

    f.proof(&to_final);
    f.set_time(f.payout(&to_final).dispute_deadline + 1);
    c.finalize(&to_final);

    f.pass_end(&to_fail);
    c.fail_over(&to_fail);
    f.pass_end(&to_fail);
    c.refund_expired(&to_fail);

    c.withdraw_deposit(&f.pc, &(300 * U));
    c.unpause(&f.admin);
    assert!(!c.is_paused());
    f.check_invariants(&[live, to_fail, to_settle, to_final]);
}

// ---------------------------------------------------------------------------
// Failed token transfers
// ---------------------------------------------------------------------------

#[test]
fn removed_trustline_makes_a_claimable_balance_and_does_not_trap() {
    let f = F::with_mock_token();
    let id = f.create();
    f.proof(&id);
    // A loses its trustline before being paid.
    mock_token::BlockableTokenClient::new(&f.env, &f.token).block(&f.pa);
    let before = f.bal(&f.pa);
    f.confirm(&id); // must not fail
    assert_eq!(f.payout(&id).status, Status::Settled);
    assert_eq!(f.bal(&f.pa), before);
    assert_eq!(f.c().get_claimable(&f.pa), 1_008_000_000);
    assert_eq!(f.c().get_totals().claimable, 1_008_000_000);
    f.check_invariants(&[id.clone()]);
    // Still blocked: pull fails, claim is kept.
    assert_fails!(f.c().try_withdraw_claimable(&f.pa));
    assert_eq!(f.c().get_claimable(&f.pa), 1_008_000_000);
    // Trustline restored: the owner can withdraw once.
    mock_token::BlockableTokenClient::new(&f.env, &f.token).unblock(&f.pa);
    assert_eq!(f.c().withdraw_claimable(&f.pa), 1_008_000_000);
    assert_eq!(f.bal(&f.pa), before + 1_008_000_000);
    assert_err!(f.c().try_withdraw_claimable(&f.pa), Error::NothingClaimable);
    f.check_invariants(&[id]);
}

#[test]
fn blocked_sender_refund_becomes_claimable() {
    let f = F::with_mock_token();
    let id = f.create();
    let (a, s) = f.signed_att(&id, "bad_dest_v1");
    mock_token::BlockableTokenClient::new(&f.env, &f.token).block(&f.sender);
    f.c().report_bad_destination(&id, &a, &s);
    assert_eq!(f.c().get_claimable(&f.sender), 101 * U);
    f.check_invariants(&[id]);
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

#[test]
fn rules_changes_never_touch_live_payouts() {
    let f = F::new();
    let id = f.create();
    let mut r = demo_rules();
    r.primary_window = 5;
    r.late_penalty_bps = 500;
    f.c().set_rules(&r);
    let p = f.payout(&id);
    assert_eq!(p.rules.primary_window, 45);
    assert_eq!(p.rules.late_penalty_bps, 200);
    f.pass_end(&id);
    f.c().fail_over(&id);
    assert_eq!(f.payout(&id).held_penalty, 2 * U); // 2%, not 5%
}

#[test]
fn invalid_rules_are_refused() {
    let f = F::new();
    let mut r = demo_rules();
    r.reserve_bps = 100; // below the fraud slash it must cover
    assert_fails!(f.c().try_set_rules(&r));
    let mut r = demo_rules();
    r.min_amount = 0;
    assert_fails!(f.c().try_set_rules(&r));
    let mut r = demo_rules();
    r.protocol_fee_bps = 10_001;
    assert_fails!(f.c().try_set_rules(&r));
}

#[test]
fn ownership_transfer_is_two_step() {
    let f = F::new();
    let new_admin = Address::generate(&f.env);
    let live_until = f.env.ledger().sequence() + 100;
    assert_eq!(f.c().get_owner(), Some(f.admin.clone()));
    // Nothing is pending yet.
    assert_fails!(f.c().try_accept_ownership());
    f.c().transfer_ownership(&new_admin, &live_until);
    // Proposing changes nothing until the new owner accepts.
    assert_eq!(f.c().get_admin(), f.admin);
    f.c().accept_ownership();
    assert_eq!(f.c().get_admin(), new_admin);
    assert_eq!(f.c().get_owner(), Some(new_admin));
}

#[test]
fn an_offer_of_ownership_expires() {
    let f = F::new();
    let new_admin = Address::generate(&f.env);
    let seq = f.env.ledger().sequence();
    f.c().transfer_ownership(&new_admin, &(seq + 5));
    f.env.ledger().set_sequence_number(seq + 6);
    assert_fails!(f.c().try_accept_ownership());
    assert_eq!(f.c().get_admin(), f.admin);
}

#[test]
fn ownership_cannot_be_renounced() {
    let f = F::new();
    assert_trait_err!(f.c().try_renounce_ownership(), Error::OwnershipCannotBeRenounced);
    assert_eq!(f.c().get_owner(), Some(f.admin.clone()));
}

#[test]
fn only_the_owner_can_pause_and_unpause_and_a_double_pause_is_refused() {
    let f = F::new();
    let stranger = Address::generate(&f.env);
    assert_trait_err!(f.c().try_pause(&stranger), Error::NotOwner);
    assert!(!f.c().paused());
    f.c().pause(&f.admin);
    assert!(f.c().paused() && f.c().is_paused());
    assert_fails!(f.c().try_pause(&f.admin)); // OpenZeppelin refuses pausing twice
    assert_trait_err!(f.c().try_unpause(&stranger), Error::NotOwner);
    f.c().unpause(&f.admin);
    assert!(!f.c().paused());
    assert_fails!(f.c().try_unpause(&f.admin));
}

#[test]
fn a_new_owner_takes_over_pausing() {
    let f = F::new();
    let new_admin = Address::generate(&f.env);
    f.c().transfer_ownership(&new_admin, &(f.env.ledger().sequence() + 100));
    f.c().accept_ownership();
    assert_trait_err!(f.c().try_pause(&f.admin), Error::NotOwner);
    f.c().pause(&new_admin);
    assert!(f.c().is_paused());
}

/// Puts the contract in the state a version 1 or 2 deployment has after upgrading to this code:
/// legacy admin keys, no OpenZeppelin owner. The legacy pause flag is stored under the same key
/// OpenZeppelin uses, so it needs no setup beyond writing `DataKey::Paused`.
fn make_legacy(f: &F, paused: bool) {
    f.env.as_contract(&f.contract, || {
        stellar_access::ownable::renounce_ownership(&f.env);
        let s = f.env.storage().instance();
        s.set(&DataKey::Admin, &f.admin);
        s.set(&DataKey::PendingAdmin, &Address::generate(&f.env));
        s.set(&DataKey::Paused, &paused);
    });
}

#[test]
fn an_upgraded_contract_works_with_its_legacy_admin_until_migrated() {
    let f = F::new();
    make_legacy(&f, false);
    assert_eq!(f.c().get_owner(), None);
    assert_eq!(f.c().get_admin(), f.admin);
    // Admin-only calls already work, using the legacy admin.
    f.c().set_rules(&demo_rules());
}

#[test]
fn the_legacy_pause_flag_is_openzeppelins_pause_flag() {
    // Versions 1 and 2 wrote DataKey::Paused. OpenZeppelin reads PausableStorageKey::Paused.
    // They must be the same stored key, or an upgrade would silently unpause a paused contract.
    let f = F::new();
    make_legacy(&f, true);
    assert!(f.c().paused());
    assert!(f.c().is_paused());
    f.env.as_contract(&f.contract, || {
        assert!(stellar_contract_utils::pausable::paused(&f.env));
    });
}

#[test]
fn migration_moves_the_legacy_admin_and_keeps_a_paused_contract_paused() {
    let f = F::new();
    make_legacy(&f, true);
    f.c().migrate_to_openzeppelin();
    assert_eq!(f.c().get_owner(), Some(f.admin.clone()));
    assert!(f.c().paused());
    f.env.as_contract(&f.contract, || {
        let s = f.env.storage().instance();
        assert!(!s.has(&DataKey::Admin) && !s.has(&DataKey::PendingAdmin));
    });
    f.c().unpause(&f.admin);
    assert!(!f.c().is_paused());
    // It can only run once.
    assert_err!(f.c().try_migrate_to_openzeppelin(), Error::AlreadyMigrated);
}

#[test]
fn migration_of_an_unpaused_contract_leaves_it_unpaused_and_needs_the_legacy_admin() {
    let f = F::new();
    make_legacy(&f, false);
    f.env.set_auths(&[]);
    assert_fails!(f.c().try_migrate_to_openzeppelin());
    f.env.mock_all_auths();
    f.c().migrate_to_openzeppelin();
    assert!(!f.c().paused());
    assert_eq!(f.c().get_owner(), Some(f.admin.clone()));
}

#[test]
fn a_fresh_contract_has_nothing_to_migrate() {
    let f = F::new();
    assert_err!(f.c().try_migrate_to_openzeppelin(), Error::AlreadyMigrated);
}

#[test]
fn admin_can_only_take_protocol_fees() {
    let f = F::new();
    let id = f.create();
    f.proof(&id);
    f.confirm(&id);
    let fees = f.c().get_totals().protocol_fees;
    assert_eq!(fees, 2_000_000);
    assert_err!(
        f.c().try_withdraw_protocol_fees(&f.admin, &(fees + 1)),
        Error::InsufficientProtocolFees
    );
    f.c().withdraw_protocol_fees(&f.admin, &fees);
    assert_eq!(f.bal(&f.admin), fees);
    f.check_invariants(&[id]);
}

#[test]
fn admin_functions_need_admin_auth() {
    let f = F::new();
    f.env.set_auths(&[]);
    assert_fails!(f.c().try_pause(&f.admin));
    assert_fails!(f.c().try_set_rules(&demo_rules()));
    assert_fails!(f.c().try_set_attestors(&SVec::from_array(&f.env, [BytesN::from_array(&f.env, &[1u8; 32])]), &1u32));
    assert_fails!(f.c().try_set_arbiter(&f.arbiter));
    assert_fails!(f.c().try_add_provider(&f.sender, &BytesN::from_array(&f.env, &[1u8; 32])));
    assert_fails!(f.c().try_withdraw_protocol_fees(&f.admin, &1));
}

#[test]
fn replacing_the_attestor_key_invalidates_old_attestations() {
    let f = F::new();
    let id = f.create();
    let (a, s) = f.signed_att(&id, "paid_v1");
    let new_key = key(55);
    f.c().set_attestors(&SVec::from_array(&f.env, [BytesN::from_array(&f.env, &new_key.verifying_key().to_bytes())]), &1u32);
    assert_fails!(f.c().try_submit_proof(&id, &a, &s));
    let s2 = f.sigv(&new_key, &a);
    f.c().submit_proof(&id, &a, &s2);
}

// ---------------------------------------------------------------------------
// Events carry ids and amounts only
// ---------------------------------------------------------------------------

#[test]
fn each_state_change_emits_events() {
    let f = F::new();
    let id = f.create();
    assert!(!f.env.events().all().events().is_empty());
    f.pass_end(&id);
    f.c().fail_over(&id);
    assert!(!f.env.events().all().events().is_empty());
    f.proof(&id);
    assert!(!f.env.events().all().events().is_empty());
    f.confirm(&id);
    assert!(!f.env.events().all().events().is_empty());
}

// ---------------------------------------------------------------------------
// Deposit-address payouts (P1-a)
// ---------------------------------------------------------------------------

#[test]
fn deposit_payout_full_flow_matches_example_1() {
    let f = F::new();
    let s = snap(&f);
    let (id, dep) = f.create_deposit();
    // Created: nothing taken from the sender, nothing reserved.
    let p = f.payout(&id);
    assert_eq!(p.status, Status::AwaitingFunds);
    assert_eq!(f.bal(&f.sender), s.sender);
    assert_eq!(f.c().get_provider(&f.pa).reserved, 0);
    assert_eq!(f.c().get_deposit_payout(&dep), id);
    // The funding message alone does nothing: the tokens are not there yet.
    let (fund, sig) = f.signed_funding(&id, dep, 1);
    assert_err!(f.c().try_fund_from_deposit(&id, &fund, &sig), Error::FundsNotFound);
    // A wallet pays the deposit address; then the funding is accepted.
    f.pay_deposit_address(101 * U);
    f.check_invariants_with(&[id.clone()], 101 * U);
    f.adv(20);
    f.c().fund_from_deposit(&id, &fund, &sig);
    let p = f.payout(&id);
    assert_eq!(p.status, Status::ActivePrimary);
    assert_eq!(p.attempt_started_at, f.now());
    assert_eq!(p.current_deadline, f.now() + 45);
    assert_eq!(f.c().get_provider(&f.pa).reserved, 100 * U);
    assert!(f.c().is_tx_used(&fund.tx_hash));
    f.check_invariants(&[id.clone()]);
    // From here on it is an ordinary payout.
    f.proof(&id);
    f.confirm(&id);
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000);
    assert_eq!(f.c().get_totals().protocol_fees, 2_000_000);
    f.check_invariants(&[id]);
}

#[test]
fn a_funded_deposit_payout_can_still_fail_over() {
    let f = F::new();
    let s = snap(&f);
    let (id, dep) = f.create_deposit();
    f.pay_deposit_address(101 * U);
    let (fund, sig) = f.signed_funding(&id, dep, 1);
    f.c().fund_from_deposit(&id, &fund, &sig);
    f.pass_end(&id);
    f.c().fail_over(&id);
    f.proof(&id);
    f.confirm(&id);
    assert_eq!(f.net(&f.pa) - s.a, -2 * U);
    assert_eq!(f.net(&f.pb) - s.b, 1_028_000_000);
    f.check_invariants(&[id]);
}

#[test]
fn funding_cannot_spend_other_peoples_money() {
    // The contract holds provider deposits (900) and a live payout's funds
    // (101), but nothing extra. A perfectly signed funding message must fail.
    let f = F::new();
    let live = f.create();
    let (id, dep) = f.create_deposit();
    let (fund, sig) = f.signed_funding(&id, dep, 1);
    assert!(f.bal(&f.contract) >= 1_001 * U);
    assert_err!(f.c().try_fund_from_deposit(&id, &fund, &sig), Error::FundsNotFound);
    // Even a partial deposit is not enough.
    f.pay_deposit_address(100 * U);
    assert_err!(f.c().try_fund_from_deposit(&id, &fund, &sig), Error::FundsNotFound);
    assert_eq!(f.payout(&id).status, Status::AwaitingFunds);
    f.check_invariants_with(&[live, id], 100 * U);
}

#[test]
fn funding_rejects_every_wrong_message() {
    let f = F::new();
    let (id, dep) = f.create_deposit();
    f.pay_deposit_address(101 * U);
    let good = f.funding(&id, dep, 1, 101 * U);
    let check = |g: Funding, signer: &SigningKey, expect: Option<Error>| {
        let s = f.sigv(signer, &g);
        let r = f.c().try_fund_from_deposit(&id, &g, &s);
        match expect {
            Some(e) => assert_err!(r, e),
            None => assert_fails!(r),
        }
    };
    let bad = Some(Error::BadAttestation);
    let mut g = good.clone();
    g.kind = Symbol::new(&f.env, "paid_v1");
    check(g, &f.attestor, bad);
    let mut g = good.clone();
    g.network_id = BytesN::from_array(&f.env, &[2u8; 32]);
    check(g, &f.attestor, bad);
    let mut g = good.clone();
    g.contract = Address::generate(&f.env);
    check(g, &f.attestor, bad);
    let mut g = good.clone();
    g.payout_id = BytesN::from_array(&f.env, &[99u8; 32]);
    check(g, &f.attestor, bad);
    let mut g = good.clone();
    g.deposit_id += 1;
    check(g, &f.attestor, bad);
    let mut g = good.clone();
    g.amount = 100 * U; // wrong amount is a stray, never a funding
    check(g, &f.attestor, Some(Error::FundingMismatch));
    let mut g = good.clone();
    g.amount = 102 * U;
    check(g, &f.attestor, Some(Error::FundingMismatch));
    let mut g = good.clone();
    g.expires_at = f.now();
    check(g, &f.attestor, Some(Error::AttestationExpired));
    check(good.clone(), &f.ka, None); // a provider cannot sign its own funding
    check(good.clone(), &key(77), None);
    assert_eq!(f.payout(&id).status, Status::AwaitingFunds);
    // An unrelated payout's funding message does not work here either.
    let (id2, dep2) = f.create_deposit();
    let other = f.funding(&id2, dep2, 2, 101 * U);
    let s = f.sigv(&f.attestor, &other);
    assert_err!(f.c().try_fund_from_deposit(&id, &other, &s), Error::BadAttestation);
    // The honest one works, exactly once.
    let s = f.sigv(&f.attestor, &good);
    f.c().fund_from_deposit(&id, &good, &s);
    assert_err!(f.c().try_fund_from_deposit(&id, &good, &s), Error::WrongStatus);
}

#[test]
fn a_transaction_can_fund_only_one_payout() {
    let f = F::new();
    let (a, dep_a) = f.create_deposit();
    let (b, dep_b) = f.create_deposit();
    f.pay_deposit_address(202 * U);
    let (fa, sa) = f.signed_funding(&a, dep_a, 7);
    f.c().fund_from_deposit(&a, &fa, &sa);
    // Same tx hash presented for the other payout.
    let fb = f.funding(&b, dep_b, 7, 101 * U);
    let sb = f.sigv(&f.attestor, &fb);
    assert_err!(f.c().try_fund_from_deposit(&b, &fb, &sb), Error::TxAlreadyUsed);
    f.check_invariants_with(&[a, b], 101 * U);
}

#[test]
fn funding_window_quote_expiry_and_cancel() {
    let f = F::new();
    let (id, dep) = f.create_deposit();
    assert_err!(f.c().try_cancel_unfunded(&id), Error::TooEarly);
    f.pay_deposit_address(101 * U);
    let (fund, sig) = f.signed_funding(&id, dep, 1);
    let deadline = f.payout(&id).funding_deadline;
    assert_eq!(deadline, T0 + 120);
    f.set_time(deadline);
    assert_err!(f.c().try_cancel_unfunded(&id), Error::TooEarly); // still open at the deadline
    f.set_time(deadline + 1);
    assert_err!(f.c().try_fund_from_deposit(&id, &fund, &sig), Error::FundingClosed);
    f.c().cancel_unfunded(&id);
    assert_eq!(f.payout(&id).status, Status::Cancelled);
    assert_err!(f.c().try_cancel_unfunded(&id), Error::WrongStatus);
    // The late deposit is not lost: it is refundable as a stray.
    let st = f.stray(9, 101 * U);
    let ss = f.sigv(&f.attestor, &st);
    let before = f.bal(&f.sender);
    f.c().refund_stray(&st, &ss);
    assert_eq!(f.bal(&f.sender), before + 101 * U);
    f.check_invariants(&[id]);
}

#[test]
fn short_lived_quotes_close_funding_early() {
    let f = F::new();
    let id = f.id();
    let req = f.request(&id);
    let mut pq = f.quote(&req, &f.pa, 0);
    pq.expires_at = f.now() + 10;
    let bq = f.quote(&req, &f.pb, 1);
    let r = f.c().try_create_deposit_payout(&f.sender, &req, &5_000u64, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq));
    assert!(matches!(r, Ok(Ok(()))));
    assert_eq!(f.payout(&id).quotes_valid_until, T0 + 10);
    f.pay_deposit_address(101 * U);
    let (fund, sig) = f.signed_funding(&id, 5_000, 1);
    f.adv(10); // within the 120s funding window, but the provider's quote is stale
    assert_err!(f.c().try_fund_from_deposit(&id, &fund, &sig), Error::FundingClosed);
    f.c().cancel_unfunded(&id);
}

#[test]
fn funding_needs_providers_to_still_have_capacity() {
    let f = F::new();
    let (id, dep) = f.create_deposit();
    f.c().set_provider_active(&f.pa, &false);
    f.pay_deposit_address(101 * U);
    let (fund, sig) = f.signed_funding(&id, dep, 1);
    assert_err!(f.c().try_fund_from_deposit(&id, &fund, &sig), Error::ProviderInactive);
    f.c().set_provider_active(&f.pa, &true);
    // Use up provider A's free deposit with three live payouts, then fund.
    let live: Vec<_> = (0..3).map(|_| f.create()).collect();
    assert_err!(f.c().try_fund_from_deposit(&id, &fund, &sig), Error::InsufficientDeposit);
    assert_eq!(f.payout(&id).status, Status::AwaitingFunds);
    let mut ids = live;
    ids.push(id);
    f.check_invariants_with(&ids, 101 * U);
}

#[test]
fn deposit_ids_are_unique_and_nonzero() {
    let f = F::new();
    let id = f.id();
    assert_err!(f.try_create_deposit(&id, 0), Error::DepositIdInvalid);
    assert!(matches!(f.try_create_deposit(&id, 77), Ok(Ok(()))));
    let id2 = f.id();
    assert_err!(f.try_create_deposit(&id2, 77), Error::DepositIdUsed);
    assert_err!(f.try_create_deposit(&id, 78), Error::PayoutExists);
    assert_err!(f.c().try_get_deposit_payout(&12345), Error::PayoutNotFound);
    assert_eq!(f.c().get_deposit_payout(&77), id);
}

#[test]
fn deposit_creation_obeys_pause_and_quote_checks() {
    let f = F::new();
    let id = f.id();
    let (req, pq, bq) = f.deposit_request_parts(&id);
    f.c().pause(&f.admin);
    assert_err!(f.try_create_deposit(&id, 9), Error::Paused);
    f.c().unpause(&f.admin);
    let mut bad = pq.clone();
    bad.fee += 1;
    let r = f.c().try_create_deposit_payout(&f.sender, &req, &9u64, &bad, &f.sign(&f.ka, &bad), &bq, &f.sign(&f.kb, &bq));
    assert_err!(r, Error::BadQuote);
}

#[test]
fn deposit_payouts_cannot_be_proven_or_failed_over_before_funding() {
    let f = F::new();
    let (id, _dep) = f.create_deposit();
    let a = Attestation { ..f.att_for_awaiting(&id) };
    let s = f.sigv(&f.attestor, &a);
    assert_err!(f.c().try_submit_proof(&id, &a, &s), Error::WrongStatus);
    assert_err!(f.c().try_report_bad_destination(&id, &a, &s), Error::WrongStatus);
    f.adv(1_000);
    assert_err!(f.c().try_fail_over(&id), Error::WrongStatus);
    assert_err!(f.c().try_refund_expired(&id), Error::WrongStatus);
    assert_err!(f.c().try_confirm_received(&id, &f.sender), Error::WrongStatus);
    assert_err!(f.c().try_finalize(&id), Error::WrongStatus);
}

#[test]
fn stray_refunds_return_wrong_late_and_duplicate_deposits() {
    let f = F::new();
    let (id, dep) = f.create_deposit();
    // 1. Wrong amount: cannot fund, is refunded.
    f.pay_deposit_address(50 * U);
    let wrong = f.funding(&id, dep, 1, 50 * U);
    assert_err!(f.c().try_fund_from_deposit(&id, &wrong, &f.sigv(&f.attestor, &wrong)), Error::FundingMismatch);
    let st = f.stray(1, 50 * U);
    let before = f.bal(&f.sender);
    f.c().refund_stray(&st, &f.sigv(&f.attestor, &st));
    assert_eq!(f.bal(&f.sender), before + 50 * U);
    // 2. The right amount funds it.
    f.pay_deposit_address(101 * U);
    let (fund, sig) = f.signed_funding(&id, dep, 2);
    f.c().fund_from_deposit(&id, &fund, &sig);
    // 3. A duplicate deposit after funding is a stray, and the live payout is untouched.
    f.pay_deposit_address(101 * U);
    let dup = f.stray(3, 101 * U);
    f.c().refund_stray(&dup, &f.sigv(&f.attestor, &dup));
    assert_eq!(f.payout(&id).status, Status::ActivePrimary);
    assert_eq!(f.c().get_totals().active_funds, 101 * U);
    f.check_invariants(&[id]);
}

#[test]
fn stray_refunds_can_only_move_unaccounted_tokens() {
    let f = F::new();
    let live = f.create(); // 101 of live funds, 900 of deposits, nothing extra
    let st = f.stray(1, U);
    let ss = f.sigv(&f.attestor, &st);
    // Nothing is unaccounted: the attestor cannot take a single unit.
    assert_err!(f.c().try_refund_stray(&st, &ss), Error::FundsNotFound);
    f.pay_deposit_address(5 * U);
    let too_much = f.stray(2, 6 * U);
    assert_err!(f.c().try_refund_stray(&too_much, &f.sigv(&f.attestor, &too_much)), Error::FundsNotFound);
    // Exactly what is unaccounted can go; once only.
    let ok = f.stray(3, 5 * U);
    let sig = f.sigv(&f.attestor, &ok);
    f.c().refund_stray(&ok, &sig);
    assert_err!(f.c().try_refund_stray(&ok, &sig), Error::TxAlreadyUsed);
    assert_err!(f.c().try_refund_stray(&st, &ss), Error::FundsNotFound);
    f.check_invariants(&[live]);
}

#[test]
fn stray_refunds_reject_bad_messages() {
    let f = F::new();
    f.pay_deposit_address(10 * U);
    let good = f.stray(1, 10 * U);
    let check = |st: Stray, signer: &SigningKey, expect: Option<Error>| {
        let r = f.c().try_refund_stray(&st, &f.sigv(signer, &st));
        match expect {
            Some(e) => assert_err!(r, e),
            None => assert_fails!(r),
        }
    };
    let mut s2 = good.clone();
    s2.kind = Symbol::new(&f.env, "funded_v1");
    check(s2, &f.attestor, Some(Error::BadAttestation));
    let mut s2 = good.clone();
    s2.network_id = BytesN::from_array(&f.env, &[3u8; 32]);
    check(s2, &f.attestor, Some(Error::BadAttestation));
    let mut s2 = good.clone();
    s2.contract = Address::generate(&f.env);
    check(s2, &f.attestor, Some(Error::BadAttestation));
    let mut s2 = good.clone();
    s2.expires_at = f.now();
    check(s2, &f.attestor, Some(Error::AttestationExpired));
    let mut s2 = good.clone();
    s2.amount = 0;
    check(s2, &f.attestor, Some(Error::InvalidAmount));
    check(good.clone(), &f.ka, None);
    check(good.clone(), &key(78), None);
    f.c().refund_stray(&good, &f.sigv(&f.attestor, &good));
}

#[test]
fn stray_refund_to_a_blocked_address_becomes_claimable() {
    let f = F::with_mock_token();
    f.pay_deposit_address(10 * U);
    mock_token::BlockableTokenClient::new(&f.env, &f.token).block(&f.sender);
    let st = f.stray(1, 10 * U);
    f.c().refund_stray(&st, &f.sigv(&f.attestor, &st));
    assert_eq!(f.c().get_claimable(&f.sender), 10 * U);
    f.check_invariants(&[]);
}

#[test]
fn funding_window_must_be_positive() {
    let f = F::new();
    let mut r = demo_rules();
    r.funding_window = 0;
    assert_fails!(f.c().try_set_rules(&r));
}

// ---------------------------------------------------------------------------
// Several attestors (P2): M-of-N
// ---------------------------------------------------------------------------

impl F {
    /// Switch to a 2-of-3 attestor set; returns the three signing keys.
    fn two_of_three(&self) -> [SigningKey; 3] {
        let keys = [key(21), key(22), key(23)];
        let pubs: SVec<BytesN<32>> = SVec::from_array(
            &self.env,
            [
                BytesN::from_array(&self.env, &keys[0].verifying_key().to_bytes()),
                BytesN::from_array(&self.env, &keys[1].verifying_key().to_bytes()),
                BytesN::from_array(&self.env, &keys[2].verifying_key().to_bytes()),
            ],
        );
        self.c().set_attestors(&pubs, &2u32);
        keys
    }

    /// Signature slots: Some(key) signs, None leaves the slot empty (all zero).
    fn slots<T: ToXdr + Clone>(&self, msg: &T, who: [Option<&SigningKey>; 3]) -> SVec<BytesN<64>> {
        let mut v = SVec::new(&self.env);
        for w in who {
            v.push_back(match w {
                Some(k) => self.sign(k, msg),
                None => BytesN::from_array(&self.env, &[0u8; 64]),
            });
        }
        v
    }
}

#[test]
fn two_of_three_accepts_any_two_and_rejects_one() {
    let f = F::new();
    f.c().deposit(&f.pa, &(300 * U)); // room for six live payouts
    f.c().deposit(&f.pb, &(300 * U));
    let k = f.two_of_three();
    assert_eq!(f.c().get_attestors().1, 2);
    for (i, who) in [[Some(&k[0]), Some(&k[1]), None], [Some(&k[0]), None, Some(&k[2])], [None, Some(&k[1]), Some(&k[2])], [Some(&k[0]), Some(&k[1]), Some(&k[2])]]
        .into_iter()
        .enumerate()
    {
        let id = f.create();
        let a = f.att(&id, "paid_v1");
        f.c().submit_proof(&id, &a, &f.slots(&a, who));
        assert_eq!(f.payout(&id).status, Status::ProofSubmitted, "combination {i}");
    }
    let id = f.create();
    let a = f.att(&id, "paid_v1");
    assert_err!(f.c().try_submit_proof(&id, &a, &f.slots(&a, [Some(&k[0]), None, None])), Error::NotEnoughSignatures);
    assert_err!(f.c().try_submit_proof(&id, &a, &f.slots(&a, [None, None, None])), Error::NotEnoughSignatures);
    assert_eq!(f.payout(&id).status, Status::ActivePrimary);
}

#[test]
fn one_attestor_cannot_be_counted_twice_or_in_the_wrong_slot() {
    let f = F::new();
    let k = f.two_of_three();
    let id = f.create();
    let a = f.att(&id, "paid_v1");
    // Key 0's signature copied into slot 1 does not verify against key 1.
    let s0 = f.sign(&k[0], &a);
    let dup = SVec::from_array(&f.env, [s0.clone(), s0.clone(), BytesN::from_array(&f.env, &[0u8; 64])]);
    assert_fails!(f.c().try_submit_proof(&id, &a, &dup));
    // A signature from a key outside the set fails too.
    let outsider = key(99);
    assert_fails!(f.c().try_submit_proof(&id, &a, &f.slots(&a, [Some(&k[0]), Some(&outsider), None])));
    // A forged slot alongside a valid one is not tolerated.
    let bad = SVec::from_array(&f.env, [s0, BytesN::from_array(&f.env, &[7u8; 64]), BytesN::from_array(&f.env, &[0u8; 64])]);
    assert_fails!(f.c().try_submit_proof(&id, &a, &bad));
    // The signature slots must match the set size exactly.
    let short = SVec::from_array(&f.env, [f.sign(&k[0], &a), f.sign(&k[1], &a)]);
    assert_err!(f.c().try_submit_proof(&id, &a, &short), Error::BadSignatureSet);
    assert_eq!(f.payout(&id).status, Status::ActivePrimary);
}

#[test]
fn threshold_applies_to_every_attested_message() {
    let f = F::new();
    let k = f.two_of_three();
    // bad destination
    let id = f.create();
    let a = f.att(&id, "bad_dest_v1");
    assert_err!(f.c().try_report_bad_destination(&id, &a, &f.slots(&a, [None, Some(&k[1]), None])), Error::NotEnoughSignatures);
    f.c().report_bad_destination(&id, &a, &f.slots(&a, [None, Some(&k[1]), Some(&k[2])]));
    // funding
    let (did, dep) = f.create_deposit();
    f.pay_deposit_address(101 * U);
    let fund = f.funding(&did, dep, 1, 101 * U);
    assert_err!(f.c().try_fund_from_deposit(&did, &fund, &f.slots(&fund, [Some(&k[0]), None, None])), Error::NotEnoughSignatures);
    f.c().fund_from_deposit(&did, &fund, &f.slots(&fund, [Some(&k[0]), Some(&k[1]), None]));
    // stray refund
    f.pay_deposit_address(10 * U);
    let st = f.stray(2, 10 * U);
    assert_err!(f.c().try_refund_stray(&st, &f.slots(&st, [None, None, Some(&k[2])])), Error::NotEnoughSignatures);
    f.c().refund_stray(&st, &f.slots(&st, [Some(&k[0]), Some(&k[1]), None]));
    f.check_invariants(&[id, did]);
}

#[test]
fn attestor_set_validation_and_rotation() {
    let f = F::new();
    let pk = |n: u8| BytesN::from_array(&f.env, &key(n).verifying_key().to_bytes());
    let set = |v: &[u8]| SVec::from_array(&f.env, [pk(v[0]), pk(v[1])]);
    assert_err!(f.c().try_set_attestors(&SVec::new(&f.env), &1u32), Error::InvalidAttestorSet); // empty
    assert_err!(f.c().try_set_attestors(&set(&[1, 2]), &0u32), Error::InvalidAttestorSet); // threshold 0
    assert_err!(f.c().try_set_attestors(&set(&[1, 2]), &3u32), Error::InvalidAttestorSet); // threshold > n
    assert_err!(f.c().try_set_attestors(&SVec::from_array(&f.env, [pk(1), pk(1)]), &1u32), Error::InvalidAttestorSet); // duplicates
    let eleven: SVec<BytesN<32>> = SVec::from_array(&f.env, [pk(1), pk(2), pk(3), pk(4), pk(5), pk(6), pk(7), pk(8), pk(9), pk(10), pk(11)]);
    assert_err!(f.c().try_set_attestors(&eleven, &1u32), Error::InvalidAttestorSet); // more than 10
    f.c().set_attestors(&set(&[31, 32]), &2u32);
    assert_eq!(f.c().get_attestors().0.len(), 2);
    // The old key set no longer works.
    let id = f.create();
    let a = f.att(&id, "paid_v1");
    assert_fails!(f.c().try_submit_proof(&id, &a, &f.sigv(&f.attestor, &a)));
    f.env.set_auths(&[]);
    assert_fails!(f.c().try_set_attestors(&set(&[1, 2]), &1u32)); // admin only
}

// ---------------------------------------------------------------------------
// Dispute bonds (P2)
// ---------------------------------------------------------------------------

fn with_bond(f: &F, bps: u32) {
    let mut r = demo_rules();
    r.dispute_bond_bps = bps;
    f.c().set_rules(&r);
}

#[test]
fn bond_is_posted_and_returned_when_the_sender_wins() {
    let f = F::new();
    with_bond(&f, 500); // 5% of 100 = 5
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    assert_eq!(f.payout(&id).bond, 5 * U);
    assert_eq!(f.c().get_totals().bonds, 5 * U);
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U - 5 * U);
    f.check_invariants(&[id.clone()]);
    f.c().resolve_dispute(&id, &false);
    // Example 4 plus the bond back: the sender is whole, the provider is slashed.
    assert_eq!(f.bal(&f.sender), s.sender);
    assert_eq!(f.net(&f.pa) - s.a, -20 * U);
    assert_eq!(f.c().get_totals().bonds, 0);
    f.check_invariants(&[id]);
}

#[test]
fn a_rejected_dispute_forfeits_the_bond_to_the_provider() {
    let f = F::new();
    with_bond(&f, 500);
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    f.c().resolve_dispute(&id, &true);
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000 + 5 * U); // example 1 plus the bond
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U - 5 * U);
    assert_eq!(f.c().get_totals().bonds, 0);
    f.check_invariants(&[id]);
}

#[test]
fn arbiter_silence_returns_the_bond() {
    let f = F::new();
    with_bond(&f, 500);
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    f.set_time(f.payout(&id).arbiter_deadline + 1);
    f.c().resolve_timeout(&id);
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000); // provider wins as before
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U); // but the bond came back
    f.check_invariants(&[id]);
}

#[test]
fn the_confirmer_can_post_the_bond_and_gets_it_back() {
    let f = F::new();
    with_bond(&f, 1_000);
    f.mint(&f.confirmer, 50 * U);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.confirmer, &f.reason());
    assert_eq!(f.bal(&f.confirmer), 40 * U);
    assert_eq!(f.payout(&id).bond_holder, Some(f.confirmer.clone()));
    f.c().resolve_dispute(&id, &false);
    assert_eq!(f.bal(&f.confirmer), 50 * U);
    f.check_invariants(&[id]);
}

#[test]
fn a_dispute_needs_the_bond_and_no_bond_means_the_old_behaviour() {
    let f = F::new();
    with_bond(&f, 500);
    let poor = Address::generate(&f.env);
    let id = f.id();
    let mut req = f.request(&id);
    req.confirmer = Some(poor.clone());
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert!(matches!(f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)), Ok(Ok(()))));
    f.proof(&id);
    assert_fails!(f.c().try_open_dispute(&id, &poor, &f.reason())); // cannot cover the bond
    assert_eq!(f.payout(&id).status, Status::ProofSubmitted);
    with_bond(&f, 0);
    let id2 = f.create();
    f.proof(&id2);
    f.c().open_dispute(&id2, &f.sender, &f.reason());
    assert_eq!(f.payout(&id2).bond, 0);
    f.check_invariants(&[id, id2]);
}

#[test]
fn bond_bps_is_validated() {
    let f = F::new();
    let mut r = demo_rules();
    r.dispute_bond_bps = 10_001;
    assert_fails!(f.c().try_set_rules(&r));
}

// ---------------------------------------------------------------------------
// Mock T-bill collateral (P1-c)
// ---------------------------------------------------------------------------

/// Units needed to cover a 100 token reserve at price 1.05 and a 95% haircut.
const NEED_100: i128 = 1_002_506_266; // ceil(100 / (1.05 * 0.95)) in 7 decimals

fn tbill_world() -> F {
    let f = F::new();
    f.enable_tbill();
    f.collateral_in_tbills(&f.pa, 200 * U); // A has no USDC collateral, only T-bills
    f
}

#[test]
fn tbill_collateral_backs_a_payout_and_settles_normally() {
    let f = tbill_world();
    let s = snap(&f);
    let id = f.create();
    let p = f.payout(&id);
    assert!(p.primary_tbill && !p.backup_tbill);
    assert_eq!(p.primary_res_t, NEED_100);
    assert_eq!(p.tbill_price, 10_500_000);
    assert_eq!(f.c().get_provider(&f.pa).tbill_reserved, NEED_100);
    assert_eq!(f.c().get_provider(&f.pa).reserved, 0);
    f.check_invariants(&[id.clone()]);
    f.proof(&id);
    f.confirm(&id);
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000); // A is paid in USDC as in example 1
    assert_eq!(f.c().get_provider(&f.pa).tbill_reserved, 0);
    assert_eq!(f.c().get_provider(&f.pa).delivered, 1);
    f.check_invariants(&[id]);
}

#[test]
fn collateral_is_valued_at_95_percent_of_the_oracle_price() {
    let f = F::new();
    f.enable_tbill();
    f.collateral_in_tbills(&f.pa, NEED_100 - 1); // one unit short
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert_err!(f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)), Error::InsufficientDeposit);
    let t = mock_token::BlockableTokenClient::new(&f.env, &f.tbill_token());
    t.mint(&f.pa, &1);
    f.c().deposit_tbill(&f.pa, &1); // exactly enough
    assert!(matches!(f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)), Ok(Ok(()))));
}

#[test]
fn a_late_penalty_is_taken_and_paid_in_tbills() {
    let f = tbill_world();
    let s = snap(&f);
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    let p = f.payout(&id);
    let penalty_t = 19_047_620; // ceil(2 USDC / 1.05)
    assert_eq!((p.held_penalty, p.held_penalty_t), (0, penalty_t));
    assert_eq!(f.c().get_provider(&f.pa).tbill_deposit, 200 * U - penalty_t);
    assert_eq!(f.c().get_provider(&f.pa).tbill_reserved, 0); // A's reserve is released
    f.check_invariants(&[id.clone()]);
    f.proof(&id);
    f.confirm(&id);
    // B is paid its USDC (example 2 without the bonus) and the bonus in T-bills.
    assert_eq!(f.net(&f.pb) - s.b, 1_008_000_000);
    assert_eq!(f.tbal(&f.pb), penalty_t);
    assert_eq!(f.net(&f.pa) - s.a, 0); // A's penalty came out of its T-bills, not its USDC
    f.check_invariants(&[id]);
}

#[test]
fn both_fail_sends_the_tbill_penalty_to_the_sender_too() {
    let f = tbill_world();
    let s = snap(&f);
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    f.pass_end(&id);
    f.c().refund_expired(&id);
    // Example 3 for the main token (101 + B's 2), plus A's penalty in T-bills.
    assert_eq!(f.bal(&f.sender), s.sender - 101 * U + 103 * U);
    assert_eq!(f.tbal(&f.sender), 19_047_620);
    f.check_invariants(&[id]);
}

#[test]
fn a_bad_destination_returns_the_tbill_penalty_to_the_provider() {
    let f = tbill_world();
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    assert!(f.c().get_provider(&f.pa).tbill_deposit < 200 * U);
    let (a, sig) = f.signed_att(&id, "bad_dest_v1");
    f.c().report_bad_destination(&id, &a, &sig);
    assert_eq!(f.c().get_provider(&f.pa).tbill_deposit, 200 * U);
    assert_eq!(f.c().get_provider(&f.pa).missed, 0);
    f.check_invariants(&[id]);
}

#[test]
fn a_fraud_slash_in_tbills_goes_to_the_tbill_insurance_pool() {
    let f = tbill_world();
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    f.c().resolve_dispute(&id, &false);
    let slash = 190_476_191; // ceil(20 USDC / 1.05)
    let t = f.c().get_totals();
    assert_eq!((t.insurance, t.tbill_insurance), (0, slash));
    assert_eq!(f.c().get_provider(&f.pa).tbill_deposit, 200 * U - slash);
    assert_eq!(f.c().get_provider(&f.pa).disputes_lost, 1);
    f.check_invariants(&[id]);
}

#[test]
fn a_stale_price_blocks_new_reserves_but_never_a_live_payout() {
    let f = tbill_world();
    let live = f.create();
    f.adv(601); // the oracle is now older than max_age (600 s)
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert_err!(f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)), Error::StalePrice);
    // The live payout still fails over, is penalised, refunded and settled with the stored price.
    f.pass_end(&live);
    f.c().fail_over(&live);
    f.proof(&live);
    f.confirm(&live);
    // A refreshed price makes new payouts possible again; a nonsense price is refused.
    f.set_price(0, f.now());
    assert_err!(f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)), Error::InvalidPrice);
    f.set_price(10_500_000, f.now());
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert!(matches!(f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)), Ok(Ok(()))));
    f.check_invariants(&[live, id]);
}

#[test]
fn usdc_collateral_is_used_first_and_needs_no_oracle() {
    let f = F::new();
    f.enable_tbill();
    f.collateral_in_tbills(&f.pc, 50 * U);
    f.set_price(10_500_000, 0); // stale from the start
    f.adv(10_000);
    let id = f.create(); // A and B both have USDC: the stale oracle is never consulted
    let p = f.payout(&id);
    assert!(!p.primary_tbill && !p.backup_tbill && p.tbill_price == 0);
    f.check_invariants(&[id]);
}

#[test]
fn tbill_deposits_withdrawals_and_config_are_guarded() {
    let f = F::new();
    // Before the T-bill is configured there is nothing to deposit.
    assert_err!(f.c().try_deposit_tbill(&f.pa, &U), Error::TbillNotConfigured);
    f.enable_tbill();
    assert!(f.c().get_tbill_config().is_some());
    assert_err!(f.c().try_set_tbill(&f.tbill_token(), &f.tbill_token(), &0, &600), Error::InvalidRules);
    assert_err!(f.c().try_set_tbill(&f.tbill_token(), &f.tbill_token(), &10_001, &600), Error::InvalidRules);
    let t = mock_token::BlockableTokenClient::new(&f.env, &f.tbill_token());
    t.mint(&f.pa, &(300 * U));
    f.c().deposit_tbill(&f.pa, &(300 * U));
    assert_err!(f.c().try_deposit_tbill(&f.pa, &0), Error::InvalidAmount);
    // Reserve some T-bills, then only the free part can leave.
    f.collateral_in_tbills(&f.pb, 150 * U);
    f.collateral_in_tbills(&f.pa, 0 + 1); // A also moves to T-bills (adds 1 unit)
    let id = f.create();
    let reserved = f.c().get_provider(&f.pa).tbill_reserved;
    assert!(reserved > 0);
    let free = f.c().get_provider(&f.pa).tbill_deposit - reserved;
    assert_err!(f.c().try_withdraw_tbill(&f.pa, &(free + 1)), Error::InsufficientUnreserved);
    f.c().withdraw_tbill(&f.pa, &free);
    f.env.set_auths(&[]);
    assert_fails!(f.c().try_set_tbill(&f.tbill_token(), &f.tbill_token(), &9_500, &600));
    let _ = id;
}

#[test]
fn a_blocked_tbill_payout_becomes_a_claimable_tbill_balance() {
    let f = tbill_world();
    let id = f.create();
    f.pass_end(&id);
    f.c().fail_over(&id);
    f.proof(&id);
    mock_token::BlockableTokenClient::new(&f.env, &f.tbill_token()).block(&f.pb);
    f.confirm(&id); // B's T-bill bonus cannot be pushed: it must not trap the payout
    assert_eq!(f.payout(&id).status, Status::Settled);
    assert_eq!(f.c().get_claimable_tbill(&f.pb), 19_047_620);
    f.check_invariants(&[id]);
    mock_token::BlockableTokenClient::new(&f.env, &f.tbill_token()).unblock(&f.pb);
    assert_eq!(f.c().withdraw_claimable_tbill(&f.pb), 19_047_620);
    assert_eq!(f.tbal(&f.pb), 19_047_620);
    assert_err!(f.c().try_withdraw_claimable_tbill(&f.pb), Error::NothingClaimable);
}

// ---------------------------------------------------------------------------
// Timelocked upgrade
// ---------------------------------------------------------------------------

/// A different, valid contract to upgrade into: the mock oracle.
const OTHER_WASM: &[u8] = include_bytes!("../../../artifacts/mock_oracle.wasm");

#[test]
fn an_upgrade_is_announced_waits_out_the_delay_and_then_swaps_the_code() {
    let f = F::new();
    let c = f.c();
    assert_eq!(c.version(), crate::VERSION);
    assert_eq!(c.get_upgrade_delay(), 60);
    let id = f.create(); // state that must survive
    let hash = f.env.deployer().upload_contract_wasm(OTHER_WASM);
    assert_err!(c.try_execute_upgrade(), Error::NoUpgradePending);
    c.propose_upgrade(&hash);
    let pending = c.get_pending_upgrade().unwrap();
    assert_eq!(pending.wasm_hash, hash);
    assert_eq!(pending.executable_at, T0 + 60);
    // Not before the delay, not even one second early.
    assert_err!(c.try_execute_upgrade(), Error::UpgradeNotReady);
    f.set_time(T0 + 59);
    assert_err!(c.try_execute_upgrade(), Error::UpgradeNotReady);
    // Meanwhile everything keeps working, and a second proposal is refused.
    assert_err!(c.try_propose_upgrade(&hash), Error::UpgradePending);
    f.proof(&id);
    f.confirm(&id);
    f.set_time(T0 + 60);
    c.execute_upgrade();
    // The contract id now runs the OTHER code: the old entry points no longer exist
    // (which is also why `get_pending_upgrade` cannot be called any more).
    assert!(f.c().try_version().is_err(), "the old entry points are gone after the swap");
    assert!(f.c().try_get_pending_upgrade().is_err());
    // ... and the old code's storage is still there for the next version to read.
    let key_exists = f.env.as_contract(&f.contract, || f.env.storage().instance().has(&crate::DataKey::Rules));
    assert!(key_exists, "stored data survives an upgrade");
}

#[test]
fn an_upgrade_can_be_cancelled_and_the_delay_only_grows() {
    let f = F::new();
    let c = f.c();
    let hash = f.env.deployer().upload_contract_wasm(OTHER_WASM);
    assert_err!(c.try_cancel_upgrade(), Error::NoUpgradePending);
    c.propose_upgrade(&hash);
    c.cancel_upgrade();
    assert!(c.get_pending_upgrade().is_none());
    f.set_time(T0 + 1_000);
    assert_err!(c.try_execute_upgrade(), Error::NoUpgradePending);
    // The timelock cannot be shortened or kept equal, only lengthened.
    assert_err!(c.try_raise_upgrade_delay(&60), Error::InvalidUpgradeDelay);
    assert_err!(c.try_raise_upgrade_delay(&10), Error::InvalidUpgradeDelay);
    c.raise_upgrade_delay(&3_600);
    assert_eq!(c.get_upgrade_delay(), 3_600);
    c.propose_upgrade(&hash);
    assert_eq!(c.get_pending_upgrade().unwrap().executable_at, T0 + 1_000 + 3_600);
}

#[test]
fn only_the_admin_can_touch_upgrades() {
    let f = F::new();
    let hash = f.env.deployer().upload_contract_wasm(OTHER_WASM);
    f.c().propose_upgrade(&hash);
    f.env.set_auths(&[]);
    assert_fails!(f.c().try_propose_upgrade(&hash));
    assert_fails!(f.c().try_cancel_upgrade());
    assert_fails!(f.c().try_execute_upgrade());
    assert_fails!(f.c().try_raise_upgrade_delay(&9_999));
}

// ---------------------------------------------------------------------------
// Golden vectors: Rust and TypeScript must hash and sign identically.
// ---------------------------------------------------------------------------

const GOLDEN: &str = include_str!("../../../packages/shared/golden/vectors.json");

fn golden(key: &str) -> &'static str {
    let needle = std::format!("\"{}\": \"", key);
    match GOLDEN.find(&needle) {
        None => "",
        Some(i) => {
            let start = i + needle.len();
            let end = GOLDEN[start..].find('"').unwrap() + start;
            &GOLDEN[start..end]
        }
    }
}

fn to_hex(b: &[u8]) -> std::string::String {
    b.iter().map(|x| std::format!("{:02x}", x)).collect()
}

/// Inputs are fixed here and in packages/shared/test/golden.test.ts.
fn golden_messages(env: &Env) -> (Quote, Attestation) {
    // Valid strkeys built from the raw bytes 0x66.., 0x01.. and 0x02...
    let contract = Address::from_str(env, "CBTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGM2VL");
    let provider = Address::from_str(env, "GAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQDZ7H");
    let sender = Address::from_str(env, "GABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEJXA");
    let net = BytesN::from_array(env, &[0x11; 32]);
    let id = BytesN::from_array(env, &[0x22; 32]);
    let terms = BytesN::from_array(env, &[0x33; 32]);
    let q = Quote {
        kind: Symbol::new(env, "quote_v1"),
        network_id: net.clone(),
        contract: contract.clone(),
        payout_id: id.clone(),
        provider: provider.clone(),
        attempt: 1,
        sender,
        amount: 1_000_000_000,
        fee: 10_000_000,
        fiat_minor: 16_000_000,
        currency: Symbol::new(env, "NGN"),
        terms_hash: terms.clone(),
        expires_at: 1_800_000_000,
    };
    let a = Attestation {
        kind: Symbol::new(env, "paid_v1"),
        network_id: net,
        contract,
        payout_id: id,
        provider,
        attempt: 1,
        fiat_minor: 16_000_000,
        currency: Symbol::new(env, "NGN"),
        terms_hash: terms,
        receipt_hash: BytesN::from_array(env, &[0x44; 32]),
        paid_at: 1_799_999_000,
        expires_at: 1_800_000_000,
    };
    (q, a)
}

/// Funding and Stray messages for the golden vectors (same inputs in the TS test).
fn golden_extra(env: &Env) -> (Funding, Stray) {
    let contract = Address::from_str(env, "CBTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGM2VL");
    let to = Address::from_str(env, "GABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEJXA");
    let net = BytesN::from_array(env, &[0x11; 32]);
    let f = Funding {
        kind: Symbol::new(env, "funded_v1"),
        network_id: net.clone(),
        contract: contract.clone(),
        payout_id: BytesN::from_array(env, &[0x22; 32]),
        deposit_id: 0x0102_0304_0506_0708,
        amount: 1_010_000_000,
        tx_hash: BytesN::from_array(env, &[0x55; 32]),
        expires_at: 1_800_000_000,
    };
    let s = Stray {
        kind: Symbol::new(env, "stray_v1"),
        network_id: net,
        contract,
        tx_hash: BytesN::from_array(env, &[0x66; 32]),
        to,
        amount: 500_000_000,
        expires_at: 1_800_000_000,
    };
    (f, s)
}

#[test]
fn golden_vectors_match_typescript() {
    let env = Env::default();
    let (q, a) = golden_messages(&env);
    let seed = [0x5a; 32];
    let sk = SigningKey::from_bytes(&seed);
    let mut got: Vec<(std::string::String, std::string::String)> = Vec::new();
    for (name, xdr) in [("quote", q.to_xdr(&env)), ("att", a.to_xdr(&env))] {
        let mut raw = std::vec![0u8; xdr.len() as usize];
        xdr.copy_into_slice(&mut raw);
        let hash = env.crypto().sha256(&xdr).to_array();
        let sig = sk.sign(&hash).to_bytes();
        got.push((std::format!("{name}_xdr"), to_hex(&raw)));
        got.push((std::format!("{name}_hash"), to_hex(&hash)));
        got.push((std::format!("{name}_sig"), to_hex(&sig)));
    }
    let (fu, st) = golden_extra(&env);
    for (name, xdr) in [("funding", fu.to_xdr(&env)), ("stray", st.to_xdr(&env))] {
        let mut raw = std::vec![0u8; xdr.len() as usize];
        xdr.copy_into_slice(&mut raw);
        let hash = env.crypto().sha256(&xdr).to_array();
        let sig = sk.sign(&hash).to_bytes();
        got.push((std::format!("{name}_xdr"), to_hex(&raw)));
        got.push((std::format!("{name}_hash"), to_hex(&hash)));
        got.push((std::format!("{name}_sig"), to_hex(&sig)));
    }
    got.push(("seed".into(), to_hex(&seed)));
    got.push(("public_key".into(), to_hex(&sk.verifying_key().to_bytes())));
    let mut mismatched: Vec<std::string::String> = Vec::new();
    for (k, v) in &got {
        if golden(k) != v {
            mismatched.push(std::format!("  \"{k}\": \"{v}\","));
        }
    }
    assert!(
        mismatched.is_empty(),
        "golden vectors differ. Computed by Rust:\n{}",
        mismatched.join("\n")
    );
}

// ---------------------------------------------------------------------------
// Randomised call sequences. After every call every invariant must hold.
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
}

fn run_sequence(seed: u64, steps: usize, tbill: bool) {
    let f = F::new();
    let c = f.c();
    with_bond(&f, 500);
    if tbill {
        f.enable_tbill();
        f.collateral_in_tbills(&f.pa, 400 * U); // provider A posts only T-bills
    }
    let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut ids: Vec<BytesN<32>> = Vec::new();
    let mut finished: Vec<BytesN<32>> = Vec::new();
    let mut deposits: Vec<(BytesN<32>, u64)> = Vec::new();
    let mut stray_pool: i128 = 0; // tokens legitimately held beyond every bucket
    let mut txn: u64 = 0;
    let mut supply: i128 = f.all_providers().iter().map(|p| f.bal(p)).sum::<i128>()
        + f.bal(&f.sender)
        + f.bal(&f.contract);

    for _ in 0..steps {
        if tbill && rng.below(3) == 0 {
            // the oracle price moves; sometimes it is left stale
            let at = if rng.below(4) == 0 { f.now().saturating_sub(700) } else { f.now() };
            f.set_price(9_500_000 + rng.below(2_000_000) as i128, at);
        }
        let pick = |rng: &mut Rng, ids: &Vec<BytesN<32>>| -> Option<BytesN<32>> {
            if ids.is_empty() {
                None
            } else {
                Some(ids[rng.below(ids.len() as u64) as usize].clone())
            }
        };
        match rng.below(20) {
            0 | 1 => {
                let id = f.id();
                let mut req = f.request(&id);
                let provs = [(&f.pa, &f.ka), (&f.pb, &f.kb), (&f.pc, &f.kc)];
                let i = rng.below(3) as usize;
                let j = (i + 1 + rng.below(2) as usize) % 3;
                req.primary = provs[i].0.clone();
                req.backup = provs[j].0.clone();
                req.amount = (1 + rng.below(100)) as i128 * U;
                req.fee = rng.below(3) as i128 * U / 2;
                let (pq, bq) = (f.quote(&req, &req.primary, 0), f.quote(&req, &req.backup, 1));
                let r = f.try_create(&req, &pq, &f.sign(provs[i].1, &pq), &bq, &f.sign(provs[j].1, &bq));
                if matches!(r, Ok(Ok(()))) {
                    ids.push(id);
                }
            }
            2 | 3 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let (a, s) = f.signed_att(&id, "paid_v1");
                    let _ = c.try_submit_proof(&id, &a, &s);
                }
            }
            4 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let (a, s) = f.signed_att(&id, "bad_dest_v1");
                    let _ = c.try_report_bad_destination(&id, &a, &s);
                }
            }
            5 | 6 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let _ = c.try_fail_over(&id);
                }
            }
            7 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let _ = c.try_refund_expired(&id);
                }
            }
            8 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let who = if rng.below(2) == 0 { &f.sender } else { &f.confirmer };
                    let _ = c.try_confirm_received(&id, who);
                }
            }
            9 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let _ = c.try_open_dispute(&id, &f.sender, &f.reason());
                }
            }
            10 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let _ = c.try_finalize(&id);
                }
            }
            11 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let _ = c.try_resolve_dispute(&id, &(rng.below(2) == 0));
                }
            }
            12 => {
                if let Some(id) = pick(&mut rng, &ids) {
                    let _ = c.try_resolve_timeout(&id);
                }
            }
            13 => {
                let p = f.all_providers()[rng.below(3) as usize].clone();
                match rng.below(if tbill { 4 } else { 2 }) {
                    0 => {
                        let _ = c.try_withdraw_deposit(&p, &((rng.below(250) as i128 + 1) * U));
                    }
                    1 => {
                        let _ = c.try_deposit(&p, &((rng.below(100) as i128 + 1) * U));
                    }
                    2 => {
                        let _ = c.try_withdraw_tbill(&p, &((rng.below(150) as i128 + 1) * U));
                    }
                    _ => {
                        let amt = (rng.below(150) as i128 + 1) * U;
                        mock_token::BlockableTokenClient::new(&f.env, &f.tbill_token()).mint(&p, &amt);
                        let _ = c.try_deposit_tbill(&p, &amt);
                    }
                }
            }
            14 => {
                if rng.below(4) == 0 {
                    if c.is_paused() {
                        c.unpause(&f.admin)
                    } else {
                        c.pause(&f.admin)
                    }
                }
            }
            16 => {
                // a deposit-address payout between two random providers
                let id = f.id();
                let provs = [(&f.pa, &f.ka), (&f.pb, &f.kb), (&f.pc, &f.kc)];
                let i = rng.below(3) as usize;
                let j = (i + 1 + rng.below(2) as usize) % 3;
                let mut req = f.request(&id);
                req.primary = provs[i].0.clone();
                req.backup = provs[j].0.clone();
                req.amount = (1 + rng.below(100)) as i128 * U;
                req.fee = rng.below(3) as i128 * U / 2;
                let dep = 20_000 + rng.below(1_000_000);
                let (pq, bq) = (f.quote(&req, &req.primary, 0), f.quote(&req, &req.backup, 1));
                let r = f.c().try_create_deposit_payout(&f.sender, &req, &dep, &pq, &f.sign(provs[i].1, &pq), &bq, &f.sign(provs[j].1, &bq));
                if matches!(r, Ok(Ok(()))) {
                    ids.push(id.clone());
                    deposits.push((id, dep));
                }
            }
            17 => {
                // a wallet pays the deposit address, then the attested funding is submitted
                if !deposits.is_empty() {
                    let (id, dep) = deposits[rng.below(deposits.len() as u64) as usize].clone();
                    let p = f.payout(&id);
                    if p.status == Status::AwaitingFunds {
                        let amt = p.amount + p.fee;
                        f.mint(&f.contract, amt);
                        stray_pool += amt;
                        supply += amt;
                        txn += 1;
                        let mut tx = [0u8; 32];
                        tx[..8].copy_from_slice(&txn.to_be_bytes());
                        let fund = Funding {
                            kind: Symbol::new(&f.env, "funded_v1"),
                            network_id: f.env.ledger().network_id(),
                            contract: f.contract.clone(),
                            payout_id: id.clone(),
                            deposit_id: dep,
                            amount: amt,
                            tx_hash: BytesN::from_array(&f.env, &tx),
                            expires_at: f.now() + 3_600,
                        };
                        if matches!(c.try_fund_from_deposit(&id, &fund, &f.sigv(&f.attestor, &fund)), Ok(Ok(()))) {
                            stray_pool -= amt;
                        }
                    }
                }
            }
            18 => {
                // a stray deposit arrives, and is sometimes refunded
                let amt = (1 + rng.below(50)) as i128 * U / 2;
                f.mint(&f.contract, amt);
                stray_pool += amt;
                supply += amt;
                if rng.below(2) == 0 {
                    txn += 1;
                    let mut tx = [0u8; 32];
                    tx[..8].copy_from_slice(&txn.to_be_bytes());
                    let want = 1 + (rng.below(stray_pool as u64 / (U as u64 / 2) + 1) as i128) * U / 2;
                    let st = Stray {
                        kind: Symbol::new(&f.env, "stray_v1"),
                        network_id: f.env.ledger().network_id(),
                        contract: f.contract.clone(),
                        tx_hash: BytesN::from_array(&f.env, &tx),
                        to: f.sender.clone(),
                        amount: want,
                        expires_at: f.now() + 3_600,
                    };
                    if matches!(c.try_refund_stray(&st, &f.sigv(&f.attestor, &st)), Ok(Ok(()))) {
                        stray_pool -= want;
                    }
                }
            }
            19 => {
                if !deposits.is_empty() {
                    let (id, _) = deposits[rng.below(deposits.len() as u64) as usize].clone();
                    let _ = c.try_cancel_unfunded(&id);
                }
            }
            _ => f.adv(rng.below(40)),
        }
        // A terminal payout never changes again: it is paid out once only.
        for id in &ids {
            if matches!(f.payout(id).status, Status::Settled | Status::Refunded) && !finished.contains(id) {
                finished.push(id.clone());
            }
        }
        for id in &finished {
            assert!(matches!(f.payout(id).status, Status::Settled | Status::Refunded));
        }
        f.check_invariants_with(&ids, stray_pool);
        // No tokens are created or destroyed.
        let total: i128 = f.all_providers().iter().map(|p| f.bal(p)).sum::<i128>()
            + f.bal(&f.sender)
            + f.bal(&f.contract)
            + f.bal(&f.admin);
        assert_eq!(total, supply, "token supply changed");
    }
}

#[test]
fn random_sequences_keep_every_invariant() {
    for seed in 1..=16u64 {
        run_sequence(seed, 60, false);
    }
}

#[test]
fn random_sequences_with_tbill_collateral_keep_every_invariant() {
    for seed in 100..=111u64 {
        run_sequence(seed, 60, true);
    }
}

// ---------------------------------------------------------------------------
// Version 4: reliability-based reserve
// ---------------------------------------------------------------------------

#[test]
fn reliability_matches_the_documented_formula_over_a_grid() {
    let f = F::new();
    for d in 0u32..14 {
        for m in 0u32..14 {
            for l in 0u32..4 {
                f.set_record(&f.pa, d, m, l);
                let (score, jobs, label) = f.c().get_reliability(&f.pa);
                let want = (100.0 * (d as f64 + 1.0) / ((d + m + l) as f64 + 2.0) + 0.5).floor() as u32;
                assert_eq!((score, jobs), (want, d + m + l), "d={d} m={m} l={l}");
                let name = if jobs < 5 { "New" } else if score >= 90 { "Good" } else if score >= 70 { "Fair" } else { "Poor" };
                assert_eq!(label, Symbol::new(&f.env, name), "label for d={d} m={m} l={l}");
            }
        }
    }
}

#[test]
fn a_poor_provider_reserves_120_percent_and_gets_exactly_that_back() {
    let f = F::new();
    f.set_record(&f.pa, 1, 6, 0); // 7 jobs, score 22: Poor
    assert_eq!(f.c().get_reserve_bps(&f.pa), 12_000);
    assert_eq!(f.c().get_reserve_bps(&f.pb), 10_000);
    let id = f.create(); // primary A (Poor), backup B
    assert_eq!(f.c().get_payout_reserve_bps(&id), (12_000, 10_000));
    assert_eq!(f.c().get_provider(&f.pa).reserved, 120 * U);
    assert_eq!(f.c().get_provider(&f.pb).reserved, 100 * U);
    f.check_invariants(&[id.clone()]);
    f.proof(&id);
    f.confirm(&id);
    // Settled: every reserve is released, to the unit.
    assert_eq!(f.c().get_provider(&f.pa).reserved, 0);
    assert_eq!(f.c().get_provider(&f.pb).reserved, 0);
    f.check_invariants(&[id]);
}

#[test]
fn a_poor_provider_needs_the_extra_deposit_and_others_do_not() {
    let f = F::new();
    f.set_record(&f.pa, 0, 8, 0); // Poor
    // 110 USDC of free deposit covers 100% but not 120%.
    f.c().withdraw_deposit(&f.pa, &(190 * U));
    assert_eq!(f.c().get_provider(&f.pa).deposit, 110 * U);
    let id = f.id();
    let req = f.request(&id);
    let (pq, bq) = (f.quote(&req, &f.pa, 0), f.quote(&req, &f.pb, 1));
    assert_err!(f.try_create(&req, &pq, &f.sign(&f.ka, &pq), &bq, &f.sign(&f.kb, &bq)), Error::InsufficientDeposit);
    // The same provider with a clean record only needs 100%.
    f.set_record(&f.pa, 9, 0, 0);
    f.create();
    assert_eq!(f.c().get_provider(&f.pa).reserved, 100 * U);
}

#[test]
fn a_provider_that_becomes_poor_mid_payout_still_releases_what_it_reserved() {
    let f = F::new();
    let id = f.create(); // A reserved 100% while it had no record
    f.set_record(&f.pa, 0, 20, 0); // now Poor
    assert_eq!(f.c().get_reserve_bps(&f.pa), 12_000);
    assert_eq!(f.c().get_payout_reserve_bps(&id), (10_000, 10_000));
    f.proof(&id);
    f.confirm(&id);
    assert_eq!(f.c().get_provider(&f.pa).reserved, 0);
    f.check_invariants(&[id]);
}

#[test]
fn a_payout_made_before_version_4_falls_back_to_the_rule() {
    let f = F::new();
    let id = f.create();
    // Erase the version 4 key, as if the payout came from an older version.
    f.env.as_contract(&f.contract, || f.env.storage().persistent().remove(&DataKey::ReserveBps(id.clone())));
    assert_eq!(f.c().get_payout_reserve_bps(&id), (10_000, 10_000));
    f.proof(&id);
    f.confirm(&id);
    assert_eq!(f.c().get_provider(&f.pa).reserved, 0);
    assert_eq!(f.c().get_provider(&f.pb).reserved, 0);
    f.check_invariants(&[id]);
}

#[test]
fn failover_and_refund_release_the_right_reserve_for_a_poor_primary() {
    let f = F::new();
    f.set_record(&f.pa, 0, 9, 0); // Poor
    let id = f.create();
    assert_eq!(f.c().get_provider(&f.pa).reserved, 120 * U);
    f.pass_end(&id);
    f.c().fail_over(&id);
    // A's reserve is released at failover; B still holds its own.
    assert_eq!(f.c().get_provider(&f.pa).reserved, 0);
    assert_eq!(f.c().get_provider(&f.pb).reserved, 100 * U);
    f.pass_end(&id);
    f.c().refund_expired(&id);
    assert_eq!(f.c().get_provider(&f.pb).reserved, 0);
    f.check_invariants(&[id]);
}

// ---------------------------------------------------------------------------
// Version 4: repeat-claimant record
// ---------------------------------------------------------------------------

fn dispute_and_rule(f: &F, who: &Address, provider_wins: bool) {
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, who, &f.reason());
    f.c().resolve_dispute(&id, &provider_wins);
}

#[test]
fn a_claimant_record_counts_opened_rejected_and_upheld_disputes() {
    let f = F::new();
    assert_eq!(f.c().get_claimant(&f.sender), ClaimantRecord { opened: 0, rejected: 0, upheld: 0 });
    dispute_and_rule(&f, &f.sender, true); // rejected
    assert_eq!(f.c().get_claimant(&f.sender), ClaimantRecord { opened: 1, rejected: 1, upheld: 0 });
    assert!(!f.c().is_flagged_claimant(&f.sender)); // one rejection is not a pattern
    dispute_and_rule(&f, &f.sender, false); // upheld
    assert_eq!(f.c().get_claimant(&f.sender), ClaimantRecord { opened: 2, rejected: 1, upheld: 1 });
    // The confirmer's own record is separate.
    assert_eq!(f.c().get_claimant(&f.confirmer), ClaimantRecord::default());
}

#[test]
fn a_repeat_claimant_is_flagged_only_after_two_rejections_and_a_majority() {
    let f = F::new();
    dispute_and_rule(&f, &f.sender, true);
    dispute_and_rule(&f, &f.sender, true);
    assert!(f.c().is_flagged_claimant(&f.sender)); // 2 rejected of 2 opened
    // Mostly upheld disputes are not a pattern: 2 rejected of 5 opened.
    let g = F::new();
    for won in [true, false, false, false, true] {
        dispute_and_rule(&g, &g.sender, won);
    }
    assert_eq!(g.c().get_claimant(&g.sender), ClaimantRecord { opened: 5, rejected: 2, upheld: 3 });
    assert!(!g.c().is_flagged_claimant(&g.sender));
}

#[test]
fn an_arbiter_that_stays_silent_records_an_opened_dispute_but_no_ruling() {
    let f = F::new();
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.sender, &f.reason());
    f.set_time(f.payout(&id).arbiter_deadline + 1);
    f.c().resolve_timeout(&id);
    assert_eq!(f.c().get_claimant(&f.sender), ClaimantRecord { opened: 1, rejected: 0, upheld: 0 });
    assert!(!f.c().is_flagged_claimant(&f.sender));
    f.check_invariants(&[id]);
}

#[test]
fn the_claimant_record_changes_no_money() {
    let f = F::new();
    let s = snap(&f);
    let id = f.create();
    f.proof(&id);
    f.c().open_dispute(&id, &f.confirmer, &f.reason());
    f.c().resolve_dispute(&id, &true);
    // Same payoff as before version 4 (see dispute_won_by_provider_settles_normally).
    assert_eq!(f.net(&f.pa) - s.a, 1_008_000_000);
    f.check_invariants(&[id]);
}
