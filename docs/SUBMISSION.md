# Submission pack (paste into DoraHacks)

Everything here is true of the code in this repository. Items marked **OWNER** are things only the project owner can fill in.

## Name and one line

**Landed**: ask a yes/no question about a place; two independent checkers with money at stake go and look; the answer is saved on Stellar for any app or contract to read.

*(OWNER: the name is kept as Landed by choice. A check on 23 December 2026 found other users of the word: the company landed.com, landed.app, landedpay.com and an npm package `landed`. A trademark search was not done.)*

## Short description (about 280 characters)

Price feeds tell a contract what gold costs. Landed tells it whether the cement arrived. A Soroban contract picks two staked checkers at random; they visit, seal their answers, then reveal. A match is the answer. A liar pays the two who were right. Hidden tests catch collusion.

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

The result is on chain: another contract calls `is_yes(check_id)`; an app calls `GET /v1/results/:id`.

> **Make a checker lie. Watch the truth land anyway.**

### Who it is for
Escrow apps that release money against real-world progress, lenders who need to know a business exists, aid groups monitoring projects where their staff cannot go, and AI agents that can pay but cannot see. On the other side: people with a phone who can be paid to go and look.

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

Optional, on a phone over HTTPS: **Be a checker**, **Ask a practice question**, take a live photo, seal, and get paid.

## What is real and what is simulated

| Real | Simulated |
|---|---|
| The Soroban contract and every rule in it; all token transfers on Stellar testnet | **The four checkers in the demo zone**: programs, not people, labelled "simulated" everywhere |
| The random draw of two checkers; stakes reserved from their deposits | **The places and their truth**: made up |
| Sealed answers (commit and reveal), checked on chain | **The pictures** those checkers attach: drawings marked "Simulated photo" |
| Penalties, payments, refunds and the insurance pool, with exact accounting | **The token**: a self-issued `tUSDC`, not Circle's USDC |
| Hidden tests whose seal commits to the answer in advance | **What the examiner knows**: the demo's made-up truth |
| Passkey smart accounts (P-256 checked on chain) and sponsored fees | **Timing**: minutes, not hours |
| A person being a checker: register, deposit, live photo, seal, automatic reveal | **Identity checks**: none |
| A keeper anyone can run; timelocked in-place upgrades; OpenZeppelin Ownable and Pausable | **Upkeep of the simulated checkers**: they come back on duty and top up by themselves, and the demo's owner key lifts their suspensions |

## Proof you can check

All on Stellar **testnet**.

<!-- PROOF:START -->
Not yet recorded for this build. Run `npm run evidence`.
<!-- PROOF:END -->

## Against the judging criteria

| Criterion | Where to look |
|---|---|
| **Working product** | One command starts everything. Every scenario in `docs/EVIDENCE.md` ran on testnet, and `./landed ui-tour` drives the real web app in Chrome (`docs/UI-TOUR.md` is its record). |
| **Innovation** | A human-observation oracle: random staked checkers, sealed answers, a third checker on disagreement, and hidden known-answer tests whose seal cannot be told from a real check. The result is one view call for any contract. |
| **Market fit** | **OWNER:** add what you learn from the interviews in `docs/INTERVIEWS.md`. Without them the market-fit claim is untested. |
| **Code quality** | Small modules, contract tests with randomised exact-accounting invariants, hashes checked to match between Rust and TypeScript, and honest docs (`docs/TRUST.md`, `DECISIONS.md`). |

## Limits (say these out loud)

- Testnet, simulated checkers and a test token only.
- The examiner is one trusted key. The owner is one key in the demo and can upgrade the contract after a public timelock (60 seconds in the demo).
- The random draw uses Soroban's built-in randomness, which is fine for testnet only.
- Assignments are public, so two checkers could find each other. Photos can be faked. One person could run many accounts, and a zone's 24 seats could be squatted. Stakes and hidden tests make lying costly, not impossible.
- A requester cannot appeal a matched answer.
- Passkeys and the camera were tested with Chrome's software stand-ins, not a physical sensor or a phone camera.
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
./landed            # http://localhost:4000 (about four minutes the first time)
./landed smoke      # in another terminal: one checker lies; prints explorer links
```

Needs Node 22.12 or newer and internet access. No Rust, wallet or faucet step.
