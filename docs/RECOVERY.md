# Getting an account back

**Status.** Built, tested and run on testnet. A new passkey account can hold up to five passkeys and an offline **recovery code**, and a person who lost every passkey can get **the same account** back (same address, same balance, same deposit, same identity). Accounts made **before 26 December 2026** have one passkey and no recovery, and they cannot be changed: a deployed contract has no way to add one. Nothing here has been run on a real phone or with a real sync provider (see the end).

Stellar **testnet** only. The code is not audited.

## Why it has to be built into the account

Landed never holds anyone's key, so there is nobody to reset a password. The owner, the ID desk and whoever runs the server cannot move an account's money or change who controls it. That is the point of the design, and it is why losing the passkey used to end an account. So recovery has to live in the account itself, as a rule the account enforces, with no one's permission needed.

## What a person gets

Three layers. Use any of them, or all.

1. **Backup passkeys.** An account holds up to **five** passkeys. Any of them can do anything the account can do, including adding or removing another. Add a second device or a security key while the first still works: **Your account → Recovery → Add a backup passkey** (two taps: the device makes the passkey, then the passkey in use adds it).
2. **A recovery code.** A line of text made **in your browser** when the account is made, shown once, to copy, print or download. It is an ed25519 secret; the account stores only its public half. It can do **one thing**: start a recovery. It cannot move money, add a passkey or change a setting.
3. **A waiting time, and a way to cancel.** A recovery started with the code takes effect only after a wait (**120 seconds** on the demo, **two days** on a server that sets nothing: `RECOVERY_DELAY_S`). Until then any passkey of the account can cancel it. When the wait is over anyone may finish it (the server does so by itself), and the new passkey **replaces every other passkey**. The recovery code is then used up: the account has none until its owner makes a new one.

### If you lost every passkey

On the sign-in page press **Lost your passkey?**, paste the recovery code (the whole line, or the whole saved file), press **Check my code**, then **Make a passkey here and start the recovery**. This device makes a new passkey and the code (signing in the browser, no passkey needed) starts the recovery. You can close the page: it finishes by itself. Afterwards press **Sign in with a passkey**. The first thing to do is make a new recovery code in **Your account → Recovery**.

### If you still have a passkey and someone else starts a recovery

**Your account → Recovery** shows **A recovery is waiting** with a countdown and **Cancel the recovery**. If the recovery was started through this site you also get a message in the bell, and a push if notifications are on, whatever your switches say. Cancelling does not use up the code; if you think the code leaked, make a new one (that also stops any recovery already waiting).

### Demo keys

A demo key is a throwaway testnet secret kept in the browser. **Your account → Back up this key** shows it to copy; **Restore a saved key** puts it back, here or in another browser.

## How it works

`contracts/passkey-account-v2` (`artifacts/passkey_account_v2.wasm`) is a separate contract from the first account (`contracts/passkey-account`, unchanged and still used by the accounts already made). Both are found the same way, so nothing about signing in or acting changed for an old account.

