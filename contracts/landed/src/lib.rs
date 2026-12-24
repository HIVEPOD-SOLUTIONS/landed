//! Landed: a payout escrow where the money still arrives when a provider fails.
//!
//! The sender's token stays in this contract until delivery is proven by an
//! attestor-signed receipt. If the main provider misses its deadline, anyone
//! can call `fail_over` and the backup provider takes over (and is later paid
//! the main provider's penalty). If both miss, the sender is refunded.
//!
//! See `docs/TRUST.md` for what a user has to trust in v1. No admin function
//! moves payout funds or deposits directly; the admin CAN replace the code, but
//! only after a public timelock (see `propose_upgrade`), so read TRUST.md.
#![no_std]

mod events;
mod types;

#[cfg(test)]
mod test;

use stellar_access::ownable::{self as ownable, Ownable};
use stellar_contract_utils::pausable::{self as pausable, Pausable};
use soroban_sdk::{
    contract, contractclient, contractimpl, panic_with_error, token, xdr::ToXdr, Address, Bytes, BytesN, Env,
    Symbol, Vec,
};

pub use types::*;

const TTL_THRESHOLD: u32 = 100_000; // about 5.8 days of ledgers
const TTL_EXTEND: u32 = 535_680; // about 31 days of ledgers (>= 30 days for active payouts)
const BPS: i128 = 10_000;
/// Contract code version (see `version()`).
const VERSION: u32 = 4;

/// What the T-bill oracle must provide: the price of one T-bill unit in the main
/// token (7 decimals) and when it was last updated.
#[contractclient(name = "OracleClient")]
pub trait OracleInterface {
    fn price(env: Env) -> (i128, u64);
}

#[contract]
pub struct LandedContract;

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

fn extend_instance(env: &Env) {
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn extend_persistent(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND);
}

fn read_totals(env: &Env) -> Totals {
    env.storage().instance().get(&DataKey::Totals).unwrap()
}

fn write_totals(env: &Env, t: &Totals) {
    env.storage().instance().set(&DataKey::Totals, t);
}

fn read_rules(env: &Env) -> Rules {
    env.storage().instance().get(&DataKey::Rules).unwrap()
}

fn read_payout(env: &Env, id: &BytesN<32>) -> Result<Payout, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Payout(id.clone()))
        .ok_or(Error::PayoutNotFound)
}

fn write_payout(env: &Env, p: &Payout) {
    let key = DataKey::Payout(p.id.clone());
    env.storage().persistent().set(&key, p);
    extend_persistent(env, &key);
}

fn read_provider(env: &Env, addr: &Address) -> Result<Provider, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Provider(addr.clone()))
        .ok_or(Error::ProviderNotFound)
}

fn write_provider(env: &Env, addr: &Address, p: &Provider) {
    let key = DataKey::Provider(addr.clone());
    env.storage().persistent().set(&key, p);
    extend_persistent(env, &key);
}

fn read_claimable(env: &Env, owner: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::Claimable(owner.clone()))
        .unwrap_or(0)
}

fn write_claimable(env: &Env, owner: &Address, v: i128) {
    let key = DataKey::Claimable(owner.clone());
    if v == 0 {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &v);
        extend_persistent(env, &key);
    }
}

fn token_client(env: &Env) -> token::Client<'_> {
    let addr: Address = env.storage().instance().get(&DataKey::Token).unwrap();
    token::Client::new(env, &addr)
}

fn tbill_cfg(env: &Env) -> Option<TbillConfig> {
    env.storage().instance().get(&DataKey::Tbill)
}

fn tbill_client<'a>(env: &'a Env, cfg: &TbillConfig) -> token::Client<'a> {
    token::Client::new(env, &cfg.token)
}

fn read_claimable_t(env: &Env, owner: &Address) -> i128 {
    env.storage().persistent().get(&DataKey::ClaimableT(owner.clone())).unwrap_or(0)
}

fn write_claimable_t(env: &Env, owner: &Address, v: i128) {
    let key = DataKey::ClaimableT(owner.clone());
    if v == 0 {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &v);
        extend_persistent(env, &key);
    }
}

/// The admin: OpenZeppelin's owner, or (only on a contract upgraded from version 1 or 2 that has
/// not yet run `migrate_to_openzeppelin`) the legacy admin.
fn admin_address(env: &Env) -> Address {
    match ownable::get_owner(env) {
        Some(owner) => owner,
        None => env.storage().instance().get(&DataKey::Admin).unwrap(),
    }
}

fn require_admin(env: &Env) {
    admin_address(env).require_auth();
}

/// OpenZeppelin's pause flag. Versions 1 and 2 stored theirs as `DataKey::Paused`, which encodes
/// to exactly the same storage key as OpenZeppelin's `PausableStorageKey::Paused`, so an upgraded
/// contract's existing pause state is read as is. A test pins this down.
fn is_paused(env: &Env) -> bool {
    pausable::paused(env)
}

// ---------------------------------------------------------------------------
// Arithmetic
// ---------------------------------------------------------------------------

fn add(a: i128, b: i128) -> i128 {
    a.checked_add(b).unwrap_or_else(|| overflow())
}

fn sub(a: i128, b: i128) -> i128 {
    a.checked_sub(b).unwrap_or_else(|| overflow())
}

fn overflow() -> ! {
    // No Env here; a plain panic traps the call and the whole tx reverts.
    panic!("overflow")
}

/// `amount * bps / 10_000`, rounded down.
fn bps_of(env: &Env, amount: i128, bps: u32) -> i128 {
    match amount.checked_mul(bps as i128) {
        Some(v) => v / BPS,
        None => panic_with_error!(env, Error::Overflow),
    }
}

/// Jobs a provider needs before its reliability is more than "New".
pub const SCORE_MIN_JOBS: u32 = 5;
/// A Poor provider reserves 12/10 of the normal reserve (so 120% when the rule is 100%). Only ever
/// more than the rule, never less, so a sender is never less covered than the rule says.
const POOR_RESERVE_NUM: u32 = 12;
const POOR_RESERVE_DEN: u32 = 10;

/// Reliability tiers, from the provider's own counters. Same formula as the API's TypeScript:
/// score = round(100 * (delivered + 1) / (jobs + 2)), shown as New below 5 jobs.
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Tier {
    New,
    Good,
    Fair,
    Poor,
}

fn reliability_of(prov: &Provider) -> (u32, u32, Tier) {
    let jobs = prov.delivered.saturating_add(prov.missed).saturating_add(prov.disputes_lost);
    let denom = jobs as u64 + 2;
    // Integer form of Math.round(100 * (d + 1) / denom), rounding halves up.
    let score = ((200 * (prov.delivered as u64 + 1) + denom) / (2 * denom)) as u32;
    let tier = if jobs < SCORE_MIN_JOBS {
        Tier::New
    } else if score >= 90 {
        Tier::Good
    } else if score >= 70 {
        Tier::Fair
    } else {
        Tier::Poor
    };
    (score, jobs, tier)
}

fn tier_symbol(env: &Env, t: Tier) -> Symbol {
    Symbol::new(
        env,
        match t {
            Tier::New => "New",
            Tier::Good => "Good",
            Tier::Fair => "Fair",
            Tier::Poor => "Poor",
        },
    )
}

/// The reserve (basis points of the payout) this provider must hold for a new payout.
fn reserve_bps_for(rules: &Rules, prov: &Provider) -> u32 {
    match reliability_of(prov).2 {
        Tier::Poor => rules.reserve_bps.saturating_mul(POOR_RESERVE_NUM) / POOR_RESERVE_DEN,
        _ => rules.reserve_bps,
    }
}

fn write_reserve_bps(env: &Env, id: &BytesN<32>, primary_bps: u32, backup_bps: u32) {
    let key = DataKey::ReserveBps(id.clone());
    env.storage().persistent().set(&key, &(primary_bps, backup_bps));
    extend_persistent(env, &key);
}

/// What one provider reserved (or must reserve) for this payout, in the main token.
fn reserve_of(env: &Env, p: &Payout, backup: bool) -> i128 {
    let bps = match env
        .storage()
        .persistent()
        .get::<_, (u32, u32)>(&DataKey::ReserveBps(p.id.clone()))
    {
        Some((a, b)) => if backup { b } else { a },
        None => p.rules.reserve_bps,
    };
    bps_of(env, p.amount, bps)
}

