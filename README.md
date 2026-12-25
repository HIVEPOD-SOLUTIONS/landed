# Landed

**A network of people who go and look.** Ask a yes/no question about a place. Two independent checkers, each with money at stake, go and look. The answer is saved on Stellar, where any app or contract can read it.

> **Testnet only. The checkers in the demo zone are simulated. No real money.** Built for Stellar Hacks: Full Orbit.

## What it does

A contract can read a price. It cannot see whether the roof is on, the cement arrived or the borehole works. Today that takes a trusted person, a phone call or a single photo, and a single photo no longer proves much.

Landed sends two strangers.

1. **Ask.** You name a place, ask one yes/no question and lock a small fee in a Stellar (Soroban) contract.
2. **Two checkers are picked at random** from the people on duty in that zone. The contract reserves a stake from each one's own deposit.
3. **Each goes and looks**, takes a live photo that shows a one-time code, and sends a **sealed answer**: only a hash goes on chain, so neither can see or copy the other.
4. **They open their answers.** If the two match, that is the result and both are paid at once.
5. **If they differ, a third checker decides.** The one who was wrong loses half its stake to the two who were right.
6. **A checker who stays away** is charged, taken off duty and replaced. If nobody is left, you get the fee back plus every penalty.

Some checks are **hidden tests** with a known answer. They look like any other check on chain. Two checkers who agree on a wrong answer are paid, and then lose their whole stake when the test is opened.

**Price feeds tell a contract what gold costs. Landed tells it whether the cement arrived.**

### Beyond the basics

- **A private draw.** Ask for the checkers not to be picked in advance. Nobody is chosen when you ask: each checker works out, from a hash chain only it holds, whether it has a winning ticket, goes to the place, then takes a seat and seals its answer in one transaction. Nobody, the person who asked included, can know who will answer, so nobody can be paid or pressed to say what they want.
- **Location proof.** Ask for the photo to be taken within a radius of the place. The phone's location reading is sealed with the answer. A checker whose reading is missing, too vague or too far cannot open its answer, and is charged like one who hid it. A phone's location can be faked, so this raises the cost of lying; it is evidence, not proof.
- **Appeals.** If you think a final answer is wrong, appeal while the winners' stakes are still held, with a bond of 3 times the fee. A panel of three checkers who answered nothing before decides. If it overturns the answer, the answer is replaced, those who were wrong lose half their stake to the panel, and your bond comes back.
- **One person, one account.** The contract trusts one key (an ID desk) to say which identity belongs to which checker account, and refuses a second account for the same identity. The desk in this demo is **simulated: it checks nothing**. The desk can withdraw an identity for good.
- **Agents pay with x402.** An AI agent buys a check with one web request, using the stock x402 client on Stellar. Landed's gateway fronts the fee and names the agent as beneficiary, so a refund goes straight back to the agent on chain ([docs/X402.md](docs/X402.md)).

### Who it is for

| Who | Needs | Uses Landed through |
|---|---|---|
| **Requester**: a person, an escrow app, a lender, an aid group, an AI agent | A yes/no about a physical place that does not rest on one person's word | The web app, the API, or one x402 request |
| **Checker**: someone near the place with a phone | Paid work, joined with a fingerprint | The checker page |
| **Another contract**: escrow, loan, grant | A result it can read on chain | `is_yes(check_id)` |

## Run it: one command

Needs Node 22.12 or newer and internet access. No Rust toolchain, no wallet, no faucet step: the contract is pre-built in `artifacts/landed.wasm`.

```bash
./landed
```

`./landed` finds Node 22 by itself (including under nvm), installs dependencies on the first run, and works from a fresh terminal with no setup. Plain `npm install && npm run demo` also works if Node 22 is already your default.

