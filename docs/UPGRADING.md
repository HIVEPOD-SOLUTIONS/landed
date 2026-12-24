# Upgrading the contract in place

Redeploying creates a new contract with new addresses and an empty history. **Upgrading keeps the same contract**: its address, payouts, provider deposits and balances all stay, and only the code changes.

## How

```bash
npm run build:contract      # builds the new WASM into artifacts/
npm run upgrade             # uploads it, announces it, waits out the timelock, executes it
```

For another deployment, point at its state first, for example the Circle one:

```bash
export LANDED_STATE_DIR=$PWD/.landed-circle
npm run upgrade
```

`npm run demo` and `npm run setup` do the same automatically when `artifacts/landed.wasm` has changed and the saved deployment is upgradeable.

What `npm run upgrade` does:

1. uploads the new code (anyone can upload; it changes nothing by itself);
2. calls `propose_upgrade(hash)`. This is **public**: an event announces the hash and the earliest time it can run;
3. waits for the timelock (60 seconds in the demo; set `UPGRADE_DELAY_S` before the *first* deploy, days for real money);
4. calls `execute_upgrade`;
5. checks that the new code can still read the rules, totals and attestor set, and prints the version.
6. **From version 3 to 4:** nothing to migrate. The new state (the reserve taken per payout, and the claimant records) is written under new keys, so payouts made by older versions stay readable and release exactly what they reserved.
7. **From version 2 to 3 only:** runs `migrate_to_openzeppelin`, a one-time call the legacy admin signs, which moves the admin into OpenZeppelin's owner storage (see `DECISIONS.md`). Until it runs, the contract still accepts its legacy admin, so nothing is locked in between. The pause flag carries over by itself.

Cancel an announced upgrade with `npm run upgrade -- --cancel`. Go back by upgrading to the old WASM hash (printed as "previous code").

## Rules that keep it safe

- **Keep the stored data layout.** Adding a function, a view or logic is safe. Adding or removing a field of a stored type (`Payout`, `Provider`, `Rules`, `Totals`, `TbillConfig`, a `DataKey` variant) changes how old entries decode and **will break reading existing payouts**. If you must change a stored type, write a migration or redeploy.
- **Bump `VERSION`** in `contracts/landed/src/lib.rs` when behaviour changes, so you can confirm which code is live (`version()`).
- **Run the whole test suite** (`npm run test`) and the testnet scenarios (`npm run evidence`) on the new build before announcing it.
- Changing the constructor's arguments is fine for an upgrade (the constructor does not run again) but a fresh deploy needs them.
- The WASM's size limit is 128 KiB; the current build is about 60 KiB.

## What this means for trust

An upgrade can change any rule, including who can move funds. The timelock gives everyone a window to see it coming and leave; the admin can cancel. For anything but a testnet demo:

1. make the admin a **multisig** Stellar account (no code change: the contract only asks the admin to authorise);
2. fix a **long delay at deployment** (days); it can only ever be made longer;
3. have every new build **audited** before it is announced.

See [TRUST.md](TRUST.md).

## Contracts deployed before upgrades existed

They have no `propose_upgrade` and cannot get one. `npm run upgrade` says so; they need one last redeploy (which then becomes upgradeable). The self-issued demo redeploys itself on `npm run demo`; the Circle-USDC instance needs the faucet once more.


## Owning the contract with a multisig

The owner can be a contract account instead of one key. `npm run multisig -- adopt` deploys a 2-of-3 account (`contracts/multisig-account`), saves its keys to `.landed/multisig.json` (git-ignored, testnet only) and moves ownership to it. After that, `propose_upgrade`, `execute_upgrade`, `pause` and every other owner call need two of the three signatures. `npm run multisig -- handback` returns ownership to the admin key; `npm run multisig` alone shows who owns the contract. Details and limits (fixed signer set, no recovery, unaudited, demo keys in one file): `DECISIONS.md`, "Multisig owner".
