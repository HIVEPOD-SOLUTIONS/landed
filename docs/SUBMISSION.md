# Submission pack (paste into DoraHacks)

Everything here is true of the code in this repository. Items marked **OWNER** are things only the project owner can fill in.

## Name and one line

**Landed**: USDC payouts with a pre-chosen backup provider, so the money still arrives when a provider fails.

*(OWNER: the name is kept as Landed by choice. A check on 23 December 2026 found other users of the word: the company landed.com, landed.app, landedpay.com and an npm package `landed`. None is a payout network, but a trademark search was not done.)*

## Short description (about 280 characters)

Landed locks a sender's USDC in a Stellar contract and gives each payout a deadline and a backup provider, chosen and signed up front. If the main provider misses the deadline, the backup takes over on its own and is paid from the first provider's penalty. If both fail, the sender is refunded.

## Full description

### The problem
Stablecoins cross borders in seconds. The last step, turning USDC into naira in a bank account, still depends on one payout provider. When that provider is slow, offline or bounces the transfer, the sender waits, files a ticket and may be refunded days later. The recipient has no money.

### What Landed does
Each payout gets a **deadline, a main provider and a backup**, both bound by signed quotes before any money moves.

1. The sender's USDC goes into a Soroban contract. The contract, not an app, holds it.
2. The main provider pays the naira. A quorum of independent **attestors** (2 of 3 in the demo) checks the bank and signs a receipt, so delivery is proven on chain.
3. If the deadline passes, **anyone** can trigger the handover. The backup takes over and is paid extra from the first provider's deposit (a 2% late penalty).
4. If both fail, the sender gets everything back plus both penalties.
5. A wrong bank account refunds the sender and penalises nobody. A false delivery claim can be disputed with a bond and is decided by an arbiter.

> **The provider failed. The payment didn't.**

### Who it is for
Wallet, remittance and payroll apps that lose users to failed payouts; licensed payout providers who want more volume and fast USDC settlement; and the senders and recipients behind them.

### What is different
Other Stellar anchor and escrow projects (OpenAnchor and others) refund the sender after a failure. Here the backup is **quoted and signed up front and takes over automatically**, so the payment still arrives. A review of the titles and blurbs of DoraHacks builds for "off-ramp", "payout" and "anchor" found none that describes this. The nearest, AnchorVault, funds off-ramp anchors from liquidity pools and has no per-payout deadline or backup (`DECISIONS.md` has the note and its limits).

## Two-minute demo script (for the video)

Run `npm install && npm run demo`, then open http://localhost:4000. Total about two minutes.

| Time | Do | Say |
|---|---|---|
| 0:00 | Show the Send page | "Landed sends USDC to a bank account. Testnet, simulated bank." |
| 0:10 | Press **Get test tokens**, then **Get quote** | "Two providers were asked for signed quotes. Provider A pays first, B is ready as backup, and both pay the same naira." |
| 0:25 | **Send payout**; the live page opens | "The money is now locked in the contract. Provider A has 45 seconds." |
| 0:35 | Press **Kill provider A** (marked *Demo*) | "I just took Provider A offline." |
| 0:45 | Watch the countdown reach zero | "Nobody has to do anything. The deadline passes." |
| 1:05 | The timeline shows the penalty and **Provider B is taking over** | "A was charged a 2% penalty, paid in its mTBILL collateral. B takes over automatically." |
| 1:20 | B's proof appears; press **Yes, I got it** | "B paid the naira, the attestors checked the bank and signed, and the sender confirms." |
| 1:35 | Show **Settled** and open a transaction link | "B received the payment plus A's penalty. Every step is on Stellar testnet and checkable." |
| 1:50 | Close | "The provider failed. The payment didn't." |

Optional extras if there is time: the **From any wallet (deposit address)** option, and **Create a recipient passkey** (a recipient with no XLM confirms with a fingerprint; a sponsor pays the fee).

## What is real and what is mocked

| Real | Mocked |
|---|---|
| The Soroban contract and every rule in it; all token transfers on Stellar testnet | **The bank** (an in-process simulator) and **all naira**: no real money moves |
| Deposits, reserves, late penalties, fraud slashes, dispute bonds, insurance pool | **Exchange rates** (fixed mock values) and the **sender fee** (1%, minimum 0.05) |
| Ed25519 signed quotes and an M-of-N attestor quorum, verified on chain | **The mTBILL** token and its **oracle** (a hand-set mock price) |
| An independent keeper that anyone can run; idempotent provider sends that survive a restart | **KYC, licences, real providers**: none |
| Deposit addresses (`W…` muxed contract addresses), stray-deposit refunds | The demo **wallet** (a throwaway testnet key in the browser) |
| Passkey smart account and sponsored fees; a Smart Account Kit (OpenZeppelin) wallet paid for by a relayer (see limits) | **Provider delay**: providers wait 10 s before sending so a person can press Kill |
| Timelocked in-place contract upgrades; OpenZeppelin Ownable and Pausable (pinned to an unreleased commit) | All three **attestors run on one machine** with one operator |