fn validate_rules(env: &Env, r: &Rules) {
    let ok = r.primary_window > 0
        && r.backup_window > 0
        && r.proof_grace > 0
        && r.dispute_window > 0
        && r.arbiter_window > 0
        && r.dispute_bond_bps <= 10_000
        && r.funding_window > 0
        && r.late_penalty_bps <= 10_000
        && r.fraud_slash_bps <= 10_000
        && r.protocol_fee_bps <= 10_000
        && r.reserve_bps <= 10_000
        // The reserve must always cover the worst penalty it can be charged.
        && r.reserve_bps >= r.late_penalty_bps
        && r.reserve_bps >= r.fraud_slash_bps
        && r.min_amount > 0
        && r.min_amount <= r.max_amount;
    if !ok {
        panic_with_error!(env, Error::InvalidRules);
    }
}

// ---------------------------------------------------------------------------
// Signature checks
// ---------------------------------------------------------------------------

/// Sign the SHA-256 hash of the XDR-encoded struct with ed25519.
fn verify_signed<T: ToXdr>(env: &Env, key: &BytesN<32>, msg: T, sig: &BytesN<64>) {
    let xdr: Bytes = msg.to_xdr(env);
    let hash: Bytes = env.crypto().sha256(&xdr).to_bytes().into();
    env.crypto().ed25519_verify(key, &hash, sig);
}

/// Threshold check for the attestor set (P2: several attestors).
///
/// `sigs[i]` belongs to attestor key `i`; an all-zero slot means that attestor
/// did not sign. Every non-zero signature must verify (a bad one traps), and at
/// least `threshold` slots must be filled. Index alignment plus a set with no
/// duplicate keys means one key can never be counted twice.
fn verify_attested<T: ToXdr>(env: &Env, msg: T, sigs: &Vec<BytesN<64>>) -> Result<(), Error> {
    let keys: Vec<BytesN<32>> = env.storage().instance().get(&DataKey::Attestors).unwrap();
    let threshold: u32 = env.storage().instance().get(&DataKey::AttestorThreshold).unwrap();
    if sigs.len() != keys.len() {
        return Err(Error::BadSignatureSet);
    }
    let xdr: Bytes = msg.to_xdr(env);
    let digest: Bytes = env.crypto().sha256(&xdr).to_bytes().into();
    let empty = BytesN::from_array(env, &[0u8; 64]);
    let mut valid = 0u32;
    for i in 0..keys.len() {
        let sig = sigs.get(i).unwrap();
        if sig == empty {
            continue;
        }
        env.crypto().ed25519_verify(&keys.get(i).unwrap(), &digest, &sig);
        valid += 1;
    }
    if valid < threshold {
        return Err(Error::NotEnoughSignatures);
    }
    Ok(())
}

fn validate_attestors(env: &Env, keys: &Vec<BytesN<32>>, threshold: u32) -> Result<(), Error> {
    if keys.is_empty() || keys.len() > 10 || threshold == 0 || threshold > keys.len() {
        return Err(Error::InvalidAttestorSet);
    }
    for i in 0..keys.len() {
        for j in (i + 1)..keys.len() {
            if keys.get(i).unwrap() == keys.get(j).unwrap() {
                return Err(Error::InvalidAttestorSet);
            }
        }
    }
    let _ = env;
    Ok(())
}

fn store_attestors(env: &Env, keys: &Vec<BytesN<32>>, threshold: u32) {
    let s = env.storage().instance();
    s.set(&DataKey::Attestors, keys);
    s.set(&DataKey::AttestorThreshold, &threshold);
}

fn check_quote(
    env: &Env,
    q: &Quote,
    sig: &BytesN<64>,
    provider: &Address,
    attempt: u32,
    sender: &Address,
    req: &PayoutRequest,
) -> Result<(), Error> {
    let matches = q.kind == Symbol::new(env, "quote_v1")
        && q.network_id == env.ledger().network_id()
        && q.contract == env.current_contract_address()
        && q.payout_id == req.id
        && q.provider == *provider
        && q.attempt == attempt
        && q.sender == *sender
        && q.amount == req.amount
        && q.fee == req.fee
        && q.fiat_minor == req.fiat_minor
        && q.currency == req.currency
        && q.terms_hash == req.terms_hash;
    if !matches {
        return Err(Error::BadQuote);
    }
    if q.expires_at <= env.ledger().timestamp() {
        return Err(Error::QuoteExpired);
    }
    let prov = read_provider(env, provider)?;
    verify_signed(env, &prov.quote_key, q.clone(), sig);
    Ok(())
}

fn check_attestation(
    env: &Env,
    p: &Payout,
    a: &Attestation,
    sigs: &Vec<BytesN<64>>,
    kind: &str,
) -> Result<(), Error> {
    let provider = active_provider(p);
    let matches = a.kind == Symbol::new(env, kind)
        && a.network_id == env.ledger().network_id()
        && a.contract == env.current_contract_address()
        && a.payout_id == p.id
        && a.provider == provider
        && a.attempt == p.attempt
        && a.fiat_minor == p.fiat_minor
        && a.currency == p.currency
        && a.terms_hash == p.terms_hash;
    if !matches {
        return Err(Error::BadAttestation);
    }
    let now = env.ledger().timestamp();
    if a.expires_at <= now {
        return Err(Error::AttestationExpired);
    }
    // `paid_at` must fall inside this attempt's own window. The grace
    // period is only for getting the proof on chain, never for paying.
    if a.paid_at < p.attempt_started_at || a.paid_at > p.current_deadline {
        return Err(Error::PaidAtOutOfRange);
    }
    verify_attested(env, a.clone(), sigs)
}

// ---------------------------------------------------------------------------
// Internal money movement
// ---------------------------------------------------------------------------

fn active_provider(p: &Payout) -> Address {
    if p.attempt == 0 {
        p.primary.clone()
    } else {
        p.backup.clone()
    }
}

fn min_u64(a: u64, b: u64) -> u64 {
    if a < b {
        a
    } else {
        b
    }
}

fn end_of(p: &Payout) -> u64 {
    p.current_deadline.saturating_add(p.rules.proof_grace)
}

const PRICE_SCALE: i128 = 10_000_000;

fn ceil_div(a: i128, b: i128) -> i128 {
    let q = a / b;
    if a % b == 0 {
        q
    } else {
        q + 1
    }
}

/// A price no older than `max_age`, or an error. Only needed when a provider
/// reserves T-bill collateral: later steps use the price stored in the payout,
/// so a stale oracle can never block a failover, refund or settlement.
fn fresh_price(env: &Env, cfg: &TbillConfig) -> Result<i128, Error> {
    let (price, updated) = OracleClient::new(env, &cfg.oracle).price();
    if price <= 0 {
        return Err(Error::InvalidPrice);
    }
    if env.ledger().timestamp() > updated.saturating_add(cfg.max_age) {
        return Err(Error::StalePrice);
    }
    Ok(price)
}

/// T-bill units that cover `reserve` of the main token at `price`, after the haircut.
fn tbill_needed(env: &Env, reserve: i128, price: i128, haircut_bps: u32) -> i128 {
    let num = match reserve.checked_mul(PRICE_SCALE).and_then(|v| v.checked_mul(BPS)) {
        Some(v) => v,
        None => panic_with_error!(env, Error::Overflow),
    };
    let den = match price.checked_mul(haircut_bps as i128) {
        Some(v) => v,
        None => panic_with_error!(env, Error::Overflow),
    };
    ceil_div(num, den)
}

/// T-bill units worth `usdc` at `price` (no haircut: penalties are paid at face value).
fn tbill_for(env: &Env, usdc: i128, price: i128) -> i128 {
    match usdc.checked_mul(PRICE_SCALE) {
        Some(v) => ceil_div(v, price),
        None => panic_with_error!(env, Error::Overflow),
    }
}

/// Reserve `reserve` of collateral from a provider: the main token if it has
/// enough free, otherwise T-bills. Returns (posted as T-bills, units reserved).
fn reserve_for(env: &Env, prov: &mut Provider, reserve: i128, price: &mut Option<i128>) -> Result<(bool, i128), Error> {
    if sub(prov.deposit, prov.reserved) >= reserve {
        prov.reserved = add(prov.reserved, reserve);
        return Ok((false, reserve));
    }
    let cfg = tbill_cfg(env).ok_or(Error::InsufficientDeposit)?;
    let px = match *price {
        Some(p) => p,
        None => {
            let p = fresh_price(env, &cfg)?;
            *price = Some(p);
            p
        }
    };
    let need = tbill_needed(env, reserve, px, cfg.haircut_bps);
    if sub(prov.tbill_deposit, prov.tbill_reserved) < need {
        return Err(Error::InsufficientDeposit);
    }
    prov.tbill_reserved = add(prov.tbill_reserved, need);
    Ok((true, need))
}

