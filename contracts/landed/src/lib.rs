//! Landed: a network of people who go and look.
//!
//! A requester asks a yes/no question about a place and locks a fee. The contract
//! picks two available checkers in the zone at random and reserves a stake from
//! each. They visit, then send SEALED answers (a hash), so neither can copy the
//! other, and reveal once both are sealed. If the answers match, that is the
//! result and both are paid at once. If they differ, one more checker answers in
//! the open and two matching answers win; the checker who was wrong loses part of
//! its stake to the two who were right. A checker who does not answer in time is
//! penalised, taken off duty and replaced. If no answer can be reached, the
//! requester is repaid.
//!
//! Hidden tests: every check carries a `seal`. For a real check it is random. For
//! a test it commits to a known answer. After the check ends, the examiner can
//! reveal that answer, and checkers who answered wrongly lose their stake.
//!
//! See `docs/TRUST.md` for what a user has to trust in v1. No owner function
//! moves a fee, a stake or a deposit; the owner CAN replace the code, but only
//! after a public timelock (see `propose_upgrade`).
#![no_std]

mod events;
mod types;

#[cfg(test)]
mod test;

use soroban_sdk::{
    contract, contractimpl, panic_with_error, token, xdr::ToXdr, Address, Bytes, BytesN, Env, Symbol, Vec,
};
use stellar_access::ownable::{self as ownable, Ownable};
use stellar_contract_utils::pausable::{self as pausable, Pausable};

pub use types::*;

const TTL_THRESHOLD: u32 = 100_000; // about 5.8 days of ledgers
const TTL_EXTEND: u32 = 535_680; // about 31 days of ledgers
const BPS: i128 = 10_000;
/// Contract code version (see `version()`). This is the check contract; the payout
/// contract it replaced ended at version 4 and is a different program.
/// 1: checks, sealed answers, hidden tests. 2: adds the ID desk, the private draw, locations,
/// appeals and the beneficiary (a new data layout, so a new deployment). 3: an appeal panel's own
/// answer counts as settled at once, since a panel cannot be appealed (same data layout, so it was
/// put on the live contract in place, through the timelock).
const VERSION: u32 = 3;
/// Most checkers one zone can hold ON DUTY. The random draw reads AND writes every one of them
/// (see `assign`), and a transaction may write only a limited number of entries. Checkers who are
/// off duty do not count, and a checker who misses a check is taken off duty, so a seat that
/// nobody is using frees itself.
pub const ZONE_CAP: u32 = 24;
/// Jobs a checker needs before its reliability is more than "New".
pub const SCORE_MIN_JOBS: u32 = 5;
/// Sealed answers an appeal panel gives (a plain check asks for two).
pub const APPEAL_PANEL: u32 = 3;
/// A private draw aims for this many checkers holding a winning ticket in its first round. Each
/// widening doubles it.
pub const OVERSAMPLE: u64 = 3;
/// Rounds of a private draw, counting the first. In the last one everybody on duty has a ticket
/// (a zone holds at most `ZONE_CAP` = 24, and 3 x 2^3 = 24), so a check can only stall for lack of
/// checkers, never for lack of luck.
pub const CLAIM_ROUNDS: u32 = 4;
/// A location reading less accurate than this (metres) does not count as a location.
pub const MAX_ACCURACY_M: u32 = 200;
pub const MIN_GEO_RADIUS_M: u32 = 25;
pub const MAX_GEO_RADIUS_M: u32 = 10_000;

#[contract]
pub struct LandedContract;

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