## Proof you can check

All on Stellar **testnet**. Hashes for every transaction are in the linked files.

- **Final build (contract version 4): 22 of 22 scenarios passed**, including **10 of 10 repeated failovers** with two keepers running at once, and on-chain scenarios for OpenZeppelin pause and two-step ownership, a 2-of-3 multisig owning the contract, the 120% reserve for a Poor provider, and the repeat-claimant record. Contract `CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4`, upgraded in place from version 2 through 3 to 4. [docs/EVIDENCE.md](EVIDENCE.md)
- **Circle's testnet USDC instance: 9 of 9 scenarios passed**, contract `CC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JM2CH`. [docs/EVIDENCE-circle-usdc.md](EVIDENCE-circle-usdc.md). Upgraded in place to version 4 afterwards, with 4 more scenarios passing on it: [docs/EVIDENCE-circle-usdc-v4.md](EVIDENCE-circle-usdc-v4.md)
- **In-place upgrade**: one contract went from version 1 to 2 with its payouts and balances intact. [docs/EVIDENCE-upgrade.md](EVIDENCE-upgrade.md)
- **Clean-machine test**: a fresh clone, `npm install`, `npm run demo` and `npm run smoke` completed the failover with working explorer links. [docs/EVIDENCE-clean-machine.md](EVIDENCE-clean-machine.md)
- **Real-browser test**: `npm run ui-tour` drives the real web app in Chrome: passkey confirmation through a virtual WebAuthn authenticator, a failover with the Kill button at phone width, and a deposit-address payout.
- **Tests**: 117 contract tests (including randomised invariant tests that check token accounting exactly after every step) and 117 TypeScript tests. Rust and TypeScript are checked to hash and sign identically.

## Against the judging criteria

| Criterion | Where to look |
|---|---|
| **Working product** | One command starts everything; the headline scenario passed 10 of 10 times on testnet and again on a clean clone. |
| **Innovation** | Automatic backup delivery with the penalty funding the backup; a quorum of attestors; collateral in a tokenized T-bill; passkey confirmation with sponsored fees; deposit addresses. |
| **Market fit** | **OWNER:** add the findings from your five interviews about failed payouts (`docs/INTERVIEWS.md`), and any provider or integrator who agreed to a sandbox test. Without these the market-fit claim is untested. |
| **Code quality** | Small modules, 182 tests, exact-accounting invariants, golden vectors between Rust and TypeScript, and honest docs (`docs/TRUST.md`, `DECISIONS.md`). |

## Limits (say these out loud)

- Testnet and a simulated bank only. The attestors are trusted, and in the demo they share an operator. The arbiter and admin are single parties.
- The admin can upgrade the contract after a public timelock (60 s in the demo). That is the admin's biggest power; for real money it needs a multisig, a long delay and an audit. `docs/TRUST.md`.
- If the arbiter never answers a dispute, the provider wins (it holds a signed receipt). This favours providers and is disclosed.
- Penalties, windows and the 100% reserve are untested assumptions, not validated pricing.
- Passkeys are experimental: tested in real Chrome against a virtual authenticator, not on a physical fingerprint or face sensor. The passkey contract is unaudited.
- Built but not run with real credentials: the Paystack test-mode bank driver, OpenZeppelin Channels submission and CCTP funding from Arc, usable from the web app with the person's own EVM wallet (tested with a stand-in wallet, a fake attestation service and Circle's live interfaces only; no real transfer has run). No licensed payout partner has agreed to test. The T-bill is a mock.
- An independent audit and legal review are required before any real money.

## Links (OWNER)

- Source code: *(GitHub URL)*
- Demo video: *(URL)*
- Team: *(names and roles)*
- Screenshots: `docs/screenshots/` (desktop and 375 px phone: send, quote, live countdown, backup taking over, passkey confirmation, settled, providers, deposit address).

## How to run it (for judges)

```bash
git clone <repo> && cd landed
npm install
npm run demo        # http://localhost:4000 (about two minutes the first time)
npm run smoke       # in another terminal: replays the failover and prints explorer links
```

Needs Node 22.12 or newer and internet access. No Rust, wallet or faucet step.