/// Take a penalty from a provider in the token it posted as collateral.
/// Returns (main token taken, T-bills taken). Never more than the provider holds.
fn take_penalty(env: &Env, addr: &Address, tbill: bool, usdc_value: i128, price: i128) -> (i128, i128) {
    if !tbill {
        return (take_from_deposit(env, addr, usdc_value), 0);
    }
    let want = tbill_for(env, usdc_value, price);
    let mut prov = read_provider(env, addr).unwrap();
    let taken = if want < prov.tbill_deposit { want } else { prov.tbill_deposit };
    prov.tbill_deposit = sub(prov.tbill_deposit, taken);
    write_provider(env, addr, &prov);
    let mut t = read_totals(env);
    t.tbill_deposits = sub(t.tbill_deposits, taken);
    write_totals(env, &t);
    (0, taken)
}

/// Pay T-bills out of the contract; a failed transfer becomes a claimable balance.
fn pay_t(env: &Env, payout_id: &BytesN<32>, to: &Address, amount: i128) {
    if amount <= 0 {
        return;
    }
    let cfg = tbill_cfg(env).unwrap();
    let ok = matches!(
        tbill_client(env, &cfg).try_transfer(&env.current_contract_address(), to, &amount),
        Ok(Ok(()))
    );
    if ok {
        events::TbillPaid { payout_id: payout_id.clone(), to: to.clone(), amount }.publish(env);
    } else {
        let mut t = read_totals(env);
        t.tbill_claimable = add(t.tbill_claimable, amount);
        write_totals(env, &t);
        write_claimable_t(env, to, add(read_claimable_t(env, to), amount));
        events::Claimable { owner: to.clone(), amount }.publish(env);
    }
}

/// Release one provider's reserve for this payout, if still held.
fn release_reserve(env: &Env, p: &mut Payout, backup: bool) {
    let held = if backup { p.backup_reserved } else { p.primary_reserved };
    if !held {
        return;
    }
    let addr = if backup { p.backup.clone() } else { p.primary.clone() };
    let mut prov = read_provider(env, &addr).unwrap();
    let (in_tbill, units) = if backup { (p.backup_tbill, p.backup_res_t) } else { (p.primary_tbill, p.primary_res_t) };
    if in_tbill {
        prov.tbill_reserved = sub(prov.tbill_reserved, units);
    } else {
        prov.reserved = sub(prov.reserved, reserve_of(env, p, backup));
    }
    write_provider(env, &addr, &prov);
    if backup {
        p.backup_reserved = false;
    } else {
        p.primary_reserved = false;
    }
}

fn release_all(env: &Env, p: &mut Payout) {
    release_reserve(env, p, false);
    release_reserve(env, p, true);
}

/// Pay out of the contract. A failed transfer (for example a missing
/// trustline) never traps the payout: the amount becomes claimable.
fn pay(env: &Env, to: &Address, amount: i128) {
    if amount <= 0 {
        return;
    }
    let ok = matches!(
        token_client(env).try_transfer(&env.current_contract_address(), to, &amount),
        Ok(Ok(()))
    );
    if !ok {
        let mut t = read_totals(env);
        t.claimable = add(t.claimable, amount);
        write_totals(env, &t);
        write_claimable(env, to, add(read_claimable(env, to), amount));
        events::Claimable {
            owner: to.clone(),
            amount,
        }
        .publish(env);
    }
}

/// The provider has delivered and nothing is contested: pay it.
fn settle(env: &Env, p: &mut Payout) {
    let provider = active_provider(p);
    let funds = add(p.amount, p.fee);
    let cap = bps_of(env, p.amount, p.rules.protocol_fee_bps);
    let protocol_fee = if p.fee < cap { p.fee } else { cap };
    // B's bonus always equals A's held penalty and never exceeds it.
    let bonus = p.held_penalty;
    let bonus_t = p.held_penalty_t;
    let to_provider = add(sub(funds, protocol_fee), bonus);

    let mut t = read_totals(env);
    t.active_funds = sub(t.active_funds, funds);
    t.held_penalties = sub(t.held_penalties, bonus);
    t.tbill_held = sub(t.tbill_held, bonus_t);
    t.protocol_fees = add(t.protocol_fees, protocol_fee);
    write_totals(env, &t);

    release_all(env, p);
    let mut prov = read_provider(env, &provider).unwrap();
    prov.delivered += 1;
    write_provider(env, &provider, &prov);

    p.status = Status::Settled;
    p.held_penalty = 0;
    p.held_penalty_t = 0;
    write_payout(env, p);
    events::Settled {
        payout_id: p.id.clone(),
        provider: provider.clone(),
        attempt: p.attempt,
        to_provider,
        protocol_fee,
        bonus,
    }
    .publish(env);
    pay(env, &provider, to_provider);
    pay_t(env, &p.id, &provider, bonus_t);
}

/// Refund the sender `amount + fee + extra`. `extra` is any penalty that is
/// handed to the sender, on top of the penalty already held in the payout.
fn refund_sender(env: &Env, p: &mut Payout, extra: i128, extra_t: i128, reason: u32) {
    let funds = add(p.amount, p.fee);
    let held = p.held_penalty;
    let held_t = p.held_penalty_t;
    let to_sender = add(add(funds, held), extra);

    let mut t = read_totals(env);
    t.active_funds = sub(t.active_funds, funds);
    t.held_penalties = sub(t.held_penalties, held);
    t.tbill_held = sub(t.tbill_held, held_t);
    write_totals(env, &t);

    release_all(env, p);
    p.status = Status::Refunded;
    p.held_penalty = 0;
    p.held_penalty_t = 0;
    write_payout(env, p);
    events::Refunded {
        payout_id: p.id.clone(),
        sender: p.sender.clone(),
        attempt: p.attempt,
        to_sender,
        penalties_included: add(held, extra),
        reason,
    }
    .publish(env);
    pay(env, &p.sender, to_sender);
    pay_t(env, &p.id, &p.sender, add(held_t, extra_t));
}

/// Take a penalty from a provider's deposit (never more than it holds).
/// Returns the amount actually taken. The caller decides where it goes.
fn take_from_deposit(env: &Env, addr: &Address, want: i128) -> i128 {
    let mut prov = read_provider(env, addr).unwrap();
    let taken = if want < prov.deposit { want } else { prov.deposit };
    prov.deposit = sub(prov.deposit, taken);
    write_provider(env, addr, &prov);
    let mut t = read_totals(env);
    t.deposits = sub(t.deposits, taken);
    write_totals(env, &t);
    taken
}

/// Checks 1-5 of `create_payout`, shared with `create_deposit_payout`: not
/// paused, fresh ID, sender authorises, distinct active providers, limits and
/// two valid quotes. Returns the rules and both provider records.
fn precheck(
    env: &Env,
    sender: &Address,
    request: &PayoutRequest,
    primary_quote: &Quote,
    primary_sig: &BytesN<64>,
    backup_quote: &Quote,
    backup_sig: &BytesN<64>,
) -> Result<(Rules, Provider, Provider), Error> {
        // 1. Not paused, and the ID has never been used.
        if is_paused(env) {
            return Err(Error::Paused);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::Payout(request.id.clone()))
        {
            return Err(Error::PayoutExists);
        }
        // 2. The sender authorises.
        sender.require_auth();
        // 3. Distinct, active providers who are not the sender.
        if request.primary == request.backup {
            return Err(Error::SamePrimaryBackup);
        }
        if request.primary == *sender || request.backup == *sender {
            return Err(Error::ProviderIsSender);
        }
        let prim = read_provider(env, &request.primary)?;
        let back = read_provider(env, &request.backup)?;
        if !prim.active || !back.active {
            return Err(Error::ProviderInactive);
        }
        // 4. Limits.
        let rules = read_rules(env);
        if request.amount < rules.min_amount || request.amount > rules.max_amount {
            return Err(Error::AmountOutOfRange);
        }
        if request.fee < 0 {
            return Err(Error::InvalidFee);
        }
        if request.fiat_minor <= 0 {
            return Err(Error::InvalidFiatAmount);
        }
        // 5. Both quotes are signed, unexpired and match every term.
        check_quote(env, primary_quote, primary_sig, &request.primary, 0, sender, request)?;
        check_quote(env, backup_quote, backup_sig, &request.backup, 1, sender, request)?;
    Ok((rules, prim, back))
}

/// Tokens the contract holds beyond every bucket it accounts for. Only these
/// can fund a deposit-address payout or be refunded as stray: a signed message
/// can never spend deposits, live payout funds, penalties, claims or fees.
fn unaccounted(env: &Env) -> i128 {
    let t = read_totals(env);
    let accounted = add(
        add(add(t.deposits, t.active_funds), add(t.held_penalties, t.claimable)),
        add(add(t.protocol_fees, t.insurance), t.bonds),
    );
    sub(token_client(env).balance(&env.current_contract_address()), accounted)
}