fn extend_instance(env: &Env) {
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn extend_persistent(env: &Env, key: &DataKey) {
    env.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND);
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

fn read_check(env: &Env, id: &BytesN<32>) -> Result<Check, Error> {
    env.storage().persistent().get(&DataKey::Check(id.clone())).ok_or(Error::CheckNotFound)
}

fn write_check(env: &Env, c: &Check) {
    let key = DataKey::Check(c.id.clone());
    env.storage().persistent().set(&key, c);
    extend_persistent(env, &key);
}

fn read_checker(env: &Env, addr: &Address) -> Result<Checker, Error> {
    env.storage().persistent().get(&DataKey::Checker(addr.clone())).ok_or(Error::CheckerNotFound)
}

fn write_checker(env: &Env, addr: &Address, c: &Checker) {
    let key = DataKey::Checker(addr.clone());
    env.storage().persistent().set(&key, c);
    extend_persistent(env, &key);
}

fn read_zone(env: &Env, zone: u32) -> Vec<Address> {
    env.storage().persistent().get(&DataKey::Zone(zone)).unwrap_or_else(|| Vec::new(env))
}

fn write_zone(env: &Env, zone: u32, members: &Vec<Address>) {
    let key = DataKey::Zone(zone);
    env.storage().persistent().set(&key, members);
    extend_persistent(env, &key);
}

/// Put a checker on the zone's on-duty list. Fails if the zone is full.
fn zone_add(env: &Env, zone: u32, who: &Address) -> Result<(), Error> {
    let mut members = read_zone(env, zone);
    if members.contains(who) {
        return Ok(());
    }
    if members.len() >= ZONE_CAP {
        return Err(Error::ZoneFull);
    }
    members.push_back(who.clone());
    write_zone(env, zone, &members);
    Ok(())
}

/// Take a checker off the zone's on-duty list.
fn zone_remove(env: &Env, zone: u32, who: &Address) {
    let mut members = read_zone(env, zone);
    if let Some(i) = members.first_index_of(who) {
        members.remove(i);
        write_zone(env, zone, &members);
    }
}

fn read_claimable(env: &Env, owner: &Address) -> i128 {
    env.storage().persistent().get(&DataKey::Claimable(owner.clone())).unwrap_or(0)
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

fn owner_address(env: &Env) -> Address {
    ownable::get_owner(env).unwrap()
}

fn require_owner(env: &Env) {
    owner_address(env).require_auth();
}

fn zero(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[0u8; 32])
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

fn validate_rules(env: &Env, r: &Rules) {
    let ok = r.min_fee > 0
        && r.min_fee <= r.max_fee
        && r.stake_multiple >= 1
        && r.stake_multiple <= 1_000
        && r.wrong_bps <= 10_000
        // Sealing and then hiding the answer costs `wrong_bps`. Staying away must never cost more
        // than that, or a checker would rather seal a guess and hide it.
        && r.no_show_bps <= r.wrong_bps
        && r.test_fail_bps <= 10_000
        && r.protocol_fee_bps <= 10_000
        && r.seal_window > 0
        && r.reveal_window > 0
        && r.decide_window > 0
        && r.hold_period > 0
        // Two sealed answers plus at least one in the open.
        && r.max_checkers >= 3
        && r.max_checkers <= 12
        && r.max_failed_tests >= 1
        && r.appeal_bond_multiple >= 1
        && r.appeal_bond_multiple <= 100
        // The stake of the largest check, and of the largest appeal panel, must not overflow.
        && r.max_fee.checked_mul(r.stake_multiple as i128).is_some()
        && r.max_fee
            .checked_mul(r.appeal_bond_multiple as i128)
            .and_then(|bond| bond.checked_mul(r.stake_multiple as i128))
            .is_some();
    if !ok {
        panic_with_error!(env, Error::InvalidRules);
    }
}

// ---------------------------------------------------------------------------
// Hashes
// ---------------------------------------------------------------------------

fn answer_code(yes: bool) -> u32 {
    if yes {
        ANSWER_YES
    } else {
        ANSWER_NO
    }
}

/// The sealed answer: SHA-256 of a tag, the check, the checker, the answer, a secret salt, the photo
/// hash and the location reading. It binds the checker, so copying someone else's seal cannot be
/// revealed, and it binds the location, so a reading cannot be swapped after sealing.
#[allow(clippy::too_many_arguments)]
fn seal_of(
    env: &Env,
    check_id: &BytesN<32>,
    checker: &Address,
    answer: u32,
    salt: &BytesN<32>,
    evidence: &BytesN<32>,
    lat_e6: i32,
    lon_e6: i32,
    accuracy_m: u32,
) -> BytesN<32> {
    let mut b = Bytes::from_slice(env, b"landed.seal.v2");
    b.append(&Bytes::from(check_id.clone()));
    b.append(&checker.clone().to_xdr(env));
    b.push_back(answer as u8);
    b.append(&Bytes::from(salt.clone()));
    b.append(&Bytes::from(evidence.clone()));
    b.extend_from_array(&lat_e6.to_be_bytes());
    b.extend_from_array(&lon_e6.to_be_bytes());
    b.extend_from_array(&accuracy_m.to_be_bytes());
    env.crypto().sha256(&b).to_bytes()
}

/// A hidden test's seal: SHA-256 of a tag, the check, the known answer and a secret salt.
fn test_seal_of(env: &Env, check_id: &BytesN<32>, answer: u32, salt: &BytesN<32>) -> BytesN<32> {
    let mut b = Bytes::from_slice(env, b"landed.test.v1");
    b.append(&Bytes::from(check_id.clone()));
    b.push_back(answer as u8);
    b.append(&Bytes::from(salt.clone()));
    env.crypto().sha256(&b).to_bytes()
}

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

fn reading_in_range(lat_e6: i32, lon_e6: i32) -> bool {
    (-90_000_000..=90_000_000).contains(&lat_e6) && (-180_000_000..=180_000_000).contains(&lon_e6)
}

/// A place is either absent (`radius_m == 0`) or on the globe with a sensible radius.
fn valid_geo(g: &Geo) -> bool {
    g.radius_m == 0
        || (reading_in_range(g.lat_e6, g.lon_e6) && g.radius_m >= MIN_GEO_RADIUS_M && g.radius_m <= MAX_GEO_RADIUS_M)
}

/// cos(latitude) x 10_000 for 0 to 90 whole degrees. No floating point on chain.
const COS_1E4: [i64; 91] = [10000, 9998, 9994, 9986, 9976, 9962, 9945, 9925, 9903, 9877, 9848, 9816, 9781, 9744, 9703, 9659, 9613, 9563, 9511, 9455, 9397, 9336, 9272, 9205, 9135, 9063, 8988, 8910, 8829, 8746, 8660, 8572, 8480, 8387, 8290, 8192, 8090, 7986, 7880, 7771, 7660, 7547, 7431, 7314, 7193, 7071, 6947, 6820, 6691, 6561, 6428, 6293, 6157, 6018, 5878, 5736, 5592, 5446, 5299, 5150, 5000, 4848, 4695, 4540, 4384, 4226, 4067, 3907, 3746, 3584, 3420, 3256, 3090, 2924, 2756, 2588, 2419, 2250, 2079, 1908, 1736, 1564, 1392, 1219, 1045, 872, 698, 523, 349, 175, 0];

/// Is the reading within `radius + accuracy` metres of the place? A flat-earth approximation: a
/// degree of latitude is 111_195 m, a degree of longitude shrinks with the cosine of the mean
/// latitude (looked up and interpolated). Good to a few metres over the few kilometres that matter.
fn within(g: &Geo, lat_e6: i32, lon_e6: i32, accuracy_m: u32) -> bool {
    let dlat = (g.lat_e6 as i64 - lat_e6 as i64).abs();
    let mut dlon = (g.lon_e6 as i64 - lon_e6 as i64).abs();
    if dlon > 180_000_000 {
        dlon = 360_000_000 - dlon;
    }
    let mid = ((g.lat_e6 as i64 + lat_e6 as i64) / 2).abs();
    let i = ((mid / 1_000_000) as usize).min(90);
    let frac = mid % 1_000_000;
    let cos = COS_1E4[i] + (COS_1E4[(i + 1).min(90)] - COS_1E4[i]) * frac / 1_000_000;
    let dy = dlat as i128 * 111_195 / 1_000_000;
    let dx = dlon as i128 * 111_195 * cos as i128 / (1_000_000 * 10_000);
    let reach = g.radius_m as i128 + accuracy_m as i128;
    dx * dx + dy * dy <= reach * reach
}

/// A check that asked for a location needs a reading that is precise enough and close enough.
/// One that did not ask accepts anything, including no reading.
fn location_ok(check: &Check, lat_e6: i32, lon_e6: i32, accuracy_m: u32) -> bool {
    if accuracy_m > 0 && !reading_in_range(lat_e6, lon_e6) {
        return false;
    }
    let g = &check.geo;
    g.radius_m == 0 || (accuracy_m > 0 && accuracy_m <= MAX_ACCURACY_M && within(g, lat_e6, lon_e6, accuracy_m))
}

// ---------------------------------------------------------------------------
// Identity: one person, one checker account
// ---------------------------------------------------------------------------

fn attester(env: &Env) -> Option<BytesN<32>> {
    env.storage().instance().get(&DataKey::Attester)
}

fn read_identity(env: &Env, id: &BytesN<32>) -> Option<IdentityRecord> {
    env.storage().persistent().get(&DataKey::Identity(id.clone()))
}

fn write_identity(env: &Env, id: &BytesN<32>, r: &IdentityRecord) {
    let key = DataKey::Identity(id.clone());
    env.storage().persistent().set(&key, r);
    extend_persistent(env, &key);
}

/// What the ID desk signs: a tag, this contract, (the account,) the identity, (and the expiry).
fn identity_message(env: &Env, tag: &[u8], who: Option<&Address>, identity: &BytesN<32>, expires_at: Option<u64>) -> Bytes {
    let mut b = Bytes::from_slice(env, tag);
    b.append(&env.current_contract_address().to_xdr(env));
    if let Some(w) = who {
        b.append(&w.clone().to_xdr(env));
    }
    b.append(&Bytes::from(identity.clone()));
    if let Some(e) = expires_at {
        b.extend_from_array(&e.to_be_bytes());
    }
    b
}

/// Check the desk's signature and that nobody else holds this identity, then record `who` as its
/// holder. An invalid signature traps (the host's ed25519 check cannot be caught).
fn bind_identity(env: &Env, desk: &BytesN<32>, who: &Address, p: &IdentityProof) -> Result<(), Error> {
    if p.expires_at <= env.ledger().timestamp() {
        return Err(Error::IdentityExpired);
    }
    let msg = identity_message(env, b"landed.identity.v1", Some(who), &p.identity, Some(p.expires_at));
    env.crypto().ed25519_verify(desk, &msg, &p.attestation);
    match read_identity(env, &p.identity) {
        Some(r) if r.revoked => return Err(Error::IdentityRevoked),
        Some(r) if r.owner.as_ref() != Some(who) => return Err(Error::IdentityTaken),
        _ => {}
    }
    write_identity(env, &p.identity, &IdentityRecord { owner: Some(who.clone()), revoked: false });
    events::IdentityBound { checker: who.clone(), identity: p.identity.clone(), expires_at: p.expires_at }.publish(env);
    Ok(())
}

/// An account that may be picked has a valid attestation, when a desk is set.
fn identity_ok(c: &Checker, identity_required: bool, now: u64) -> bool {
    !identity_required || c.identity_expires > now
}

// ---------------------------------------------------------------------------
// The private draw: tickets from a hash chain
// ---------------------------------------------------------------------------
//
// Each checker registers the END of a hash chain: x_N, where x_(i+1) = H(x_i) and only the checker
// knows x_0. To claim a seat it reveals the previous link, x_(N-1), which anyone can check hashes to
// x_N; that link becomes the new end. The link can be used once and nobody can guess the next one,
// so a checker cannot try several secrets to win and nobody can tell who holds a winning ticket
// before it claims. A ticket is H(check, seed, epoch, link). It wins when it is at or below the
// round's threshold, so on average `OVERSAMPLE` x 2^round checkers hold one.

fn chain_step(env: &Env, secret: &BytesN<32>) -> BytesN<32> {
    let mut b = Bytes::from_slice(env, b"landed.chain.v1");
    b.append(&Bytes::from(secret.clone()));
    env.crypto().sha256(&b).to_bytes()
}

fn ticket_of(env: &Env, check_id: &BytesN<32>, seed: &BytesN<32>, epoch: u32, secret: &BytesN<32>) -> u64 {
    let mut b = Bytes::from_slice(env, b"landed.ticket.v1");
    b.append(&Bytes::from(check_id.clone()));
    b.append(&Bytes::from(seed.clone()));
    b.extend_from_array(&epoch.to_be_bytes());
    b.append(&Bytes::from(secret.clone()));
    let h = env.crypto().sha256(&b).to_bytes().to_array();
    u64::from_be_bytes([h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]])
}

fn threshold_of(check: &Check) -> u64 {
    let pool = check.pool.max(1) as u64;
    let want = OVERSAMPLE.saturating_mul(1u64 << check.round.min(20));
    if want >= pool {
        u64::MAX
    } else {
        (u64::MAX / pool) * want
    }
}

fn fresh_seed(env: &Env, check_id: &BytesN<32>) -> BytesN<32> {
    let mut b = Bytes::from_slice(env, b"landed.seed.v1");
    b.append(&Bytes::from(check_id.clone()));
    b.extend_from_array(&env.prng().gen_range::<u64>(0..u64::MAX).to_be_bytes());
    b.extend_from_array(&env.prng().gen_range::<u64>(0..u64::MAX).to_be_bytes());
    env.crypto().sha256(&b).to_bytes()
}

// ---------------------------------------------------------------------------
// Reliability (informational; it moves no money)
// ---------------------------------------------------------------------------

#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Tier {
    New,
    Good,
    Fair,
    Poor,
}

/// score = round(100 * (right + 1) / (right + wrong + no_shows + 2 * tests_failed + 2)).
/// Starts at 50. Shown as New below `SCORE_MIN_JOBS` jobs. Same formula as the API's TypeScript.
fn reliability_of(c: &Checker) -> (u32, u32, Tier) {
    let jobs = c.right.saturating_add(c.wrong).saturating_add(c.no_shows);
    let denom = jobs as u64 + 2 * c.tests_failed as u64 + 2;
    let score = ((200 * (c.right as u64 + 1) + denom) / (2 * denom)) as u32;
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

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

/// Pay out of the contract. A failed transfer (for example a missing
/// trustline) never traps the check: the amount becomes claimable.
/// Callers must write their own copy of `Totals` BEFORE calling this.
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
        events::Claimable { owner: to.clone(), amount }.publish(env);
    }
}

// ---------------------------------------------------------------------------
// The draw
// ---------------------------------------------------------------------------

fn new_slot(env: &Env, checker: &Address, sealed_round: bool) -> Slot {
    Slot {
        checker: checker.clone(),
        state: SlotState::Assigned,
        sealed_round,
        commitment: zero(env),
        answer: ANSWER_NONE,
        evidence: zero(env),
        lost: 0,
        stake_held: true,
        lat_e6: 0,
        lon_e6: 0,
        accuracy_m: 0,
    }
}

/// May this checker be picked, or claim a seat, for this check right now?
///
/// On duty in the zone (the zone's list holds exactly those), not suspended, a valid identity when
/// an ID desk is set, enough free deposit for the stake, not the requester, not barred (an appeal
/// panel excludes everyone who answered the check it reviews), and not already on this check.
fn can_serve(check: &Check, who: &Address, c: &Checker, identity_required: bool, now: u64) -> bool {
    *who != check.requester
        && *who != check.beneficiary
        && !check.barred.contains(who)
        && !check.slots.iter().any(|s| s.checker == *who)
        && c.available
        && !c.suspended
        && identity_ok(c, identity_required, now)
        && sub(c.deposit, c.reserved) >= check.stake
}

