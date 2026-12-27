# Landed: product spec for checks

**Status:** built on the `checks` branch (25 December 2026). The testnet record is `docs/EVIDENCE.md`; what was decided along the way is in `DECISIONS.md`. This replaces the payout product, which is kept at the git tag `payouts-v4`.

## 1. What it is

Landed is a network of people who go and look. You ask a yes/no question about a place ("Is the roof on at plot 14?") and lock a small fee. Two independent checkers, each with money at stake, visit and answer. The answer is saved on Stellar, where any app or contract can read it.

Price feeds tell a contract what gold costs. Landed tells it whether the cement arrived.

**Who it is for**

| Who | What they need |
|---|---|
| Requester: a person, an app, a lender, an aid group or an AI agent | A trustworthy yes/no about a physical place, through one API |
| Checker: someone near the place with a phone | Paid work, joined with a fingerprint |
| Another contract (escrow, loan, grant) | A result it can read on chain |

**Rules that never change (from the first PRD):** testnet only; never a mainnet key; never commit a secret; never invent a contract ID, hash or test result; label every mock; ask the owner before changing a money rule.

**Safety rule:** a check may only be about the requester's own property, a business, a delivery or a public project. Never a private person's home without their signed consent. The request form requires this to be ticked, and checkers are told not to photograph faces.

## 2. How a check works

1. **Ask.** The requester signs `create_check` and locks the fee. The contract picks two available checkers in the zone at random and reserves a stake from each one's deposit.
2. **Visit.** Each checker goes to the place and takes a live photo that shows a one-time code for this check and this checker.
3. **Seal.** Each checker sends a sealed answer: a hash of the answer, a secret salt and the photo's hash. Neither can see or copy the other's answer.
4. **Reveal.** When both are sealed, each reveals. The contract checks the reveal against the seal.
5. **Match.** If the two answers match, that is the result. Both checkers are paid at once.
6. **Differ.** If they differ, the contract picks a third checker, who answers in the open. Two matching answers win. The checker who was wrong loses part of its stake.
7. **Absent.** A checker who does not answer in time loses a smaller part of its stake, is taken off duty and is replaced. It comes back on duty by its own choice.
8. **No answer.** If the check runs out of checkers, the requester gets the fee back plus every penalty.

**Hidden tests.** Some checks are tests with a known answer. They look the same on chain: every check carries a 32-byte `seal`, random for a real check and a commitment to the known answer for a test. After the check ends, the examiner reveals the known answer. Checkers who answered wrongly lose their stake for that job, even if they agreed with each other. A checker who was right but lost to a wrong majority is repaid from what the test collected.

### States

| State | Meaning | Leaves when |
|---|---|---|
| `Sealing` | Two checkers must send sealed answers | Both sealed, or the deadline passes |
| `Revealing` | Both sealed; they must reveal | Both revealed, or the deadline passes |
| `Deciding` | One more checker answers in the open | It answers, or the deadline passes |
| `Final` | The answer is on chain; winners are paid | Never (stakes are released after the hold period) |
| `Refunded` | No answer was reached; requester repaid | Never |

`advance` is the time-based call. Anyone can make it after a deadline; the keeper normally does.

| When the deadline passes in | What `advance` does |
|---|---|
| `Sealing` | Each checker who did not seal pays the no-show penalty and is replaced. The sealed round continues. |
| `Revealing`, nobody revealed | Both pay the wrong-answer penalty. A fresh sealed round starts with two new checkers. |
| `Revealing`, one revealed | The one who hid pays the wrong-answer penalty. One more checker answers in the open. |
| `Deciding` | The absent checker pays the no-show penalty. Another is picked. |

Every checker penalised by `advance` is also taken off duty. The zone's list holds only checkers on duty, and the draw picks from that list.

If a replacement is needed and no eligible checker is left, or the check has used `max_checkers`, the check is refunded.

## 3. Money rules

Chosen by the owner on 25 December 2026: **what a wrong or absent checker loses goes to the two checkers who were right.**

