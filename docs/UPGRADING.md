# Upgrading the contract in place

Redeploying creates a new contract with a new address and an empty history. **Upgrading keeps the same contract**: its address, checks, checkers' deposits and balances all stay, and only the code changes.

## How

```bash
npm run build:contract      # builds the new WASM into artifacts/
npm run upgrade             # uploads it, announces it, waits out the timelock, executes it
```

`./landed` and `npm run setup` do the same automatically when `artifacts/landed.wasm` has changed since the saved deployment **and the new code stores its records the same way**. This happened for real during the build: the first testnet deployment was upgraded in place to the code that fixed the random draw (`DECISIONS.md`).

## Proof on testnet

The `upgrade` scenario (`npm run evidence`, recorded in `docs/EVIDENCE.md`) runs the timelock on the live contract: an account that is not the owner cannot announce; the owner announces; running it before the delay is refused; the owner cancels; announces again; waits out the delay; runs it; and an ordinary check then settles. The code it announces is **the code already running**, so nothing changes. It shows that the timelock is enforced, not that data survives a change of code.

**A real change of code in place, on the current deployment.** On 25 December 2026, after the private draw, location, appeals and the ID desk had been run on testnet, a small fix changed the code (a panel's own answer counts as settled at once) and the contract's version went from 2 to 3. The data layout did not change, so `npm run setup` upgraded the live contract `CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP` in place: it announced the new code ([`18f9d8ae2299…`](https://stellar.expert/explorer/testnet/tx/18f9d8ae229960ba367249043575ebf1761a215122c563cf8e1b7d6fa6977e0a), new code `7881747122c2…`), waited out the 60-second timelock, and ran it ([`c2925c3069d7…`](https://stellar.expert/explorer/testnet/tx/c2925c3069d7c1c22d34b2dce1c9f16653a3ea4430966cd33aa07ae417bbbf97)). The checks and deposits already on the contract were read afterwards ("version 2 -> 3; stored data is readable") and the scenarios that followed ran on the upgraded code. Earlier the same day the first deployment of this contract had changed its data layout, which is why that one needed a new contract instead (`DECISIONS.md`).

## When an upgrade is refused

Before anything is announced, both commands compare a fingerprint of the data types in the new code (every struct and union the contract declares, with its fields and their types) with the same fingerprint of the code that is deployed, read from the network.

- **Same fingerprint:** the upgrade goes ahead.
- **Different fingerprint:** new code would not be able to read the stored checks and checkers. `npm run upgrade` stops with an error. `npm run setup` deploys a **new contract** instead and says so: the simulated checkers take their free deposits out of the old contract, the services' databases are moved to a `retired-…` subfolder, and the accounts and the token are kept. The old contract stays on chain, untouched.

This also happened during the build: the rule that takes an absent checker off duty added a field to the stored `Checker` record, so it went out as a new contract.

A new contract loses the old one's checks, and any person who registered as a checker there has to register again (their deposit in the old contract is still theirs to withdraw, by calling that contract directly). That is acceptable for a testnet demo and nowhere else: with real money, write a migration.

The fingerprint cannot see storage keys (`DataKey`), because they are not part of the contract's interface. A change to a key's shape is yours to catch.

What `npm run upgrade` does:

1. uploads the new code (anyone can upload; it changes nothing by itself);
2. calls `propose_upgrade(hash)`. This is **public**: an event announces the hash and the earliest time it can run;
3. waits for the timelock (60 seconds in the demo; set `UPGRADE_DELAY_S` before the *first* deploy, days for real money);
4. calls `execute_upgrade`;
5. checks that the new code can still read the rules and the totals, and prints the version.

Cancel an announced upgrade with `npm run upgrade -- --cancel`. Go back by upgrading to the old WASM hash (printed as "previous code").

## Rules that keep it safe

- **Keep the stored data layout.** Adding a function, a view or logic is safe. Adding or removing a field of a stored type (`Check`, `Slot`, `Checker`, `Rules`, `Totals`, a `DataKey` variant) changes how old entries decode and **will break reading existing checks**. If you must change a stored type, write a migration or redeploy. The fingerprint check above catches every one of these except `DataKey`.
- **Bump `VERSION`** in `contracts/landed/src/lib.rs` when behaviour changes, so you can confirm which code is live (`version()`).
- **Run the whole test suite** (`npm run test`) and the testnet scenarios (`npm run evidence`) on the new build before announcing it. The Rust tests do not catch a transaction that writes an entry its simulation did not declare; only a testnet run does.
- Changing the constructor's arguments is fine for an upgrade (the constructor does not run again) but a fresh deploy needs them.
- The WASM's size limit is 128 KiB; the current build is about 50 KiB.

## Never upgrade the payout contract to this one

Until 24 December 2026 this repository held a different contract (the payout product, tag `payouts-v4`). It stores different data. `npm run setup` recognises a state folder from that product (it has no `"product": "checks"`) and sets it aside in a `payouts-state-…` subfolder, then deploys the check contract fresh. Do not point `npm run upgrade` at a payout deployment.

## What this means for trust

An upgrade can change any rule, including who can move money. The timelock gives everyone a window to see it coming and withdraw; the owner can cancel. For anything but a testnet demo:

1. make the owner a **multisig** account (below);
2. fix a **long delay at deployment** (days); it can only ever be made longer;
3. have every new build **audited** before it is announced.

See [TRUST.md](TRUST.md).

## Owning the contract with a multisig

The owner can be a contract account instead of one key. `npm run multisig -- adopt` deploys a 2-of-3 account (`contracts/multisig-account`), saves its keys to `.landed-checks/multisig.json` (git-ignored, testnet only) and moves ownership to it. After that, `propose_upgrade`, `execute_upgrade`, `pause` and every other owner call need two of the three signatures. `npm run multisig -- handback` returns ownership to the admin key; `npm run multisig` alone shows who owns the contract. The multisig account has a fixed signer set, no recovery and is not audited, and the demo keeps all three keys in one file.

Every start (`./landed`, `npm run setup`) checks who owns the contract. If a run was interrupted while a saved multisig account (or one of the demo's own accounts) held the ownership, the start hands it back to the admin key and unpauses the contract if it was left paused. If the owner is an account with no saved key, nothing can be done for that contract, so the start says so and deploys a new one, keeping the accounts and the token. A key file is never overwritten: an older one is kept as `multisig-<account>.json`. This was added after a contract was lost that way during the build (`DECISIONS.md`).