/// Pick one eligible checker in the check's zone at random, reserve its stake and give it a slot.
/// Returns false if nobody is eligible or the check has used all its slots.
///
/// Why every member's record is written back: a transaction is simulated first, to declare which
/// ledger entries it will write, and the random pick in that simulation is NOT the pick made when
/// the transaction runs. If only the picked checker's record were written, the real run would try
/// to write an entry the transaction never declared, and fail. Writing every member's record
/// (unchanged) declares them all, so whoever is picked is covered. That is also why a zone is small.
fn assign(env: &Env, check: &mut Check, sealed_round: bool, deadline: u64) -> bool {
    if check.slots.len() >= check.rules.max_checkers {
        return false;
    }
    let identity_required = attester(env).is_some();
    let now = env.ledger().timestamp();
    let mut eligible: Vec<Address> = Vec::new(env);
    for m in read_zone(env, check.zone).iter() {
        let c = match read_checker(env, &m) {
            Ok(c) => c,
            Err(_) => continue,
        };
        write_checker(env, &m, &c);
        if can_serve(check, &m, &c, identity_required, now) {
            eligible.push_back(m);
        }
    }
    let n = eligible.len();
    if n == 0 {
        return false;
    }
    // Soroban's built-in randomness. Fine for testnet, NOT for real money: a validator
    // could influence it (docs/TRUST.md). The private draw below does not need it for the pick,
    // only for a seed nobody can predict before the check exists.
    let i = env.prng().gen_range::<u64>(0..n as u64) as u32;
    let picked = eligible.get(i).unwrap();
    let mut c = read_checker(env, &picked).unwrap();
    c.reserved = add(c.reserved, check.stake);
    write_checker(env, &picked, &c);
    check.slots.push_back(new_slot(env, &picked, sealed_round));
    events::Assigned { check_id: check.id.clone(), checker: picked, sealed_round, deadline }.publish(env);
    true
}

/// Picks the sealed round of a public check: `panel` checkers, or none if the zone cannot supply them.
fn assign_panel(env: &Env, check: &mut Check, deadline: u64) -> bool {
    for _ in 0..check.panel {
        if !assign(env, check, true, deadline) {
            return false;
        }
    }
    true
}

/// Start the draw of a new check. A public draw picks now. A private draw picks nobody: it records
/// how many checkers could hold a ticket, and a seed that nobody could know before this call.
fn open_draw(env: &Env, check: &mut Check) -> Result<(), Error> {
    if !check.private_draw {
        let deadline = check.deadline;
        return if assign_panel(env, check, deadline) { Ok(()) } else { Err(Error::NotEnoughCheckers) };
    }
    let identity_required = attester(env).is_some();
    let now = env.ledger().timestamp();
    let no_chain = zero(env);
    let mut pool = 0u32;
    for m in read_zone(env, check.zone).iter() {
        if let Ok(c) = read_checker(env, &m) {
            if c.chain != no_chain && can_serve(check, &m, &c, identity_required, now) {
                pool += 1;
            }
        }
    }
    if pool < check.panel {
        return Err(Error::NotEnoughCheckers);
    }
    check.pool = pool;
    check.seed = fresh_seed(env, &check.id);
    events::ClaimsOpen { check_id: check.id.clone(), deciding: false, epoch: 0, deadline: check.deadline }.publish(env);
    Ok(())
}

/// A checker with a winning ticket takes a seat. Nothing was public about who could claim: only
/// the claim is.
fn take_ticket(env: &Env, check: &mut Check, who: &Address, secret: &BytesN<32>, sealed_round: bool) -> Result<(), Error> {
    let now = env.ledger().timestamp();
    let mut c = read_checker(env, who)?;
    if c.zone != check.zone || !can_serve(check, who, &c, attester(env).is_some(), now) {
        return Err(Error::NotEligible);
    }
    if c.chain == zero(env) {
        return Err(Error::NoDrawChain);
    }
    if chain_step(env, secret) != c.chain {
        return Err(Error::BadChainSecret);
    }
    let seats = if sealed_round { check.panel } else { 1 };
    let taken = check.slots.iter().filter(|s| s.sealed_round == sealed_round && s.state != SlotState::NoShow).count() as u32;
    if taken >= seats || check.slots.len() >= check.rules.max_checkers {
        return Err(Error::SlotsTaken);
    }
    let ticket = ticket_of(env, &check.id, &check.seed, check.epoch, secret);
    if ticket > threshold_of(check) {
        return Err(Error::NotEligible);
    }
    c.reserved = add(c.reserved, check.stake);
    c.chain = secret.clone();
    write_checker(env, who, &c);
    check.slots.push_back(new_slot(env, who, sealed_round));
    events::Claimed { check_id: check.id.clone(), checker: who.clone(), ticket, round: check.round, epoch: check.epoch, sealed_round }
        .publish(env);
    Ok(())
}

fn slot_index(check: &Check, checker: &Address) -> Option<u32> {
    (0..check.slots.len()).find(|i| check.slots.get(*i).unwrap().checker == *checker)
}

/// A new check, with no one picked and nothing locked yet.
#[allow(clippy::too_many_arguments)]
fn new_check(
    env: &Env,
    id: &BytesN<32>,
    requester: &Address,
    zone: u32,
    question_hash: BytesN<32>,
    seal: BytesN<32>,
    fee: i128,
    stake: i128,
    rules: Rules,
    opts: &CheckOptions,
    panel: u32,
    appeal_of: Option<BytesN<32>>,
    barred: Vec<Address>,
) -> Check {
    let now = env.ledger().timestamp();
    let deadline = now.saturating_add(rules.seal_window);
    Check {
        id: id.clone(),
        requester: requester.clone(),
        beneficiary: opts.beneficiary.clone().unwrap_or_else(|| requester.clone()),
        zone,
        question_hash,
        seal,
        fee,
        stake,
        rules,
        status: Status::Sealing,
        deadline,
        slots: Vec::new(env),
        answer: ANSWER_NONE,
        held: 0,
        created_at: now,
        decided_at: 0,
        release_after: 0,
        stakes_released: false,
        test_revealed: false,
        private_draw: opts.private_draw,
        seed: zero(env),
        pool: 0,
        round: 0,
        epoch: 0,
        geo: opts.geo.clone(),
        panel,
        appeal_of,
        barred,
    }
}

/// Lock the fee from the requester, record the check and announce it.
fn lock_and_publish(env: &Env, check: &Check) {
    token_client(env).transfer(&check.requester, &env.current_contract_address(), &check.fee);
    let mut t = read_totals(env);
    t.active_fees = add(t.active_fees, check.fee);
    write_totals(env, &t);
    write_check(env, check);
    extend_instance(env);
    events::Created {
        check_id: check.id.clone(),
        requester: check.requester.clone(),
        beneficiary: check.beneficiary.clone(),
        zone: check.zone,
        fee: check.fee,
        stake: check.stake,
        deadline: check.deadline,
        private_draw: check.private_draw,
        panel: check.panel,
        appeal_of: check.appeal_of.clone(),
    }
    .publish(env);
}

// ---------------------------------------------------------------------------
// Outcomes
// ---------------------------------------------------------------------------

/// A checker missed its step: take the penalty from its deposit into the check, free the rest of
/// its stake, and take it off duty.
fn penalise(env: &Env, check: &mut Check, i: u32, bps: u32, hid_answer: bool) {
    let mut slot = check.slots.get(i).unwrap();
    let penalty = bps_of(env, check.stake, bps);
    let mut c = read_checker(env, &slot.checker).unwrap();
    // The whole stake is reserved, so the deposit always covers the penalty.
    c.deposit = sub(c.deposit, penalty);
    c.reserved = sub(c.reserved, check.stake);
    c.no_shows = c.no_shows.saturating_add(1);
    // Someone who did not answer is not there to answer the next one either: off duty until
    // they come back by themselves. This also frees their seat in the zone.
    let off_duty = c.available;
    if off_duty {
        c.available = false;
        zone_remove(env, c.zone, &slot.checker);
        events::Availability { checker: slot.checker.clone(), available: false }.publish(env);
    }
    write_checker(env, &slot.checker, &c);
    events::NoShow { check_id: check.id.clone(), checker: slot.checker.clone(), penalty, hid_answer, off_duty }
        .publish(env);
    slot.state = SlotState::NoShow;
    slot.lost = penalty;
    slot.stake_held = false;
    check.slots.set(i, slot);
    check.held = add(check.held, penalty);
    let mut t = read_totals(env);
    t.deposits = sub(t.deposits, penalty);
    t.held = add(t.held, penalty);
    write_totals(env, &t);
}

/// Free every stake still reserved for this check.
fn release_held_stakes(env: &Env, check: &mut Check) {
    for i in 0..check.slots.len() {
        let mut slot = check.slots.get(i).unwrap();
        if !slot.stake_held {
            continue;
        }
        let mut c = read_checker(env, &slot.checker).unwrap();
        c.reserved = sub(c.reserved, check.stake);
        write_checker(env, &slot.checker, &c);
        slot.stake_held = false;
        check.slots.set(i, slot);
    }
}

fn read_appeal(env: &Env, original: &BytesN<32>) -> Option<Appeal> {
    env.storage().persistent().get(&DataKey::Appeal(original.clone()))
}

fn write_appeal(env: &Env, original: &BytesN<32>, a: &Appeal) {
    let key = DataKey::Appeal(original.clone());
    env.storage().persistent().set(&key, a);
    extend_persistent(env, &key);
}

/// A check may not release its stakes, or be tested, while a panel is deciding whether to overturn it.
fn appeal_is_open(env: &Env, check_id: &BytesN<32>) -> bool {
    matches!(read_appeal(env, check_id), Some(a) if a.state == AppealState::Open)
}

