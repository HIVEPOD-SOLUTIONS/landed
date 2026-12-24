# Landed

**A payout network where the money still arrives when a provider fails.**

> **Testnet only. Simulated bank. No real money.** Built for Stellar Hacks: Full Orbit.

## What it does

Stablecoins cross borders in seconds, but the last step does not. When USDC has to become naira in a bank account, the sender depends on one payout provider. If that provider is slow, offline, or its transfer bounces, the sender waits, opens a support ticket and may get a refund days later. The recipient still has no money.

Landed gives each payout a **deadline, a main provider and a backup chosen in advance**.

1. The sender's USDC is locked in a Stellar (Soroban) contract. The contract, not an app, holds it.
2. The main provider pays the naira and a quorum of **attestors** (2 of 3 in the demo) check the bank and sign a receipt. Delivery is proven on chain.
3. If the main provider misses the deadline, **the backup takes over automatically**, and is paid extra out of the main provider's deposit (a 2% late penalty).
4. If both fail, the sender gets everything back, plus both penalties.

**The provider failed. The payment didn't.**

### Who it is for

| User | Needs | Uses Landed through |
|---|---|---|
| **Integrator** (wallet, remittance or payroll app) | Fewer failed payouts and support tickets | The API |
| **Provider** (licensed company holding naira) | More payout volume, quick USDC settlement | Provider agent and API |
| **Sender** | Certainty that money arrives or comes back | The integrator's app |
| **Recipient** | Naira in the bank, no crypto steps | Their bank account |

## Run it: one command

Needs Node 22.12 or newer and internet access. No Rust toolchain, no wallet, no faucet step: the contract is pre-built in `artifacts/landed.wasm`.

```bash
./landed
```

`./landed` finds Node 22 by itself (including under nvm), installs dependencies on the first run, and clears stale settings, so it works from a fresh terminal with no setup. The same launcher runs everything else: `./landed smoke`, `./landed ui-tour`, `./landed test`, `./landed typecheck`, and `./landed demo --circle` for the Circle-USDC instance. Plain `npm install && npm run demo` also works if Node 22 is already your default.

It checks prerequisites, creates throwaway testnet accounts and funds them with test XLM (friendbot), deploys the contract (or reuses it, and upgrades it in place if the contract code changed), creates the self-issued test token `tUSDC`, funds both providers' deposits, builds the web app, starts every service and prints a URL: **http://localhost:4000**. First run takes about two minutes, mostly friendbot.

### Put it online

To run it on a server with HTTPS (passkeys need HTTPS), see [deploy/README.md](deploy/README.md): one Docker image plus Caddy on a VM, deployed by GitHub Actions the same way as Glassbox.

### The two-minute demo

