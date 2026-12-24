# Decisions

Where this build departs from, or fills a gap in, the PRD. Newest decisions last within each section. Money rules (PRD sections 6 and 7) are unchanged.

## Differentiation check (the PRD's "owner task")

On 22 December 2026 I read the OpenAnchor repository (`ezekiel6262/openanchor`, HEAD pushed 2026-12-22 16:40 UTC): its README, `anchor-server/src/matching.ts`, `keeper.ts` and the escrow contract `contracts/escrow/src/lib.rs`. The escrow's public functions are `open_trade`, `accept`, `mark_sent`, `release`, `refund_after_deadline`, `freeze`, `resolve`. A trade has **one** agent; if that agent never pays, anyone can call `refund_after_deadline` and the user is refunded. A search of the contract and server for backup, fallback, reassign and failover found nothing. So OpenAnchor has bonds, escrow, disputes and refunds, but **no automatic backup delivery**. That is Landed's lead claim.

**DoraHacks builds search, 23 December 2026** (done by the owner, pasted in; I read titles and one-line descriptions only, not the code, and only the first page of each list):
- *off-ramp* (24 builds): none describes a backup provider or automatic failover. Closest: **AnchorVault** (Stellar/Soroban; routes liquidity providers to authorised off-ramp anchors), Dotpay (USDC escrow, off-ramp via Stellar), x402-Ramp, Zend, MicoPay. These are escrow or ramp products.
- *payout* (369 builds, mostly Stellar): arisan/savings circles, milestone escrow and split payouts. Overlaps in ideas only: **Relay** (recover interrupted payouts without paying a committed row twice, like our idempotent provider sends), **Windowproof** (finds when a payout can get stuck), **Verdict** (a unique deposit address per trader, like our `W...` addresses), **Locked Route** (cross-border escrow whose payout address cannot be redirected), Solidara (passkey claims).
- *anchor* (224 builds): OpenAnchor (reviewed above), Titian (peer-to-peer on-ramp with a zkTLS bank-transfer proof), and many projects that anchor hashes on Stellar.
- **Conclusion:** none of the listed blurbs describes a pre-chosen backup provider that takes over automatically and is paid from the first provider's penalty. That is a statement about descriptions, not a guarantee: a project could do it without saying so. 
- **AnchorVault reviewed (23 December 2026, repository `shriyashsoni/anchorvault`):** a liquidity-pool and credit-line protocol. Liquidity providers deposit into corridor pools; registered off-ramp anchors draw and repay liquidity against credit limits, with collateral locking, reputation and `offset_defaulted_debt` for defaults. Contract functions: `deposit`, `withdraw`, `draw_liquidity`, `repay_liquidity`, `register_anchor`, `adjust_credit_limit`, `offset_defaulted_debt` (pool) and `lock_collateral`, `release_collateral`, `slash_collateral`, `update_reputation` (registry). It has **no per-payout deadline, no pre-chosen backup provider and no failover**: it funds anchors, whereas Landed guarantees one payout. The two could be combined (an AnchorVault pool funding Landed providers' deposits) but neither does the other's job.

## Tooling and versions

- The committed `artifacts/landed.wasm` is reproducible: rebuilding it from this source with stellar-cli 30.1.0 gives SHA-256 `b129071c5d2c49864c5744ebde6fd3050d6ba0e89deeeb1b733bc2d1c6080880` (contract version 2), the same as the code the upgrade test installed on testnet.

- Rust 1.96.1, `soroban-sdk = "=30.1.0"` (pinned, `Cargo.lock` committed), Stellar CLI **30.1.0**, Node **22.17.0**, `@stellar/stellar-sdk` **17.5.0**.
- `soroban-sdk` 30 refuses a plain `cargo build` for a contract ("requires stellar-cli v30.0.0+"), so the WASM is built with `stellar contract build`. The built file is committed at `artifacts/landed.wasm` so the demo needs no Rust toolchain.
- Deployment and all other chain calls go through `@stellar/stellar-sdk` (`scripts/setup.ts`), not the CLI. This keeps `npm run demo` independent of the CLI.
- SDK 17 models XDR unions as classes with a `type` field (not `switch()`), so the transaction allowlist reads `fn.type` and `Address.fromScAddress`.
- SQLite is Node's built-in `node:sqlite` (Node 22), loaded via `createRequire` in `packages/shared/src/sqlite.ts` because Vite 5 does not recognise it as a built-in. It prints an `ExperimentalWarning`. No native build step.
- HTTP framework: Hono.
- OpenZeppelin Stellar Contracts: not used in version 1 and 2; used from version 3 for ownership and pausing. See "OpenZeppelin Stellar Contracts (version 3)" below.

## Contract

- `Payout` has three fields beyond the PRD struct: `receipt_hash` (the accepted proof's receipt hash), `primary_reserved` and `backup_reserved` (whether each provider still has this payout's reserve locked). They make reserve release exact and invariant-checkable.
- `get_totals()` returns a `Totals` struct: `deposits`, `active_funds`, `held_penalties`, `claimable`, `protocol_fees`, `insurance`. Their sum is exactly the token balance (invariant 1), which the tests check with equality after every call.
- `Rules` is validated: all windows greater than zero, every bps at most 10,000, **`reserve_bps >= max(late_penalty_bps, fraud_slash_bps)`** (so a reserve can always cover the penalty charged against it) and `0 < min_amount <= max_amount`.
- Penalties and slashes are `min(wanted, provider deposit)`. With valid rules the deposit always covers them; the cap only prevents a trap.
- `delivered` increments when a payout **settles**, not when proof is submitted.
- `report_bad_destination` also requires `paid_at` inside the attempt window. Returning A's held penalty also reverses A's `missed` count.
- `fail_over` and `refund_expired` are callable by anyone, with no auth, as the PRD requires.
- Quote and attestation signatures are verified with `ed25519_verify` over the 32-byte SHA-256 of the XDR. A bad signature traps (it is a host crypto failure, not a typed error); every other check returns a typed `Error`.
- TTL: every write extends persistent entries and the instance to 535,680 ledgers (about 31 days) when under 100,000.

## Services and API

- `POST /v1/quotes` **requires `sender`** (a Stellar `G...` account). The PRD example omits it, but the sender is signed into every quote, so quotes cannot be gathered without it. `POST /v1/payouts` then takes the `quote_id` and returns the unsigned `create_payout` transaction.
- Sender fee is a mock: 1% of the amount, never below 0.05. Provider rates are fixed mock values (A: 1,600.00 NGN per USDC, B: 1,590.00). Both are labelled as mock in the interface.
- Both quotes pay the same naira amount: the **lower** offer, as the PRD says.
- `POST /v1/transactions` relays only transactions that call the Landed contract or the demo token, or add a trustline to the demo token. It is not an open relay.
- Provider agents wait `PROVIDER_SEND_DELAY_S` (default 10 s) before sending naira. Without it the agent paid within about two seconds, before a person could press **Kill provider A**, and the recipient was then paid twice in the simulated bank (A's transfer was real, only its proof was missing). Real providers are not instant, so the delay is realistic, not a trick; it never shortens the 15-second safety check.
- "Kill provider A" stops the agent from quoting, sending and proving. It persists across restarts so tests can prove that, and `startStack` revives both providers when a demo starts.
- When two keepers race, the loser's transaction can pass simulation and still end `FAILED` on chain. The keeper re-reads the payout and treats that as success if the payout has moved on.
- The attestor reads off-chain terms from the API (`/internal/terms`, bearer token) and re-checks `SHA-256(salt + canonical JSON)` against the on-chain `terms_hash` before signing. Providers do the same before sending.
- Recipient details and salts are stored AES-256-GCM encrypted in the API's SQLite. The encryption key is in `.landed/state.json` (testnet demo only). Logs never contain recipient details.

## Demo

- Local demo token is a self-issued classic asset `tUSDC` with a Stellar Asset Contract. `npm run setup -- --circle` switches to Circle's testnet USDC but needs a manual faucet step (a web faucet), so it is **not** the one-command path. **I did not deploy or record the public Circle-USDC instance in this build.** That remains an owner task (see README, "Known limits").
- The demo wallet is a throwaway testnet keypair stored in the browser's `localStorage`, so a visitor can sign without an extension. This is clearly labelled and must never hold a real key.
- Every key in `.landed/state.json` is a throwaway testnet key. The file is gitignored (mode 0600).

## P1-a: deposit address per payout (built)

Built after the P0 acceptance checks passed, on a branch, and merged only once every P0 test and testnet scenario still passed.

- **Contract**: `Status` gains `AwaitingFunds` and `Cancelled`; `Rules` gains `funding_window`; `Payout` gains `deposit_id`, `funding_deadline` and `quotes_valid_until`. New functions: `create_deposit_payout`, `fund_from_deposit`, `cancel_unfunded`, `refund_stray`, plus views `get_deposit_payout`, `is_tx_used`, `get_unaccounted`. New signed messages `Funding` (`funded_v1`) and `Stray` (`stray_v1`) with golden vectors checked in Rust and TypeScript.
- Both providers' deposits are reserved **only when funding is accepted**, and the first provider's deadline starts at funding time.
- `fund_from_deposit` accepts a message only if: the attestor signed it, it matches the payout's deposit id and **exactly** `amount + fee`, the transaction hash was never used, the funding window and provider quotes are still open, and the contract holds **unaccounted** tokens of at least that amount (balance minus every bucket it accounts for). So even a perfectly signed message cannot spend deposits, live payouts, penalties, claims or fees. A test asserts exactly that.
- **Refund rules for wrong, late and duplicate deposits** (the PRD says to define these before coding): the attestor signs `stray_v1` for any deposit-address transfer that is not the one valid funding, and `refund_stray` sends it back to the payer, again only out of unaccounted tokens and once per transaction. A wrong amount, a deposit after the window or after cancellation, a second deposit after funding and a deposit to an unknown id are all refunded. A deposit younger than 8 seconds is never refunded, in case it is about to fund. If the refund transfer fails (for example no trustline) the amount becomes claimable, like any other payout.
- **Refunds go to the payer** (the `from` of the transfer). A payout's own refunds go to the account that created it (`sender`, who signs the creation and is signed into the quotes). That account is the refund account of record, which may differ from the wallet that pays the deposit address.
- The attestor reads the token's transfer events (`topics: [transfer, from, to]`, data map with `to_muxed_id`). The keeper, not the attestor, submits the funding and refund transactions, so the attestor key never needs XLM and anyone could run that role.
- A plain wallet transfer to a `W...` address does not run the contract. The contract is told about it only by the attestor's signed message. The attestor is therefore trusted for deposits too (see docs/TRUST.md); it can send back unaccounted tokens to an address of its choosing, but it can never touch accounted funds.
- A plain transfer to the contract's ordinary address (no deposit id) is **not** refunded automatically: the attestor only watches transfers that carry a mux id. Those tokens stay unaccounted until an operator signs a `stray_v1` for them. Do not send tokens to the contract's plain address.
- Functions that expect a plain address still reject `W...` addresses (the SDK's `assertNotMuxed`). The normal "pay from this wallet" path is kept as the fallback.
- `npm run demo` now updates the contract automatically when `artifacts/landed.wasm` changes: in place if the deployment is upgradeable, otherwise by redeploying (see the upgrade section).

## P2: several attestors (M-of-N)

- The contract stores an **attestor set and a threshold** (`set_attestors`, `get_attestors`; the constructor takes both). It replaces the single `attestor_key`/`set_attestor_key`.
- Every attested entry point (`submit_proof`, `report_bad_destination`, `fund_from_deposit`, `refund_stray`) now takes a **list of signatures, one slot per registered key**. An all-zero slot means "did not sign". Every non-zero slot must verify (a bad one traps), and at least `threshold` slots must be filled. Slot alignment plus a set with no duplicate keys means one key can never be counted twice; the set is limited to 10 keys and 1 <= threshold <= n.
- All attestors must sign **byte-identical content**, so the signed expiry is now deterministic (the payment time plus an hour for receipts, the deposit's ledger time plus an hour for fundings, a 10-minute bucket for stray refunds) instead of "now plus N".
- Each attestor is its own process with its own key and checks the bank and the chain independently. A shared collector (`packages/shared/src/quorum.ts`) asks all of them, keeps the largest group that signed the same message, and fills the slots. An attestor that is down just leaves its slot empty. The demo runs 2-of-3 (`ATTESTORS` and `ATTESTOR_THRESHOLD` change it).
- **Honest limit:** in the demo all three attestors run on one machine, read the same simulated bank and are run by the same person. That protects against one crashed or compromised *process*, not against a compromised operator or a lying bank. Real independence needs different operators and different bank evidence.

## P2: dispute bonds

- `Rules.dispute_bond_bps` (demo: 500 = 5% of the amount; 0 disables). Opening a dispute moves the bond from the disputer (sender or confirmer) into a new `bonds` bucket.
- **Upheld** (sender wins): the bond is returned. **Rejected** (provider wins): the bond goes to the provider, so a false dispute costs something. **Arbiter silent** (`resolve_timeout`): the bond is returned, because the arbiter's silence is not the disputer's fault (the provider still wins the payout, as before).
- The bond is tracked per payout (`bond`, `bond_holder`) and in `Totals.bonds`, and is part of the exact accounting invariant.

## P1-c: mock T-bill collateral

- `set_tbill(token, oracle, haircut_bps, max_age)` (admin) enables a second collateral token. A provider posts it with `deposit_tbill` and withdraws the unreserved part with `withdraw_tbill`. USDC deposits are untouched.
- **Valuation:** a T-bill counts at `haircut` (95%) of the oracle price. The reserve for a payout is the T-bill units whose haircut value covers the usual 100% reserve (rounded up). The oracle is a mock contract (`contracts/mock-oracle`) whose price is set by hand; in the demo the API refreshes it every two minutes. It is NOT a real price feed.
- **Collateral choice:** a provider's free USDC is used first and needs no oracle. T-bills are used only when USDC is not enough.
- **Stale prices:** reserving T-bills with a price older than `max_age` (or a non-positive price) is refused. The price used is **stored in the payout**, so later steps (penalty, refund, settlement) never need the oracle: a stale or broken oracle can never block a failover or a refund.
- **Penalties in the same token:** a late penalty or fraud slash is taken from the token the provider posted, converted at the stored price (no haircut: penalties are paid at face value), capped at what it holds. A penalty held for the backup, a refund to the sender, or a bonus to the backup is therefore paid in T-bills. If a recipient cannot receive T-bills (no trustline), the amount becomes a claimable T-bill balance, like USDC. Fraud slashes go to a separate T-bill insurance pool.
- The T-bill token has its own exact accounting: its balance equals deposits + held penalties + claimable + insurance, checked after every step of a randomised test that mixes in T-bill collateral, oracle moves and stale prices.
- The demo gives provider A T-bill collateral only (320 mTBILL) and provider B USDC only, so one failover shows both. Anyone who can be paid a T-bill penalty (provider B, the sender) needs a trustline to the mTBILL asset; setup creates them.
- It does not claim to earn yield and is not a real tokenized treasury.

## P1-b: passkey confirmation and sponsored fees

- **What exists:** `contracts/passkey-account` is a smart account controlled by one passkey (WebAuthn, ES256 / P-256). Its `__check_auth` accepts an authorisation only if the signed `clientDataJSON` carries that exact authorisation payload as its challenge, the authenticator reports user presence, and the P-256 signature over `authenticatorData || SHA-256(clientDataJSON)` verifies. Replays for a different payload, a lying challenge, a missing presence flag, a wrong key and tampered bytes are all rejected (8 tests). Set such an account as a payout's `confirmer` and the recipient can confirm; the Landed contract needed no change because `confirmer` is any address.
- **Sponsored fees:** `POST /v1/sponsored/prepare` and `/submit`. The API's **sponsor account is the transaction source and pays the fee**; the recipient's account only signs the Soroban authorisation. The endpoint will only sponsor `confirm_received` on the Landed contract, and the signed payload is bound to that exact call.
- **Proven on testnet** with a *software* authenticator that produces the same bytes a real one does: a passkey account holding no XLM confirmed a payout and the sponsor paid the fee. The web app has the matching WebAuthn code (creating a passkey, signing the payload), with the DER-to-raw and low-s conversions unit tested.
- **First version did not use** the PRD's **Smart Account Kit** and **OpenZeppelin Relayer**; both were added later, see "Built on 23 December 2026" below. They need external services and a real authenticator to verify, neither of which I could run here, and the PRD itself flags them as unaudited. The passkey contract and the sponsor technique are my own small equivalents. **The browser's `navigator.credentials` calls HAVE been run in a real Chrome against Chrome's virtual (software) WebAuthn authenticator** (`npm run ui-tour`: the app creates a passkey, deploys the account, and the passkey confirms a payout on testnet), but **not on a physical fingerprint or face sensor**, so the UI keeps the feature labelled experimental.
- The passkey account does not check the relying-party id hash or the origin, has a single key and no recovery, and is not audited. Testnet only.

## Built on 23 December 2026, after the first "not built" list

These four were first left out because they needed outside services. Each was then built as far as can be verified from here. What was run, and what was not:

- **Smart Account Kit and a relayer (done, run end to end).** The web app can create a recipient wallet with Smart Account Kit (OpenZeppelin smart accounts, WebAuthn passkeys). It is an alternative to this project's own passkey account: the contract only needs a `C...` confirmer, so no contract change was needed. The confirmation is signed with the passkey and submitted through a relayer (`POST /v1/relayed/prepare` and `/submit`; only `confirm_received` on this contract is allowed). `npm run ui-tour` runs it in real Chrome against a virtual authenticator, with the kit's public testnet relayer proxy deploying the wallet, and with the API submitting through the same proxy (`RELAYER_URL`). The fee payer on chain was a relayer channel account, not our sponsor. **Not run:** a physical fingerprint sensor, or the kit on mainnet. The kit, its relayer proxy and the verifier contracts are run by others and unaudited; the proxy is a public testnet service that could change or limit use.
- **OpenZeppelin Channels (done, tested with a fake client).** With `CHANNELS_API_KEY` the API submits through OpenZeppelin's managed Channels service instead of a proxy or its own sponsor account (`services/api/src/relayer.ts`). **Not run against the real Channels service**, because that needs a key (free, see `docs/CREDENTIALS.md`). The wiring follows OpenZeppelin's guide and is unit tested with a fake client.
- **A real provider sandbox (done, tested with a fake server).** `LANDED_BANK=paystack` swaps the simulated bank for Paystack's TEST-mode transfer API in both providers and attestors (`packages/shared/src/bank.ts`). Only `sk_test_` keys are accepted. Paystack has one merchant, so the sending provider is written into the transfer's `reason` and read back by the attestor, which still checks it against the chain. `npm run fake-paystack` is a local stand-in with the documented request shapes; the full failover settled on testnet through the driver against it. **Not run against Paystack itself** (needs your test key). Unknowns until you do: whether your test account asks for an OTP on transfers (turn "confirm transfers" off in the dashboard), and whether Paystack's verify response carries `recipient.details` as assumed. Paystack is a sandbox of a payment company, not a licensed payout partner agreeing to work with this project.
- **CCTP deposits (built for the browser and the command line; no real transfer has run).** On the Circle-USDC instance the Send page has a "Bridge from Arc" card. The person's own EVM wallet (MetaMask or any EIP-1193 wallet) signs two Arc Testnet transactions, `approve` then `depositForBurnWithHook`, so no private key reaches the app or the server. The API then fetches Circle's attestation for the burn (`GET /v1/cctp/attestation`, so the browser makes no cross-origin call) and submits `mint_and_forward` on Circle's Stellar forwarder, paying that fee from its sponsor account so the recipient needs no XLM (`POST /v1/cctp/mint`; only that one call on that one contract is relayed, and it pays the recipient named inside the burn, so relaying cannot redirect funds). The same call builder (`buildBurnCall`) serves the card and `npm run cctp:in`. A pending burn is remembered in the browser, so a reload or a slow attestation can be resumed. **Verified:** the hook-data layout against Circle's documentation; that the live testnet forwarder has `mint_and_forward(bytes, bytes)`; unit tests that decode the exact calldata (the forwarder is both `mintRecipient` and `destinationCaller`, the recipient appears only in the hook data); and a real-Chrome test (`npm run ui-tour -- --only cctp`) with a STAND-IN EVM wallet and a FAKE of Circle's attestation service, which checks the card asks the wallet for exactly those two transactions and carries the attestation to the API, whose real call to Circle's forwarder is refused because the fake message is not a real one. **Not verified:** a real burn on Arc, a real attestation, and a successful mint. That needs an EVM wallet holding Arc Testnet USDC (faucet.circle.com) and about the length of a standard attestation. **Not done:** paying a Landed deposit address (`W...`) directly. Circle documents G, C and M recipients only, and a wrong recipient loses the funds permanently, so CCTP funds the sender's wallet and the sender then uses Landed as usual.

## Still not done

- **A licensed payout partner who agrees to a test.** That is a business step, not code.
- **CCTP straight into a deposit address.** Circle documents only G, C and M recipients for its forwarder, and a wrong recipient loses the funds for good. I cannot verify a muxed-contract (`W...`) recipient without a funded cross-chain transfer, so I did not build it. CCTP funds the sender's wallet instead (see above).
- **An independent audit, and a hardened multisig.** The demo multisig has a fixed 2-of-3 signer set, no spending policy and no recovery; see "Multisig owner" below.

## OpenZeppelin Stellar Contracts (version 3, 23 December 2026)

The contract now uses OpenZeppelin's **Ownable** (two-step ownership) and **Pausable** (`stellar-access` and `stellar-contract-utils`) instead of this project's own admin-transfer and pause code.

- **The catch, stated plainly: the dependency is pinned to an UNRELEASED commit.** No released version supports soroban-sdk 30: crates.io 0.8.0 and the tags v0.8.0 and v0.9.0-rc.1 all need soroban-sdk 28, and Landed needs 30 (stellar-cli 30, Protocol 30 muxed contract addresses). OpenZeppelin's main branch moved to SDK 30 on 14 December 2026 (commit `a3725b8`, "Bump soroban-sdk to 30.0.0"), so `Cargo.toml` pins that exact commit as a git dependency. OpenZeppelin's published audits cover releases, **not this commit**; I did not diff it against v0.8.0 line by line. Before any real money, move to the first release that supports SDK 30 and re-check this. It still resolves to one soroban-sdk (30.1.0).
- **What changed for callers:**
  - `pause(caller)` and `unpause(caller)` take the owner as an argument and refuse to pause twice or unpause when not paused (OpenZeppelin errors 1000/1001). `paused()` is OpenZeppelin's view; `is_paused()` is kept.
  - `propose_admin` and `accept_admin` are replaced by `transfer_ownership(new_owner, live_until_ledger)` and `accept_ownership()`. An offer **expires** at `live_until_ledger`. `get_owner()` is new; `get_admin()` is kept and returns the owner.
  - `renounce_ownership` is **disabled** (error 47). Renouncing would leave nobody able to upgrade, pause or withdraw fees, and would strand the upgrade timelock.
  - New error codes 46 to 48. `NoPendingAdmin` (26) is no longer returned.
- **Same behaviour as before:** pausing blocks only `create_payout`, `deposit` and `deposit_tbill`; failover, proofs, settlement, refunds, disputes and withdrawals still work while paused (proved on chain, see `docs/EVIDENCE.md`).
- **Upgrading an existing deployment:** version 1 and 2 kept the admin under `DataKey::Admin`. After `execute_upgrade`, the contract still works with that legacy admin, and `migrate_to_openzeppelin()` (legacy admin signs, once) moves it into OpenZeppelin's owner storage. `npm run upgrade` and the demo's automatic upgrade run it for you. A pending legacy admin offer is dropped. The pause flag needs no move: the old `DataKey::Paused` and OpenZeppelin's `PausableStorageKey::Paused` encode to the same storage key, so a paused contract stays paused across the upgrade (a test pins this; I first got it wrong and a test caught it).
- **Proven on testnet:** the saved deployment (`CBHI4MBZ…74Z4`) was upgraded in place from version 2 to 3 through the 60 s timelock, migrated, and then passed the `ownership` scenario: pause blocks a new payout (contract error #1) while the live payout still settles, a non-owner cannot pause (#48), renounce is refused (#47), ownership moves in two steps and back.
- **Not used:** OpenZeppelin's `upgradeable` helper (this project's timelocked upgrade is stricter: announce, public delay, then execute), access-control roles (one admin and one arbiter are enough for the demo), and the other modules.
- **Cost:** the contract grew from 59.9 KB to 65.5 KB of WASM (limit 128 KB).

## Contract version 4 (23 December 2026)

Three changes, each tested in Rust, run on testnet after an in-place upgrade of the saved deployment from version 3, and covered by the final evidence run. The contract WASM is now `dfc8218ab64322cb3e5086b1af3906911c0859b8bad245fe8e1bd6c5244318e0` (68.9 KB, rebuilt twice with the same hash).

### 1. Poor providers reserve 120% (owner-approved option: "raise only for Poor")
- **The rule:** the reserve per payout is the rules' `reserve_bps` (100%) for Good, Fair and New providers and **120%** for a provider rated Poor (below a score of 70 after at least 5 jobs). Senders are never less covered than before. It was the owner's choice among three options; the other two (discount Good providers to 90%, or no change) were not built.
- **The rating is computed on chain** from the provider's own counters, with the same formula as the API (a test compares them over a grid). `get_reliability(provider)`, `get_reserve_bps(provider)` and `get_payout_reserve_bps(payout)` are new views. At quote time the API asks the contract what each provider must reserve, so it never offers a provider that cannot cover its own reserve.
- **Storage compatibility:** the reserve actually taken is kept in a separate key (`ReserveBps`), not as a new field of the stored `Payout`, because adding a field would make payouts made by older versions unreadable after an in-place upgrade. A payout without the key (made by version 1 to 3) falls back to the rule, as before. A reserve is released at exactly the amount taken, even if the provider's rating changes mid-payout (tested), and the exact token-accounting invariant still holds in the randomised tests.
- **Seen on testnet:** Provider A (rated Poor after the Kill-button runs) reserved 120% and Provider B (Fair) 100% (`docs/EVIDENCE.md`, "reserve taken").
- **Limit:** the demo providers' ratings come from simulated runs. The 120% is a starting assumption, not validated pricing.

### 2. Repeat-claimant record (informational, moves no money)
- **What:** the contract keeps, per address, how many disputes it opened and how many the arbiter rejected or upheld (`get_claimant`, `is_flagged_claimant`). An address is flagged as a **repeat claimant** with at least 2 rejected disputes making up at least half of those it opened. The payout page shows the record to the arbiter and the user.
- **What it does not do:** it does not change bonds, fees, deposits or who wins. The dispute bond (which a rejected claimant already forfeits) is the money consequence; the flag only makes the pattern visible, as the PRD's risk table asked ("flag repeat offenders").
- **Limits:** only disputes opened from version 4 on are recorded; an arbiter that stays silent counts as opened but neither rejected nor upheld; one person using many addresses is not caught.

### 3. Multisig owner (`contracts/multisig-account`)
- **What:** an M-of-N ed25519 account contract that can own the Landed contract, so upgrading, pausing, changing rules and withdrawing fees need M keys instead of one. The signer set and threshold are **fixed at deployment** (up to 10 signers); to change them, deploy a new account and move ownership to it (two steps). WASM `70c88949909a86470fc0478d6148042cd6a1b904f0fa19b5a99f24ce4a664bd9` (5.3 KB).
- **Use:** `npm run multisig -- adopt` deploys a 2-of-3 account, saves its keys to `.landed/multisig.json` (git-ignored, testnet secrets, saved BEFORE ownership moves) and hands it ownership; `handback` returns ownership to the admin key; `status` shows who owns the contract.
- **Proven on testnet:** the `multisig` scenario deploys the account, moves ownership to it (admin offers, the account accepts with 2 signatures), shows that one key, a repeated key and the old admin key are all refused, pauses and unpauses with two different pairs of keys, and hands ownership back. Seven Rust tests cover the signature rules (two distinct keys needed, a key counted once, unknown keys, replays, bad setups).
- **Limits, stated plainly:** NOT AUDITED. It authorises any call its signers agree on (no spending policy). No recovery: lose M keys and the contract is stranded, which is why the keys are saved and why `handback` exists. The demo keys sit in one file on one machine, so the demo multisig is NOT real separation of duties; a real one needs keys held by different people on different devices, a longer upgrade timelock, and an audit. A rejected authorisation shows up from the host as `Error(Auth, InvalidAction)` rather than the account's own error code (the Rust tests check the specific code).

## Timelocked upgrade (owner-requested change to the PRD)

The PRD says the v1 contract has no upgrade function, which keeps users from having to trust the admin with the code. The owner asked for upgradeability so a deployment such as the Circle-USDC instance can be updated without a redeploy and a new faucet round, so this reverses that line. To keep it from being an instant backdoor it is **timelocked**: `propose_upgrade(wasm_hash)` announces it (event `upgrade_proposed`), `execute_upgrade` works only after the delay, `cancel_upgrade` withdraws it, and `raise_upgrade_delay` can only lengthen the delay. The delay is fixed in the constructor (demo 60 s; use days for real money). A multisig admin needs no code: make the admin a Stellar multisig account.

- This is the largest power the admin has; the PRD's own safer route (a multisig plus a longer timelock, after an audit) is what a real deployment should use. `docs/TRUST.md` says so.
- New code must keep the stored data layout. `npm run upgrade` verifies the new code can still read rules, totals and the attestor set after executing. To go back, announce the old WASM hash again (it takes another delay). A `version()` view tells you which code is live.
- Deployments made before this change have no upgrade function and cannot gain one: they need a final redeploy.
- Tests: announce, wait, execute (the contract address then runs different code and the stored data is still there), cancel, delay can only grow, admin-only.
- Proven on testnet (`docs/EVIDENCE-upgrade.md`).

## Not built (see above)

- No other contract changes were made.

## Public reliability score (23 December 2026)

- **What it is:** each provider gets a 0 to 100 score on the Providers page and in `GET /v1/providers`, computed as `(delivered + 1) / (delivered + missed + disputes lost + 2)`. A provider with no history scores 50 and shows as "New" until it has 5 jobs; then 90 and up is Good, 70 to 89 Fair, below 70 Poor.
- **Source:** only the counters the contract already keeps, so anyone can recompute it. It needs no contract change and no upgrade.
- **What it sets (approved by the owner, 23 December 2026): the sender fee, nothing else.** The fee follows the MAIN provider's label: Good 0.8%, Fair 1%, New 1%, Poor 1.5%, never below 0.05. It is worked out in the API when the quote is made, and both signed quotes carry the same fee. The contract takes the fee as given (it only checks it is not negative and caps the protocol's cut at 0.2%), so **no contract change or upgrade was needed**. The 100% deposit reserve, penalties and slashes are unchanged, so refunds and penalties stay fully covered.
- **Tie-break:** when two providers offer the same naira, the higher score is named main provider. Otherwise the best naira offer is still main, so a Poor provider with a better rate can be main and cost the sender 1.5%.
- **Deposits:** see "Contract version 4" above. Deposits are never reduced for good scores (that would weaken the cover for senders); they are only raised for Poor providers.
- **Limits:** the counters are lifetime totals with no weighting for job size or recency, and the demo providers are simulated, so Provider A's low score comes from the Kill button, not from real failures, so on the demo A's quotes often cost 1.5%.

## Web design: the Glassbox design system (24 December 2026)

The web app now uses the Glassbox design system (from `~/glassbox/web/src/app/globals.css` and `docs/design/mobile-design-system.html`) instead of its own light/dark palette:

- Dark only. Tokens copied as they are: four surfaces (`bg-0` to `bg-3`), three text tones, one blue action colour, and colours that carry meaning: sage for done, amber for attention, red for stopped, gold for chain and simulated details. No shadows.
- DM Sans for reading and Space Mono for amounts, addresses and labels, self-hosted in `apps/web/public/fonts` (SIL Open Font License, same files as Glassbox). The page fetches nothing from Google.
- The Glassbox shell: a sidebar that collapses to a rail on desktop and becomes a drawer on phones, a top bar with a gold "Testnet · simulated bank" pill, and a rounded content frame.
- Glassbox components: panels, mono labels, rows (label left, mono value right), a hero amount with a grey fraction, segments, badges and status lines (always an icon and a word), notices, evidence wells and tables.
- Demo-only controls (Kill provider, simulated deposit payment) use the gold "simulated" tone, never the blue action colour, so they can't be mistaken for real actions.

Only the presentation changed. Button labels, the flows and the API are the same, so `npm run ui-tour` still drives the app unchanged.

## Senders sign in and sign with passkeys (24 December 2026)

The owner asked that senders log in and authenticate with passkeys. The browser-held demo key is no longer the sender's identity.

- **Account.** Creating an account makes a discoverable passkey (ES256) and the sponsor deploys `contracts/passkey-account` with the passkey's public key. The deploy salt is `SHA-256("landed.passkey-account.v1:" + credential id)`, so the address is known from the credential id alone (`passkeyAccountAddress`). Signing in on another device with a synced passkey finds the same account; the server stores nothing.
- **Sign-in.** `POST /v1/passkeys/challenge` issues a one-use challenge (5 minutes). `POST /v1/passkeys/login` takes the WebAuthn assertion, derives the account from the credential id, reads the public key from the account on chain and verifies the signature (type `webauthn.get`, the issued challenge, user present). A passkey can only open the account it controls. Sign-in moves no money and creates no server session: the browser keeps the account address, and every action still needs a passkey signature on chain.
- **Signing.** `POST /v1/sponsored/prepare` now builds `create_payout` / `create_deposit_payout`, `confirm_received`, `open_dispute` and the demo deposit payment for a passkey caller. The passkey signs the Soroban authorisation; the sponsor is the transaction source and pays. The sponsor only submits a host function this API prepared in the last 10 minutes (remembered by hash), so it cannot be made to pay for an arbitrary call. The contract did not change: `sender.require_auth()` accepts a smart account the same way as a key.
- **Funding.** A passkey account holds the token without a trustline. The demo faucet sends it test tokens with a token-contract `transfer` from the issuer.
- **Fallback.** Under the passkey buttons, a small "No passkey on this device? Continue with a demo key" link uses a throwaway testnet key, labelled "Demo key" everywhere. Owner's decision: a judge on a computer with no passkey (common on desktop Linux) must still reach the Kill provider A demo, which is the PRD's P0 done check.
- **Limits.** The passkey account is not audited, has one key and no recovery, and its `__check_auth` does not check the relying-party id or origin (sign-in does not either). Tested with Chrome's virtual authenticator and a software passkey on testnet, not with a physical sensor.

## Landing page (24 December 2026)

`#/` is now a landing page in the Glassbox landing style (`apps/web/src/Landing.tsx`, `landing.css`): the pitch, an interactive example of a failover, how it works, the contract's guarantees, live numbers read from the contract, the Stellar pieces used, and what is simulated. The app itself starts at `#/send`.
