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
- **Getting an account back** (added 26 December): a new passkey account holds up to five passkeys and has a recovery code; it can name guardians who approve a new passkey, and, where a server turns it on, recover with an ID check (which trusts the ID desk). A checker's sealed answer can be backed up with its passkey. Run on testnet as the `recovery` and `guardians` scenarios, and `deskrecovery` against a fake ID provider; not tried on a real phone (`docs/RECOVERY.md`).
- **Send and receive**: copy your wallet address, and send the test token to any Stellar address. No cash-out is built, because the token is a test token.
- **Help with the question**: built-in rules check a question, and Claude or Qwen can suggest a clearer one when the owner turns an AI on (off by default; Qwen was on at the live site and answered a real request on 29 December, while Claude was only tested against a local stand-in). It is never told who the checkers are (`docs/ASSISTANT.md`).
- **Who runs what** and **notifications**: a Network page that names every role and who holds it, and a bell (plus optional Web Push) for what happened to you.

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
| 0:35 | Pick **One lies**, tick the box, **Review**, **Lock the fee and ask** | "I ask whether the roof is on and lock a 2-token fee. The checkers here are automated programs, and I have told one of them to lie." |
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
| The Soroban contract and every rule in it; all token transfers on Stellar testnet | **The seven checkers in the demo zone**: programs, not people. The app marks them "(automated)", with an "Automated" badge on the Network page; this pack and the README call them simulated |
| The random draw of two checkers; stakes reserved from their deposits | **The places and their truth**: made up |
| Sealed answers (commit and reveal), checked on chain | **The pictures** those checkers attach: drawings marked "DRAWING, NOT A PHOTO" |
| Penalties, payments, refunds and the insurance pool, with exact accounting | **The token**: a self-issued `tUSDC`, not Circle's USDC |
| Hidden tests whose seal commits to the answer in advance; the private draw; appeals; the location rule | **What the examiner knows**: the demo's made-up truth |
| An x402 payment from a testnet account, settled by Landed's own facilitator | **The agent**: a throwaway testnet account paying with the test token |
| Passkey smart accounts (P-256 checked on chain) and sponsored fees | **Timing**: minutes, not hours |
| A person being a checker: register, deposit, live photo, location, seal, automatic reveal | **The ID desk**: it checks nothing, and signs any number once |
| A keeper anyone can run; timelocked in-place upgrades; OpenZeppelin Ownable and Pausable | **Upkeep of the simulated checkers**: they come back on duty and top up by themselves, and the demo's owner key lifts their suspensions |

## Proof you can check

All on Stellar **testnet**.

<!-- PROOF:START -->
Recorded on 2026-12-25 by `npm run evidence`, on Stellar **testnet**: **22 of 22 scenarios passed**. `hiddentest` passed on a second attempt, after the first was stopped by an error; the error is in the full record. The full record, with every transaction and the balances before and after, is in `docs/EVIDENCE.md` in the repository.