It checks prerequisites, creates throwaway testnet accounts and funds them with test XLM (friendbot), deploys the contract (or reuses the saved one), creates the self-issued test token `tUSDC`, sets up a simulated ID desk, registers seven simulated checkers (each with an ID desk statement, a draw chain and a deposit), builds the web app when it is missing or older than its code, starts every service and prints a URL: **http://localhost:4000**. The first run takes several minutes, most of it creating and funding the testnet accounts ([docs/CLEAN-CLONE.md](docs/CLEAN-CLONE.md) has a measured run). Later runs take under a minute.

If the contract code changed since the saved deployment, the start upgrades the contract in place through its timelock (the live testnet contract was upgraded this way, from version 2 to 3: [docs/UPGRADING.md](docs/UPGRADING.md)). If the new code stores its records differently, an in-place upgrade would break every existing check, so the start deploys a new contract instead and keeps the accounts and the token.

| | |
|---|---|
| `./landed start` | Run it in the background (then `status`, `logs`, `stop`) |
| `./landed smoke [scenario]` | Run one scenario against the running demo and print explorer links (`normal`, `liar`, `identity`, `private`, `location`, `appeal`, `x402`, and more) |
| `./landed phone` | An https address for a **real phone**, to the running demo ([docs/PHONE-TEST.md](docs/PHONE-TEST.md)) |
| `npm run agent -- --question "…" --place "…" --zone 1` | Buy a check as an AI agent, paying with x402 ([docs/X402.md](docs/X402.md)) |
| `./landed ui-tour` | Drive the real web app in Chrome |
| `./landed test` / `./landed contract-test` | TypeScript tests / contract tests |

### The three-minute demo

1. Open the page and press **Ask a question**. Create an account with a passkey (or use the small **Continue with a demo key** link if your device has no passkey), then **Get test tokens**.
2. The first made-up place is already filled in: *Is the roof on the building?* Under **Demo: what should the simulated checkers do?** pick **One lies**. Tick the box, press **Review**, then **Lock the fee and ask**.
3. Watch the live page. Two checkers are picked and each sends a sealed answer. They open them: one says yes, one says no. A third checker is picked and answers in the open.
4. The answer lands: **Yes**. The liar's card says *lost 5.00 tUSDC*. The other two say *paid 3.40 tUSDC*. Every step links to its transaction.
5. Back on **Ask**, press **Two checkers lie together** under **Run a hidden test**. They match, so they are paid. Seconds later the page says *This was a hidden test* and both lose their stake.

6. Back on **Ask**, tick **Hide who the checkers are until they answer** and **Require the photo to be taken at the place**, and ask again. The page says nobody is picked yet. Checkers take their seats one by one as they hold winning tickets, and each reading is shown as *near the place*.
7. Pick **Both lie the same way**. Two checkers agree on a wrong answer and are paid. Before the clock runs out press **Appeal for 6.00 tUSDC** (sign with your passkey). A panel of three fresh checkers answers, the first answer is replaced, the two liars lose 5.00 tUSDC each and your bond comes back.

Other things to pick: **One stays away** (charged, taken off duty and replaced), **One hides its answer** (same cost as lying), **A liar wins the vote** as a hidden test (the honest checker is repaid). On a live check, the **Demo controls** let you change one simulated checker's mind while it "travels".

### Be a checker from your phone

Open **Be a checker**, type any ID number you make up (the simulated ID desk checks nothing, and accepts a number once), register, press **Get test tokens** and **Deposit**. Then press **Ask a practice question**: the demo asks a made-up question in your zone with the simulated checkers off duty except one, so you are sure to be picked. Open the camera, take the photo, answer, and press **Seal my answer**. When the other checker has sealed, the page opens your answer by itself and you are paid.

If you are picked and do not answer in time, you are charged and the contract takes you off duty, so you are not picked again while you are away. Press **Go on duty** when you can answer again. If you know you will be away, press **Go off duty** first: that costs nothing.

Press **Ask one as a private draw** instead to be picked by ticket: nobody is picked, you and the simulated checker both hold a winning ticket, you go, take a photo, press **Share my location**, and **Take the seat and seal my answer** (one passkey signature).