fn tx_used(env: &Env, tx: &BytesN<32>) -> bool {
    env.storage().persistent().has(&DataKey::UsedTx(tx.clone()))
}

fn mark_tx_used(env: &Env, tx: &BytesN<32>) {
    let key = DataKey::UsedTx(tx.clone());
    env.storage().persistent().set(&key, &true);
    extend_persistent(env, &key);
}

fn check_funding(env: &Env, p: &Payout, f: &Funding, sigs: &Vec<BytesN<64>>) -> Result<(), Error> {
    let matches = f.kind == Symbol::new(env, "funded_v1")
        && f.network_id == env.ledger().network_id()
        && f.contract == env.current_contract_address()
        && f.payout_id == p.id
        && f.deposit_id == p.deposit_id;
    if !matches {
        return Err(Error::BadAttestation);
    }
    // Exactly amount + fee: a wrong amount is a stray deposit, not a funding.
    if f.amount != add(p.amount, p.fee) {
        return Err(Error::FundingMismatch);
    }
    if f.expires_at <= env.ledger().timestamp() {
        return Err(Error::AttestationExpired);
    }
    verify_attested(env, f.clone(), sigs)
}

/// Remove a payout's dispute bond from the books and return it with its owner.
/// The caller pays it out after the payout itself has been settled or refunded.
fn take_bond(env: &Env, p: &mut Payout) -> (i128, Option<Address>) {
    let bond = p.bond;
    let holder = p.bond_holder.take();
    if bond > 0 {
        let mut t = read_totals(env);
        t.bonds = sub(t.bonds, bond);
        write_totals(env, &t);
    }
    p.bond = 0;
    (bond, holder)
}

fn read_claimant(env: &Env, who: &Address) -> ClaimantRecord {
    env.storage().persistent().get(&DataKey::Claimant(who.clone())).unwrap_or_default()
}

fn write_claimant(env: &Env, who: &Address, r: &ClaimantRecord) {
    let key = DataKey::Claimant(who.clone());
    env.storage().persistent().set(&key, r);
    extend_persistent(env, &key);
}

fn record_dispute_opened(env: &Env, id: &BytesN<32>, by: &Address) {
    let mut r = read_claimant(env, by);
    r.opened = r.opened.saturating_add(1);
    write_claimant(env, by, &r);
    let key = DataKey::Disputer(id.clone());
    env.storage().persistent().set(&key, by);
    extend_persistent(env, &key);
}

/// The arbiter ruled. Recorded against whoever opened the dispute (nothing for a payout whose
/// dispute was opened before version 4).
fn record_dispute_outcome(env: &Env, id: &BytesN<32>, upheld: bool) {
    let who: Option<Address> = env.storage().persistent().get(&DataKey::Disputer(id.clone()));
    if let Some(who) = who {
        let mut r = read_claimant(env, &who);
        if upheld {
            r.upheld = r.upheld.saturating_add(1);
        } else {
            r.rejected = r.rejected.saturating_add(1);
        }
        write_claimant(env, &who, &r);
    }
}

/// A repeat claimant: at least two rejected disputes, and at least half of everything they opened.
/// Informational only.
pub const FLAG_MIN_REJECTED: u32 = 2;

fn is_flagged(r: &ClaimantRecord) -> bool {
    r.rejected >= FLAG_MIN_REJECTED && (r.rejected as u64) * 2 >= r.opened as u64
}