- Landed check contract: [`CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP`](https://stellar.expert/explorer/testnet/contract/CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP)
- Contract code (WASM hash): `7881747122c2269723a08024a70d78c0d71f3c8f4f8cc5595e2fbc7d26a96eb1`, the SHA-256 of `artifacts/landed.wasm`
- Deploy transaction: [`1a43b73fe8b2…`](https://stellar.expert/explorer/testnet/tx/1a43b73fe8b297c29c90862efb4a9c3a1303c16460b4302ca1f2c8ad4f5358ff)
- Token: `tUSDC`, a self-issued test token, contract [`CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W`](https://stellar.expert/explorer/testnet/contract/CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W)

| Scenario | What it shows | Result | Took | A transaction to open |
|---|---|---|---:|---|
| `normal` | Two sealed answers match. Both checkers are paid at once. | passed | 57s | [`ac408afcfe08…`](https://stellar.expert/explorer/testnet/tx/ac408afcfe0837f4dae6cbcd3b2abfda28aeb10160e4647e596a0c735dc1d928) |
| `liar` | One checker lies. A third decides, and the liar pays the two who were right. | passed | 87s | [`09b6cbd183b2…`](https://stellar.expert/explorer/testnet/tx/09b6cbd183b29130385fb48778af8fef8ffd29bfa8f36a5dd908043f5c8987aa) |
| `noshow` | One checker stays away: charged, taken off duty and replaced. It comes back on duty by itself. | passed | 182s | [`70bc3a994a1f…`](https://stellar.expert/explorer/testnet/tx/70bc3a994a1f0a2812189abc06c0e9ba80559b5da4889701401d1d3a89fec0df) |
| `hide` | One checker seals an answer and never opens it: charged like a wrong answer. | passed | 123s | [`f525035a2678…`](https://stellar.expert/explorer/testnet/tx/f525035a2678b918f76db376bb095bc487b550eafea0247a86cb100d2864d478) |
| `refund` | Nobody is left to answer: the requester gets the fee back plus the penalty. | passed | 174s | [`84c6a88a1075…`](https://stellar.expert/explorer/testnet/tx/84c6a88a10756fb7fc1ce8fe0d1ccc0496a54e6bccf0c440255d39f1484acb9b) |
| `hiddentest` | Two checkers agree on a wrong answer and are paid. The hidden test is opened and both lose their stake. | passed | 62s | [`3666ec246abf…`](https://stellar.expert/explorer/testnet/tx/3666ec246abf8714b56d0108c8bf0b2e105c0830f5fadfccfb8f9a15b04457a0) |
| `repaid` | A liar wins the vote in a hidden test. The honest checker is repaid when it is opened. | passed | 75s | [`043021fe99d4…`](https://stellar.expert/explorer/testnet/tx/043021fe99d4a9c91fd95dbeb682dabd81f65cefe9fafb69302a2427cfcf0180) |
| `people` | No simulated checker: three passkey accounts, fees paid by the sponsor, each photo bound to its sealed answer. | passed | 97s | [`33bc5bb0a7fa…`](https://stellar.expert/explorer/testnet/tx/33bc5bb0a7faad4d21d1e225134acb106a03695926e1fafa61e98acea85edb7e) |
| `escrow` | Another contract reads the answer and pays a seller (`contracts/milestone-escrow`). | passed | 160s | [`c1bc3c0e1687…`](https://stellar.expert/explorer/testnet/tx/c1bc3c0e1687098f7bd0129608989edaad4aad2acef070df59dff76682a441c5) |
| `ownership` | Pause stops only new checks. Ownership moves in two steps and cannot be renounced. | passed | 110s | [`a62973516676…`](https://stellar.expert/explorer/testnet/tx/a629735166760568acf76b48bc9161cceb3cf6330341a3cd9c504ea2ee509611) |
| `multisig` | A 2-of-3 multisig account owns the contract, pauses and unpauses it, and hands it back. | passed | 55s | [`2f6d0acc82ca…`](https://stellar.expert/explorer/testnet/tx/2f6d0acc82caadd9efe98d17a27296b21982709930d7ca8297b06c5d37406c44) |
| `upgrade` | The upgrade timelock: announced in public, refused before the delay, cancelled, announced again and run after the delay. The code announced is the code already running, so nothing changes. | passed | 150s | [`44b9ccbba0a5…`](https://stellar.expert/explorer/testnet/tx/44b9ccbba0a57905f66715e2112d3a6ef69437f4865957b641822df4d0bf4660) |
| `identity` | One person, one checker account. The (simulated) ID desk signs a hash of an ID number; the contract refuses a second account, a copied statement and a withdrawn identity. | passed | 51s | [`ee4452d13842…`](https://stellar.expert/explorer/testnet/tx/ee4452d13842a5b0cd37edf246f57466605c69aab568626ad256aedd5adb57bd) |
| `private` | A private draw: nobody is picked when the question is asked. Checkers who hold a winning ticket take a seat after they have been, so nobody can know in advance who will answer. | passed | 57s | [`fdc372644f27…`](https://stellar.expert/explorer/testnet/tx/fdc372644f27a0f6507f8cdad7d4d9bc550b2f1dce94735a2343314acc29fe05) |
| `location` | A check that asks for the photo to be taken at the place. A checker who reports a faraway location cannot open its answer and is charged like one who hid it. | passed | 175s | [`3f952b3d12bf…`](https://stellar.expert/explorer/testnet/tx/3f952b3d12bfc9245d4127a99e3201e0fd7c7e2f7f65f65de0a96508580ca8a4) |
| `appeal` | Two liars agree on a wrong answer and are paid. The requester appeals; a panel of three fresh checkers puts it right, the liars pay, the bond comes back. | passed | 106s | [`050d7dcd7daf…`](https://stellar.expert/explorer/testnet/tx/050d7dcd7dafa4499883f8d4378c4e81381b01e9369e4efaac6bba45f1adc017) |
| `x402` | An agent buys a check with one web request, paying with the stock x402 client. The gateway fronts the fee and names the agent as beneficiary. | passed | 73s | [`c8a6a9a659cc…`](https://stellar.expert/explorer/testnet/tx/c8a6a9a659cc59a1e3e91a3d61f81cf831d91089c390f60117a7e6cf50aa6706) |
| `liar-repeat-1` | The `liar` scenario again. | passed | 78s | [`ebfd549c7471…`](https://stellar.expert/explorer/testnet/tx/ebfd549c7471cfdf242ae7dd02eebbcb5e85f34d27a2cf8cc45eba7a8a32444c) |
| `liar-repeat-2` | The `liar` scenario again. | passed | 75s | [`287f3d57ea80…`](https://stellar.expert/explorer/testnet/tx/287f3d57ea808af75d884433b0a5bc0168d96834a6975da747a05f80a3f6d69d) |
| `liar-repeat-3` | The `liar` scenario again. | passed | 78s | [`019c53eb648b…`](https://stellar.expert/explorer/testnet/tx/019c53eb648bb2ef0f1768c644b905cfa1be9c62a46861e78830d7f70c8a722e) |
| `liar-repeat-4` | The `liar` scenario again. | passed | 88s | [`bdb75c8c9149…`](https://stellar.expert/explorer/testnet/tx/bdb75c8c9149cf6ea3a8e4c97351f4e23fb472fa5530ee5c7d56a77fc874c589) |
| `liar-repeat-5` | The `liar` scenario again. | passed | 70s | [`10411fa22f2b…`](https://stellar.expert/explorer/testnet/tx/10411fa22f2b036c9de22a0425e5964a1d9eb28af8ef9bda8636d223b38143e3) |

The checkers are simulated programs in every scenario except `people`. Times include the demo's waiting windows (two minutes to seal).
<!-- PROOF:END -->

**The live site** (https://landed.hivepoddigitalsolutions.tech) runs its own testnet contract, [`CAAPBDI5ESDDTI3JXY7KX4KY7B2LHFYAG7BWZ3QEFC6GDJSJ6M2NC44Q`](https://stellar.expert/explorer/testnet/contract/CAAPBDI5ESDDTI3JXY7KX4KY7B2LHFYAG7BWZ3QEFC6GDJSJ6M2NC44Q), also shown at `/v1/info`. On 26 December 2026 the testnet RPC reported the same code for it and for the contract above (WASM hash `7881747122c2…6eb1`, the SHA-256 of `artifacts/landed.wasm`). The scenario record above was made on a local run, not on the live site's contract.

**Run on their own on 26 December, after the record above, so not in its table** (all passed on testnet): `recovery` (153 s), `guardians` (303 s), `deskrecovery` (235 s, against a fake ID provider) and `transfer` (73 s). The README and `docs/RECOVERY.md` list their transactions.

## Against the judging criteria

| Criterion | Where to look |
|---|---|
| **Working product** | One command starts everything, and the same app is live at https://landed.hivepoddigitalsolutions.tech. Every scenario in `docs/EVIDENCE.md` ran on testnet, and `./landed ui-tour` drives the real web app in Chrome (`docs/UI-TOUR.md` is its record: **80 of 80 checks passed** on 27 December 2026 UTC, covering asking, being a checker, a missed check, hidden tests, appeals, the private draw, the phone self-test, recovery, sealed-answer backup, sending tokens and guardians; recovery by ID check was run separately, against a fake ID provider, see `docs/RECOVERY.md`). `docs/CLEAN-CLONE.md` records a run from a fresh clone. |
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
- Claude, one of the two AI helpers, was never called for real (Qwen answered a real request on the live site on 29 December), and the Dojah ID desk has been run against a fake only. Recovery by ID check protects nothing with a sandbox or fake provider. An account made before 26 December has one key and no recovery, and the recovery code is a bearer secret (`docs/RECOVERY.md`).
- The fee, stake and penalty sizes are assumptions. No user research has been done yet.
- An independent audit and legal review are required before any real money.

## Links (OWNER)

- Source code: https://github.com/HIVEPOD-SOLUTIONS/landed
- Live site (Stellar testnet): https://landed.hivepoddigitalsolutions.tech
- Demo video: *(URL, optional)*
- Team: *(names and roles)*
- Screenshots: `docs/screenshots/` (desktop and 375 px phone: landing, sign-in, ask, review, live check, third checker, answer, network, be a checker, photo, paid, missed a check, hidden test).

## How to run it (for judges)

```bash
git clone https://github.com/HIVEPOD-SOLUTIONS/landed.git && cd landed
./landed            # http://localhost:4000 (six to seven minutes the first time)
./landed smoke      # in another terminal: one checker lies; prints explorer links
```

Needs Node 22.12 or newer and internet access. No Rust, wallet or faucet step, no environment variables and no secrets; the README's **How to run** section lists the optional ones.
