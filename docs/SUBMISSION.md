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
Recorded on 2026-12-25 by `npm run evidence`, on Stellar **testnet**: **17 of 17 scenarios passed**. The full record, with every transaction and the balances before and after, is in `docs/EVIDENCE.md` in the repository.

- Landed check contract: [`CC4M5IL57M2STNV357773VMV5YZY3BJXDPZDKY6FI7EHYH47O7KR6OY6`](https://stellar.expert/explorer/testnet/contract/CC4M5IL57M2STNV357773VMV5YZY3BJXDPZDKY6FI7EHYH47O7KR6OY6)
- Contract code (WASM hash): `7499b4a59033597552c836362d5ada26f4c2df2a03ba66eb069b96a343ecb3ea`, the SHA-256 of `artifacts/landed.wasm`
- Deploy transaction: [`7ea58010a224…`](https://stellar.expert/explorer/testnet/tx/7ea58010a22478eff189d73bcb16ad618d87cca476199a6ddd92c6ad3dcf52a7)
- Token: `tUSDC`, a self-issued test token, contract [`CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W`](https://stellar.expert/explorer/testnet/contract/CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W)

| Scenario | What it shows | Result | Took | A transaction to open |
|---|---|---|---:|---|
| `normal` | Two sealed answers match. Both checkers are paid at once. | passed | 48s | [`8ca40363742f…`](https://stellar.expert/explorer/testnet/tx/8ca40363742fb5016f79109613e6d45eef48944f040b53bfb234aa425e169150) |
| `liar` | One checker lies. A third decides, and the liar pays the two who were right. | passed | 67s | [`4d89cccd593a…`](https://stellar.expert/explorer/testnet/tx/4d89cccd593a8916313a2cfa5de090e8a8f98d9e458cea622a923b1dfc02b858) |
| `noshow` | One checker stays away: charged, taken off duty and replaced. It comes back on duty by itself. | passed | 178s | [`9634e7a42f64…`](https://stellar.expert/explorer/testnet/tx/9634e7a42f64d1d26c2dfb4cc35ffe6803236717ba43f7179cac45cd1474ddc8) |
| `hide` | One checker seals an answer and never opens it: charged like a wrong answer. | passed | 112s | [`413448091364…`](https://stellar.expert/explorer/testnet/tx/413448091364265f98620b7435a9f3b9503af8567e1f9a0abd9483e0aae6ab0f) |
| `refund` | Nobody is left to answer: the requester gets the fee back plus the penalty. | passed | 161s | [`a70d90272f5c…`](https://stellar.expert/explorer/testnet/tx/a70d90272f5c7de50001c4064e6e9b930c3c6b13ad6021cc54ab788d7d6881cc) |
| `hiddentest` | Two checkers agree on a wrong answer and are paid. The hidden test is opened and both lose their stake. | passed | 52s | [`192c120e4e22…`](https://stellar.expert/explorer/testnet/tx/192c120e4e222052ed695fe8c83920b1d4e8a27e6605d198f327ddd9185421fb) |
| `repaid` | A liar wins the vote in a hidden test. The honest checker is repaid when it is opened. | passed | 72s | [`66a205b90d6c…`](https://stellar.expert/explorer/testnet/tx/66a205b90d6c9c931b443f00ff4e6f4ace5082e6b3bfc22b7aa8938e76d1c263) |
| `people` | No simulated checker: three passkey accounts, fees paid by the sponsor, each photo bound to its sealed answer. | passed | 77s | [`c7410c7b398a…`](https://stellar.expert/explorer/testnet/tx/c7410c7b398a740f162d71eea2054b807293a28639b78171a56d7258e6c369a7) |
| `escrow` | Another contract reads the answer and pays a seller (`contracts/milestone-escrow`). | passed | 73s | [`7b9574f7fa5e…`](https://stellar.expert/explorer/testnet/tx/7b9574f7fa5e6032ba4a0bd12918d0af4ef13d2ee941da3dbc6251d553477954) |
| `ownership` | Pause stops only new checks. Ownership moves in two steps and cannot be renounced. | passed | 106s | [`4e6581cc2b14…`](https://stellar.expert/explorer/testnet/tx/4e6581cc2b14e5154db52d9e49861863a8f45996beb6cf8f25faf4b1b212bed2) |
| `multisig` | A 2-of-3 multisig account owns the contract, pauses and unpauses it, and hands it back. | passed | 56s | [`72cd3757b58e…`](https://stellar.expert/explorer/testnet/tx/72cd3757b58e5236fa808a4c0b1d1cb24feae1a07198012484e3dc7a6ea15e30) |
| `upgrade` | The upgrade timelock: announced in public, refused before the delay, cancelled, announced again and run after the delay. The code announced is the code already running, so nothing changes. | passed | 239s | [`bc821605c6cd…`](https://stellar.expert/explorer/testnet/tx/bc821605c6cd4b15f55af56995add212a8a67a830f7460c354eb8ed3554b3099) |
| `liar-repeat-1` | The `liar` scenario again. | passed | 75s | [`f2bf4564750f…`](https://stellar.expert/explorer/testnet/tx/f2bf4564750ff35eef3b9f8bf5dbe5321b57823a038dbb019f53e764cf0d0368) |
| `liar-repeat-2` | The `liar` scenario again. | passed | 121s | [`d366661de10f…`](https://stellar.expert/explorer/testnet/tx/d366661de10f2b0d9911bd75aa543bde4f013287350baafd4925c1a2d7a99295) |
| `liar-repeat-3` | The `liar` scenario again. | passed | 71s | [`7be4765fd279…`](https://stellar.expert/explorer/testnet/tx/7be4765fd279c58222a109a69f49d06d830fcf972eff78549fc18ba6d9402c16) |
| `liar-repeat-4` | The `liar` scenario again. | passed | 79s | [`dc88ad0d26a8…`](https://stellar.expert/explorer/testnet/tx/dc88ad0d26a89850ee015058eca9ed55c40850ae4df4c63375b22622ac339832) |
| `liar-repeat-5` | The `liar` scenario again. | passed | 104s | [`bce20c741955…`](https://stellar.expert/explorer/testnet/tx/bce20c741955b2668b187ae76a7ea295f77ce3dc7868bd056cec9556061ab5d7) |

The checkers are simulated programs in every scenario except `people`. Times include the demo's waiting windows (two minutes to seal).
<!-- PROOF:END -->

## Against the judging criteria

| Criterion | Where to look |
|---|---|
| **Working product** | One command starts everything. Every scenario in `docs/EVIDENCE.md` ran on testnet, and `./landed ui-tour` drives the real web app in Chrome (`docs/UI-TOUR.md` is its record). `docs/CLEAN-CLONE.md` records a run from a fresh clone. |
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
./landed            # http://localhost:4000 (six to seven minutes the first time)
./landed smoke      # in another terminal: one checker lies; prints explorer links
```

Needs Node 22.12 or newer and internet access. No Rust, wallet or faucet step.