A phone needs the page over HTTPS for passkeys, the camera and the location, so use a deployed copy (below) or `./landed phone`, not a plain `http://` address. Open `#/phone-check` first: it tests the passkey, the camera and the location on that phone and shows what each did. **No real phone has been tried yet** ([docs/PHONE-TEST.md](docs/PHONE-TEST.md)).

### Put it online

To run it on a server with HTTPS, see [deploy/README.md](deploy/README.md): one Docker image plus Caddy on a VM, deployed by GitHub Actions.

### Screenshots and submission pack

`docs/screenshots/` holds phone and desktop screenshots made by `./landed ui-tour`, and `docs/UI-TOUR.md` lists what that run checked. `docs/SUBMISSION.md` has the write-up, the demo script and the checklist.

## How a check works

| State | Meaning | Leaves when |
|---|---|---|
| `Sealing` | Two checkers must send sealed answers | Both sealed, or the deadline passes |
| `Revealing` | Both sealed; they must open them | Both opened, or the deadline passes |
| `Deciding` | One more checker answers in the open | It answers, or the deadline passes |
| `Final` | The answer is on chain; the two who match are paid | Never |
| `Refunded` | No answer was reached; the requester was repaid | Never |

`advance` is the only time-based call. Anyone can make it after a deadline; the keeper service normally does.

| When the deadline passes in | What `advance` does |
|---|---|
| `Sealing` | Each checker who did not seal pays the no-show penalty and is replaced. An answer already sealed stays sealed. |
| `Revealing`, nobody opened | Both pay the wrong-answer penalty. A fresh sealed round starts with two new checkers. |
| `Revealing`, one opened | The one who hid pays the wrong-answer penalty. One more checker answers in the open. |
| `Deciding` | The absent checker pays the no-show penalty. Another is picked. |

Every checker penalised here is also **taken off duty**: someone who did not answer this check is not there for the next one either. Coming back is the checker's own step (`set_available`). The contract picks only among checkers on duty.

If a replacement is needed and nobody eligible is left, or the check has used its five slots, the requester is refunded with every penalty taken.

### The private draw

With `private_draw` the contract picks nobody. It records how many checkers could hold a ticket (the pool) and a seed nobody could know before. A checker registers the END of a hash chain (x_N, where x_(i+1) = H(x_i) and only the checker knows x_0). To claim a seat it reveals the link just below the end, which anyone can check hashes to the end; that link becomes the new end, so it works once and the next one cannot be guessed. A ticket is a hash of the check, its seed, the phase and the link. It wins at or below a threshold that gives about three winners among the pool, doubling each round if too few claim (`CLAIM_ROUNDS` = 4: in the last everyone on duty may). The first two valid claims take the seats and seal in the same call, so nothing about who holds a ticket is public until they have already answered. A third seat (the extra answer in the open) is claimed the same way. The hash-chain construction is deliberately simple: no new cryptography beyond SHA-256.

### Location

A check can carry a place (latitude and longitude in millionths of a degree, and a radius). A reading is a position and its accuracy in metres. The reading is part of the sealed answer. When a checker opens its answer the contract refuses a reading that is missing, less accurate than 200 m, or further than `radius + accuracy` from the place (flat-earth integer arithmetic, no floating point on chain). The checker is then charged like one who sealed and never opened. A check that does not ask accepts any reading, including none, and records it.

### Appeals

The person who asked (the beneficiary) can appeal a final answer once, while the winners' stakes are still held (the hold period). The bond is the fee times `appeal_bond_multiple` (3). The panel is a normal check of three sealed answers from checkers who did not answer the first one (drawn publicly or privately, as the first check was); the majority wins. If the panel agrees, the bond pays it like a fee. If it does not, the answer is **replaced**: each checker on the wrong side loses 50% of its stake, a checker who had been penalised for an answer the panel now backs is repaid first, the panel is paid the rest, and the bond comes back with no cut. Stakes cannot be released and a hidden test cannot be opened while an appeal is open. If the panel cannot answer, the first answer stands and the bond is repaid. `get_result` has a `settled` flag that is true only when no appeal can change the answer any more; a contract that moves money should wait for it.