1. Open the page. The landing page explains the idea; press **Get started with a passkey** and **Create account with a passkey** (your device asks for a fingerprint, face or PIN). Then press **Get test tokens** and **Get quote**. The quote shows the main provider, the backup and what happens on failure.
2. **Send payout**, then press **Kill provider A** (clearly marked *Demo*: it only stops that provider's agent).
3. The deadline passes. Provider B takes over on its own, pays the naira and proves it.
4. Open the explorer link on any step. Confirm receipt with **Yes, I got it**.
5. The timeline reads: *Provider A missed its deadline and was charged a 2.00 tUSDC late penalty. Provider B is taking over. Settled: Provider B received 102.80 tUSDC, including 2.00 tUSDC from the provider that missed its deadline.*

Provider A posts a **mock tokenized T-bill (mTBILL)** as collateral and provider B posts USDC, so a failover shows a penalty paid in mTBILL. Other things to try on the Send screen: **Invalid account** (the bank rejects it, you are refunded, nobody is penalised), **Stuck as pending** (the attestor refuses to sign), **I did not get it** (opens a dispute), and **From any wallet (deposit address)**.

### Screenshots and submission pack

Phone (375 px) and desktop screenshots of every step are in [docs/screenshots/](docs/screenshots/). A ready-to-paste submission description, demo script, real-versus-mocked table and judging map are in [docs/SUBMISSION.md](docs/SUBMISSION.md).

## How a payout works

```
 Web app / integrator
        |  quotes, status            signs transactions
        v                                   |
   API service ---- quotes ----> Provider agents A and B
        |                              |            |
        | reads events          sends naira     submits proof
        v                              v            |
  +-----------------+           Simulated bank      |
  | LANDED CONTRACT |                  |            |
  |    (Soroban)    |            Attestor checks     |
  +-----------------+            bank, signs -------+
        ^
        |  fail_over / refund / finalize
   Keeper bot (anyone may also make these calls)
```

| Component | Job | Trust |
|---|---|---|
| **Contract** | Holds the money and enforces every rule | Code on Stellar |
| **API** | Collects quotes, builds **unsigned** transactions, indexes events | Cannot move funds |
| **Provider agents** (A and B, one codebase) | Sign quotes, send simulated naira, submit proof | Has a deposit at risk |
| **Simulated bank** | Fake transfers: pending, success, failed, invalid account | **Mock** |
| **Attestor** | Checks the bank itself, signs what happened | **Trusted in v1** |
| **Keeper** | Calls time-based functions (a contract cannot wake itself) | Not trusted; the calls are public |
| **Arbiter** | Decides disputes | **Trusted in v1** |

### The money rules

Demo timing in brackets; production-style defaults are 10 minutes per attempt (PRD section 7). Penalty 2%, fraud slash 20%, protocol fee 0.2%, provider reserve 100%. These are starting assumptions, not validated pricing.

| Outcome (100 USDC, 1 USDC fee) | Sender gets back | A | B | Protocol | Insurance |
|---|---:|---:|---:|---:|---:|
| A delivers | 0 | +100.80 | 0 | +0.20 | 0 |
| A fails, B delivers | 0 | −2.00 | +102.80 | +0.20 | 0 |
| Both fail | +105.00 | −2.00 | −2.00 | 0 | 0 |
| A loses a dispute | +101.00 | −20.00 | 0 | 0 | +20.00 |
| A fails, B loses a dispute | +103.00 | −2.00 | −20.00 | 0 | +20.00 |
| Bad destination | +101.00 | 0 | 0 | 0 | 0 |

These six rows are test fixtures in the contract tests **and** the first three were reproduced exactly on testnet (see the evidence below). A provider's receipt of USDC is repayment for naira it already sent, not all profit. The backup's bonus always equals the main provider's penalty and never exceeds it, so the two cannot profit by colluding.

### Pay from any wallet (deposit address)

A sender can also pay from an ordinary wallet. The payout gets a one-time `W…` address (a Protocol 30 muxed contract address: the contract plus a 64-bit id). A plain token transfer to it does not run the contract, so the attestor watches the token's `to_muxed_id` events and signs a `funded_v1` message. The contract accepts it only for the **exact** amount, once per transaction, and only if it really holds tokens beyond everything it already accounts for, so a signed message can never spend anyone else's funds. Wrong, late and duplicate deposits are sent back (`refund_stray`), again only out of unaccounted tokens. Details in [DECISIONS.md](DECISIONS.md).

### More than the basics

- **Several attestors.** The contract holds a set of attestor keys and a threshold; every receipt, funding and refund message must carry that many valid signatures. The demo runs 2-of-3, and a scenario stops one attestor and still settles.
- **Dispute bonds.** A disputer posts a bond (5% in the demo): returned if the dispute is upheld or the arbiter is silent, paid to the provider if it is rejected.
- **Mock T-bill collateral.** A provider can post an oracle-valued, 95%-haircut mock T-bill instead of USDC. Penalties are then paid in the same token. A stale price blocks new reserves but never a failover or refund.
- **Sign in and sign with a passkey (experimental).** The sender has no password and no browser-held key. Creating an account makes a passkey and deploys a passkey smart account (`contracts/passkey-account`) at an address fixed by the passkey's id, so signing in on another device with a synced passkey finds the same account. Signing in is a WebAuthn signature over a one-time challenge, checked against the public key the account holds on chain. Locking a payout, confirming, disputing and paying a deposit address are each signed with the passkey and checked by the account's `__check_auth` (P-256, `secp256r1_verify`); a sponsor pays the fee, and only for calls the API prepared. Someone with no passkey on their device can use the "Continue with a demo key" link instead (a labelled throwaway testnet key), so the demo never blocks on a missing passkey. Run end to end in real Chrome with a virtual authenticator (`npm run ui-tour`) and with a software passkey (`npx tsx scripts/passkey-sender-check.ts`); not on a physical sensor.
- **Passkey confirmation with sponsored fees (experimental).** A recipient with no XLM can confirm with a passkey smart account while a sponsor pays the fee. Proven on testnet end to end through the real web app in Chrome with a virtual (software) WebAuthn authenticator (`npm run ui-tour`); not yet tried with a physical fingerprint or face sensor.
- **Contract version 4: deposit by reliability, repeat-claimant record, multisig owner.** A provider rated Poor must reserve 120% of a payout (everyone else 100%), so senders are never less covered; the rating is computed on chain. The contract records, per address, how many disputes it opened and how they ended, and flags a repeat claimant (informational, moves no money). The contract can be owned by an M-of-N multisig account (`npm run multisig`); a 2-of-3 account owned it on testnet and handed it back. Detail and limits: [DECISIONS.md](DECISIONS.md).
- **OpenZeppelin Stellar Contracts for ownership and pausing (version 3).** Two-step ownership with expiring offers, renounce disabled, pause that never blocks settlement or refunds. The saved testnet deployment was upgraded from version 2 in place and migrated; the `ownership` scenario passes on chain. Caveat: the dependency is an unreleased OpenZeppelin commit, because no release supports soroban-sdk 30 yet.
- **Recipient wallet with Smart Account Kit (OpenZeppelin smart accounts) and a relayer.** An alternative to the project's own passkey account; the fee is paid by a relayer (OpenZeppelin Channels, directly with `CHANNELS_API_KEY` or through a proxy). Run end to end in real Chrome with a virtual authenticator; not on a physical sensor.
- **Paystack test-mode bank driver** (`LANDED_BANK=paystack`) and **CCTP funding from Arc**: a "Bridge from Arc" card on the Send page (your own EVM wallet signs the Arc burn; the API fetches Circle's attestation and relays the Stellar mint) and `npm run cctp:in`. Both are tested against a stand-in wallet and a fake attestation service, and against Circle's live contract interfaces, but no real transfer has run (that needs Arc Testnet USDC). What was and was not run is spelled out in [DECISIONS.md](DECISIONS.md); how to get the credentials is in [docs/CREDENTIALS.md](docs/CREDENTIALS.md).

### Upgrading without redeploying

`npm run upgrade` replaces the contract's code **in place**: same address, same payouts, deposits and balances. It uploads the new WASM, announces it on chain, waits out a timelock (60 s in the demo), executes it and checks the new code can still read the stored data. Proven on testnet: a contract with a settled payout went from version 1 to 2 and kept all its state, then passed new scenarios. Contracts deployed before upgrades existed have no upgrade function and need one last redeploy; the current instances can be upgraded. From version 3 the contract uses OpenZeppelin's Ownable and Pausable (pinned to an unreleased commit, see [DECISIONS.md](DECISIONS.md)); upgrading from version 2 runs a one-time ownership migration. Details and the safety rules: [docs/UPGRADING.md](docs/UPGRADING.md).

## Testnet proof

Everything below ran on **Stellar testnet** against the shipped contract. The bank and exchange rate are simulated; every contract call and token movement is real.

<!-- evidence:start -->
- **Landed contract:** [`CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4`](https://stellar.expert/explorer/testnet/contract/CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4) (WASM SHA-256 `dfc8218ab643…`, version 4, 2-of-3 attestors; upgraded in place from versions 2 and 3)
- **Token contract (tUSDC, self-issued):** [`CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU`](https://stellar.expert/explorer/testnet/contract/CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU)
- **Mock T-bill (mTBILL) token:** [`CADJX7G5HW2NZT2YCSN63E53GDJQ5YZT47NVFGMLMKZRAH7ZQEYA4OZT`](https://stellar.expert/explorer/testnet/contract/CADJX7G5HW2NZT2YCSN63E53GDJQ5YZT47NVFGMLMKZRAH7ZQEYA4OZT) with mock oracle [`CDCZOHJGV4HCLH6DDUAISLFWH52ICIAYQ4S7OUKS5MOU7BY5W4KC23RR`](https://stellar.expert/explorer/testnet/contract/CDCZOHJGV4HCLH6DDUAISLFWH52ICIAYQ4S7OUKS5MOU7BY5W4KC23RR)

| Run | Result | Time | Key transactions |
|---|---|---:|---|
| A delivers (2-of-3 attestors sign) | passed: Settled | 50s | create_payout: [`423fc0b6fcc4…`](https://stellar.expert/explorer/testnet/tx/423fc0b6fcc48e41af45f174745cb169eacc7b8cc9410a47cfe0f792f2cc0c07) · confirm_received: [`580cf005a3a9…`](https://stellar.expert/explorer/testnet/tx/580cf005a3a92b5411e09178f3f39272979d8ecb9952a2dd741bd6b59aea9ed7) |
| **A killed, B delivers; A's penalty paid in mTBILL** | passed: Settled | 115s | create_payout: [`37214fcb6688…`](https://stellar.expert/explorer/testnet/tx/37214fcb6688b56101bbfdf9035e3596675e1719f5d1f4e70c0e3a94ab325f9d) · proof: [`d1049a02e602…`](https://stellar.expert/explorer/testnet/tx/d1049a02e6027c415465c7021035a849bb3878cd5a49d84ea195f8eaac6f6a41) |
| Both fail, sender refunded | passed: Refunded | 180s | create_payout: [`0f51251c7099…`](https://stellar.expert/explorer/testnet/tx/0f51251c709921e75875f0e85890d31a4af840ee9ddb9b8ebaf23a84b55597ee) · refunded: – |
| Bad destination, refunded | passed: Refunded | 39s | create_payout: [`f972e1257f57…`](https://stellar.expert/explorer/testnet/tx/f972e1257f57a1c240290b83f8bd5a30914a3488a33d4616745bdeef5973be90) · refunded: [`d8f768cd57ef…`](https://stellar.expert/explorer/testnet/tx/d8f768cd57ef666f6a593e1e557ae939ff233f651c37d91a705e67afd3ba2e2b) |
| Dispute upheld (bond returned) | passed: Refunded | 50s | open_dispute: [`a4c7f65d5007…`](https://stellar.expert/explorer/testnet/tx/a4c7f65d5007b08cba17064a98861b1159d4ee04db253909de7d1d702af4ac7a) · resolve_dispute: [`c3fe3e3b0a30…`](https://stellar.expert/explorer/testnet/tx/c3fe3e3b0a302d3af9a24f53a6ecfec79c8cdc197340ba5f0a18846ef57ddb87) |
| Dispute rejected (bond forfeited to the provider) | passed: Settled | 49s | open_dispute: [`5658537f28e3…`](https://stellar.expert/explorer/testnet/tx/5658537f28e348881f7eff3faf393739114aaa0e85719320dde115ed1716e743) · resolve_dispute: [`ecaf38855203…`](https://stellar.expert/explorer/testnet/tx/ecaf3885520393beb7bb88f0b18a224c4da79de54edcf06ddedb3ce0e042cbb8) |
| Paid to a `W…` deposit address | passed: Settled | 55s | create_deposit_payout: [`0b241df851f7…`](https://stellar.expert/explorer/testnet/tx/0b241df851f7ae8f68f49531babe5e8bea680e195d49e5cf1acd6ce3dd047141) · funded: [`1119bb1687ba…`](https://stellar.expert/explorer/testnet/tx/1119bb1687ba97c32fc374013b5e292d76291af1ed4d141bb417dd213fd10308) |
| Wrong deposit refunded, then funded | passed: Settled | 85s | refund_stray: [`295d127587cb…`](https://stellar.expert/explorer/testnet/tx/295d127587cbf6223dfc2e305eb18edcdc2c1535833ce5e3c0014ea50fa99b85) · funded: [`be46886b0c3a…`](https://stellar.expert/explorer/testnet/tx/be46886b0c3a5c51fa5549736bd112197ceb5eb9d2728cccbc032364895ea1fd) |
| One of three attestors down, still settles | passed: Settled | 41s | create_payout: [`f0afd66e5c5e…`](https://stellar.expert/explorer/testnet/tx/f0afd66e5c5e7072b6d11aa69df82b2348a6d2d9e2271a36be6d3b8f1f0da827) · confirm_received: [`c333a055c895…`](https://stellar.expert/explorer/testnet/tx/c333a055c895726b95d286b673eea64be0a15828287f57f7ce5a585764b128d3) |
| Recipient confirms with a passkey, sponsor pays the fee | passed: Settled | 54s | confirm_received: [`c917b1a28d27…`](https://stellar.expert/explorer/testnet/tx/c917b1a28d277586f4418558986a1877ad412bed099fdcad779e334916b9b717) · proof: [`c00f79059c8e…`](https://stellar.expert/explorer/testnet/tx/c00f79059c8e884df30928658447273eef41dc4ec44768ccf702ecab032879da) |

**Repeated failover: 10 of 10 completed** (provider A killed each time; two keepers running at once). Every transaction hash is in [docs/EVIDENCE.md](docs/EVIDENCE.md).

### Public instance on Circle's testnet USDC

The current build on **Circle's testnet USDC** (issuer `GBBD47IF…LA5`, checked against Circle's quickstart on 23 December 2026): contract [`CC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JM2CH`](https://stellar.expert/explorer/testnet/contract/CC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JM2CH), running contract version 2 (WASM `b129071c…`), upgradeable in place with `npm run upgrade`. **9 of 9 scenarios passed**: normal, failover, both-fail, bad destination, dispute upheld, dispute rejected, deposit address, attestor quorum with one down, and passkey, all with 5 USDC payouts (the faucet caps how much USDC a wallet gets). It was later upgraded in place to version 4 (code `dfc8218a…`) and passed 4 more scenarios on Circle's USDC: normal, failover, pause and two-step ownership, and a 2-of-3 multisig owning the contract ([docs/EVIDENCE-circle-usdc-v4.md](docs/EVIDENCE-circle-usdc-v4.md)). There is no T-bill collateral on this instance, because we do not control Circle's issuer. Every transaction hash: [docs/EVIDENCE-circle-usdc.md](docs/EVIDENCE-circle-usdc.md). The earlier Circle instance (an older, non-upgradeable build) is superseded.
<!-- evidence:end -->

An earlier run of the first scenarios on the contract **before** deposit addresses was added also passed 15 of 15 (5 scenarios and 10 failovers, two keepers running at once): [docs/EVIDENCE-v1-p0-build.md](docs/EVIDENCE-v1-p0-build.md).

With the demo running, `npm run smoke` replays the headline failover against it in about two minutes. Re-run everything with `npm run evidence` (about 30 minutes with the 10 failover repeats: `npm run evidence -- --failover-runs 10`).

## What is mocked

Judges count anything they cannot confirm as not done, so plainly:

| Mocked | What it really is |
|---|---|
| **The bank** | `services/mock-bank`: an in-process fake. Outcome depends on the account number (`…0000` invalid, `…8` fails, `…9` stays pending, anything else succeeds after about three seconds). Idempotent by reference. |
| **Naira** | No naira moves. |
| **Exchange rates and the fee** | Fixed values: A 1,600.00 NGN per USDC, B 1,590.00, sender fee 1% (minimum 0.05). |
| **The token (demo)** | A self-issued `tUSDC` with a Stellar Asset Contract. The Circle-USDC instance above is separate. |
| **Provider delay** | A provider spends 10 seconds preparing before it sends, so a person has time to press Kill. |
| **KYC, licensing, real providers** | None. |
| **The sender's account** | A passkey smart account (not audited, one key, no recovery). The "Continue with a demo key" link uses a throwaway testnet key in `localStorage` instead. |

**Real:** the Soroban contract and all its logic, every token transfer, deposits, reserves, penalties, signatures (ed25519, checked on chain), the attestor's checks, the keeper, idempotent provider sends that survive a restart, and the explorer links.

## What you have to trust

Short version: the **attestors** (a threshold set, but all run by one operator in the demo; still the largest risk), the **arbiter**, the **admin** (who has no function that moves funds, but can **upgrade the contract's code after a public timelock**; see [docs/UPGRADING.md](docs/UPGRADING.md)), the **token issuer**, and **somebody running a keeper**. If the arbiter never answers, the provider wins; that favours providers and is disclosed. Read [docs/TRUST.md](docs/TRUST.md) before believing anything here. An independent audit and legal review are required before mainnet.

## Tests

```bash
npm run test:contract   # cargo test -p landed
npm run test:ts         # vitest
npm run typecheck
npm run ui-tour         # drives the real web app in Chrome (passkey flow, failover, deposit address); needs a running demo
```

- **Contract (Rust):** 117 tests (102 for the main contract, 7 for the multisig account, 8 for the passkey account). Every row of the state-machine table and every invalid transition; the six worked examples to the unit; the exact boundary (at `end` proof works and failover fails; one second later the reverse); wrong signer, network, contract, attempt, amount, provider or expiry; reserved deposit; pause blocks only creation and deposit; a removed trustline becomes a claimable balance; **randomised tests** (one with T-bill collateral and a moving, sometimes stale, oracle) that mix every call, deposit-address payouts, stray deposits and dispute bonds and check every invariant (exact token accounting, `0 <= reserved <= deposit`, nothing paid twice, no tokens created or lost) after each step.
- **TypeScript:** 117 tests. Golden vectors prove Rust and TypeScript hash and sign identically (quote, attestation, funding, stray); the attestor refuses pending, wrong-amount, wrong-destination, wrong-provider, stale-attempt and mismatched-terms transfers; a provider restarted after sending does **not** send twice; two keepers racing is safe; plus the API, bank and deposit-address logic.

## Repository layout

```
contracts/landed/      Soroban contract (Rust) and its tests
contracts/mock-oracle/ mock T-bill price oracle (set by hand)
contracts/passkey-account/ WebAuthn passkey smart account
packages/shared/       types, XDR encoding, golden vectors, chain client
services/api/          quotes, unsigned transactions, event index, live updates
services/provider/     one codebase, run as provider A and B
services/mock-bank/    simulated transfers
services/attestor/     one process per attestor; signs verified outcomes
services/keeper/       time-based calls
apps/web/              React demo UI (375 px first)
scripts/               setup, demo, stack, scenarios, evidence
artifacts/landed.wasm  the built contract
docs/TRUST.md  DECISIONS.md  AGENTS.md  LICENSE  .env.example
```

The committed `artifacts/landed.wasm` is reproducible (SHA-256 `dfc8218a…4318e0`, version 4; rebuilt twice with the same hash). To rebuild the contract you need Rust, the `wasm32v1-none` target and [stellar-cli](https://github.com/stellar/stellar-cli) 30+, then `npm run build:contract` (`soroban-sdk` 30 refuses a plain `cargo build`).

## Known limits

- **Testnet and a simulated bank only.** Single attestor, arbiter and admin. No rate limiting on the API.
- **The Circle-USDC instance uses small payouts (5 USDC)** because the faucet limits how much USDC a wallet can hold. It is not the one-command path: it needs the manual faucet step, and the web demo wallet's "Get test tokens" button only works with the self-issued token.
- **Built but not run with real credentials:** the Paystack driver, OpenZeppelin Channels submit and a CCTP transfer (see `docs/CREDENTIALS.md`). Not done: CCTP straight into a deposit address, and a licensed payout partner who agreed to test. Passkeys are experimental (see above).
- Penalties, windows and the 100% reserve are untested assumptions. A bank transfer stuck as "pending" costs the provider a penalty; that may be too harsh.
- Each provider has a public reliability score. It sets the sender fee (Good 0.8%, Fair or New 1%, Poor 1.5%) but not deposits (see `DECISIONS.md`).
- Still needed: interview five people about failed payouts. The name "Landed" was checked on 23 Dec 2026: other uses exist (landed.com, npm `landed`); no trademark search was done.

## Comparison with similar projects

**OpenAnchor** (`ezekiel6262/openanchor`) is the closest project found. It is a SEP-24/38 anchor with cash agents, bonded escrow, disputes and timeout refunds, and it is more complete as a consumer product. Landed's difference is narrow and deliberate: in OpenAnchor each trade has **one** agent, and if that agent never pays the user is refunded after the deadline; the escrow contract (`open_trade`, `accept`, `mark_sent`, `release`, `refund_after_deadline`, `freeze`, `resolve`) has no backup or reassignment. In Landed the backup is chosen and quoted up front, takes over automatically, and is paid from the first provider's penalty, so the payment still arrives. Checked against OpenAnchor's repository on 22 December 2026. A search of the DoraHacks builds for "off-ramp", "payout" and "anchor" on 23 December found no build whose description mentions a backup provider or automatic failover; the nearest is AnchorVault, whose repository I read: it is a liquidity pool that funds off-ramp anchors with credit lines and has no per-payout deadline or backup. See [DECISIONS.md](DECISIONS.md).

## License

Apache-2.0. All work was made during the hackathon.