/// The checkers who matched the final answer are right; the others lose `wrong_bps` of their stake.
/// Returns what was taken and the winners.
fn settle_slots(env: &Env, check: &mut Check, answer: u32) -> (i128, Vec<Address>) {
    let rules = check.rules.clone();
    let mut slashed: i128 = 0;
    let mut winners: Vec<Address> = Vec::new(env);
    for i in 0..check.slots.len() {
        let mut slot = check.slots.get(i).unwrap();
        if slot.state != SlotState::Revealed {
            continue;
        }
        let mut c = read_checker(env, &slot.checker).unwrap();
        if slot.answer == answer {
            // Its stake stays reserved through the hold period, in case this was a hidden test.
            c.right = c.right.saturating_add(1);
            winners.push_back(slot.checker.clone());
        } else {
            let lost = bps_of(env, check.stake, rules.wrong_bps);
            c.deposit = sub(c.deposit, lost);
            c.reserved = sub(c.reserved, check.stake);
            c.wrong = c.wrong.saturating_add(1);
            slot.lost = lost;
            slot.stake_held = false;
            slashed = add(slashed, lost);
            events::Slashed { check_id: check.id.clone(), checker: slot.checker.clone(), amount: lost, reason: 0 }
                .publish(env);
            check.slots.set(i, slot.clone());
        }
        write_checker(env, &slot.checker, &c);
    }
    (slashed, winners)
}

/// The panel of an appeal has its answer. Settle the check it was asked about.
///
/// If the answer is the same, the first answer stands and the bond pays the panel like any fee.
/// If it differs, the first answer is replaced, and the checkers who gave the old one lose
/// `wrong_bps` of the stake still held for them (the usual price of a wrong answer). Anyone who was
/// penalised for the answer the panel now backs is repaid first; the rest is what the panel earns,
/// and the bond goes back to the requester. Either way the stakes held for the first answer are
/// released now, because the appeal was the reason they were still held.
///
/// Returns what is left of those penalties for the panel, and whether the answer changed.
fn settle_appeal(env: &Env, panel: &Check, original_id: &BytesN<32>, answer: u32) -> (i128, bool) {
    let mut appeal = read_appeal(env, original_id).unwrap();
    let mut original = read_check(env, original_id).unwrap();
    let overturned = answer != appeal.original_answer;
    let mut taken: i128 = 0;
    let mut repaid: i128 = 0;
    if overturned {
        for i in 0..original.slots.len() {
            let mut slot = original.slots.get(i).unwrap();
            if slot.state != SlotState::Revealed || slot.answer == answer || !slot.stake_held {
                continue;
            }
            let lost = bps_of(env, original.stake, original.rules.wrong_bps);
            let mut c = read_checker(env, &slot.checker).unwrap();
            c.deposit = sub(c.deposit, lost);
            c.reserved = sub(c.reserved, original.stake);
            c.right = c.right.saturating_sub(1);
            c.wrong = c.wrong.saturating_add(1);
            write_checker(env, &slot.checker, &c);
            slot.lost = add(slot.lost, lost);
            slot.stake_held = false;
            taken = add(taken, lost);
            events::Slashed { check_id: original_id.clone(), checker: slot.checker.clone(), amount: lost, reason: 2 }
                .publish(env);
            original.slots.set(i, slot);
        }
        let mut left = taken;
        for i in 0..original.slots.len() {
            let mut slot = original.slots.get(i).unwrap();
            if slot.state != SlotState::Revealed || slot.answer != answer || slot.lost == 0 || left == 0 {
                continue;
            }
            let back = if slot.lost < left { slot.lost } else { left };
            let mut c = read_checker(env, &slot.checker).unwrap();
            c.deposit = add(c.deposit, back);
            c.wrong = c.wrong.saturating_sub(1);
            c.right = c.right.saturating_add(1);
            write_checker(env, &slot.checker, &c);
            slot.lost = sub(slot.lost, back);
            left = sub(left, back);
            repaid = add(repaid, back);
            events::Repaid { check_id: original_id.clone(), checker: slot.checker.clone(), amount: back }.publish(env);
            original.slots.set(i, slot);
        }
        original.answer = answer;
        let mut t = read_totals(env);
        t.deposits = add(sub(t.deposits, taken), repaid);
        write_totals(env, &t);
    }
    release_held_stakes(env, &mut original);
    original.stakes_released = true;
    write_check(env, &original);
    appeal.state = if overturned { AppealState::Overturned } else { AppealState::Upheld };
    write_appeal(env, original_id, &appeal);
    events::StakesReleased { check_id: original_id.clone() }.publish(env);
    events::AppealSettled {
        check_id: original_id.clone(),
        appeal_id: panel.id.clone(),
        state: if overturned { 2 } else { 1 },
        answer,
        to_panel: sub(taken, repaid),
        repaid,
    }
    .publish(env);
    (sub(taken, repaid), overturned)
}

/// Two answers match: that is the result. The checker whose answer lost is slashed, and the ones who
/// were right share the fee (less the protocol's cut) plus everything others lost on this check.
fn finalize(env: &Env, check: &mut Check, answer: u32) {
    let rules = check.rules.clone();
    let now = env.ledger().timestamp();
    let (slashed, winners) = settle_slots(env, check, answer);

    // The panel of an appeal settles more than its own check: it settles the one it reviewed.
    let mut from_original: i128 = 0;
    let mut overturned = false;
    if let Some(original) = check.appeal_of.clone() {
        let (net, over) = settle_appeal(env, check, &original, answer);
        from_original = net;
        overturned = over;
    }

    // A bond that overturned an answer comes back whole. The panel is then paid by the checkers
    // who were wrong, and the protocol takes no cut of that.
    let protocol_fee = if overturned { 0 } else { bps_of(env, check.fee, rules.protocol_fee_bps) };
    let from_others = add(add(check.held, slashed), from_original);
    let pot = if overturned { from_others } else { add(sub(check.fee, protocol_fee), from_others) };

    let mut t = read_totals(env);
    t.deposits = sub(t.deposits, slashed);
    t.active_fees = sub(t.active_fees, check.fee);
    t.held = sub(t.held, check.held);
    t.protocol_fees = add(t.protocol_fees, protocol_fee);
    write_totals(env, &t);

    check.held = 0;
    check.answer = answer;
    check.status = Status::Final;
    check.decided_at = now;
    check.release_after = now.saturating_add(rules.hold_period);
    events::Final {
        check_id: check.id.clone(),
        yes: answer == ANSWER_YES,
        protocol_fee,
        from_others,
        release_after: check.release_after,
    }
    .publish(env);

    if overturned {
        pay(env, &check.beneficiary, check.fee);
    }
    // `tally` only finalizes once at least two answers match, so there are two or more winners.
    // Split so that no unit is lost to rounding: the last takes the odd one.
    let n = winners.len() as i128;
    let each = pot / n;
    let mut left = pot;
    for (k, w) in winners.iter().enumerate() {
        let amount = if k as i128 == n - 1 { left } else { each };
        left = sub(left, amount);
        events::Paid { check_id: check.id.clone(), checker: w.clone(), amount }.publish(env);
        pay(env, &w, amount);
    }
}

/// No answer could be reached: the requester gets the fee back plus every penalty taken.
/// Checkers who did answer are not penalised (nobody was shown to be wrong) and are not paid.
/// If this was the panel of an appeal, the first answer stands.
fn refund(env: &Env, check: &mut Check) {
    release_held_stakes(env, check);
    let penalties = check.held;
    let amount = add(check.fee, penalties);
    let mut t = read_totals(env);
    t.active_fees = sub(t.active_fees, check.fee);
    t.held = sub(t.held, penalties);
    write_totals(env, &t);
    check.held = 0;
    check.status = Status::Refunded;
    check.decided_at = env.ledger().timestamp();
    check.stakes_released = true;
    events::Refunded {
        check_id: check.id.clone(),
        to: check.beneficiary.clone(),
        amount,
        penalties_included: penalties,
    }
    .publish(env);
    if let Some(original_id) = check.appeal_of.clone() {
        let mut appeal = read_appeal(env, &original_id).unwrap();
        let mut original = read_check(env, &original_id).unwrap();
        release_held_stakes(env, &mut original);
        original.stakes_released = true;
        write_check(env, &original);
        appeal.state = AppealState::Unresolved;
        write_appeal(env, &original_id, &appeal);
        events::StakesReleased { check_id: original_id.clone() }.publish(env);
        events::AppealSettled { check_id: original_id, appeal_id: check.id.clone(), state: 3, answer: appeal.original_answer, to_panel: 0, repaid: 0 }
            .publish(env);
    }
    pay(env, &check.beneficiary, amount);
}

/// Count the public answers. Two that match settle it. Otherwise one more checker is picked to
/// answer in the open (or, in a private draw, a seat is opened for one), and if nobody is left the
/// check is refunded.
fn tally(env: &Env, check: &mut Check) {
    let mut yes = 0u32;
    let mut no = 0u32;
    for s in check.slots.iter() {
        if s.state == SlotState::Revealed {
            if s.answer == ANSWER_YES {
                yes += 1;
            } else {
                no += 1;
            }
        }
    }
    if yes >= 2 {
        finalize(env, check, ANSWER_YES);
    } else if no >= 2 {
        finalize(env, check, ANSWER_NO);
    } else {
        let deadline = env.ledger().timestamp().saturating_add(check.rules.decide_window);
        if check.private_draw {
            if check.slots.len() >= check.rules.max_checkers {
                refund(env, check);
            } else {
                check.status = Status::Deciding;
                check.deadline = deadline;
                check.round = 0;
                check.epoch = check.epoch.saturating_add(1);
                events::ClaimsOpen { check_id: check.id.clone(), deciding: true, epoch: check.epoch, deadline }.publish(env);
            }
        } else if assign(env, check, false, deadline) {
            check.status = Status::Deciding;
            check.deadline = deadline;
        } else {
            refund(env, check);
        }
    }
}

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[contractimpl]
impl LandedContract {
    /// A constructor, so nobody can initialise the contract before us.
    pub fn __constructor(env: Env, owner: Address, examiner: Address, token: Address, rules: Rules, upgrade_delay: u64) {
        validate_rules(&env, &rules);
        ownable::set_owner(&env, &owner);
        let s = env.storage().instance();
        s.set(&DataKey::UpgradeDelay, &upgrade_delay);
        s.set(&DataKey::Examiner, &examiner);
        s.set(&DataKey::Token, &token);
        s.set(&DataKey::Rules, &rules);
        s.set(
            &DataKey::Totals,
            &Totals { deposits: 0, active_fees: 0, held: 0, protocol_fees: 0, insurance: 0, claimable: 0 },
        );
        extend_instance(&env);
    }