### Identity

When the owner has set an ID desk key, `register_checker` needs the desk's signed statement that one identity (a salted hash) belongs to this account until a date. One identity can hold one account. A checker without a valid statement is not picked. The desk can withdraw an identity: the account holding it is suspended and taken off duty at once, and neither the identity nor a new account can come back with it. The owner cannot lift that.

### The beneficiary

`create_check` can name a beneficiary: who is repaid on a refund, gets a bond back and may appeal. It is the requester unless another is named. A gateway that fronts the fee for an agent names the agent, so a refund goes straight to the agent on chain and the gateway never holds it. Neither the requester nor the beneficiary can ever be picked as a checker on that check.

### The money rules

| Rule | Demo value |
|---|---|
| Check fee | 2 tUSDC, set by the requester (1 to 100) |
| Stake reserved from each checker | 5 x the fee (10) |
| Landed's cut, only when an answer is reached | 10% of the fee (0.20) |
| Answers match | The two checkers share the fee less the cut (0.90 each) |
| Wrong answer, or a sealed answer never opened | Loses 50% of the stake (5), paid to the two who were right |
| Did not show up | Loses 10% of the stake (1), paid to the two who were right |
| Failed hidden test | Loses 100% of the stake (10), to the insurance pool |
| No answer reached | Requester gets the fee back plus all penalties |
| Photo not taken at the place, on a check that required it | Treated as a sealed answer never opened: loses 50% of the stake (5) |
| Appeal | Only the person who asked, once, while stakes are held. Bond 3 x the fee (6). Each of the three panel checkers stakes 5 x the bond (30) |
| Appeal, the panel agrees | The bond pays the panel like a fee (Landed keeps 10%) |
| Appeal, the panel overturns | Each checker on the wrong side loses 50% of its stake (5), anyone penalised for being right is repaid first, the panel gets the rest, the bond is returned with no cut. The fee already paid out is not clawed back and the requester's first fee is not refunded |

A rule change applies to new checks only: each check keeps a copy of the rules it started with. The numbers are untested assumptions. The first set was chosen by the owner on 25 December 2026, and the appeal and location rows were chosen by the owner later the same day ([DECISIONS.md](DECISIONS.md)). The demo's hold period is 90 seconds, which is also how long the requester has to appeal.

### Hidden tests

Every check carries a 32-byte `seal`. For a real check it is random. For a test it is a hash of the known answer and a secret salt. Nothing else differs, so a checker cannot tell which checks are tests. After the check ends, the examiner opens the seal on chain:

- A checker whose answer differs from the known answer fails. If it was on the winning side of a wrong answer, it loses its whole stake for that job.
- A checker who was right but lost to a wrong majority gets back what it lost, from what the test collected. The rest goes to the insurance pool.
- Three failed tests suspend a checker: it goes off duty and cannot come back until the owner lifts the suspension. Lifting it clears the count towards the next suspension, not the record: the failed tests stay in the checker's reliability score.

The examiner cannot turn a real check into a test afterwards: no answer and salt will ever open a random seal.

## For apps and contracts

```
POST /v1/checks                 ask: who, where, the question, the fee, consent
POST /v1/actions/tx             an unsigned transaction for a classic account to sign
POST /v1/sponsored/prepare      the same for a passkey account (the sponsor pays the fee)
GET  /v1/checks/:id             the live state, the checkers, the photos, the timeline
GET  /v1/results/:id            the short answer: {"status":"final","answer":"yes","settled":true,"proof":{"tx":"…"}}
POST /v1/agent/checks           buy a check with x402: 402 with the price, then pay and send it again
GET  /v1/identity               is there an ID desk, and what it checks
POST /v1/identity/attest        the (simulated) ID desk signs an ID number for an account
```

`POST /v1/checks` also takes `private: true` and `location: {lat, lon, radius_m}`. Actions through `/v1/actions/tx` and `/v1/sponsored/prepare` include `open_appeal`, `claim_seal`, `claim_decide`, `verify_identity` and `set_chain`.

