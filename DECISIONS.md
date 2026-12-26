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

## Five more things, added the same day (25 December 2026)

The first build listed five things as "not built": x402 payments for agents, identity checks, appeals, a private draw and location proof. The owner asked for all of them, plus a way to test on a real phone. Three of them move money, so the owner was asked first:

| Question | Owner's answer |
|---|---|
| Who may appeal a finished check, and what do they put up? | **Only the requester, a bond of 3 x the fee.** |
| If a panel overturns an answer, where does the original checkers' penalty go? | **To those who were right.** Each checker on the wrong side loses 50% of its stake (the usual wrong-answer rate); anyone penalised the first time for an answer the panel now backs is repaid first; the panel gets the rest. The fee already paid is not clawed back and the requester's first fee is not refunded. |
| How strictly should the photo's location count? | **A requester can require it** (not "evidence only"): on a check that asks for a place, a checker whose reading is missing, too vague or too far cannot open its answer and is charged like one who sealed and never opened it (50% of the stake). |

How each was built, and the choices made on the way (none changes an amount the owner did not choose):

- **Appeals.** The window is the existing hold period, while the winners' stakes are still reserved, so nothing already paid has to be taken back. The demo's hold period went from 45 to 90 seconds so a person has time to read and decide (a time, not an amount). The panel is an ordinary check with three sealed answers (`panel = 3`, `appeal_of` set), so it reuses every rule and test of a check; it bars everyone who answered the check it reviews, and it draws publicly or privately as the first check did. Its fee is the bond. If the panel disagrees with the first answer, the bond is returned in full with no protocol cut, and the panel is paid by the checkers on the wrong side. An overturn is the same arithmetic as a hidden test that proved checkers wrong, at the usual 50% rate instead of 100%, so the repayment of an honest checker is the same code path in spirit. While an appeal is open, `release_stakes` and `reveal_test` are refused. `get_result` gained `settled`: true only when no appeal can change the answer any more; the example escrow waits for it.
- **The beneficiary.** `create_check` takes an optional beneficiary: who is repaid on a refund, gets a bond back and may appeal. It exists for x402 (below): a gateway signs for an agent, and the agent must be the one repaid. Neither the requester nor the beneficiary can be picked as a checker on that check.
- **The private draw.** The contract picks nobody. A checker registers the end of a hash chain and reveals one link per claim; a ticket is a hash of the check, its seed, the phase and the link; the first two valid winning claims take the seats and seal in the same call. It uses only SHA-256 on purpose. A verifiable-random-function draw would need elliptic-curve code on chain (BLS12-381 or similar) and a much larger test surface four days before the deadline; this gets the property that matters (nobody, the requester included, can know who will answer before they have answered) without it. It does not make the seed unpredictable to a validator: the seed still comes from Soroban's built-in randomness, so the testnet-only caveat on randomness stands. A hash-chain link can be used only once, in order, so a checker cannot try several secrets to win.
- **Location.** The place and radius are part of the check; a reading is part of the sealed answer, so it cannot be swapped afterwards. The contract measures the distance in integer maths (a flat-earth approximation that is good to a few metres over the few kilometres that matter) and accepts a reading within `radius + accuracy` metres, with an accuracy no worse than 200 m. The phone runs the same arithmetic before sealing, so an honest checker is told to move closer instead of losing stake. A check that does not ask accepts any reading and records it. GPS can be faked; the README says so wherever it appears.
- **Identity.** The contract trusts one ed25519 key (the ID desk) to sign that an identity (a salted hash, never an ID number) belongs to an account until a date. One identity holds one account. The desk can withdraw an identity with a signature anyone can relay: the holder is suspended and taken off duty, and the owner cannot lift that. Once a desk is set it can be replaced but not removed. The desk in this demo is **simulated** by default: it accepts any number once. That is labelled in the app and the docs. **An optional Dojah desk (26 December)** keeps the same signature and the same contract: with `ID_DESK=dojah` the API asks Dojah (`POST /api/v1/kyc/nin/verify`, a NIN and a selfie) and signs only when Dojah reports a match at or above `DOJAH_THRESHOLD`. It moves no amount and changes no rule. Choices: the default stays simulated, and a half-set Dojah configuration stops the API instead of falling back; the sandbox or production choice is `DOJAH_ENV`, because Dojah does not document key prefixes; the fingerprint is made from the NIN the person typed after Dojah confirmed it goes with the selfie (Dojah's answer masks the NIN); the NIN and the selfie are held in memory for one call and never stored, logged or returned; the desk counts tries (5 an hour per account, 30 per address) before it spends a call; it asks the chain who holds a number only after the person is confirmed, so a failed check is not an oracle; the server's own simulated checkers keep the simulated desk, through the internal token, because they are programs; an answer it cannot read is a refusal. [docs/ID-DESK.md](docs/ID-DESK.md).
- **Account recovery (26 December).** A passkey account used to have one key and no way to change it. New accounts are `contracts/passkey-account-v2`: up to five passkeys, and an optional recovery key (ed25519, made in the owner's browser and shown once as a code). The recovery key can sign exactly one call, `start_recovery`. A recovery takes effect after a waiting time (`RECOVERY_DELAY_S`: 120 s on the demo, two days otherwise, never under 60 s) unless a passkey cancels it; anyone may finish it; finishing replaces every passkey and clears the recovery key. It moves no amount, and nobody gains a power over anyone's account: not the owner, the ID desk, the examiner, the sponsor or the server. It adds one thing to trust: whoever holds the recovery code can take the account after the wait, so the code is as sensitive as a passkey. Choices: a separate crate rather than a change to the first (a deployed account cannot be changed, and the old accounts' code stays as it was); the account's address stays fixed by its first credential id, and a passkey added later finds its account through its WebAuthn user handle, so the server keeps no list and a lost database loses no access; sign-in is checked against the keys the account holds on chain; the API finishes due recoveries by itself (anyone could); the recovery key is cleared when it is used, so the code that was just typed somewhere is not left working; the browser chooses the recovery key and only its public half is sent. Not chosen: guardians (other accounts that approve a recovery), and a recovery assisted by the ID desk (the desk could then take over any verified checker's account and its deposit, which it cannot do today). [docs/RECOVERY.md](docs/RECOVERY.md).
- **x402.** The stock x402 version 2 `exact` scheme on Stellar, and the official packages, with an in-process facilitator signed by the sponsor account. A custom scheme would have meant no stock client could pay. The agent pays a plain token transfer to a gateway account; the gateway fronts the fee, creates the check with the agent as beneficiary, and only then settles the agent's payment. So one fee is at risk (a payer who empties their account in the seconds between the check and the settlement) and the agent never pays for a check that was not created. The stock facilitator's fee ceiling (50,000 stroops) is too low for this token (a transfer simulates at about 125,000), so it is set to 400,000.
- **Phones.** Tooling, not a result. `./landed phone` opens an https tunnel with a tool that is already installed, and `#/phone-check` tests the passkey, camera and location on the phone and says what each did. Nobody has used a real phone yet, and nothing here says so.
- **A real in-place upgrade.** After the scenarios ran, the contract's version went from 2 to 3 on the live testnet deployment: a panel's own answer now counts as settled at once. The data layout did not change, so `npm run setup` upgraded it through its 60-second timelock with the checks and deposits in place ([docs/UPGRADING.md](docs/UPGRADING.md)).
- **Less load on the network.** The public testnet RPC slowed to several seconds a call while this was built. The API no longer asks the chain about finished checks when a simulated checker polls (it knows from its own index), a checker that cannot reach the API carries on with the jobs it already holds, and upkeep is rarer.
- **`./landed start` rebuilds the web app** when its code is newer than its build. Before, it built only when no build existed, so a start after a code change served the old page.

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
- **Four contracts were deployed on testnet during the build.** Only the fourth is in use.
  1. `CBMZE5JC…` was upgraded in place once (the draw fix above). The duty rule then added a field to the stored `Checker` record, which an in-place upgrade cannot carry: the new code could not have read the old records. So that change went out as a new contract, and `npm run setup` now decides this by itself: it compares a fingerprint of the data types in the new code with the code that is deployed, upgrades in place when they match, and deploys a new contract (keeping the accounts and the token) when they do not. `npm run upgrade` refuses such a build before announcing anything.
  2. `CDQPHAKA…` was lost to a mistake in the test scripts, not in the contract. The `multisig` scenario paid its fees from the keeper's account while the keeper service was sending its own transactions from it. The two raced for sequence numbers and the network dropped a transaction the multisig had signed, after ownership had already moved to that multisig. The run was started again, and the second run saved a new multisig's keys over the first one's. That contract now has an owner nobody can sign for: it still settles checks, but nobody can pause it, lift a suspension or upgrade it. It is the plainest picture of why "the owner is one key" is on the list of things to trust.
  3. `CC4M5IL5…` ran the checks without the five later additions (private draw, location, appeals, the ID desk, the beneficiary). Those added fields to the stored `Check`, `Slot`, `Checker` and `Rules` records, so by the rule above the new code went out as a new contract rather than an upgrade. It is no longer used.
  4. `CBD4ACFF…` is the current one, version 3, and the one every record in this repository is about. It was deployed with the new data layout on 25 December 2026 and upgraded in place once, from version 2 to 3, through the timelock (`docs/UPGRADING.md`).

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

- A real identity provider behind the ID desk, run against the provider: a Dojah desk is built and tested against a fake Dojah only, and Dojah's sandbox has made-up data. The demo's desk is simulated.
- Verifiable randomness (the draw, and the private draw's seed, use Soroban's built-in randomness, fine for testnet only).
- An appeal by a checker who lost, a second appeal, or a refund of the requester's first fee when an answer is overturned.
- x402 from a passkey (smart) account, and x402 against a third party's facilitator or the hosted ones.
- A real-phone result: passkeys, the camera and the location were tested with Chrome's stand-ins only.
- Guardian recovery, an ID-desk-assisted recovery, a fingerprint of the recovery key on the account page, recovery for a sealed answer lost with its device, and recovery for accounts made before 26 December (they have one key and cannot be changed).
- More than one examiner, or a way to challenge the examiner.
- User research: the interviews in `docs/INTERVIEWS.md`.
- An audit, a legal review, mainnet.
