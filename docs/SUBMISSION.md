# Submission pack (paste into DoraHacks)

Everything here is true of the code in this repository. Items marked **OWNER** are things only the project owner can fill in.

## Name and one line

**Landed**: ask a yes/no question about a place; two independent checkers with money at stake go and look; the answer is saved on Stellar for any app or contract to read.

*(OWNER: the name is kept as Landed by choice. A check on 23 December 2026 found other users of the word: the company landed.com, landed.app, landedpay.com and an npm package `landed`. A trademark search was not done.)*

## Short description (about 280 characters)

Price feeds tell a contract what gold costs. Landed tells it whether the cement arrived. A Soroban contract picks two staked checkers (privately, if asked); they visit, seal answers and a location, then reveal. A match is the answer. Liars pay, hidden tests and appeals catch collusion, and agents buy checks with x402.

## Full description

### The problem
A smart contract can read a price, but it cannot see a place. Whether the roof is on, the delivery arrived or the shop exists is settled today by one trusted person, a phone call or a single photo. One photo no longer proves much, and one trusted checker is one point of failure.

### What Landed does
You ask one yes/no question about one place and lock a small fee.

1. The contract picks **two checkers at random** from the people on duty in that zone and reserves a **stake** from each one's own deposit.
2. Each goes, takes a live photo showing a **one-time code**, and sends a **sealed answer**: only a hash goes on chain, so neither can see or copy the other.
3. Both open their answers. **If they match, that is the result** and both are paid at once.
4. **If they differ, a third checker decides.** The one who was wrong loses half its stake to the two who were right.
5. A checker who stays away is charged, taken off duty and replaced. If nobody is left, the requester gets the fee back plus every penalty.
6. Some checks are **hidden tests** with a known answer that look like any other check. Two checkers who agree on a wrong answer are paid, then lose their whole stake when the examiner opens the test. An honest checker who was outvoted is repaid.

And, on top of that:

- **A private draw** picks nobody in advance: checkers with a winning ticket (from a hash chain only they hold) take a seat after they have been, so nobody can know who will answer.
- **Location proof**: a check can require the photo to be taken within a radius. The reading is sealed with the answer; a missing or faraway one cannot be opened and costs the same as hiding the answer.
- **Appeals**: the requester can dispute a final answer for a bond of three times the fee. A panel of three fresh checkers decides; an overturned answer is replaced and the wrong side pays the panel.
- **One person, one account**: the contract trusts an ID desk's signature to bind an identity to one account (the demo's desk is simulated and checks nothing), and the desk can withdraw an identity for good.
- **x402 for agents**: an agent buys a check with one web request, paying with the stock x402 client. The gateway fronts the fee and names the agent as beneficiary, so a refund goes straight to it.

The result is on chain: another contract calls `is_yes(check_id)`; an app calls `GET /v1/results/:id`.

> **Make a checker lie. Watch the truth land anyway.**

### Who it is for
Escrow apps that release money against real-world progress, lenders who need to know a business exists, aid groups monitoring projects where their staff cannot go, and AI agents that can pay but cannot see (they buy a check with one x402 request). On the other side: people with a phone who can be paid to go and look.

### What is different
On Stellar, **Proof or Pay** (also a Full Orbit entry) uses a similar toolbox: a random bonded jury, sealed votes and a code in a photo. Its jury judges a claimant's photo from wherever the jurors are, about a personal promise. In Landed nobody's claim is being judged: the two checkers each go to the place and produce their own evidence, independently, and the result is a general answer other contracts read. Landed also adds hidden known-answer tests. On Solana, **TrueSpot** uses one photographer, an AI pre-check and the asker's own approval. (Read from both READMEs on 25 December 2026; their code was not reviewed.)

## Three-minute demo script (for the video)

Run `./landed`, then open http://localhost:4000.

| Time | Do | Say |
|---|---|---|
| 0:00 | Show the landing page | "A contract can read a price. It cannot see whether the roof is on. Landed sends two strangers to look." |
| 0:15 | **Ask a question**, create an account with a passkey, **Get test tokens** | "No password, no seed phrase. My passkey controls a smart account on Stellar, and a sponsor pays the fees." |
| 0:35 | Pick **One lies**, tick the box, **Review**, **Lock the fee and ask** | "I ask whether the roof is on and lock a 2-token fee. The checkers here are simulated, and I have told one of them to lie." |
| 0:50 | The live page: two checkers picked | "The contract picked two checkers at random. Each has 10 tokens of its own at stake." |
| 1:05 | Both sealed, then opened | "They sealed their answers first, so neither could copy the other. Now they open them: one yes, one no." |
| 1:20 | A third checker is picked and answers | "They differ, so a third checker is picked and answers in the open." |
| 1:35 | **Yes**; the liar's card says *lost 5.00*, the others *paid 3.40* | "The answer lands on chain. The liar lost half its stake, and the two who were right shared it." |
| 1:50 | Open a transaction link; show the pictures | "Every step is a transaction on Stellar testnet. Each picture carries that checker's one-time code." |
| 2:05 | Back to **Ask**, press **Two checkers lie together** | "What if both lie the same way? They match, so they are paid." |
| 2:35 | *This was a hidden test* appears | "But this check was a hidden test. Nothing marked it until now. Both just lost their whole stake." |
| 2:50 | Close | "Make a checker lie. The truth lands anyway." |