Another contract reads the answer directly:

```rust
match landed.is_yes(&check_id) {
    Some(true)  => release_payment(&env),
    Some(false) => refund_buyer(&env),
    None        => {} // no answer yet, or the check was refunded
}
```

`is_yes` is true as soon as the answer is final. An appeal can still replace it until `get_result(check_id).settled` is true, so move money on `settled`.

`contracts/milestone-escrow` is a working example: a buyer locks a payment for a seller against one check, and anyone can call `settle` once Landed has an answer. Yes pays the seller; no, or a check that ended with no answer, refunds the buyer. It waits for `settled`, so an appeal cannot pay the wrong party. Its tests run it against the real check contract, and the `escrow` scenario runs it on testnet. It is an example, not a product.

## Testnet proof

<!-- EVIDENCE:START -->
Recorded on 2026-12-25 by `npm run evidence`, on Stellar **testnet**: **22 of 22 scenarios passed**. `people` and `escrow` did not pass in an earlier run and passed in a later one, after a fix; what went wrong the first time is in the full record. The full record, with every transaction and the balances before and after, is in [docs/EVIDENCE.md](docs/EVIDENCE.md).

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
<!-- EVIDENCE:END -->

## What is simulated

| | |
|---|---|
| **The seven checkers in the demo zone** | Programs (`services/checker`), not people. They read a made-up truth and attach a drawing marked "Simulated photo". They report a location near the made-up place. The app labels them "simulated" everywhere. |
| **The places** | Made up (real streets, made-up buildings). Nobody visits anywhere. |
| **The token** | A self-issued `tUSDC` with a Stellar Asset Contract. Not Circle's USDC. |
| **Timing** | Two minutes to answer, 45 seconds to open, 90 to appeal, not hours. |
| **What the examiner knows** | The demo's made-up truth. A real examiner would have to know the answer some other way. |
| **The ID desk** | **Simulated: it checks nothing.** It accepts any ID number once and signs a salted hash of it. A real network would put a real identity provider behind the same signature. What the contract enforces (one identity, one account; a statement that runs out; withdrawal for good) does not depend on that. |
| **The agent in the x402 scenario** | A throwaway testnet account paying with the test token. |
| **Upkeep of the simulated checkers** | A person comes back on duty and tops up a deposit when they choose to. The simulated checkers do both by themselves, renew their ID desk statements and draw chains, and the demo's owner key lifts their suspensions without looking, so a demo that runs for days does not run out of checkers. |