    // ----- Checkers ------------------------------------------------------

    /// Join a zone as a checker, on duty.
    ///
    /// When the owner has set an ID desk (`set_attester`), `proof` is required: the desk's signed
    /// statement that one identity belongs to this account until a date. One identity can hold one
    /// account, so one person cannot hold many seats. Without a desk registration is open, which is
    /// fine on testnet and not for real money (docs/TRUST.md).
    ///
    /// `chain` is the end of the checker's hash chain for the private draw (see "The private draw").
    /// Without it the checker can still be picked in a public draw.
    pub fn register_checker(
        env: Env,
        checker: Address,
        zone: u32,
        proof: Option<IdentityProof>,
        chain: Option<BytesN<32>>,
    ) -> Result<(), Error> {
        if pausable::paused(&env) {
            return Err(Error::Paused);
        }
        checker.require_auth();
        if zone == 0 {
            return Err(Error::InvalidZone);
        }
        if env.storage().persistent().has(&DataKey::Checker(checker.clone())) {
            return Err(Error::CheckerExists);
        }
        let mut identity = zero(&env);
        let mut identity_expires = 0u64;
        if let Some(desk) = attester(&env) {
            let p = proof.ok_or(Error::IdentityRequired)?;
            bind_identity(&env, &desk, &checker, &p)?;
            identity = p.identity;
            identity_expires = p.expires_at;
        }
        // A new checker starts on duty, so it needs a seat in the zone.
        zone_add(&env, zone, &checker)?;
        write_checker(
            &env,
            &checker,
            &Checker {
                zone,
                deposit: 0,
                reserved: 0,
                available: true,
                suspended: false,
                right: 0,
                wrong: 0,
                no_shows: 0,
                tests_passed: 0,
                tests_failed: 0,
                strikes: 0,
                identity,
                identity_expires,
                chain: chain.unwrap_or(zero(&env)),
            },
        );
        extend_instance(&env);
        events::CheckerRegistered { checker, zone }.publish(&env);
        Ok(())
    }

    /// Bind an identity to an existing account, or renew the attestation it already has. The same
    /// account keeps the same identity: it cannot swap to another.
    pub fn verify_identity(env: Env, checker: Address, proof: IdentityProof) -> Result<(), Error> {
        checker.require_auth();
        let desk = attester(&env).ok_or(Error::NoAttester)?;
        let mut c = read_checker(&env, &checker)?;
        if c.identity != zero(&env) && c.identity != proof.identity {
            return Err(Error::IdentityTaken);
        }
        bind_identity(&env, &desk, &checker, &proof)?;
        c.identity = proof.identity.clone();
        c.identity_expires = proof.expires_at;
        write_checker(&env, &checker, &c);
        extend_instance(&env);
        Ok(())
    }

    /// Replace the end of the checker's hash chain for the private draw, for example after the old
    /// chain ran out. Only the checker can.
    pub fn set_chain(env: Env, checker: Address, chain: BytesN<32>) -> Result<(), Error> {
        checker.require_auth();
        let mut c = read_checker(&env, &checker)?;
        c.chain = chain;
        write_checker(&env, &checker, &c);
        extend_instance(&env);
        Ok(())
    }

    /// The ID desk withdraws an identity, with a signature anyone can relay. The account holding it
    /// is suspended and taken off duty, and neither the identity nor a new account can come back
    /// with it. The owner cannot lift this.
    pub fn revoke_identity(env: Env, identity: BytesN<32>, signature: BytesN<64>) -> Result<(), Error> {
        let desk = attester(&env).ok_or(Error::NoAttester)?;
        let msg = identity_message(&env, b"landed.identity.revoke.v1", None, &identity, None);
        env.crypto().ed25519_verify(&desk, &msg, &signature);
        let owner = read_identity(&env, &identity).and_then(|r| r.owner);
        write_identity(&env, &identity, &IdentityRecord { owner: owner.clone(), revoked: true });
        if let Some(a) = owner.clone() {
            if let Ok(mut c) = read_checker(&env, &a) {
                c.suspended = true;
                if c.available {
                    c.available = false;
                    zone_remove(&env, c.zone, &a);
                    events::Availability { checker: a.clone(), available: false }.publish(&env);
                }
                write_checker(&env, &a, &c);
                events::Suspended { checker: a, suspended: true }.publish(&env);
            }
        }
        extend_instance(&env);
        events::IdentityRevoked { identity, checker: owner }.publish(&env);
        Ok(())
    }

    /// Add to the checker's own deposit. Stakes are reserved from it.
    pub fn deposit(env: Env, checker: Address, amount: i128) -> Result<(), Error> {
        if pausable::paused(&env) {
            return Err(Error::Paused);
        }
        checker.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut c = read_checker(&env, &checker)?;
        token_client(&env).transfer(&checker, &env.current_contract_address(), &amount);
        c.deposit = add(c.deposit, amount);
        write_checker(&env, &checker, &c);
        let mut t = read_totals(&env);
        t.deposits = add(t.deposits, amount);
        write_totals(&env, &t);
        extend_instance(&env);
        events::Deposited { checker, amount }.publish(&env);
        Ok(())
    }

    /// Only the part that is not reserved for a live check (or a hold period) can leave.
    pub fn withdraw(env: Env, checker: Address, amount: i128) -> Result<(), Error> {
        checker.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let mut c = read_checker(&env, &checker)?;
        if amount > sub(c.deposit, c.reserved) {
            return Err(Error::InsufficientUnreserved);
        }
        c.deposit = sub(c.deposit, amount);
        write_checker(&env, &checker, &c);
        let mut t = read_totals(&env);
        t.deposits = sub(t.deposits, amount);
        write_totals(&env, &t);
        extend_instance(&env);
        events::Withdrawn { checker: checker.clone(), amount }.publish(&env);
        pay(&env, &checker, amount);
        Ok(())
    }

    /// Go on or off duty. Off duty means not picked for new checks; checks already assigned still
    /// count. Going on duty needs a free seat in the zone, and is refused while suspended.
    pub fn set_available(env: Env, checker: Address, available: bool) -> Result<(), Error> {
        checker.require_auth();
        let mut c = read_checker(&env, &checker)?;
        if available {
            if c.suspended {
                return Err(Error::Suspended);
            }
            if !identity_ok(&c, attester(&env).is_some(), env.ledger().timestamp()) {
                return Err(Error::IdentityExpired);
            }
            zone_add(&env, c.zone, &checker)?;
        } else {
            zone_remove(&env, c.zone, &checker);
        }
        c.available = available;
        write_checker(&env, &checker, &c);
        extend_instance(&env);
        events::Availability { checker, available }.publish(&env);
        Ok(())
    }

    // ----- A check -------------------------------------------------------

    /// Ask a yes/no question. Locks `fee` from the requester.
    ///
    /// A public draw (the default) picks two checkers at random now. A private draw
    /// (`opts.private_draw`) picks nobody: checkers who hold a winning ticket claim the seats after
    /// they have been to the place, so nobody, the requester included, can know who will answer.
    /// `opts.geo` makes a location part of the answer: a checker whose reading is missing, too vague
    /// or too far cannot open its answer, and is penalised as one who sealed and never opened.
    ///
    /// `question_hash` is the SHA-256 of the question record, whose text is public off chain.
    /// `seal` is 32 random bytes for a real check. A hidden test commits to its known answer
    /// here (`test_seal_hash`); the two cannot be told apart.
    pub fn create_check(
        env: Env,
        requester: Address,
        check_id: BytesN<32>,
        zone: u32,
        question_hash: BytesN<32>,
        seal: BytesN<32>,
        fee: i128,
        opts: CheckOptions,
    ) -> Result<(), Error> {
        if pausable::paused(&env) {
            return Err(Error::Paused);
        }
        if env.storage().persistent().has(&DataKey::Check(check_id.clone())) {
            return Err(Error::CheckExists);
        }
        requester.require_auth();
        let rules = read_rules(&env);
        if fee < rules.min_fee || fee > rules.max_fee {
            return Err(Error::FeeOutOfRange);
        }
        let stake = match fee.checked_mul(rules.stake_multiple as i128) {
            Some(v) => v,
            None => return Err(Error::Overflow),
        };
        if !valid_geo(&opts.geo) {
            return Err(Error::BadLocation);
        }
        let mut check = new_check(
            &env,
            &check_id,
            &requester,
            zone,
            question_hash,
            seal,
            fee,
            stake,
            rules,
            &opts,
            2,
            None,
            Vec::new(&env),
        );
        // If the zone cannot supply two checkers the whole call fails and nothing is locked or reserved.
        open_draw(&env, &mut check)?;
        lock_and_publish(&env, &check);
        Ok(())
    }

