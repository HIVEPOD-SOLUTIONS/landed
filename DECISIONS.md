# Decisions

What was decided, by whom, and why. The decisions behind the payout product this repository held until 24 December 2026 are in this file's history at the git tag `payouts-v4`.

## The conversion (25 December 2026)

The owner asked for Landed to be converted from the payout network to a network of people who go and look (the idea was called "Oju" in the owner's notes), keeping the name Landed. Two things were asked of the owner first:

| Question | Owner's answer |
|---|---|
| What happens to the payout product? | **Replace it.** Built on a `checks` branch; the payout product stays at the tag `payouts-v4`. |
| Who receives what a wrong or absent checker loses? | **The checkers who were right** (not the requester). |

The risk was stated before starting: the payout product had 22 of 22 testnet scenarios recorded, and the conversion came four days before the deadline. Nothing was deleted; the tag restores it.

## Money rules (owner's choice, with demo amounts)

| Rule | Value | Why |
|---|---|---|
| Fee | Set by the requester, 1 to 100; the demo suggests 2 | A small, visible number |
| Stake | 5 x the fee, reserved from the checker's own deposit | Lying must cost more than a check pays |
| Protocol cut | 10% of the fee, only when an answer is reached | No cut on a refund |
| Wrong answer | 50% of the stake, to the two who were right | Owner's choice |
| Sealed, never opened | Same as a wrong answer | Otherwise a checker who sees it will lose just stays silent |
| No-show | 10% of the stake, to the two who were right | Lighter than lying; `validate_rules` refuses a no-show penalty above the wrong-answer one |
| Failed hidden test | 100% of the stake, to the insurance pool | Not to the examiner, so the examiner gains nothing by failing people |
| No answer | Fee back plus every penalty, to the requester | |

These are assumptions, not validated pricing.

## A duty rule added during the build (25 December 2026, not a money rule)

**A checker who misses a check is taken off duty by the contract.** It applies to all three ways of missing: never sealing, sealing and never opening, and not giving the extra answer. No amount changed: the penalties are the ones in the table above. Coming back on duty is the checker's own signed step.

Why: the browser test run kept failing one money assertion. A passkey account left registered by an earlier run was still "available", was drawn as the third checker, did not answer, and delayed the check by a full window while the requester waited. A real network has the same person: someone who registered once and put the phone away. Under the old rule the contract kept drawing them, each time at the requester's cost in time. It also meant a zone's 24 places were taken for ever by whoever registered first.

With it, the zone's list holds only checkers on duty, so:

- a checker who is away is drawn at most once;
- a seat nobody is using frees itself;
- a suspended checker is off duty and cannot put itself back.

The owner was not asked first because no amount moved; it is listed here so the owner can overrule it. Reverting it is a contract change and a new deployment.

**Reinstating a checker no longer wipes its failed tests.** The owner lifting a suspension used to set the failed-test count to zero, which also raised the reliability score back up. Now a separate count (`strikes`) runs towards the next suspension and is the only thing cleared.

## Contract design

- **Sealed answers.** Two answers given in the open would let the second checker copy the first. A seal is `SHA-256("landed.seal.v1" | check | checker | answer | salt | photo hash)`. It names the checker, so a seal copied off the chain cannot be opened by the copier.
- **A reveal needs no signature.** Knowing the salt is the proof, and the contract checks the hash. So the sponsor can send a reveal for a passkey account with no second fingerprint prompt, and a checker's page can open the answer by itself.
- **After one answer is public, later answers are open.** If a checker hides its answer, or two answers differ, the next checker answers in the open: it could see the public answer anyway. If nobody revealed, a fresh sealed round starts, because nothing is public yet.
- **A refund pays no checker and slashes none who answered.** With no result, nobody was shown to be wrong. A checker who did the work goes unpaid in that rare case; that is a known unfairness.
- **Stakes are held for a period after the answer** so a hidden test can still be opened against them. `release_stakes` frees them afterwards.
- **A hidden test's seal** is `SHA-256("landed.test.v1" | check | answer | salt)`, stored in the same field where a real check stores random bytes. The examiner cannot turn a real check into a test later.
- **The honest checker who lost to a wrong majority is repaid** from what the test collected, and its record is corrected.
- **The draw writes every zone member's record back.** Found on the first testnet run: a transaction is simulated to declare what it will write, and the random pick in the simulation is not the pick when it runs, so the real run tried to write an undeclared entry and failed. Writing every member's record declares them all. This caps a zone at 24 checkers on duty.
- **Reliability is informational.** It is computed on chain from five counters and moves no money. Three failed hidden tests suspend a checker; only the owner lifts it.
- **Three contracts were deployed on testnet during the build.** Only the third is in use.
  1. `CBMZE5JC…` was upgraded in place once (the draw fix above). The duty rule then added a field to the stored `Checker` record, which an in-place upgrade cannot carry: the new code could not have read the old records. So that change went out as a new contract, and `npm run setup` now decides this by itself: it compares a fingerprint of the data types in the new code with the code that is deployed, upgrades in place when they match, and deploys a new contract (keeping the accounts and the token) when they do not. `npm run upgrade` refuses such a build before announcing anything.
  2. `CDQPHAKA…` was lost to a mistake in the test scripts, not in the contract. The `multisig` scenario paid its fees from the keeper's account while the keeper service was sending its own transactions from it. The two raced for sequence numbers and the network dropped a transaction the multisig had signed, after ownership had already moved to that multisig. The run was started again, and the second run saved a new multisig's keys over the first one's. That contract now has an owner nobody can sign for: it still settles checks, but nobody can pause it, lift a suspension or upgrade it. It is the plainest picture of why "the owner is one key" is on the list of things to trust.
  3. `CC4M5IL5…` is the current one, running the same code.

  What changed because of the second: scenarios and the multisig command no longer pay from an account a running service sends from; a multisig key file is never overwritten; every start checks who owns the contract, takes ownership back if it holds the owner's key (a saved multisig, or one of its own accounts) and deploys a new contract if it does not; and the evidence runner does not repeat a scenario that moves ownership.
- **Kept from the payout contract:** OpenZeppelin Ownable (two-step, renounce disabled) and Pausable, the timelocked upgrade, exact token accounting with a claimable fallback when a payment cannot be delivered, and the randomised invariant tests. Pause blocks only `create_check`, `register_checker` and `deposit`.
- **Contract version 1.** This is a different program from the payout contract (which ended at version 4), not an upgrade of it. A state folder from the payout product is set aside by `npm run setup`, never upgraded.

## Services

- **Simulated checkers** hold their own testnet keys and sign their own transactions. They save their answer and salt before sending anything, so a restart can still open a sealed answer. They only trust a question that matches the hash on chain.
- **Simulated checkers look after themselves.** Every ten seconds each one reads its own record. If the contract took it off duty it goes back on; if its deposit has fallen below half it tops it up from its wallet (earnings go to the wallet and penalties come out of the deposit, so deposits only shrink); if it is suspended it asks the demo's owner key to lift that. A person does the first two when they choose to. The third is demo only: a real owner would look at what happened first.
- **Staggering.** Two checkers acting in the same ledger collide: the second transaction was simulated before the first changed the check. Simulated checkers spread their answers, and the sponsor retries a failed transaction once. A failed transaction uses no nonce, so the signed authorisation is still valid.
- **Every transaction declares a margin over its simulation** (`prepareWithHeadroom`: 1 KB more written, 30% more work, twice the resource fee plus 0.01 XLM; what is not used is refunded). Found on testnet after the duty rule: three simulated checkers going back on duty in the same ledger each grew the zone's list by one address, and the second and third failed with "byte-write resources exceeds amount specified", 44 bytes over. The margin fixes that class of failure. It does not fix a race that changes which entries a transaction touches; those are still sent again.
- **The examiner asks through the public API** like any requester, so a test looks the same off chain too. In the demo it uses two fixed accounts; a watcher could learn them. A real examiner would rotate accounts.
- **The keeper finds checks from the contract's events**, not from the API, so it needs nobody's help. Two keepers are safe.
- **Photos** are stored only if their SHA-256 is the evidence hash that checker revealed on chain. People may upload JPEG, PNG or WebP; only the simulated checkers may store their generated drawings. Pictures are served with a sandbox policy.
- **Demo plans** ("lie", "stay away", "hide") are held by the API and pulled by a simulated checker just before it acts. They exist only in demo mode and never touch the contract.

## Web app

- **Glassbox design system** (dark only, DM Sans and Space Mono, one blue accent, gold for anything simulated), a landing page, and no sidebar until someone signs in. Carried over unchanged from before the conversion.
- **Passkeys** for sign-in and for every action, with a small "Continue with a demo key" link so someone with no passkey on their device is not stuck.
- **A live photo** is taken through the camera in the page, not picked from the gallery, and stamped with the one-time code and the time. A device with no camera can attach a test picture that says so.
- **The sealed answer stays on the device** (answer, salt and photo in the browser's storage) until both checkers have sealed. Not even the API sees it before then. If the browser cannot keep it, the page refuses to seal.
- **A practice check** lets one person try being a checker: the demo's own requester account asks a made-up question in their zone with the simulated checkers off duty except one.
- **The network page lists who the API knows about.** The contract lists only the checkers on duty in a zone. Checkers who are off duty are added from the API's own index of registrations, so after the API's database is lost an off-duty person is missing from that page until they come back on duty. Their record is still on chain.

## Not carried over from the payout product

Providers, the simulated bank, attestors, quotes, deposit addresses, T-bill collateral, the reliability fee tiers, dispute bonds, the Paystack driver, CCTP and the Circle-USDC instance, OpenZeppelin Channels and the Smart Account Kit wallet. They remain at `payouts-v4`.

## Not built

- Identity checks for checkers, so one person cannot hold many seats.
- An appeal by the requester against a matched answer.
- A private draw (assignments are public on chain).
- Verifiable randomness (the draw uses Soroban's built-in randomness, fine for testnet only).
- x402 payments so an agent can buy a check with one web request.
- GPS or other location proof.
- More than one examiner, or a way to challenge the examiner.
- User research: the interviews in `docs/INTERVIEWS.md`.
- An audit, a legal review, mainnet.