const REASON_BOTH_FAILED: u32 = 0;
const REASON_BAD_DESTINATION: u32 = 1;
const REASON_DISPUTE_LOST: u32 = 2;

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[contractimpl]
impl LandedContract {
    /// A constructor, so nobody can initialise the contract before us.
    pub fn __constructor(
        env: Env,
        admin: Address,
        arbiter: Address,
        token: Address,
        attestor_keys: Vec<BytesN<32>>,
        attestor_threshold: u32,
        rules: Rules,
        upgrade_delay: u64,
    ) {
        validate_rules(&env, &rules);
        env.storage().instance().set(&DataKey::UpgradeDelay, &upgrade_delay);
        if validate_attestors(&env, &attestor_keys, attestor_threshold).is_err() {
            panic_with_error!(&env, Error::InvalidAttestorSet);
        }
        store_attestors(&env, &attestor_keys, attestor_threshold);
        let s = env.storage().instance();
        ownable::set_owner(&env, &admin);
        s.set(&DataKey::Arbiter, &arbiter);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Rules, &rules);
        s.set(
            &DataKey::Totals,
            &Totals {
                deposits: 0,
                active_funds: 0,
                held_penalties: 0,
                claimable: 0,
                protocol_fees: 0,
                insurance: 0,
                bonds: 0,
                tbill_deposits: 0,
                tbill_held: 0,
                tbill_claimable: 0,
                tbill_insurance: 0,
            },
        );
        extend_instance(&env);
    }

    // ----- Admin ---------------------------------------------------------
    // None of these can move payout funds or provider deposits.

    pub fn add_provider(env: Env, provider: Address, quote_key: BytesN<32>) -> Result<(), Error> {
        require_admin(&env);
        if env
            .storage()
            .persistent()
            .has(&DataKey::Provider(provider.clone()))
        {
            return Err(Error::ProviderExists);
        }
        write_provider(
            &env,
            &provider,
            &Provider {
                quote_key,
                active: true,
                deposit: 0,
                reserved: 0,
                delivered: 0,
                missed: 0,
                disputes_lost: 0,
                tbill_deposit: 0,
                tbill_reserved: 0,
            },
        );
        extend_instance(&env);
        Ok(())
    }

    pub fn set_provider_active(env: Env, provider: Address, active: bool) -> Result<(), Error> {
        require_admin(&env);
        let mut p = read_provider(&env, &provider)?;
        p.active = active;
        write_provider(&env, &provider, &p);
        extend_instance(&env);
        Ok(())
    }

    /// Changes apply to new payouts only; live payouts keep their copy.
    pub fn set_rules(env: Env, rules: Rules) {
        require_admin(&env);
        validate_rules(&env, &rules);
        env.storage().instance().set(&DataKey::Rules, &rules);
        extend_instance(&env);
    }

    /// Replace the whole attestor set and its threshold (rotation, or going from 1-of-1 to M-of-N).
    pub fn set_attestors(env: Env, keys: Vec<BytesN<32>>, threshold: u32) -> Result<(), Error> {
        require_admin(&env);
        validate_attestors(&env, &keys, threshold)?;
        store_attestors(&env, &keys, threshold);
        extend_instance(&env);
        Ok(())
    }

    // ----- Timelocked upgrade --------------------------------------------
    //
    // The admin can replace the contract's code, but only in the open: it first
    // announces the new code hash, and the upgrade can run only after the delay
    // (fixed when the contract is deployed, and only ever increased). Until then
    // anyone can see what is coming and users can withdraw, and the admin can
    // cancel. For real money make the admin a multisig account, set a delay of
    // days, and audit every new build: an upgrade can change ANY rule, including
    // who can move funds. New code must also keep the stored data layout.

    pub fn propose_upgrade(env: Env, wasm_hash: BytesN<32>) -> Result<(), Error> {
        require_admin(&env);
        if env.storage().instance().has(&DataKey::PendingUpgrade) {
            return Err(Error::UpgradePending);
        }
        let delay: u64 = env.storage().instance().get(&DataKey::UpgradeDelay).unwrap_or(0);
        let executable_at = env.ledger().timestamp().saturating_add(delay);
        env.storage().instance().set(&DataKey::PendingUpgrade, &PendingUpgrade { wasm_hash: wasm_hash.clone(), executable_at });
        extend_instance(&env);
        events::UpgradeProposed { wasm_hash, executable_at }.publish(&env);
        Ok(())
    }

    pub fn cancel_upgrade(env: Env) -> Result<(), Error> {
        require_admin(&env);
        let pending: PendingUpgrade = env.storage().instance().get(&DataKey::PendingUpgrade).ok_or(Error::NoUpgradePending)?;
        env.storage().instance().remove(&DataKey::PendingUpgrade);
        extend_instance(&env);
        events::UpgradeCancelled { wasm_hash: pending.wasm_hash }.publish(&env);
        Ok(())
    }

    /// Install the announced code once the delay has passed. The WASM must already be uploaded.
    pub fn execute_upgrade(env: Env) -> Result<(), Error> {
        require_admin(&env);
        let pending: PendingUpgrade = env.storage().instance().get(&DataKey::PendingUpgrade).ok_or(Error::NoUpgradePending)?;
        if env.ledger().timestamp() < pending.executable_at {
            return Err(Error::UpgradeNotReady);
        }
        env.storage().instance().remove(&DataKey::PendingUpgrade);
        extend_instance(&env);
        events::Upgraded { wasm_hash: pending.wasm_hash.clone() }.publish(&env);
        env.deployer().update_current_contract(soroban_sdk::ContractExecutable::Wasm(pending.wasm_hash));
        Ok(())
    }

    /// The delay can only be made longer, never shorter, so the timelock cannot be dodged.
    pub fn raise_upgrade_delay(env: Env, delay: u64) -> Result<(), Error> {
        require_admin(&env);
        let current: u64 = env.storage().instance().get(&DataKey::UpgradeDelay).unwrap_or(0);
        if delay <= current {
            return Err(Error::InvalidUpgradeDelay);
        }
        env.storage().instance().set(&DataKey::UpgradeDelay, &delay);
        extend_instance(&env);
        Ok(())
    }

    pub fn get_upgrade_delay(env: Env) -> u64 {
        env.storage().instance().get(&DataKey::UpgradeDelay).unwrap_or(0)
    }

    pub fn get_pending_upgrade(env: Env) -> Option<PendingUpgrade> {
        env.storage().instance().get(&DataKey::PendingUpgrade)
    }

    /// Bump this when the deployed behaviour changes, so an upgrade is easy to confirm.
    pub fn version(_env: Env) -> u32 {
        VERSION
    }

    pub fn set_arbiter(env: Env, arbiter: Address) {
        require_admin(&env);
        env.storage().instance().set(&DataKey::Arbiter, &arbiter);
        extend_instance(&env);
    }

    /// One-time step for a contract upgraded from version 1 or 2: moves the legacy admin into
    /// OpenZeppelin's owner storage. Needs the legacy admin's signature. The pause flag needs no
    /// move (same storage key). A pending legacy admin transfer is dropped; start a new one with
    /// `transfer_ownership`.
    pub fn migrate_to_openzeppelin(env: Env) -> Result<(), Error> {
        let legacy: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::AlreadyMigrated)?;
        legacy.require_auth();
        ownable::set_owner(&env, &legacy);
        let s = env.storage().instance();
        s.remove(&DataKey::Admin);
        s.remove(&DataKey::PendingAdmin);
        extend_instance(&env);
        Ok(())
    }

    /// The owner (admin). Kept so existing readers keep working; same as `get_owner`.
    pub fn get_admin(env: Env) -> Address {
        admin_address(&env)
    }

    /// Only the accumulated protocol fee bucket, never deposits or payouts.
    pub fn withdraw_protocol_fees(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        require_admin(&env);
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut t = read_totals(&env);
        if amount > t.protocol_fees {
            return Err(Error::InsufficientProtocolFees);
        }
        t.protocol_fees = sub(t.protocol_fees, amount);
        write_totals(&env, &t);
        token_client(&env).transfer(&env.current_contract_address(), &to, &amount);
        extend_instance(&env);
        Ok(())
    }

    // ----- Providers -----------------------------------------------------

    pub fn deposit(env: Env, provider: Address, amount: i128) -> Result<(), Error> {
        if is_paused(&env) {
            return Err(Error::Paused);
        }
        provider.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut p = read_provider(&env, &provider)?;
        token_client(&env).transfer(&provider, &env.current_contract_address(), &amount);
        p.deposit = add(p.deposit, amount);
        write_provider(&env, &provider, &p);
        let mut t = read_totals(&env);
        t.deposits = add(t.deposits, amount);
        write_totals(&env, &t);
        extend_instance(&env);
        Ok(())
    }

    /// Only the unreserved part can leave.
    pub fn withdraw_deposit(env: Env, provider: Address, amount: i128) -> Result<(), Error> {
        provider.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut p = read_provider(&env, &provider)?;
        if amount > sub(p.deposit, p.reserved) {
            return Err(Error::InsufficientUnreserved);
        }
        p.deposit = sub(p.deposit, amount);
        write_provider(&env, &provider, &p);
        let mut t = read_totals(&env);
        t.deposits = sub(t.deposits, amount);
        write_totals(&env, &t);
        token_client(&env).transfer(&env.current_contract_address(), &provider, &amount);
        extend_instance(&env);
        Ok(())
    }

    // ----- T-bill collateral (P1-c) ----------------------------------------

    /// Accept a mock tokenized T-bill as collateral, valued by an oracle.
    pub fn set_tbill(env: Env, token: Address, oracle: Address, haircut_bps: u32, max_age: u64) -> Result<(), Error> {
        require_admin(&env);
        if haircut_bps == 0 || haircut_bps > 10_000 || max_age == 0 {
            return Err(Error::InvalidRules);
        }
        env.storage().instance().set(&DataKey::Tbill, &TbillConfig { token, oracle, haircut_bps, max_age });
        extend_instance(&env);
        Ok(())
    }

    pub fn deposit_tbill(env: Env, provider: Address, amount: i128) -> Result<(), Error> {
        if is_paused(&env) {
            return Err(Error::Paused);
        }
        provider.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let cfg = tbill_cfg(&env).ok_or(Error::TbillNotConfigured)?;
        let mut p = read_provider(&env, &provider)?;
        tbill_client(&env, &cfg).transfer(&provider, &env.current_contract_address(), &amount);
        p.tbill_deposit = add(p.tbill_deposit, amount);
        write_provider(&env, &provider, &p);
        let mut t = read_totals(&env);
        t.tbill_deposits = add(t.tbill_deposits, amount);
        write_totals(&env, &t);
        extend_instance(&env);
        Ok(())
    }

    /// Only the unreserved T-bills can leave.
    pub fn withdraw_tbill(env: Env, provider: Address, amount: i128) -> Result<(), Error> {
        provider.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let cfg = tbill_cfg(&env).ok_or(Error::TbillNotConfigured)?;
        let mut p = read_provider(&env, &provider)?;
        if amount > sub(p.tbill_deposit, p.tbill_reserved) {
            return Err(Error::InsufficientUnreserved);
        }
        p.tbill_deposit = sub(p.tbill_deposit, amount);
        write_provider(&env, &provider, &p);
        let mut t = read_totals(&env);
        t.tbill_deposits = sub(t.tbill_deposits, amount);
        write_totals(&env, &t);
        tbill_client(&env, &cfg).transfer(&env.current_contract_address(), &provider, &amount);
        extend_instance(&env);
        Ok(())
    }

    pub fn withdraw_claimable_tbill(env: Env, owner: Address) -> Result<i128, Error> {
        owner.require_auth();
        let amount = read_claimable_t(&env, &owner);
        if amount <= 0 {
            return Err(Error::NothingClaimable);
        }
        let cfg = tbill_cfg(&env).ok_or(Error::TbillNotConfigured)?;
        write_claimable_t(&env, &owner, 0);
        let mut t = read_totals(&env);
        t.tbill_claimable = sub(t.tbill_claimable, amount);
        write_totals(&env, &t);
        tbill_client(&env, &cfg).transfer(&env.current_contract_address(), &owner, &amount);
        extend_instance(&env);
        Ok(amount)
    }

    pub fn get_tbill_config(env: Env) -> Option<TbillConfig> {
        tbill_cfg(&env)
    }

    pub fn get_claimable_tbill(env: Env, owner: Address) -> i128 {
        read_claimable_t(&env, &owner)
    }

    // ----- Payouts -------------------------------------------------------

    pub fn create_payout(
        env: Env,
        sender: Address,
        request: PayoutRequest,
        primary_quote: Quote,
        primary_sig: BytesN<64>,
        backup_quote: Quote,
        backup_sig: BytesN<64>,
    ) -> Result<(), Error> {
        let (rules, mut prim, mut back) =
            precheck(&env, &sender, &request, &primary_quote, &primary_sig, &backup_quote, &backup_sig)?;
        // 6. Both providers can cover the reserve (in the main token, or in T-bills).
        let (a_bps, b_bps) = (reserve_bps_for(&rules, &prim), reserve_bps_for(&rules, &back));
        let mut px: Option<i128> = None;
        let (a_tbill, a_units) = reserve_for(&env, &mut prim, bps_of(&env, request.amount, a_bps), &mut px)?;
        let (b_tbill, b_units) = reserve_for(&env, &mut back, bps_of(&env, request.amount, b_bps), &mut px)?;
        write_reserve_bps(&env, &request.id, a_bps, b_bps);
        // 7. Take the money, reserve, save, emit.
        let funds = add(request.amount, request.fee);
        token_client(&env).transfer(&sender, &env.current_contract_address(), &funds);
        write_provider(&env, &request.primary, &prim);
        write_provider(&env, &request.backup, &back);

        let now = env.ledger().timestamp();
        let deadline = now.saturating_add(rules.primary_window);
        let payout = Payout {
            id: request.id.clone(),
            sender: sender.clone(),
            confirmer: request.confirmer.clone(),
            primary: request.primary.clone(),
            backup: request.backup.clone(),
            attempt: 0,
            amount: request.amount,
            fee: request.fee,
            fiat_minor: request.fiat_minor,
            currency: request.currency.clone(),
            terms_hash: request.terms_hash.clone(),
            status: Status::ActivePrimary,
            attempt_started_at: now,
            current_deadline: deadline,
            dispute_deadline: 0,
            arbiter_deadline: 0,
            held_penalty: 0,
            rules,
            receipt_hash: BytesN::from_array(&env, &[0u8; 32]),
            primary_reserved: true,
            backup_reserved: true,
            deposit_id: 0,
            funding_deadline: 0,
            quotes_valid_until: min_u64(primary_quote.expires_at, backup_quote.expires_at),
            bond: 0,
            bond_holder: None,
            primary_tbill: a_tbill,
            backup_tbill: b_tbill,
            primary_res_t: if a_tbill { a_units } else { 0 },
            backup_res_t: if b_tbill { b_units } else { 0 },
            tbill_price: px.unwrap_or(0),
            held_penalty_t: 0,
        };
        write_payout(&env, &payout);
        let mut t = read_totals(&env);
        t.active_funds = add(t.active_funds, funds);
        write_totals(&env, &t);
        extend_instance(&env);
        events::Created {
            payout_id: payout.id.clone(),
            sender,
            primary: payout.primary.clone(),
            backup: payout.backup.clone(),
            amount: payout.amount,
            fee: payout.fee,
            deadline,
        }
        .publish(&env);
        Ok(())
    }

    /// The active provider submits an attestor-signed receipt.
    pub fn submit_proof(
        env: Env,
        payout_id: BytesN<32>,
        attestation: Attestation,
        signatures: Vec<BytesN<64>>,
    ) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::ActivePrimary && p.status != Status::ActiveBackup {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now > end_of(&p) {
            return Err(Error::TooLate);
        }
        let provider = active_provider(&p);
        provider.require_auth();
        check_attestation(&env, &p, &attestation, &signatures, "paid_v1")?;

        // The backup is no longer needed once the primary has proven delivery.
        if p.attempt == 0 {
            release_reserve(&env, &mut p, true);
        }
        p.status = Status::ProofSubmitted;
        p.receipt_hash = attestation.receipt_hash.clone();
        p.dispute_deadline = now.saturating_add(p.rules.dispute_window);
        write_payout(&env, &p);
        extend_instance(&env);
        events::Proof {
            payout_id,
            provider,
            attempt: p.attempt,
            receipt_hash: attestation.receipt_hash,
            dispute_deadline: p.dispute_deadline,
        }
        .publish(&env);
        Ok(())
    }

    /// The attestor confirmed the account is invalid: refund, no penalties.
    pub fn report_bad_destination(
        env: Env,
        payout_id: BytesN<32>,
        attestation: Attestation,
        signatures: Vec<BytesN<64>>,
    ) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::ActivePrimary && p.status != Status::ActiveBackup {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() > end_of(&p) {
            return Err(Error::TooLate);
        }
        let provider = active_provider(&p);
        provider.require_auth();
        check_attestation(&env, &p, &attestation, &signatures, "bad_dest_v1")?;

        // Any penalty held from A is returned to A: the miss was not its fault.
        if p.held_penalty > 0 || p.held_penalty_t > 0 {
            let mut a = read_provider(&env, &p.primary)?;
            a.deposit = add(a.deposit, p.held_penalty);
            a.tbill_deposit = add(a.tbill_deposit, p.held_penalty_t);
            a.missed = a.missed.saturating_sub(1);
            write_provider(&env, &p.primary, &a);
            let mut t = read_totals(&env);
            t.deposits = add(t.deposits, p.held_penalty);
            t.held_penalties = sub(t.held_penalties, p.held_penalty);
            t.tbill_deposits = add(t.tbill_deposits, p.held_penalty_t);
            t.tbill_held = sub(t.tbill_held, p.held_penalty_t);
            write_totals(&env, &t);
            p.held_penalty = 0;
            p.held_penalty_t = 0;
        }
        refund_sender(&env, &mut p, 0, 0, REASON_BAD_DESTINATION);
        extend_instance(&env);
        Ok(())
    }

    /// Anyone may call this once the primary's deadline and grace have passed.
    pub fn fail_over(env: Env, payout_id: BytesN<32>) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::ActivePrimary {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now <= end_of(&p) {
            return Err(Error::TooEarly);
        }
        let want = bps_of(&env, p.amount, p.rules.late_penalty_bps);
        let (penalty, penalty_t) = take_penalty(&env, &p.primary, p.primary_tbill, want, p.tbill_price);
        let mut a = read_provider(&env, &p.primary)?;
        a.missed += 1;
        write_provider(&env, &p.primary, &a);
        let mut t = read_totals(&env);
        t.held_penalties = add(t.held_penalties, penalty);
        t.tbill_held = add(t.tbill_held, penalty_t);
        write_totals(&env, &t);
        release_reserve(&env, &mut p, false);

        p.held_penalty = penalty;
        p.held_penalty_t = penalty_t;
        p.attempt = 1;
        p.status = Status::ActiveBackup;
        p.attempt_started_at = now;
        p.current_deadline = now.saturating_add(p.rules.backup_window);
        write_payout(&env, &p);
        extend_instance(&env);
        events::Penalized {
            payout_id: payout_id.clone(),
            provider: p.primary.clone(),
            attempt: 0,
            amount: if p.primary_tbill { penalty_t } else { penalty },
            kind: 0,
            tbill: p.primary_tbill,
        }
        .publish(&env);
        events::FailedOver {
            payout_id,
            provider: p.backup.clone(),
            attempt: 1,
            penalty,
            new_deadline: p.current_deadline,
        }
        .publish(&env);
        Ok(())
    }

    /// Both providers missed their deadlines: refund the sender plus both penalties.
    pub fn refund_expired(env: Env, payout_id: BytesN<32>) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::ActiveBackup {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() <= end_of(&p) {
            return Err(Error::TooEarly);
        }
        let want = bps_of(&env, p.amount, p.rules.late_penalty_bps);
        let (penalty, penalty_t) = take_penalty(&env, &p.backup, p.backup_tbill, want, p.tbill_price);
        let mut b = read_provider(&env, &p.backup)?;
        b.missed += 1;
        write_provider(&env, &p.backup, &b);
        events::Penalized {
            payout_id: payout_id.clone(),
            provider: p.backup.clone(),
            attempt: 1,
            amount: if p.backup_tbill { penalty_t } else { penalty },
            kind: 0,
            tbill: p.backup_tbill,
        }
        .publish(&env);
        refund_sender(&env, &mut p, penalty, penalty_t, REASON_BOTH_FAILED);
        extend_instance(&env);
        Ok(())
    }

    pub fn confirm_received(env: Env, payout_id: BytesN<32>, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut p = read_payout(&env, &payout_id)?;
        if caller != p.sender && p.confirmer != Some(caller.clone()) {
            return Err(Error::NotParty);
        }
        if p.status != Status::ProofSubmitted {
            return Err(Error::WrongStatus);
        }
        events::Confirmed {
            payout_id,
            provider: active_provider(&p),
            attempt: p.attempt,
            by: caller,
        }
        .publish(&env);
        settle(&env, &mut p);
        extend_instance(&env);
        Ok(())
    }

    pub fn open_dispute(
        env: Env,
        payout_id: BytesN<32>,
        caller: Address,
        reason_hash: BytesN<32>,
    ) -> Result<(), Error> {
        caller.require_auth();
        let mut p = read_payout(&env, &payout_id)?;
        if caller != p.sender && p.confirmer != Some(caller.clone()) {
            return Err(Error::NotParty);
        }
        if p.status != Status::ProofSubmitted {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now > p.dispute_deadline {
            return Err(Error::TooLate);
        }
        // A disputer puts a bond up. It comes back if the dispute is upheld or the
        // arbiter never answers, and goes to the provider if it is rejected.
        let bond = bps_of(&env, p.amount, p.rules.dispute_bond_bps);
        if bond > 0 {
            token_client(&env).transfer(&caller, &env.current_contract_address(), &bond);
            let mut t = read_totals(&env);
            t.bonds = add(t.bonds, bond);
            write_totals(&env, &t);
            p.bond = bond;
            p.bond_holder = Some(caller.clone());
        }
        p.status = Status::Disputed;
        p.arbiter_deadline = now.saturating_add(p.rules.arbiter_window);
        write_payout(&env, &p);
        record_dispute_opened(&env, &p.id, &caller);
        extend_instance(&env);
        events::Disputed {
            payout_id,
            provider: active_provider(&p),
            attempt: p.attempt,
            by: caller,
            reason_hash,
            arbiter_deadline: p.arbiter_deadline,
        }
        .publish(&env);
        Ok(())
    }

    /// Nobody disputed within the window: anyone can release the funds.
    pub fn finalize(env: Env, payout_id: BytesN<32>) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::ProofSubmitted {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() <= p.dispute_deadline {
            return Err(Error::TooEarly);
        }
        settle(&env, &mut p);
        extend_instance(&env);
        Ok(())
    }

    pub fn resolve_dispute(env: Env, payout_id: BytesN<32>, provider_wins: bool) -> Result<(), Error> {
        let arbiter: Address = env.storage().instance().get(&DataKey::Arbiter).unwrap();
        arbiter.require_auth();
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::Disputed {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() > p.arbiter_deadline {
            return Err(Error::TooLate);
        }
        let provider = active_provider(&p);
        events::Resolved {
            payout_id: payout_id.clone(),
            provider: provider.clone(),
            attempt: p.attempt,
            provider_wins,
        }
        .publish(&env);
        let (bond, holder) = take_bond(&env, &mut p);
        record_dispute_outcome(&env, &p.id, !provider_wins);
        if provider_wins {
            settle(&env, &mut p);
            // A rejected dispute: the disputer's bond compensates the provider.
            if bond > 0 {
                events::BondReleased { payout_id: p.id.clone(), to: provider.clone(), amount: bond, forfeited: true }.publish(&env);
                pay(&env, &provider, bond);
            }
        } else {
            // The fraud slash goes to the insurance pool, not the sender,
            // so that false disputes are not rewarded.
            let want = bps_of(&env, p.amount, p.rules.fraud_slash_bps);
            let in_tbill = if p.attempt == 0 { p.primary_tbill } else { p.backup_tbill };
            let (slashed, slashed_t) = take_penalty(&env, &provider, in_tbill, want, p.tbill_price);
            let mut prov = read_provider(&env, &provider)?;
            prov.disputes_lost += 1;
            write_provider(&env, &provider, &prov);
            let mut t = read_totals(&env);
            t.insurance = add(t.insurance, slashed);
            t.tbill_insurance = add(t.tbill_insurance, slashed_t);
            write_totals(&env, &t);
            events::Penalized {
                payout_id,
                provider,
                attempt: p.attempt,
                amount: if in_tbill { slashed_t } else { slashed },
                kind: 1,
                tbill: in_tbill,
            }
            .publish(&env);
            refund_sender(&env, &mut p, 0, 0, REASON_DISPUTE_LOST);
            if let Some(h) = holder {
                if bond > 0 {
                    events::BondReleased { payout_id: p.id.clone(), to: h.clone(), amount: bond, forfeited: false }.publish(&env);
                    pay(&env, &h, bond);
                }
            }
        }
        extend_instance(&env);
        Ok(())
    }

    /// The arbiter never answered: the provider holds a valid signed
    /// attestation, so the provider wins. This favours the provider and is
    /// disclosed in docs/TRUST.md.
    pub fn resolve_timeout(env: Env, payout_id: BytesN<32>) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::Disputed {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() <= p.arbiter_deadline {
            return Err(Error::TooEarly);
        }
        events::Resolved {
            payout_id,
            provider: active_provider(&p),
            attempt: p.attempt,
            provider_wins: true,
        }
        .publish(&env);
        // The arbiter's silence is not the disputer's fault: the bond is returned.
        let (bond, holder) = take_bond(&env, &mut p);
        settle(&env, &mut p);
        if let Some(h) = holder {
            if bond > 0 {
                events::BondReleased { payout_id: p.id.clone(), to: h.clone(), amount: bond, forfeited: false }.publish(&env);
                pay(&env, &h, bond);
            }
        }
        extend_instance(&env);
        Ok(())
    }

    /// Pull money that could not be pushed (for example no trustline).
    pub fn withdraw_claimable(env: Env, owner: Address) -> Result<i128, Error> {
        owner.require_auth();
        let amount = read_claimable(&env, &owner);
        if amount <= 0 {
            return Err(Error::NothingClaimable);
        }
        write_claimable(&env, &owner, 0);
        let mut t = read_totals(&env);
        t.claimable = sub(t.claimable, amount);
        write_totals(&env, &t);
        token_client(&env).transfer(&env.current_contract_address(), &owner, &amount);
        extend_instance(&env);
        Ok(amount)
    }

    // ----- Deposit-address payouts (P1-a) ---------------------------------
    //
    // A sender can pay from an ordinary wallet that supports Protocol 30 muxed
    // contract addresses (`W...`): contract id + a 64-bit `deposit_id`. A plain
    // token transfer does NOT run this contract; the id only appears in the
    // transfer event as `to_muxed_id`. So the attestor watches the token and
    // signs `funded_v1`, and `fund_from_deposit` accepts it only once per
    // transaction and only if the contract really holds unaccounted tokens.

    /// Create a payout that waits for its funding transfer. Nothing is taken
    /// from `sender` and no deposit is reserved yet: both happen when funding is
    /// accepted. `sender` is the account that refunds are paid to.
    pub fn create_deposit_payout(
        env: Env,
        sender: Address,
        request: PayoutRequest,
        deposit_id: u64,
        primary_quote: Quote,
        primary_sig: BytesN<64>,
        backup_quote: Quote,
        backup_sig: BytesN<64>,
    ) -> Result<(), Error> {
        let (rules, _prim, _back) =
            precheck(&env, &sender, &request, &primary_quote, &primary_sig, &backup_quote, &backup_sig)?;
        if deposit_id == 0 {
            return Err(Error::DepositIdInvalid);
        }
        if env.storage().persistent().has(&DataKey::Deposit(deposit_id)) {
            return Err(Error::DepositIdUsed);
        }
        let dkey = DataKey::Deposit(deposit_id);
        env.storage().persistent().set(&dkey, &request.id);
        extend_persistent(&env, &dkey);

        let now = env.ledger().timestamp();
        let funding_deadline = now.saturating_add(rules.funding_window);
        let payout = Payout {
            id: request.id.clone(),
            sender: sender.clone(),
            confirmer: request.confirmer.clone(),
            primary: request.primary.clone(),
            backup: request.backup.clone(),
            attempt: 0,
            amount: request.amount,
            fee: request.fee,
            fiat_minor: request.fiat_minor,
            currency: request.currency.clone(),
            terms_hash: request.terms_hash.clone(),
            status: Status::AwaitingFunds,
            attempt_started_at: 0,
            current_deadline: 0,
            dispute_deadline: 0,
            arbiter_deadline: 0,
            held_penalty: 0,
            rules,
            receipt_hash: BytesN::from_array(&env, &[0u8; 32]),
            primary_reserved: false,
            backup_reserved: false,
            deposit_id,
            funding_deadline,
            quotes_valid_until: min_u64(primary_quote.expires_at, backup_quote.expires_at),
            bond: 0,
            bond_holder: None,
            primary_tbill: false,
            backup_tbill: false,
            primary_res_t: 0,
            backup_res_t: 0,
            tbill_price: 0,
            held_penalty_t: 0,
        };
        write_payout(&env, &payout);
        extend_instance(&env);
        events::DepositCreated {
            payout_id: payout.id.clone(),
            deposit_id,
            sender,
            amount: payout.amount,
            fee: payout.fee,
            funding_deadline,
        }
        .publish(&env);
        Ok(())
    }

    /// Anyone may submit the attestor's `funded_v1` message. The payout becomes
    /// live exactly as if `create_payout` had just taken the funds.
    pub fn fund_from_deposit(
        env: Env,
        payout_id: BytesN<32>,
        funding: Funding,
        signatures: Vec<BytesN<64>>,
    ) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::AwaitingFunds {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now > p.funding_deadline || now >= p.quotes_valid_until {
            return Err(Error::FundingClosed);
        }
        check_funding(&env, &p, &funding, &signatures)?;
        if tx_used(&env, &funding.tx_hash) {
            return Err(Error::TxAlreadyUsed);
        }
        let funds = add(p.amount, p.fee);
        // The signed message is not enough: the tokens must really be here and
        // must not already belong to a deposit, a live payout or a fee bucket.
        if unaccounted(&env) < funds {
            return Err(Error::FundsNotFound);
        }
        let mut prim = read_provider(&env, &p.primary)?;
        let mut back = read_provider(&env, &p.backup)?;
        if !prim.active || !back.active {
            return Err(Error::ProviderInactive);
        }
        let (a_bps, b_bps) = (reserve_bps_for(&p.rules, &prim), reserve_bps_for(&p.rules, &back));
        let mut px: Option<i128> = None;
        let (a_tbill, a_units) = reserve_for(&env, &mut prim, bps_of(&env, p.amount, a_bps), &mut px)?;
        let (b_tbill, b_units) = reserve_for(&env, &mut back, bps_of(&env, p.amount, b_bps), &mut px)?;
        write_reserve_bps(&env, &p.id, a_bps, b_bps);
        mark_tx_used(&env, &funding.tx_hash);
        write_provider(&env, &p.primary, &prim);
        write_provider(&env, &p.backup, &back);

        p.status = Status::ActivePrimary;
        p.attempt = 0;
        p.attempt_started_at = now;
        p.current_deadline = now.saturating_add(p.rules.primary_window);
        p.primary_reserved = true;
        p.backup_reserved = true;
        p.primary_tbill = a_tbill;
        p.backup_tbill = b_tbill;
        p.primary_res_t = if a_tbill { a_units } else { 0 };
        p.backup_res_t = if b_tbill { b_units } else { 0 };
        p.tbill_price = px.unwrap_or(0);
        write_payout(&env, &p);
        let mut t = read_totals(&env);
        t.active_funds = add(t.active_funds, funds);
        write_totals(&env, &t);
        extend_instance(&env);
        events::Funded {
            payout_id,
            deposit_id: p.deposit_id,
            tx_hash: funding.tx_hash,
            amount: funds,
            deadline: p.current_deadline,
        }
        .publish(&env);
        Ok(())
    }

    /// Anyone may cancel a deposit payout whose funding window (or provider
    /// quotes) ran out. A late deposit is then refunded through `refund_stray`.
    pub fn cancel_unfunded(env: Env, payout_id: BytesN<32>) -> Result<(), Error> {
        let mut p = read_payout(&env, &payout_id)?;
        if p.status != Status::AwaitingFunds {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now <= p.funding_deadline && now < p.quotes_valid_until {
            return Err(Error::TooEarly);
        }
        p.status = Status::Cancelled;
        write_payout(&env, &p);
        extend_instance(&env);
        events::Cancelled {
            payout_id,
            deposit_id: p.deposit_id,
        }
        .publish(&env);
        Ok(())
    }

    /// Send back a transfer that came in through a deposit address but was not
    /// the accepted funding (wrong amount, late, duplicate). The attestor signs
    /// `stray_v1`. It can only ever move tokens that no bucket accounts for.
    pub fn refund_stray(env: Env, stray: Stray, signatures: Vec<BytesN<64>>) -> Result<(), Error> {
        let matches = stray.kind == Symbol::new(&env, "stray_v1")
            && stray.network_id == env.ledger().network_id()
            && stray.contract == env.current_contract_address();
        if !matches {
            return Err(Error::BadAttestation);
        }
        if stray.expires_at <= env.ledger().timestamp() {
            return Err(Error::AttestationExpired);
        }
        if stray.amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        verify_attested(&env, stray.clone(), &signatures)?;
        if tx_used(&env, &stray.tx_hash) {
            return Err(Error::TxAlreadyUsed);
        }
        if unaccounted(&env) < stray.amount {
            return Err(Error::FundsNotFound);
        }
        mark_tx_used(&env, &stray.tx_hash);
        events::StrayRefunded {
            tx_hash: stray.tx_hash.clone(),
            to: stray.to.clone(),
            amount: stray.amount,
        }
        .publish(&env);
        pay(&env, &stray.to, stray.amount);
        extend_instance(&env);
        Ok(())
    }

    pub fn get_deposit_payout(env: Env, deposit_id: u64) -> Result<BytesN<32>, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Deposit(deposit_id))
            .ok_or(Error::PayoutNotFound)
    }

    pub fn is_tx_used(env: Env, tx_hash: BytesN<32>) -> bool {
        tx_used(&env, &tx_hash)
    }

    pub fn get_unaccounted(env: Env) -> i128 {
        unaccounted(&env)
    }

    // ----- Views ---------------------------------------------------------

    pub fn get_payout(env: Env, id: BytesN<32>) -> Result<Payout, Error> {
        read_payout(&env, &id)
    }

    pub fn get_provider(env: Env, provider: Address) -> Result<Provider, Error> {
        read_provider(&env, &provider)
    }

    pub fn get_rules(env: Env) -> Rules {
        read_rules(&env)
    }

    pub fn get_claimable(env: Env, owner: Address) -> i128 {
        read_claimable(&env, &owner)
    }

    pub fn get_totals(env: Env) -> Totals {
        read_totals(&env)
    }

    pub fn is_paused(env: Env) -> bool {
        is_paused(&env)
    }

    /// A provider's reliability from its own counters: (score 0 to 100, jobs, "New" | "Good" | "Fair" | "Poor").
    pub fn get_reliability(env: Env, provider: Address) -> Result<(u32, u32, Symbol), Error> {
        let prov = read_provider(&env, &provider)?;
        let (score, jobs, tier) = reliability_of(&prov);
        Ok((score, jobs, tier_symbol(&env, tier)))
    }

    /// The reserve (basis points of a payout) this provider must hold for its NEXT payout.
    pub fn get_reserve_bps(env: Env, provider: Address) -> Result<u32, Error> {
        let prov = read_provider(&env, &provider)?;
        Ok(reserve_bps_for(&read_rules(&env), &prov))
    }

    /// The reserve basis points actually taken from (primary, backup) for a payout. A payout made
    /// before version 4 reports the rule's value for both.
    pub fn get_payout_reserve_bps(env: Env, payout_id: BytesN<32>) -> Result<(u32, u32), Error> {
        let p = read_payout(&env, &payout_id)?;
        Ok(env
            .storage()
            .persistent()
            .get(&DataKey::ReserveBps(payout_id))
            .unwrap_or((p.rules.reserve_bps, p.rules.reserve_bps)))
    }

    /// Disputes this address opened, and how they ended. Informational.
    pub fn get_claimant(env: Env, who: Address) -> ClaimantRecord {
        read_claimant(&env, &who)
    }

    /// Whether this address is a repeat claimant (see `FLAG_MIN_REJECTED`). Informational.
    pub fn is_flagged_claimant(env: Env, who: Address) -> bool {
        is_flagged(&read_claimant(&env, &who))
    }

    pub fn get_arbiter(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Arbiter).unwrap()
    }

    pub fn get_token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
    }

    pub fn get_attestors(env: Env) -> (Vec<BytesN<32>>, u32) {
        (
            env.storage().instance().get(&DataKey::Attestors).unwrap(),
            env.storage().instance().get(&DataKey::AttestorThreshold).unwrap(),
        )
    }
}