    /// A picked checker sends its sealed answer: `seal_hash(check, checker, answer, salt, photo hash)`.
    /// Works up to and including the deadline.
    pub fn seal_answer(env: Env, check_id: BytesN<32>, checker: Address, commitment: BytesN<32>) -> Result<(), Error> {
        checker.require_auth();
        let mut check = read_check(&env, &check_id)?;
        if check.status != Status::Sealing {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now > check.deadline {
            return Err(Error::TooLate);
        }
        let i = slot_index(&check, &checker).ok_or(Error::NotAssigned)?;
        let mut slot = check.slots.get(i).unwrap();
        if !slot.sealed_round {
            return Err(Error::NotAssigned);
        }
        match slot.state {
            SlotState::Assigned => {}
            SlotState::NoShow => return Err(Error::NotAssigned),
            _ => return Err(Error::AlreadyAnswered),
        }
        slot.state = SlotState::Sealed;
        slot.commitment = commitment;
        check.slots.set(i, slot);
        events::Sealed { check_id: check_id.clone(), checker }.publish(&env);

        // Once nobody in the sealed round is still to seal, reveals open.
        let waiting = check.slots.iter().any(|s| s.sealed_round && s.state == SlotState::Assigned);
        if !waiting {
            check.status = Status::Revealing;
            check.deadline = now.saturating_add(check.rules.reveal_window);
            events::RevealOpen { check_id, deadline: check.deadline }.publish(&env);
        }
        write_check(&env, &check);
        extend_instance(&env);
        Ok(())
    }

    /// Open a sealed answer. Needs no signature: only someone who knows the salt can produce a
    /// reveal that matches the seal, and the seal names the checker. Anyone may relay it.
    ///
    /// The location reading (`accuracy_m` = 0 for none) is part of the seal. A check that asked for
    /// a location refuses a reading that is missing, too vague or too far from the place.
    pub fn reveal_answer(
        env: Env,
        check_id: BytesN<32>,
        checker: Address,
        yes: bool,
        salt: BytesN<32>,
        evidence: BytesN<32>,
        lat_e6: i32,
        lon_e6: i32,
        accuracy_m: u32,
    ) -> Result<(), Error> {
        let mut check = read_check(&env, &check_id)?;
        if check.status != Status::Revealing {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() > check.deadline {
            return Err(Error::TooLate);
        }
        let i = slot_index(&check, &checker).ok_or(Error::NotAssigned)?;
        let mut slot = check.slots.get(i).unwrap();
        match slot.state {
            SlotState::Sealed => {}
            SlotState::Revealed => return Err(Error::AlreadyAnswered),
            _ => return Err(Error::NotAssigned),
        }
        let answer = answer_code(yes);
        if seal_of(&env, &check_id, &checker, answer, &salt, &evidence, lat_e6, lon_e6, accuracy_m) != slot.commitment {
            return Err(Error::BadReveal);
        }
        if !location_ok(&check, lat_e6, lon_e6, accuracy_m) {
            return Err(Error::BadLocation);
        }
        slot.state = SlotState::Revealed;
        slot.answer = answer;
        slot.evidence = evidence.clone();
        slot.lat_e6 = lat_e6;
        slot.lon_e6 = lon_e6;
        slot.accuracy_m = accuracy_m;
        check.slots.set(i, slot);
        events::Revealed { check_id, checker, yes, evidence, sealed_round: true, lat_e6, lon_e6, accuracy_m }.publish(&env);

        let waiting = check.slots.iter().any(|s| s.sealed_round && s.state == SlotState::Sealed);
        if !waiting {
            tally(&env, &mut check);
        }
        write_check(&env, &check);
        extend_instance(&env);
        Ok(())
    }

    /// The extra checker answers in the open (it can see the earlier answers and photos).
    pub fn decide(
        env: Env,
        check_id: BytesN<32>,
        checker: Address,
        yes: bool,
        evidence: BytesN<32>,
        lat_e6: i32,
        lon_e6: i32,
        accuracy_m: u32,
    ) -> Result<(), Error> {
        checker.require_auth();
        let mut check = read_check(&env, &check_id)?;
        if check.status != Status::Deciding {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() > check.deadline {
            return Err(Error::TooLate);
        }
        let i = slot_index(&check, &checker).ok_or(Error::NotAssigned)?;
        let mut slot = check.slots.get(i).unwrap();
        if slot.sealed_round || slot.state != SlotState::Assigned {
            return Err(if slot.state == SlotState::Revealed { Error::AlreadyAnswered } else { Error::NotAssigned });
        }
        if !location_ok(&check, lat_e6, lon_e6, accuracy_m) {
            return Err(Error::BadLocation);
        }
        slot.state = SlotState::Revealed;
        slot.answer = answer_code(yes);
        slot.evidence = evidence.clone();
        slot.lat_e6 = lat_e6;
        slot.lon_e6 = lon_e6;
        slot.accuracy_m = accuracy_m;
        check.slots.set(i, slot);
        events::Revealed { check_id, checker, yes, evidence, sealed_round: false, lat_e6, lon_e6, accuracy_m }.publish(&env);
        tally(&env, &mut check);
        write_check(&env, &check);
        extend_instance(&env);
        Ok(())
    }

    // ----- The private draw ----------------------------------------------

    /// Private draw: take a seat in the sealed round and seal the answer in the same call. The
    /// checker reveals the next link of its hash chain (`secret`); the ticket made from it has to
    /// be at or below the round's threshold. Only now does anyone learn it was picked, and its
    /// answer is already sealed.
    pub fn claim_seal(env: Env, check_id: BytesN<32>, checker: Address, secret: BytesN<32>, commitment: BytesN<32>) -> Result<(), Error> {
        checker.require_auth();
        let mut check = read_check(&env, &check_id)?;
        if !check.private_draw {
            return Err(Error::NotPrivate);
        }
        if check.status != Status::Sealing {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now > check.deadline {
            return Err(Error::TooLate);
        }
        take_ticket(&env, &mut check, &checker, &secret, true)?;
        let i = slot_index(&check, &checker).unwrap();
        let mut slot = check.slots.get(i).unwrap();
        slot.state = SlotState::Sealed;
        slot.commitment = commitment;
        check.slots.set(i, slot);
        events::Sealed { check_id: check_id.clone(), checker }.publish(&env);

        let seated = check.slots.iter().filter(|s| s.sealed_round && s.state != SlotState::NoShow).count() as u32;
        if seated >= check.panel {
            check.status = Status::Revealing;
            check.deadline = now.saturating_add(check.rules.reveal_window);
            events::RevealOpen { check_id, deadline: check.deadline }.publish(&env);
        }
        write_check(&env, &check);
        extend_instance(&env);
        Ok(())
    }

    /// Private draw: take the seat for the extra answer and give it in the open in the same call.
    pub fn claim_decide(
        env: Env,
        check_id: BytesN<32>,
        checker: Address,
        secret: BytesN<32>,
        yes: bool,
        evidence: BytesN<32>,
        lat_e6: i32,
        lon_e6: i32,
        accuracy_m: u32,
    ) -> Result<(), Error> {
        checker.require_auth();
        let mut check = read_check(&env, &check_id)?;
        if !check.private_draw {
            return Err(Error::NotPrivate);
        }
        if check.status != Status::Deciding {
            return Err(Error::WrongStatus);
        }
        if env.ledger().timestamp() > check.deadline {
            return Err(Error::TooLate);
        }
        if !location_ok(&check, lat_e6, lon_e6, accuracy_m) {
            return Err(Error::BadLocation);
        }
        take_ticket(&env, &mut check, &checker, &secret, false)?;
        let i = slot_index(&check, &checker).unwrap();
        let mut slot = check.slots.get(i).unwrap();
        slot.state = SlotState::Revealed;
        slot.answer = answer_code(yes);
        slot.evidence = evidence.clone();
        slot.lat_e6 = lat_e6;
        slot.lon_e6 = lon_e6;
        slot.accuracy_m = accuracy_m;
        check.slots.set(i, slot);
        events::Revealed { check_id, checker, yes, evidence, sealed_round: false, lat_e6, lon_e6, accuracy_m }.publish(&env);
        tally(&env, &mut check);
        write_check(&env, &check);
        extend_instance(&env);
        Ok(())
    }

    /// Anyone may call this once the current step's deadline has passed. It penalises whoever
    /// did not act and picks replacements, or refunds the requester if nobody is left. In a private
    /// draw nobody was picked, so a step nobody claimed is widened (more tickets win) and, after the
    /// last round, refunded.
    pub fn advance(env: Env, check_id: BytesN<32>) -> Result<(), Error> {
        let mut check = read_check(&env, &check_id)?;
        let status = check.status;
        if !matches!(status, Status::Sealing | Status::Revealing | Status::Deciding) {
            return Err(Error::WrongStatus);
        }
        let now = env.ledger().timestamp();
        if now <= check.deadline {
            return Err(Error::TooEarly);
        }
        let rules = check.rules.clone();
        let n = check.slots.len();
        match status {
            Status::Sealing if check.private_draw => {
                // A claim seals at once, so nobody is waiting to seal. Too few claimed.
                if check.round + 1 < CLAIM_ROUNDS && check.slots.len() < rules.max_checkers {
                    check.round += 1;
                    check.deadline = now.saturating_add(rules.seal_window);
                    events::DrawWidened { check_id: check.id.clone(), round: check.round, deadline: check.deadline }
                        .publish(&env);
                } else {
                    refund(&env, &mut check);
                }
            }
            Status::Sealing => {
                // Whoever did not seal is a no-show and is replaced. An answer already sealed stays sealed.
                let mut missing = 0u32;
                for i in 0..n {
                    let s = check.slots.get(i).unwrap();
                    if s.sealed_round && s.state == SlotState::Assigned {
                        penalise(&env, &mut check, i, rules.no_show_bps, false);
                        missing += 1;
                    }
                }
                let deadline = now.saturating_add(rules.seal_window);
                let mut ok = true;
                for _ in 0..missing {
                    if !assign(&env, &mut check, true, deadline) {
                        ok = false;
                        break;
                    }
                }
                if ok {
                    check.deadline = deadline;
                } else {
                    refund(&env, &mut check);
                }
            }
            Status::Revealing => {
                // Sealing and then hiding costs the same as being wrong.
                let mut revealed = 0u32;
                for i in 0..n {
                    let s = check.slots.get(i).unwrap();
                    if !s.sealed_round {
                        continue;
                    }
                    match s.state {
                        SlotState::Sealed => penalise(&env, &mut check, i, rules.wrong_bps, true),
                        SlotState::Revealed => revealed += 1,
                        _ => {}
                    }
                }
                if revealed == 0 {
                    // Nothing is public yet, so a fresh sealed round keeps the answers independent.
                    let deadline = now.saturating_add(rules.seal_window);
                    if check.private_draw {
                        if check.slots.len() + check.panel <= rules.max_checkers {
                            check.status = Status::Sealing;
                            check.deadline = deadline;
                            check.round = 0;
                            check.epoch = check.epoch.saturating_add(1);
                            events::ClaimsOpen { check_id: check.id.clone(), deciding: false, epoch: check.epoch, deadline }
                                .publish(&env);
                        } else {
                            refund(&env, &mut check);
                        }
                    } else if assign_panel(&env, &mut check, deadline) {
                        check.status = Status::Sealing;
                        check.deadline = deadline;
                    } else {
                        refund(&env, &mut check);
                    }
                } else {
                    // One answer is public: the next opinion has to be given in the open.
                    tally(&env, &mut check);
                }
            }
            _ if check.private_draw => {
                // Deciding: nobody claimed the seat for the extra answer.
                if check.round + 1 < CLAIM_ROUNDS {
                    check.round += 1;
                    check.deadline = now.saturating_add(rules.decide_window);
                    events::DrawWidened { check_id: check.id.clone(), round: check.round, deadline: check.deadline }
                        .publish(&env);
                } else {
                    refund(&env, &mut check);
                }
            }
            _ => {
                // Deciding: the extra checker did not answer.
                for i in 0..n {
                    let s = check.slots.get(i).unwrap();
                    if !s.sealed_round && s.state == SlotState::Assigned {
                        penalise(&env, &mut check, i, rules.no_show_bps, false);
                    }
                }
                tally(&env, &mut check);
            }
        }
        write_check(&env, &check);
        extend_instance(&env);
        Ok(())
    }

    /// Free the winners' stakes once the hold period is over. Anyone may call it.
    pub fn release_stakes(env: Env, check_id: BytesN<32>) -> Result<(), Error> {
        let mut check = read_check(&env, &check_id)?;
        if check.status != Status::Final {
            return Err(Error::WrongStatus);
        }
        if check.stakes_released {
            return Err(Error::NothingToRelease);
        }
        if appeal_is_open(&env, &check_id) {
            return Err(Error::AppealOpen);
        }
        if env.ledger().timestamp() < check.release_after {
            return Err(Error::TooEarly);
        }
        release_held_stakes(&env, &mut check);
        check.stakes_released = true;
        write_check(&env, &check);
        extend_instance(&env);
        events::StakesReleased { check_id }.publish(&env);
        Ok(())
    }

    /// The examiner shows that a finished check was a hidden test, by opening its seal.
    ///
    /// Each checker whose public answer differs from the known answer fails the test. One whose
    /// stake is still reserved (it was on the winning side of a wrong answer) loses `test_fail_bps`
    /// of it. A checker who was RIGHT but lost to a wrong majority gets back what it lost, from
    /// what this test collected; the rest goes to the insurance pool. Stakes are then released.
    ///
    /// Must be called during the hold period, before `release_stakes`.
    pub fn reveal_test(env: Env, check_id: BytesN<32>, yes: bool, salt: BytesN<32>) -> Result<(), Error> {
        let examiner: Address = env.storage().instance().get(&DataKey::Examiner).unwrap();
        examiner.require_auth();
        let mut check = read_check(&env, &check_id)?;
        if check.status != Status::Final {
            return Err(Error::WrongStatus);
        }
        if check.test_revealed {
            return Err(Error::TestAlreadyRevealed);
        }
        if check.stakes_released {
            return Err(Error::TooLate);
        }
        if appeal_is_open(&env, &check_id) {
            return Err(Error::AppealOpen);
        }
        let truth = answer_code(yes);
        if test_seal_of(&env, &check_id, truth, &salt) != check.seal {
            return Err(Error::BadTestSeal);
        }
        let rules = check.rules.clone();
        let n = check.slots.len();
        let mut collected: i128 = 0;
        let mut failed = 0u32;

        // 1. Whoever answered against the known answer fails.
        for i in 0..n {
            let mut slot = check.slots.get(i).unwrap();
            if slot.state != SlotState::Revealed {
                continue;
            }
            let mut c = read_checker(&env, &slot.checker).unwrap();
            if slot.answer == truth {
                c.tests_passed = c.tests_passed.saturating_add(1);
            } else {
                failed += 1;
                c.tests_failed = c.tests_failed.saturating_add(1);
                if slot.stake_held {
                    let lost = bps_of(&env, check.stake, rules.test_fail_bps);
                    c.deposit = sub(c.deposit, lost);
                    slot.lost = add(slot.lost, lost);
                    collected = add(collected, lost);
                    events::Slashed { check_id: check_id.clone(), checker: slot.checker.clone(), amount: lost, reason: 1 }
                        .publish(&env);
                    check.slots.set(i, slot.clone());
                }
                c.strikes = c.strikes.saturating_add(1);
                if c.strikes >= rules.max_failed_tests && !c.suspended {
                    // Suspended, and so off duty: its seat in the zone is freed.
                    c.suspended = true;
                    c.available = false;
                    zone_remove(&env, c.zone, &slot.checker);
                    events::Suspended { checker: slot.checker.clone(), suspended: true }.publish(&env);
                }
            }
            write_checker(&env, &slot.checker, &c);
        }
        let slashed = collected;

        // 2. A checker who was right but was slashed as the odd one out is repaid.
        let mut repaid: i128 = 0;
        for i in 0..n {
            let mut slot = check.slots.get(i).unwrap();
            if slot.state != SlotState::Revealed || slot.answer != truth || slot.lost == 0 || collected == 0 {
                continue;
            }
            let back = if slot.lost < collected { slot.lost } else { collected };
            let mut c = read_checker(&env, &slot.checker).unwrap();
            c.deposit = add(c.deposit, back);
            c.wrong = c.wrong.saturating_sub(1);
            c.right = c.right.saturating_add(1);
            write_checker(&env, &slot.checker, &c);
            slot.lost = sub(slot.lost, back);
            collected = sub(collected, back);
            repaid = add(repaid, back);
            events::Repaid { check_id: check_id.clone(), checker: slot.checker.clone(), amount: back }.publish(&env);
            check.slots.set(i, slot);
        }

        // 3. The rest goes to the insurance pool.
        let mut t = read_totals(&env);
        t.deposits = add(sub(t.deposits, slashed), repaid);
        t.insurance = add(t.insurance, collected);
        write_totals(&env, &t);

        release_held_stakes(&env, &mut check);
        check.stakes_released = true;
        check.test_revealed = true;
        write_check(&env, &check);
        extend_instance(&env);
        events::TestRevealed { check_id, yes, failed, to_insurance: collected }.publish(&env);
        Ok(())
    }

    /// Collect a payment that could not be delivered earlier (for example after adding a trustline).
    pub fn claim(env: Env, owner: Address) -> Result<i128, Error> {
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

    // ----- Appeals ---------------------------------------------------------

    /// The requester disputes a final answer. It has until the winners' stakes would be released
    /// (the hold period) and can appeal once. The bond (the fee x `appeal_bond_multiple`) pays for a
    /// panel of three fresh checkers, picked like any other (public or private as the check was),
    /// who answer sealed; the majority wins.
    ///
    /// While the panel works the stakes held for the first answer stay held. If the panel agrees, the
    /// bond pays the panel like a fee. If it does not, the answer is replaced, the checkers on the
    /// wrong side lose half their stake as for any wrong answer (repaying first anyone penalised for
    /// being right), the panel is paid from that, and the bond comes back.
    pub fn open_appeal(env: Env, check_id: BytesN<32>, requester: Address, appeal_id: BytesN<32>) -> Result<(), Error> {
        if pausable::paused(&env) {
            return Err(Error::Paused);
        }
        requester.require_auth();
        let original = read_check(&env, &check_id)?;
        if original.status != Status::Final || original.beneficiary != requester || original.appeal_of.is_some() {
            return Err(Error::NotAppealable);
        }
        if original.test_revealed || original.stakes_released || env.ledger().timestamp() >= original.release_after {
            return Err(Error::TooLate);
        }
        if read_appeal(&env, &check_id).is_some() {
            return Err(Error::AlreadyAppealed);
        }
        if env.storage().persistent().has(&DataKey::Check(appeal_id.clone())) {
            return Err(Error::CheckExists);
        }
        let rules = read_rules(&env);
        let bond = original.fee.checked_mul(rules.appeal_bond_multiple as i128).ok_or(Error::Overflow)?;
        let stake = bond.checked_mul(rules.stake_multiple as i128).ok_or(Error::Overflow)?;
        let mut barred: Vec<Address> = Vec::new(&env);
        for s in original.slots.iter() {
            barred.push_back(s.checker);
        }
        // A panel is a real check: its seal is random, never a hidden test's.
        let seal = fresh_seed(&env, &appeal_id);
        let opts = CheckOptions { private_draw: original.private_draw, geo: original.geo.clone(), beneficiary: None };
        let mut panel = new_check(
            &env,
            &appeal_id,
            &requester,
            original.zone,
            original.question_hash.clone(),
            seal,
            bond,
            stake,
            rules,
            &opts,
            APPEAL_PANEL,
            Some(check_id.clone()),
            barred,
        );
        open_draw(&env, &mut panel)?;
        lock_and_publish(&env, &panel);
        write_appeal(
            &env,
            &check_id,
            &Appeal {
                appeal_check: appeal_id.clone(),
                appellant: requester.clone(),
                bond,
                state: AppealState::Open,
                original_answer: original.answer,
                opened_at: env.ledger().timestamp(),
            },
        );
        events::AppealOpened { check_id, appeal_id, appellant: requester, bond }.publish(&env);
        Ok(())
    }

    // ----- Owner ---------------------------------------------------------
    // None of these can move a fee, a stake or a deposit.

    /// Set the ID desk's ed25519 public key. From then on a new checker needs the desk's signed
    /// attestation, and only valid ones can be picked. It can be replaced (an attestation already
    /// recorded stays good until it expires) but not removed.
    pub fn set_attester(env: Env, attester: BytesN<32>) {
        require_owner(&env);
        env.storage().instance().set(&DataKey::Attester, &attester);
        extend_instance(&env);
        events::AttesterSet { attester }.publish(&env);
    }

    /// Changes apply to new checks only; live checks keep their copy.
    pub fn set_rules(env: Env, rules: Rules) {
        require_owner(&env);
        validate_rules(&env, &rules);
        env.storage().instance().set(&DataKey::Rules, &rules);
        extend_instance(&env);
    }

    pub fn set_examiner(env: Env, examiner: Address) {
        require_owner(&env);
        env.storage().instance().set(&DataKey::Examiner, &examiner);
        extend_instance(&env);
    }

    /// Lift a suspension and clear the strikes. The lifetime count of failed tests stays on the
    /// record. The checker is still off duty and goes back on duty by itself.
    pub fn reinstate_checker(env: Env, checker: Address) -> Result<(), Error> {
        require_owner(&env);
        let mut c = read_checker(&env, &checker)?;
        // The desk's word is final: nobody lifts a suspension that came from a withdrawn identity.
        if matches!(read_identity(&env, &c.identity), Some(r) if r.revoked) {
            return Err(Error::IdentityRevoked);
        }
        c.suspended = false;
        c.strikes = 0;
        write_checker(&env, &checker, &c);
        extend_instance(&env);
        events::Suspended { checker, suspended: false }.publish(&env);
        Ok(())
    }

    pub fn withdraw_protocol_fees(env: Env, to: Address, amount: i128) -> Result<(), Error> {
        require_owner(&env);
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

    // ----- Timelocked upgrade --------------------------------------------
    //
    // The owner can replace the contract's code, but only in the open: it first
    // announces the new code hash, and the upgrade can run only after the delay
    // (fixed when the contract is deployed, and only ever increased). Until then
    // anyone can see what is coming and checkers can withdraw, and the owner can
    // cancel. For real money make the owner a multisig account, set a delay of
    // days, and audit every new build: an upgrade can change ANY rule, including
    // who can move funds. New code must also keep the stored data layout.

    pub fn propose_upgrade(env: Env, wasm_hash: BytesN<32>) -> Result<(), Error> {
        require_owner(&env);
        if env.storage().instance().has(&DataKey::PendingUpgrade) {
            return Err(Error::UpgradePending);
        }
        let delay: u64 = env.storage().instance().get(&DataKey::UpgradeDelay).unwrap_or(0);
        let executable_at = env.ledger().timestamp().saturating_add(delay);
        env.storage()
            .instance()
            .set(&DataKey::PendingUpgrade, &PendingUpgrade { wasm_hash: wasm_hash.clone(), executable_at });
        extend_instance(&env);
        events::UpgradeProposed { wasm_hash, executable_at }.publish(&env);
        Ok(())
    }

    pub fn cancel_upgrade(env: Env) -> Result<(), Error> {
        require_owner(&env);
        let pending: PendingUpgrade =
            env.storage().instance().get(&DataKey::PendingUpgrade).ok_or(Error::NoUpgradePending)?;
        env.storage().instance().remove(&DataKey::PendingUpgrade);
        extend_instance(&env);
        events::UpgradeCancelled { wasm_hash: pending.wasm_hash }.publish(&env);
        Ok(())
    }

    /// Install the announced code once the delay has passed. The WASM must already be uploaded.
    pub fn execute_upgrade(env: Env) -> Result<(), Error> {
        require_owner(&env);
        let pending: PendingUpgrade =
            env.storage().instance().get(&DataKey::PendingUpgrade).ok_or(Error::NoUpgradePending)?;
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
        require_owner(&env);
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

    // ----- Views ---------------------------------------------------------

    pub fn get_check(env: Env, check_id: BytesN<32>) -> Result<Check, Error> {
        read_check(&env, &check_id)
    }

    /// The short form for another contract: is there a final answer, and what is it?
    pub fn get_result(env: Env, check_id: BytesN<32>) -> Result<CheckResult, Error> {
        let c = read_check(&env, &check_id)?;
        let appeal = match read_appeal(&env, &check_id) {
            None => 0,
            Some(a) => match a.state {
                AppealState::Open => 1,
                AppealState::Upheld => 2,
                AppealState::Overturned => 3,
                AppealState::Unresolved => 4,
            },
        };
        // Nobody can open an appeal once the hold period is over, so an answer with no appeal is
        // settled from then on. An open appeal can still change it.
        // A panel's own answer cannot be appealed, so it is settled the moment it is final.
        let settled = c.status == Status::Final
            && (c.appeal_of.is_some() || (appeal != 1 && (appeal != 0 || env.ledger().timestamp() >= c.release_after)));
        Ok(CheckResult {
            status: c.status,
            decided: c.status == Status::Final,
            yes: c.answer == ANSWER_YES,
            decided_at: c.decided_at,
            appeal,
            settled,
        })
    }

    /// `Some(answer)` once the check is final, otherwise `None` (also for an unknown or refunded check).
    /// An appeal can still replace a final answer until `get_result(..).settled`.
    pub fn is_yes(env: Env, check_id: BytesN<32>) -> Option<bool> {
        match read_check(&env, &check_id) {
            Ok(c) if c.status == Status::Final => Some(c.answer == ANSWER_YES),
            _ => None,
        }
    }

    pub fn get_checker(env: Env, checker: Address) -> Result<Checker, Error> {
        read_checker(&env, &checker)
    }

    /// The checkers on duty in a zone.
    pub fn get_zone(env: Env, zone: u32) -> Vec<Address> {
        read_zone(&env, zone)
    }

    /// Reliability from the checker's own counters: (score out of 100, jobs counted, label).
    /// Informational: it moves no money.
    pub fn get_reliability(env: Env, checker: Address) -> Result<(u32, u32, Symbol), Error> {
        let c = read_checker(&env, &checker)?;
        let (score, jobs, tier) = reliability_of(&c);
        let label = match tier {
            Tier::New => "New",
            Tier::Good => "Good",
            Tier::Fair => "Fair",
            Tier::Poor => "Poor",
        };
        Ok((score, jobs, Symbol::new(&env, label)))
    }

    pub fn get_rules(env: Env) -> Rules {
        read_rules(&env)
    }

    pub fn get_totals(env: Env) -> Totals {
        read_totals(&env)
    }

    pub fn get_claimable(env: Env, owner: Address) -> i128 {
        read_claimable(&env, &owner)
    }

    pub fn get_token(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Token).unwrap()
    }

    pub fn get_examiner(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Examiner).unwrap()
    }

    /// The sealed answer a checker must send. Exposed so every client computes it the same way.
    #[allow(clippy::too_many_arguments)]
    pub fn seal_hash(
        env: Env,
        check_id: BytesN<32>,
        checker: Address,
        yes: bool,
        salt: BytesN<32>,
        evidence: BytesN<32>,
        lat_e6: i32,
        lon_e6: i32,
        accuracy_m: u32,
    ) -> BytesN<32> {
        seal_of(&env, &check_id, &checker, answer_code(yes), &salt, &evidence, lat_e6, lon_e6, accuracy_m)
    }

    /// The appeal of a check, if there is one.
    pub fn get_appeal(env: Env, check_id: BytesN<32>) -> Option<Appeal> {
        read_appeal(&env, &check_id)
    }

    pub fn get_attester(env: Env) -> Option<BytesN<32>> {
        attester(&env)
    }

    pub fn get_identity(env: Env, identity: BytesN<32>) -> Option<IdentityRecord> {
        read_identity(&env, &identity)
    }

    /// One step of a draw chain: the value a checker registers is `chain_hash` applied to its
    /// secret end, and each claim reveals the value that hashes to the current end.
    pub fn chain_hash(env: Env, secret: BytesN<32>) -> BytesN<32> {
        chain_step(&env, &secret)
    }

    /// A checker's ticket for a private check, as the first 8 bytes of a hash. It wins when it is at
    /// or below `get_threshold`. Exposed so clients and auditors compute it the same way.
    pub fn ticket_for(env: Env, check_id: BytesN<32>, secret: BytesN<32>) -> Result<u64, Error> {
        let c = read_check(&env, &check_id)?;
        Ok(ticket_of(&env, &c.id, &c.seed, c.epoch, &secret))
    }

    pub fn get_threshold(env: Env, check_id: BytesN<32>) -> Result<u64, Error> {
        Ok(threshold_of(&read_check(&env, &check_id)?))
    }

    /// The `seal` a hidden test must carry for its known answer.
    pub fn test_seal_hash(env: Env, check_id: BytesN<32>, yes: bool, salt: BytesN<32>) -> BytesN<32> {
        test_seal_of(&env, &check_id, answer_code(yes), &salt)
    }
}

// ---------------------------------------------------------------------------
// OpenZeppelin Stellar Contracts: Ownable (two-step ownership) and Pausable.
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
        pausable::paused(e)
    }

    /// Pause blocks only `create_check`, `register_checker` and `deposit`. Answers, replacements,
    /// refunds, stake releases, withdrawals and claims are never blocked.
    fn pause(e: &Env, caller: Address) {
        caller.require_auth();
        if caller != owner_address(e) {
            panic_with_error!(e, Error::NotOwner);
        }
        pausable::pause(e);
        extend_instance(e);
    }

    fn unpause(e: &Env, caller: Address) {
        caller.require_auth();
        if caller != owner_address(e) {
            panic_with_error!(e, Error::NotOwner);
        }
        pausable::unpause(e);
        extend_instance(e);
    }
}