| Rule | Demo value | Setting |
|---|---|---|
| Check fee | 2 tUSDC, set by the requester, 1 to 100 | `min_fee`, `max_fee` |
| Stake reserved per job | 5 x the fee (10) | `stake_multiple` |
| Landed's cut | 10% of the fee (0.20), only when an answer is reached | `protocol_fee_bps` |
| Answers match | The two checkers share the fee less the cut (0.90 each) | |
| Wrong answer | Loses 50% of the stake (5), paid to the two who were right | `wrong_bps` |
| Sealed but never revealed | Same as a wrong answer, so hiding is never cheaper than losing | `wrong_bps` |
| Did not show up | Loses 10% of the stake (1), paid to the two who were right | `no_show_bps` |
| Failed hidden test | Loses 100% of the stake (10), to the insurance pool | `test_fail_bps` |
| No answer reached | Requester gets the fee back plus all penalties | |
| Stake release | 90 s after the answer in the demo (45 s when this table was written; it is also the time the requester has to appeal) | `hold_period` |
| Suspension | After 3 failed hidden tests since the checker was last reinstated | `max_failed_tests` |

Timing in the demo: 120 s to seal, 45 s to reveal, 90 s for an open answer, at most 5 checkers per check. A real deployment would use hours.

The pot at the end is: fee, less Landed's cut, plus every penalty taken on this check. The two checkers whose answers match share it equally. A rule change applies to new checks only: each check keeps a copy of the rules it started with.

## 4. What the contract guarantees

- Only the requester's signature can lock a fee. Only a checker's signature can seal, answer in the open, deposit or withdraw.
- A reveal needs no signature: it must match the seal, and the seal binds the check, the checker, the answer and the photo hash.
- A checker can withdraw only the part of its deposit that is not reserved.
- The requester is never picked for their own check, and no checker is picked twice for one check.
- Only a checker on duty is picked. A checker who misses a check is off duty until it comes back by itself; a suspended one cannot come back until the owner lifts the suspension.
- No owner function moves a fee, a stake or a deposit. The owner can pause new checks, change rules for new checks, name the examiner and upgrade the code after a public timelock.
- Token accounting is exact: deposits + locked fees + held penalties + protocol fees + insurance + claimable always equals the contract's balance.

## 5. What you have to trust (v1)

- **The examiner** is one trusted key. It decides which checkers fail a hidden test. It cannot touch a real check's result.
- **The random draw** uses Soroban's built-in randomness, which is fine for testnet only. A validator could influence it.
- **Assignments are public** on chain. Sealed answers stop copying, not two checkers finding each other. Stakes and hidden tests make collusion costly, not impossible.
- **Photos can be faked.** The contract stores only the photo's hash. People compare photos: the third checker, the requester and the examiner.
- **One person could run many checker accounts.** Real money needs an identity check first. A zone has 24 seats for checkers on duty, and accounts with too small a deposit to be picked can sit in them.
- **An appeal is one chance, by the person who asked.** It needs three checkers who answered nothing before, and the first checkers keep what they were already paid.

## 6. Demo

`./landed` starts everything on testnet with a self-issued test token. Seven **simulated checkers** (A to G) stand in for people: they read a made-up ground truth and attach a generated picture marked "DRAWING, NOT A PHOTO". Scenario controls make one lie, stay away, or hide its answer. A real person can also be a checker from a phone: register with a passkey, deposit test tokens, take a live photo and answer.

| Scenario | What it shows |
|---|---|
| Normal | Two answers match; both paid |
| A lies | Third checker decides; the liar pays the two who were right |
| A stays away | A pays the no-show penalty, is taken off duty and is replaced |
| A hides its answer | Same penalty as lying; one more checker answers |
| Hidden test, two liars | Both agree, both are paid, then both lose their stake |
| No checkers left | Requester refunded with the penalties |

## 7. Scope

**Built in this conversion:** the contract and its tests; an example escrow contract that pays on Landed's answer; shared client with golden hash vectors; API; simulated checkers; keeper; examiner; web app (ask, live check, checker phone page, network page, landing page); passkey sign-in with sponsored fees (kept); timelocked upgrade, ownership and pause (kept); testnet evidence; deployment (kept).

**Added during the build, beyond this spec:** the contract takes a checker who misses a check off duty (section 2), and lifting a suspension keeps the record of failed tests. Neither changes an amount. Both are in `DECISIONS.md` for the owner to overrule.

**Not carried over from payouts:** providers, the simulated bank, attestors, quotes, deposit addresses, T-bill collateral, Paystack, CCTP, the Circle-USDC instance and the Smart Account Kit wallet. They remain at the tag `payouts-v4`.

**Added after this document was first written (25 December 2026):** a private draw, location proof, appeals, an ID desk for checkers, x402 payments for agents and phone-test tooling. Their rules are in [DECISIONS.md](../DECISIONS.md); this document's rules table above predates them.

**Not built:** a real identity provider; verifiable randomness; a real-phone result; mainnet.