Extra scenes (about 90 seconds more, or a second video):

| Do | Say |
|---|---|
| **Ask** with *Hide who the checkers are* and *Require the photo to be taken at the place*; show *Nobody is picked yet* | "Nobody is picked when I ask. Each checker works out for itself whether it holds a winning ticket, goes, then takes a seat and seals in one step. Nobody, me included, can know who will answer." |
| Show the readings: *Near the place, about 43 m away* | "Each answer carries where the phone said it was, sealed with it. A faraway reading cannot even be opened." |
| Pick **Both lie the same way**, then press **Appeal for 6.00 tUSDC** within the countdown | "Two liars agreed, so they were paid. I appeal. Three fresh checkers decide." |
| Show *A panel overturned this answer* | "The answer is replaced. The liars lost half their stake, the panel was paid from it, and my bond came back." |
| Terminal: `npm run agent -- --question "Is the roof on?" --place "Plot 14, Lekki" --zone 1 --place-id plot-14` | "An AI agent just bought a check with one request, paid with x402. Landed's gateway fronted the fee and named the agent as the beneficiary." |

Optional, on a phone over HTTPS (`./landed phone`): **Be a checker** (type any ID number: the simulated ID desk checks nothing), **Ask a practice question** or **Ask one as a private draw**, take a live photo, share the location, seal, and get paid. Open `#/phone-check` first to see what that phone's passkey, camera and location do.

## What is real and what is simulated

| Real | Simulated |
|---|---|
| The Soroban contract and every rule in it; all token transfers on Stellar testnet | **The seven checkers in the demo zone**: programs, not people, labelled "simulated" everywhere |
| The random draw of two checkers; stakes reserved from their deposits | **The places and their truth**: made up |
| Sealed answers (commit and reveal), checked on chain | **The pictures** those checkers attach: drawings marked "Simulated photo" |
| Penalties, payments, refunds and the insurance pool, with exact accounting | **The token**: a self-issued `tUSDC`, not Circle's USDC |
| Hidden tests whose seal commits to the answer in advance; the private draw; appeals; the location rule | **What the examiner knows**: the demo's made-up truth |
| An x402 payment from a testnet account, settled by Landed's own facilitator | **The agent**: a throwaway testnet account paying with the test token |
| Passkey smart accounts (P-256 checked on chain) and sponsored fees | **Timing**: minutes, not hours |
| A person being a checker: register, deposit, live photo, location, seal, automatic reveal | **The ID desk**: it checks nothing, and signs any number once |
| A keeper anyone can run; timelocked in-place upgrades; OpenZeppelin Ownable and Pausable | **Upkeep of the simulated checkers**: they come back on duty and top up by themselves, and the demo's owner key lifts their suspensions |

## Proof you can check

All on Stellar **testnet**.

<!-- PROOF:START -->
Recorded on 2026-12-25 by `npm run evidence`, on Stellar **testnet**: **22 of 22 scenarios passed**. `people` and `escrow` did not pass in an earlier run and passed in a later one, after a fix; what went wrong the first time is in the full record. The full record, with every transaction and the balances before and after, is in `docs/EVIDENCE.md` in the repository.