**Real:** the Soroban contract and all its logic, the random draw and the private draw, the location rule, appeals, the identity rule, every transaction, deposits, stakes, penalties and payments, sealed answers checked on chain, passkey signatures checked on chain (P-256), sponsored fees, x402 payments settled on testnet with the stock client, and a person being a checker from a phone browser with a live photo and a location (tested with Chrome's stand-ins, not yet a real phone).

## What you have to trust

Read [docs/TRUST.md](docs/TRUST.md). In short: the examiner is one trusted key; the ID desk is one trusted key (a simulated one here); the random draw and the private draw's seed use Soroban's built-in randomness, which is fine for testnet only; in a public draw the assignments are public, so two checkers could collude (a private draw hides them until they have answered); photos and locations can be faked; an appeal is one chance, by one person, for a bond. Stakes, hidden tests and appeals make lying costly, not impossible.

## Tests

```bash
./landed contract-test   # the contract's own tests (about 2 minutes)
./landed test            # TypeScript tests
./landed typecheck
./landed smoke liar      # needs a running demo
./landed ui-tour         # needs a running demo and Chrome
npm run evidence         # the whole scenario set on testnet; rewrites docs/EVIDENCE.md and the summary above
```

- **Contract (Rust):** the check contract's tests cover every state and every time-based transition; the exact boundary of each deadline; a reveal that does not match its seal; the draw never picking the requester, the beneficiary, someone off duty, suspended, without a valid ID desk statement or under-funded; hidden tests; the ID desk (open registration, one identity per account, expiry, renewal, withdrawal); the private draw (nobody picked at creation, tickets, the hash chain used once and in order, widening, refund, the extra answer in the open, a fresh round after hidden answers); locations (near, far, vague, missing, nonsense, the sealed reading, the distance at the scale that matters); appeals (upheld, overturned, repaying the checker penalised for being right, who may appeal and when, stakes held while open, no panel possible, a private panel); the beneficiary; and **randomised sequences** that mix every call, including private draws, locations, appeals and hidden tests, with exact token accounting checked after each step. The example escrow, the multisig account and the passkey account have their own tests.
- **Golden hashes:** the sealed-answer hash (with and without a location), the hidden-test seal, the draw chain's step and a ticket are computed in Rust and in TypeScript, and the same vectors are asserted by both.
- **TypeScript:** tests for the hashes, the simulated checker (it keeps its sealed answer across a restart, only trusts a question that matches the hash on chain, staggers its answers, and comes back on duty by itself), the data-layout fingerprint that decides between an in-place upgrade and a new contract, the keeper (two keepers are safe), the examiner (a test is asked through the public API with nothing that marks it), the API's timeline words, demo plans, the rule for which transactions it will relay, and passkey sign-in.

## Repository layout

```
contracts/landed/           the check contract (Rust) and its tests
contracts/passkey-account/  WebAuthn (P-256) smart account: one passkey, one account
contracts/multisig-account/ M-of-N account that can own the contract
contracts/milestone-escrow/ EXAMPLE: an escrow that pays a seller when Landed says yes
packages/shared/            types, hashes, the draw chain and tickets, the location rule, the ID desk, chain client, the demo's made-up world, node helpers
services/api/               question drafts, unsigned transactions, sponsored fees, photos, event index, the simulated ID desk, the x402 gateway
services/checker/           a SIMULATED checker (run seven times: A to G)
services/keeper/            time-based calls: advance, release_stakes
services/examiner/          asks hidden tests and opens them
apps/web/                   React web app: landing, ask, live check, be a checker, network
scripts/                    setup, demo, stack, scenarios, evidence, ui-tour, agent (x402), phone (https tunnel)
deploy/                     compose files and Caddy for a VM (the Dockerfile is at the root)
artifacts/landed.wasm       the built contract
docs/PRD-CHECKS.md  docs/TRUST.md  DECISIONS.md  AGENTS.md  LICENSE
```

To rebuild the contract you need Rust, the `wasm32v1-none` target and [stellar-cli](https://github.com/stellar/stellar-cli) 30+, then `npm run build:contract` (`soroban-sdk` 30 refuses a plain `cargo build`).

## Known limits

- **Testnet, simulated checkers and a test token only.** One examiner, one owner key. No rate limiting on the API.
- **Zones are small.** The draw reads and writes the record of every checker on duty in the zone, so a zone has 24 seats for checkers on duty. (A transaction must declare what it will write, and the random pick in a simulation is not the pick made when it runs.) A checker who goes off duty, or is taken off duty for missing a check, frees its seat. An account whose deposit is too small to be picked can still sit in one: nothing stops that yet.
- **Transactions that race can fail and have to be sent again.** A Soroban transaction declares in advance what it will read and write, from a simulation against the ledger as it is at that moment. Every transaction Landed builds declares a margin over what its simulation used, which absorbs an entry that grew in the meantime (another checker going on duty in the same zone, for example). A margin cannot absorb a change in *which* entries are touched: a second answer that now settles the check and pays, or a draw in a zone where a checker went on duty a moment earlier. Those fail on chain and are sent again: the simulated checkers and the keeper on their next round, the sponsor once. The simulated checkers also stagger their answers to make it rare. A person who pays their own fee has to press the button again.
- **The headline can run a few seconds ahead of the timeline.** The answer on a check's page is read from the chain; the steps and payments under "What happened" come from the API's index of the contract's events, which trails the chain by a moment, and by more when the public testnet RPC is slow. The page updates by itself when the index catches up. Nothing the contract stores or pays depends on that index; it only decides what the page, and the simulated checkers looking for work, see at a given moment. Two of the testnet scenarios and one browser check first failed on exactly this and now wait for it.
- **An appeal is one chance, for the person who asked.** It needs three checkers who answered nothing before, so a zone with fewer than five on duty cannot be appealed. The fee already paid to the first checkers is not clawed back, and the requester's first fee is not refunded on an overturn. Only a requester with 6 spare tokens can appeal.
- **The ID desk is simulated.** Nothing is checked. The contract's rules about identity are real; who the desk is, is not.
- **A private draw is fair only if the seed is.** The seed comes from Soroban's built-in randomness (testnet-grade). Claims are first come first served among the winning tickets, so a checker can travel and lose the race; and once a checker has claimed, who it is is public. It hides who will answer from the requester and from other checkers until they have answered, not afterwards.
- **A location can be faked.** A phone's location is a number a browser add-on or a rooted phone can change, and indoors it drifts. A check that requires one makes lying costlier; it proves nothing, and a checker can lose stake to a bad reading (the app tells it before it seals).
- **x402: one fee is at risk and only simple accounts pay.** The gateway fronts the fee before the agent's payment settles, so a payer who empties their account in the seconds between the two costs the gateway one fee. Only G accounts can pay. The token is a test token. Not tried with a third party's facilitator ([docs/X402.md](docs/X402.md)).
- **Passkeys, the camera and the location were tested with software stand-ins** (Chrome's virtual authenticator, fake camera device and emulated position), not with a physical phone. `./landed phone` and `#/phone-check` are there so that can be done in minutes; the results table in [docs/PHONE-TEST.md](docs/PHONE-TEST.md) is empty until someone does it.
- **No mainnet.** Not built.
- **The passkey account is not audited**, has one key and no recovery.
- **Ownership and pausing use an unreleased OpenZeppelin Stellar Contracts commit**, because no release supports `soroban-sdk` 30 yet.
- **No user research yet.** The interviews in `docs/INTERVIEWS.md` are not done. The fee, stake and penalty sizes are assumptions.
- The name "Landed" was checked on 23 December 2026: other uses exist (landed.com, npm `landed`). No trademark search was done.

## Comparison with similar projects

Read from each project's README on 25 December 2026. Their code was not reviewed.

**Proof or Pay** (`jiangonemm/proof-or-pay`, also a Stellar Hacks: Full Orbit entry) is the closest on Stellar, and the mechanism overlaps: a randomly drawn jury of bonded people, sealed votes, a system-issued code in a proof photo, and Soroban's built-in randomness, which its README also calls testnet-grade. The difference is what the jury does. In Proof or Pay a person stakes XLM on a personal promise, a friend watches, and on an objection the jury judges **that person's photo** from wherever the jurors are. In Landed there is no claimant's photo to judge: the two checkers **each go to the place and produce their own evidence**, independently, and the result is a general yes/no that other contracts read (`is_yes`). Landed also has hidden known-answer tests, which Proof or Pay's README does not describe.

**TrueSpot** (`ItsHarshjsin/Truespot`, Solana devnet) answers location questions with a bounty. One spotter within 200 m photographs the site; an AI pre-check and then the person who asked (or an undefined quorum) approve it. Its README describes no stake for reviewers, no sealed answers and no known-answer tests. Landed's difference is two independent, staked checkers whose sealed answers must match.

**Field-agent companies** (the owner's notes name several in Nigeria) send their own screened staff. They could be customers or competitors. They were not researched for this build.

## History

Until 24 December 2026 this repository held a different product under the same name: a payout network where a backup provider takes over when the first one fails. It was converted to the check network on 25 December at the owner's request. The payout product, with its contract (version 4) and its testnet evidence, is kept at the git tag **`payouts-v4`**. Later the same day the check network gained the private draw, location proof, appeals, the ID desk, x402 for agents and phone tooling, and `main` was moved to the check product.

## License

Apache-2.0. All work was made during the hackathon.
