# What you have to trust

Landed v1 is a **testnet** prototype. This page lists, without softening, who can do what, and what could go wrong. Real money would need an independent audit, a multisig admin, licensed payout partners and legal review first.

## The short version

| You must trust | Because | What it can do if it misbehaves |
|---|---|---|
| **The attestors** (a set, default 2 of 3) | They decide whether a bank transfer really happened and sign the receipt the contract accepts. The contract needs a threshold of them. | Stealing **one** key no longer lets anyone approve a delivery that never happened; it takes the threshold. But in this demo all three attestors run on one machine, read the same simulated bank and have one operator, so a compromised *operator* or a lying *bank* still defeats them. The sender's money would sit in the dispute window, then go to the provider unless the sender disputes in time. **Still the largest risk;** real independence needs different operators and different bank evidence. |
| **The arbiter** (one address) | It decides disputes. | It could rule for a provider that did not deliver, or for a sender who is lying. |
| **The admin** (one key) | It registers providers and holds the attestor-set setter. | It can **replace the contract's code after the timelock** (see below), add a bad provider, deactivate a good one, replace the attestor set (see above), pause new payouts and change rules for **future** payouts. It **cannot** move payout funds or provider deposits, and cannot change a live payout. |
| **The token issuer** | The contract holds a Stellar token. | An issuer can freeze or claw back tokens. Landed does not control this. |
| **A keeper being online** | A contract cannot wake itself. | If nobody submits `fail_over` / `refund_expired` / `finalize`, money stays locked until someone does. Those functions are public, so anyone can run a keeper, but someone has to. |
| **The simulated bank** | In this build it is a mock. | In production, replace it with a real, licensed provider API. |

### Other trust added by the extensions

- **Dispute bonds.** A disputer's bond is held by the contract and goes to the provider if the arbiter rejects the dispute. The arbiter is trusted, so a corrupt or mistaken arbiter can cost an honest disputer their bond. If the arbiter never answers, the bond is returned.
- **Mock T-bill collateral.** Its value comes from a **mock oracle** that an admin sets by hand (in the demo, refreshed by the API). A real deployment would need a real, audited price feed. A wrong oracle price at reserve time could let a provider post too little collateral; it cannot change what a live payout owes, because the price is fixed into the payout when it is created.
- **Passkey accounts and sponsored fees.** The passkey smart account is unaudited, has one key, no recovery, and does not check the relying-party id or origin. The sponsored-fee endpoint has no rate limiting, so a public deployment could be drained of the sponsor's XLM. It sponsors `confirm_received` only. The browser passkey code has been run in Chrome against a virtual authenticator (`npm run ui-tour`) but not on a physical fingerprint or face sensor.

### Deposit addresses widen the attestors' job

For "pay from any wallet", a plain token transfer to a `W...` address does not run the contract, so the contract only learns about the deposit from the attestors' signatures. The attestors (at the threshold) can therefore also (a) declare a payout funded, and (b) order a stray deposit refunded to an address it names. **Both are limited to tokens the contract holds beyond every bucket it accounts for**, so neither can touch provider deposits, live payout funds, penalties, claims or fees. The worst case is that a quorum of stolen attestor keys mis-sends someone's not-yet-funded or mistaken deposit.

## What the contract guarantees (and the tests check)

- The sender's funds stay in the contract until delivery is proven, a dispute is resolved, or a refund is due. Nothing here is custodial in a bank sense: the keys that can move payout funds are the contract's own rules.
- **No admin function can move payout funds or provider deposits directly.** The only money an admin can withdraw is the accumulated protocol-fee bucket. (An upgrade could change this; see the next point.)
- **Upgrades are timelocked, not impossible.** The admin can replace the contract's code, but only by first announcing the new code hash on chain (`propose_upgrade`) and then waiting out a delay that was fixed at deployment and can only be made longer (demo: 60 seconds). Anyone can watch for the announcement; the admin can cancel it. **This is the biggest power the admin has**: new code can change any rule, including who can move funds, so a stolen admin key plus a short delay is as bad as no protection. For real money: make the admin a multisig account, set a delay of days, audit every build, and treat the delay as the users' exit window. See [UPGRADING.md](UPGRADING.md).
- The owner can be a multisig account (`contracts/multisig-account`, `npm run multisig`), which makes upgrades, pauses and fee withdrawals need M keys. In the demo the keys are in one file on one machine, so that is a demonstration of the mechanism, not separation of duties. The account is unaudited and has no recovery.
- A provider rated Poor must reserve 120% instead of 100% (never less than the rule). Disputes are recorded per address and a repeat claimant is flagged; the flag is informational and moves no money.
- Ownership (the admin) and pausing use OpenZeppelin's Ownable and Pausable, pinned to an unreleased commit that supports soroban-sdk 30 (no release does yet), so OpenZeppelin's audits do not cover this exact code. Ownership moves in two steps and an offer expires; renouncing is disabled so the contract cannot be left without an owner.
- Pausing blocks only new payouts and new deposits. Proofs, failover, refunds, settlement, disputes and withdrawals keep working while paused.
- A provider cannot withdraw deposit that is reserved for a live payout, and cannot take on more than its free deposit covers.
- Rule changes never change a live payout (each payout stores its own copy of the rules).
- A failed token transfer (for example a removed trustline) never traps a payout: the amount becomes a claimable balance the owner can pull later.
- `submit_proof` and `fail_over` can never both be valid at the same second. A late transfer from a provider that has already been failed over cannot count for the backup.
- Token balance always equals the sum of provider deposits, live payout funds, held penalties, claimable balances, protocol fees and the insurance pool. The randomised tests assert exact equality after every call.