// ---------------------------------------------------------------------------
// OpenZeppelin Stellar Contracts: Ownable (two-step ownership) and Pausable.
// These replace this contract's own admin transfer and pause flag from versions 1 and 2.
// ---------------------------------------------------------------------------

#[contractimpl(contracttrait)]
impl Ownable for LandedContract {
    /// Disabled. The owner is the only account that can upgrade, pause, set rules and withdraw
    /// fees, so renouncing would make a deployment impossible to fix or upgrade, and it
    /// would also strand the upgrade timelock. Transfer ownership instead.
    fn renounce_ownership(e: &Env) {
        panic_with_error!(e, Error::OwnershipCannotBeRenounced);
    }
}

#[contractimpl]
impl Pausable for LandedContract {
    fn paused(e: &Env) -> bool {
        is_paused(e)
    }

    /// Pause blocks only `create_payout`, `deposit` and `deposit_tbill`. Failover, settlement,
    /// refunds and claims are never blocked.
    fn pause(e: &Env, caller: Address) {
        caller.require_auth();
        if caller != admin_address(e) {
            panic_with_error!(e, Error::NotOwner);
        }
        pausable::pause(e);
        extend_instance(e);
    }

    fn unpause(e: &Env, caller: Address) {
        caller.require_auth();
        if caller != admin_address(e) {
            panic_with_error!(e, Error::NotOwner);
        }
        pausable::unpause(e);
        extend_instance(e);
    }
}