- Landed check contract: [`CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP`](https://stellar.expert/explorer/testnet/contract/CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP)
- Contract code (WASM hash): `7881747122c2269723a08024a70d78c0d71f3c8f4f8cc5595e2fbc7d26a96eb1`, the SHA-256 of `artifacts/landed.wasm`
- Deploy transaction: [`1a43b73fe8b2…`](https://stellar.expert/explorer/testnet/tx/1a43b73fe8b297c29c90862efb4a9c3a1303c16460b4302ca1f2c8ad4f5358ff)
- Token: `tUSDC`, a self-issued test token, contract [`CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W`](https://stellar.expert/explorer/testnet/contract/CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W)

| Scenario | What it shows | Result | Took | A transaction to open |
|---|---|---|---:|---|
| `normal` | Two sealed answers match. Both checkers are paid at once. | passed | 59s | [`23a0590b5cb9…`](https://stellar.expert/explorer/testnet/tx/23a0590b5cb9b7918417451a381d25147ee8ec22946aa4008c0e7e462a752bbc) |
| `liar` | One checker lies. A third decides, and the liar pays the two who were right. | passed | 84s | [`d787e4715ac8…`](https://stellar.expert/explorer/testnet/tx/d787e4715ac8080aaa3db583d27c9a267e571d7f024b59b948903f02c8384e6e) |
| `noshow` | One checker stays away: charged, taken off duty and replaced. It comes back on duty by itself. | passed | 186s | [`e61a4112d324…`](https://stellar.expert/explorer/testnet/tx/e61a4112d324aab2ac47b3eb5e79db8e1a3cb64e14718c4b3b99cb94f12be10c) |
| `hide` | One checker seals an answer and never opens it: charged like a wrong answer. | passed | 129s | [`3daefc6f05f1…`](https://stellar.expert/explorer/testnet/tx/3daefc6f05f162dda520d9ecd03b276275c0c62f68946da11c27e91d1129cf38) |
| `refund` | Nobody is left to answer: the requester gets the fee back plus the penalty. | passed | 169s | [`740672241f77…`](https://stellar.expert/explorer/testnet/tx/740672241f77a06eb68f8f05ce702f67f0c7f40ffad6e4fab4997990aa4a5e27) |
| `hiddentest` | Two checkers agree on a wrong answer and are paid. The hidden test is opened and both lose their stake. | passed | 66s | [`7a04ac20b681…`](https://stellar.expert/explorer/testnet/tx/7a04ac20b68191af3e109dc42534c89d3198d97c41716aa9e1ce44add399c323) |
| `repaid` | A liar wins the vote in a hidden test. The honest checker is repaid when it is opened. | passed | 85s | [`71d52827bde0…`](https://stellar.expert/explorer/testnet/tx/71d52827bde043e17b8846ab954d6fceaaa62109c13f49d63f6c82e148efc888) |
| `people` | No simulated checker: three passkey accounts, fees paid by the sponsor, each photo bound to its sealed answer. | passed | 73s | [`3590ad12587c…`](https://stellar.expert/explorer/testnet/tx/3590ad12587cc0469dd6af0ea8a3412c772968dc799aaf3492b8bcb5389adbf3) |
| `escrow` | Another contract reads the answer and pays a seller (`contracts/milestone-escrow`). | passed | 157s | [`191be5d2e5e6…`](https://stellar.expert/explorer/testnet/tx/191be5d2e5e63907ac36b4d49c9e48f819e38b4eee19c6fed441b29b27d2ea2c) |
| `ownership` | Pause stops only new checks. Ownership moves in two steps and cannot be renounced. | passed | 99s | [`5065067c4181…`](https://stellar.expert/explorer/testnet/tx/5065067c4181a206cb107bdfa8784077e2a138c2fcebb3d504c2f15fa5669afc) |
| `multisig` | A 2-of-3 multisig account owns the contract, pauses and unpauses it, and hands it back. | passed | 55s | [`f5e39b03fcdd…`](https://stellar.expert/explorer/testnet/tx/f5e39b03fcdd30ba8ced95e535911b2540ad424d968bbcc303f8e1207c9aad32) |
| `upgrade` | The upgrade timelock: announced in public, refused before the delay, cancelled, announced again and run after the delay. The code announced is the code already running, so nothing changes. | passed | 149s | [`dd18fac8a7f5…`](https://stellar.expert/explorer/testnet/tx/dd18fac8a7f59d62a34100c4de84c8f7a7f9168b72b0e6376a6c405cc5c9d24a) |
| `identity` | One person, one checker account. The (simulated) ID desk signs a hash of an ID number; the contract refuses a second account, a copied statement and a withdrawn identity. | passed | 33s | [`6d757919b415…`](https://stellar.expert/explorer/testnet/tx/6d757919b415427bcd5d8a3b7e787648e586ba358854e450815184a78c8f0519) |
| `private` | A private draw: nobody is picked when the question is asked. Checkers who hold a winning ticket take a seat after they have been, so nobody can know in advance who will answer. | passed | 55s | [`1b5242a92197…`](https://stellar.expert/explorer/testnet/tx/1b5242a92197a8ad96d907bef291c7dc32303e6b8ea7b2e71f55641e5afa867a) |
| `location` | A check that asks for the photo to be taken at the place. A checker who reports a faraway location cannot open its answer and is charged like one who hid it. | passed | 151s | [`c6759b19ed30…`](https://stellar.expert/explorer/testnet/tx/c6759b19ed30148649fb54038309aa182aaf92749400840f08641a118aac13fe) |
| `appeal` | Two liars agree on a wrong answer and are paid. The requester appeals; a panel of three fresh checkers puts it right, the liars pay, the bond comes back. | passed | 98s | [`8ddfa5b21a75…`](https://stellar.expert/explorer/testnet/tx/8ddfa5b21a75d3bf333f796afe9729626c1eddb356361f5abdd1d2cb96e06318) |
| `x402` | An agent buys a check with one web request, paying with the stock x402 client. The gateway fronts the fee and names the agent as beneficiary. | passed | 70s | [`06703ed797fa…`](https://stellar.expert/explorer/testnet/tx/06703ed797fa2676310979bb9f6eeb22085610504291008c914dd32c32db81aa) |
| `liar-repeat-1` | The `liar` scenario again. | passed | 69s | [`d2b860dda8e7…`](https://stellar.expert/explorer/testnet/tx/d2b860dda8e7a5c298fae7eb49e294580e09cc26ae91d1eb9c5deff55e9cff57) |
| `liar-repeat-2` | The `liar` scenario again. | passed | 73s | [`2ddb908d68fb…`](https://stellar.expert/explorer/testnet/tx/2ddb908d68fb1d4a0ae8b70d13d09b75902cdcd539fe4c30e91c8d7ec1b0d46a) |
| `liar-repeat-3` | The `liar` scenario again. | passed | 71s | [`d84ed14ffdbf…`](https://stellar.expert/explorer/testnet/tx/d84ed14ffdbfac35b01cc125f369b6c41fd6c38a464fb2e099dcc5112ce04a2c) |
| `liar-repeat-4` | The `liar` scenario again. | passed | 77s | [`ae0dbe71f025…`](https://stellar.expert/explorer/testnet/tx/ae0dbe71f025c9230ac3ea17c802bc1cca347a0dc4cd73dd128fd12bc2152a91) |
| `liar-repeat-5` | The `liar` scenario again. | passed | 74s | [`c0f74e4a445c…`](https://stellar.expert/explorer/testnet/tx/c0f74e4a445ca67c5d0551c96cecac8e7fb53dae11bdc662c9aa8101d5335a04) |

The checkers are simulated programs in every scenario except `people`. Times include the demo's waiting windows (two minutes to seal).
<!-- PROOF:END -->

## Against the judging criteria

| Criterion | Where to look |
|---|---|
| **Working product** | One command starts everything. Every scenario in `docs/EVIDENCE.md` ran on testnet, and `./landed ui-tour` drives the real web app in Chrome (`docs/UI-TOUR.md` is its record). `docs/CLEAN-CLONE.md` records a run from a fresh clone. |
| **Innovation** | A human-observation oracle: random staked checkers, sealed answers, a third checker on disagreement, hidden known-answer tests whose seal cannot be told from a real check, a private draw by hash-chain tickets, location proof, appeals, and x402 so agents can buy answers. The result is one view call for any contract, and it says when it can no longer change (`settled`). |
| **Market fit** | **OWNER:** add what you learn from the interviews in `docs/INTERVIEWS.md`. Without them the market-fit claim is untested. |
| **Code quality** | Small modules, contract tests with randomised exact-accounting invariants, hashes checked to match between Rust and TypeScript, and honest docs (`docs/TRUST.md`, `DECISIONS.md`). |

## Limits (say these out loud)

- Testnet, simulated checkers and a test token only.
- The examiner is one trusted key. The owner is one key in the demo and can upgrade the contract after a public timelock (60 seconds in the demo).
- The random draw uses Soroban's built-in randomness, which is fine for testnet only.
- In a public draw the assignments are public, so two checkers could find each other (a private draw hides them until they have answered). Photos and locations can be faked. A zone's 24 seats could be squatted. Stakes, hidden tests and appeals make lying costly, not impossible.
- The ID desk is simulated: nothing is checked. The contract's identity rules are real; who the desk is, is not.
- An appeal is one chance, by the requester, for a bond, and needs three checkers who answered nothing before.
- x402: the gateway fronts one fee, only simple (G) accounts pay, and no third party's facilitator was used.
- Passkeys, the camera and the location were tested with Chrome's software stand-ins, not a physical sensor or a phone. `./landed phone` and `#/phone-check` are there so the owner can test a real phone in minutes; no result is claimed.
- The fee, stake and penalty sizes are assumptions. No user research has been done yet.
- An independent audit and legal review are required before any real money.

## Links (OWNER)

- Source code: https://github.com/HIVEPOD-SOLUTIONS/landed
- Demo video: *(URL)*
- Team: *(names and roles)*
- Screenshots: `docs/screenshots/` (desktop and 375 px phone: landing, sign-in, ask, review, live check, third checker, answer, network, be a checker, photo, paid, missed a check, hidden test).

## How to run it (for judges)

```bash
git clone https://github.com/HIVEPOD-SOLUTIONS/landed.git && cd landed
./landed            # http://localhost:4000 (six to seven minutes the first time)
./landed smoke      # in another terminal: one checker lies; prints explorer links
```

Needs Node 22.12 or newer and internet access. No Rust, wallet or faucet step.