## Things that favour one side (disclosed on purpose)

1. **If the arbiter never answers, the provider wins.** The provider holds a valid, attestor-signed receipt, so after the arbiter window the funds go to the provider (`resolve_timeout`). This favours providers and a sender could lose a dispute simply because the arbiter was offline.
2. **A dispute that the provider loses sends the fraud slash to an insurance pool, not to the sender.** This stops senders profiting from false disputes. The pool cannot be withdrawn in v1.
3. **Providers carry the timing risk of a bank transfer that stays "pending".** The attestor will not sign while the bank says pending, so a slow transfer can miss the deadline and cost the provider a 2% penalty. This may be too harsh. It needs testing with real providers.
4. **The 100% reserve ties up provider capital.** It is safe but expensive. Whether providers will accept it is an open question.
5. **A transfer completed in the proof grace period does not count.** The attestation's `paid_at` must fall inside the attempt's own window. The grace period only exists to get the proof on chain.

## Privacy

- Names, bank details and receipts are **never** put on chain. The chain holds only `terms_hash = SHA-256(random 32-byte salt + canonical JSON of the details)`. The salt is what stops someone guessing an account number from its hash.
- The API stores recipient details **encrypted** (AES-256-GCM). The attestor and the active provider can read them, because they need to. They are not written to logs.
- The demo uses fictional data only.

## Known weaknesses of this build

- One arbiter, one admin, one API. Attestors are a set, but all run on one machine in the demo. No key rotation ceremony, no multisig.
- The demo wallet keeps a throwaway testnet key in browser storage.
- `POST /v1/transactions` is allowlisted to Landed and the demo token, but the API has no rate limiting or authentication; do not expose it publicly as is.
- The sender fee follows the main provider's reliability score (0.8% to 1.5%), computed off-chain by the API, so the API operator can set any fee for a quote the sender then signs. Provider rates and sender fees are mock values, not validated pricing. Late penalty (2%), fraud slash (20%), protocol fee (0.2%) and the 100% reserve are starting assumptions.
- Quotes are signed by a provider's quote key, not its account key. Protecting that key is the provider's job.
- Time: the contract uses ledger time; the simulated bank uses the wall clock. A few seconds of skew is possible. In production the bank's timestamp would need to be signed by the bank.
- There are two recipient-wallet options. This project's own passkey account and sponsored-fee path are small and unaudited. The Smart Account Kit option (OpenZeppelin smart accounts) uses contracts, a verifier and a public relayer proxy run by others; the kit says it has had no independent audit. In both, a bad relayer can refuse or delay a confirmation but cannot sign for the recipient. The relayer endpoint only ever passes `confirm_received` on this contract.
- With `LANDED_BANK=paystack` the attestors trust Paystack's answer about a transfer, and the demo attestors share one Paystack key and one operator. Only test keys (`sk_test_`) are accepted.
- CCTP: the funds-in route trusts Circle's attestation and contracts. A mistake in the burn's recipient fields loses the funds permanently (Circle's warning), which is why the script fixes them to the forwarder.

## Before any real money

1. Independent smart-contract audit and a review of the attestor design (multiple attestors, bank-signed receipts).
2. Multisig admin; a documented attestor-key rotation procedure.
3. Licensed payout partners, and legal advice on whether operating the network itself needs a licence.
4. Real failure-rate data from providers to set windows, penalties and reserves.