| Call | Who may authorise it | What it does |
|---|---|---|
| `__check_auth` | | A **passkey** signature (it names which of the account's passkeys signed) is accepted for anything. A **recovery** signature is accepted only when the whole authorisation is exactly one call, `start_recovery` on this account. |
| `add_signer`, `remove_signer` | a passkey | Up to five passkeys; the last one cannot be removed; no duplicates. |
| `set_recovery` | a passkey | Sets, replaces or removes the recovery key and its waiting time (at least 60 seconds). It also cancels any recovery already waiting. |
| `start_recovery(new passkey)` | the recovery code (or a passkey) | Records the new passkey and the time it can take effect. |
| `cancel_recovery` | a passkey | Throws a waiting recovery away. |
| `finish_recovery` | anyone, after the time | Replaces every passkey with the new one and clears the recovery key. |
| `status`, `signers`, `recovery`, `pending`, `version` | (reads) | |

The account address does not change, so everything held under it stays: its balance, a checker's deposit, a reliability record, the ID desk's identity statement. (A lost account without recovery used to leave its NIN bound to it for good, because the contract never releases an identity. A recovered account keeps it, so that case does not arise.)

**Finding the account again.** The first passkey's account address is fixed by its credential id, as before. A passkey added later (a backup, or the one a recovery makes) is created with a **WebAuthn user handle** that is the account's address plus seven random bytes (so two passkeys on one device never replace each other). At sign-in the passkey returns it and the server reads that account. The server checks the signature against a key the account holds on chain, so a wrong handle only fails. **Landed keeps no list of accounts.** A lost database loses no one's access.

**The API** (`services/api/src/accounts.ts`, routes in `app.ts`): `POST /v1/passkeys/register` (optionally with `recovery_key`, the public half), `POST /v1/passkeys/login` (optionally with `user_handle`), `GET /v1/accounts/:account` (passkey ids, whether a recovery key is set, any pending recovery), `POST /v1/accounts/:account/prepare` (add or remove a passkey, set or cancel the recovery code, start a recovery; then send with `POST /v1/sponsored/submit` like any action) and `POST /v1/accounts/:account/finish-recovery`. A timer in the API finishes recoveries whose time has come (`recoveries` table), so nobody has to keep a page open; the manual call covers a server that was down.

**The web app:** the recovery code card (`RecoveryCodeCard.tsx`), the Recovery card in Your account (`RecoveryCard.tsx`), "Lost your passkey?" (`RecoverAccount.tsx`), and the logic without screens (`recovery.ts`). The code format and the signature layouts both sides must agree on are `packages/shared/src/recovery.ts`.

## What it does not do

- **The recovery code is a bearer secret.** Whoever holds it can start a recovery. The waiting time and the cancel are all that stand in the way, and they only help someone who still has a passkey and notices in time. A person who lost every passkey **cannot cancel** a thief's recovery, because they have nothing to cancel with: whoever holds the code wins. Keep it private, and if it may have leaked while you still have a passkey, make a new one.
- **Without a backup passkey and without the code, nothing helps.** Landed cannot.
- **Old accounts cannot be given recovery.** Make a new account, move what you want to keep (test tokens are free), and stop using the old one.
- **A sealed answer is not recovered.** A checker's sealed answer lives on the device that sealed it until it is opened. If that device is lost before then, the answer cannot be opened and counts as never opened (the stake penalty). A recovered account can be picked again and answer again.
- **It trusts this site's own page.** The recovery key is made in your browser and its public half goes to the server, which puts it on the account. A server that swapped it for its own would hold a recovery code for your account. That is the same trust as the rest of the web page (it could equally serve code that steals a passkey signature). The account shows no fingerprint of its recovery key yet.
- **The account contract is not audited**, and it does not check the website's origin (the browser does that for a passkey). The waiting time uses the ledger's clock, which can be a few seconds behind this server's.
- **A started recovery is only noticed by this site if it went through it.** One started straight on the chain, with a recovery code and any other fee payer, is not announced in the bell. **Your account** reads the chain, so it still shows it.

## Settings

`RECOVERY_DELAY_S`: the waiting time in whole seconds, 60 to 2,592,000 (30 days). Left out: 120 on the demo (the image runs as the demo), two days otherwise. A value the API cannot use stops it from starting. It is fixed **per account when the recovery code is set**, so changing it affects accounts made or re-coded afterwards. `deploy/check-env.sh` checks it and `deploy/vm.env.example` has it.

## What was run

**26 December 2026, on testnet:**

- **The contract.** `cargo test -p passkey-account-v2`: 21 tests. Each of the checks the first account made (the challenge, user presence, short data, a replayed or tampered signature, another key), a passkey the account does not have, up to five passkeys and no more, no duplicates, the last passkey kept; a recovery that waits, then replaces every passkey and clears the code; one cancelled by a passkey; one stopped by a new recovery code; the recovery code accepted for `start_recovery` and refused for anything else, for a bundle of calls, for a call on another contract and when no recovery key is set; a replaced code refused; and a delay under 60 seconds refused.
- **The scenario** `npm run smoke -- recovery`, through the public API as the web app uses it, with software passkeys and a recovery code, against the live testnet contract with `RECOVERY_DELAY_S=60`: it **passed in 153 seconds** (account `CDQYPC3YOOQD3MPAACSDAXW4F725IID6CLHYHAJHTN3YQJWMSNAPWYEW`). New account with one passkey and a recovery code; test tokens put on it; a backup passkey added and found again through its user handle (and refused with no user handle); the backup replacing the recovery code, after which the old code was refused; the backup removed and then refused at sign-in; the last passkey refused removal; the recovery code refused when it tried to add a passkey; a recovery started, finishing early refused, and cancelled by a passkey; a recovery started again with every passkey "lost", **finished by the API's own timer 71 seconds later**; the new passkey signing in to the same account; the first passkey refused; the balance exactly unchanged; and the new passkey making a new recovery code. Transactions:
  [add a backup passkey](https://stellar.expert/explorer/testnet/tx/e44ed94f8c3e39fb397ab5a9dbc340ee7d08309359ddb609f65a65fa2102f9d5),
  [replace the recovery code (signed by the backup)](https://stellar.expert/explorer/testnet/tx/9ba2bae39c19ff98e9f6efe95ad0dea6eb019d7f2e8a680e40434a83b26b4156),
  [remove the backup](https://stellar.expert/explorer/testnet/tx/53a3c52013ad8be5ec18f9d05be341f3b880a3eeb29724ff50e80d0c1a44fb76),
  [start a recovery](https://stellar.expert/explorer/testnet/tx/f3c26416240c999f189f88fc8f5bdc89de468a02b68f33645137994a4e725f2d),
  [cancel it](https://stellar.expert/explorer/testnet/tx/58e20a73ca59aa355b5d8a36d674e30062409df024070a4213f72c7333c018c4),
  [start it again](https://stellar.expert/explorer/testnet/tx/c62e158358cfdb0d546c9a508071ac11742cb625b7dfc618dc0a8c0ed279b300),
  [make a new recovery code](https://stellar.expert/explorer/testnet/tx/ff72053bc80b4576d333250e36b1b60ec01e7fc2083d4e6ff5f2b03745637730). (The finishing transaction was sent by the API's timer and was not captured.)
- **The tests** for the pieces around it: the recovery code and signature layouts (`packages/shared/test/recovery.test.ts`), reading an account and what a change needs (`services/api/test/accounts.test.ts`), the web helpers (`apps/web/test/recovery.test.ts`) and the deploy check (`deploy/test/check-env.test.ts`).

- **The browser tour** `npm run ui-tour -- --only recovery`: real Chrome driving the real screens, with a virtual authenticator for each "phone" (phone 1 and a "new phone" with none of phone 1's passkeys), against the local demo (recovery wait 120 s). **15 of 15 checks passed.** Signing up shows the recovery code before anyone is signed in, and "Continue" stays closed until the person says they saved it; Your account shows one passkey and a code set; a backup passkey is made and then added (2 of 5); signing in with either passkey opens the same account; the new phone, with no passkey for the account, pastes the code, sees which account it is for and starts a recovery; phone 1's account page shows the waiting recovery with a countdown and **Cancel the recovery**, and cancelling clears it; the new phone starts again, and 120 seconds later the recovery **finishes by itself** and the new phone signs in to **the same account**, with one passkey, no recovery code, "At risk" and the same 1,000 tUSDC; it makes a new code, different from the first; and phone 1's passkeys are refused ("no longer on that account"). Screenshots `70` to `75` in `docs/screenshots/`.

**Not run:** a real phone or a physical security key; iCloud Keychain, Google Password Manager or another sync provider (so whether a passkey made on one device really appears on another is untested); Safari and Firefox; a recovery with the real two-day wait; and the accounts the first version of the page made (they are version 1 and keep working as before, which the `people` scenario exercises but was not re-run after this change).
