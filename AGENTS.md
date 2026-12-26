# AGENTS.md

Instructions for an AI agent (or a new contributor) working in this repository. The product spec is `docs/PRD-CHECKS.md`; this file is the short version of how to work safely here.

## Rules

1. **Testnet only.** Never request, create or commit a mainnet key. Never commit a secret. `.landed-checks/` is gitignored and holds throwaway testnet keys.
2. **Do not change the money rules** (`docs/PRD-CHECKS.md` section 3, `contracts/landed/src/lib.rs`) without asking the human owner. The amounts asserted in `contracts/landed/src/test.rs` are fixtures: if one changes, the rules changed.
3. **Never invent** a contract ID, transaction hash, address or test result. Evidence comes from `npm run evidence`, which writes `docs/EVIDENCE.md`.
4. **Label everything simulated** in the interface and README: the checkers in the demo zone, the places, the pictures and the token.
5. **The safety rule stays.** A check is only about the requester's own property, a business, a delivery or a public project. Do not remove the consent step.
6. Do not build anything listed under "Not built" in `DECISIONS.md` without asking.

## Layout

```
contracts/landed/           the check contract (Rust) and all its tests
contracts/passkey-account/  WebAuthn (P-256) smart account: one passkey, one account
contracts/multisig-account/ M-of-N account that can own the contract
contracts/milestone-escrow/ EXAMPLE consumer: pays a seller when Landed says yes (reads get_result)
packages/shared/            types, hashes, draw chain and tickets, the location rule, the ID desk, chain client, the demo's made-up world, node helpers
services/api/               question drafts, unsigned transactions, sponsored fees, photos, event index, SSE
services/checker/           a SIMULATED checker; one process each for A to G
services/keeper/            calls advance / release_stakes
services/examiner/          asks hidden tests through the public API and opens them
apps/web/                   React web app
scripts/                    setup, stack, demo, scenarios, evidence, ui-tour
artifacts/landed.wasm       built contract (committed so the demo needs no Rust)
```

## Commands

```bash
./landed                 # one command: setup + services + web on http://localhost:4000
./landed start|stop|status|logs
./landed smoke [scenario]  # one scenario against a running demo (default: liar)
./landed ui-tour         # real Chrome drives the web app (virtual passkey, fake camera) and saves docs/screenshots/
./landed test            # vitest
./landed contract-test   # cargo test --workspace
./landed typecheck
npm run build:contract   # stellar contract build (needs stellar-cli 30+); refreshes every WASM in artifacts/
npm run evidence         # runs every testnet scenario, writes docs/EVIDENCE.md and the summaries in README.md and docs/SUBMISSION.md
npm run evidence -- --only liar,upgrade   # runs those and adds them to the record (same contract and code only)
npm run upgrade          # upgrade the deployed contract IN PLACE (timelocked); build first
docker compose up --build   # the image a VM runs, on http://localhost:4000 (first start about 6 minutes; deploy/README.md)
sh deploy/check-env.sh .env.vm   # check a server's env file before a deploy; its tests run with vitest
```

`cargo build` alone will not build the contract: `soroban-sdk` 30 requires stellar-cli.

## Things that bite

- **The random pick differs between simulation and execution.** Anything the contract writes that depends on the pick must be declared whichever way the pick goes. That is why `assign` writes every zone member's record back. If you add another per-checker entry that only the picked checker writes, transactions will fail on chain while passing every Rust test: the test environment does not enforce footprints. Check on testnet (`./landed smoke`).
- **Two transactions on the same check in one ledger collide.** The second was simulated against the old state. Callers must be able to send again: the simulated checkers do on their next tick, and the API's sponsor retries once.
- **Never send a transaction from an account a running service sends from** (the keepers, the sponsor, the issuer, the examiner, the simulated checkers). Two senders race for the account's sequence number and one transaction is dropped: it shows up as "ended NOT_FOUND (the network never included it)". Scripts and scenarios send from the admin, the requester and the tester accounts. This cost a deployed contract its owner once (`DECISIONS.md`).
- **A multisig key file is the only copy of those keys.** `adoptMultisig` keeps an older file under `multisig-<account>.json` and refuses to start unless the admin key is the owner. `npm run setup` takes ownership back when it holds the owner's key and deploys a new contract when it does not. Do not repeat a failed run that moves ownership before looking at who owns the contract (`npm run multisig`).
- **Build every contract call with `prepareWithHeadroom`** (`packages/shared/src/submit.ts`), not `server.prepareTransaction`. A transaction declares exactly the bytes its simulation wrote; if a shared entry (a zone's list, a check) grows before it lands, it fails with "byte-write resources exceeds amount specified". The margin absorbs growth. It does not absorb a different footprint: a draw fails if a checker went on duty in that zone after the simulation, because the draw then touches a record the transaction never declared.
- **`contracts/milestone-escrow` copies Landed's `Status` and `CheckResult` shapes.** If you change either in the check contract, change the copy too; its tests run against the real contract and will tell you.
- **Upgrades must keep the stored data layout.** Adding a function is safe. Changing a stored struct (`Check`, `Slot`, `Checker`, `Rules`, `Totals`, `DataKey`) breaks reading old data. `dataLayout` (`packages/shared/src/node.ts`) fingerprints the data types in a build: `npm run upgrade` refuses a build whose fingerprint differs from the deployed code, and `npm run setup` deploys a new contract instead (keeping the accounts and the token). The fingerprint does not see `DataKey`, so a change there is yours to catch. Bump `VERSION` in `contracts/landed/src/lib.rs` when you upgrade a deployed contract to new behaviour.
- **The zone list is the on-duty list.** `Zone(n)` holds exactly the checkers with `available == true` in that zone; `check_invariants` asserts it. Anything that changes `available` must go through `zone_add` / `zone_remove`. A penalty (`penalise`) and a suspension take a checker off duty.
- **A simulated checker that the contract took off duty comes back by itself** (`upkeep` in `services/checker/src/agent.ts`), unless the demo sent it away with `/control/duty`. If a scenario needs a simulated checker to stay away, use `/demo/duty` with `hold`.
- **Rust and TypeScript must hash identically.** `seal_of`, `test_seal_of`, `chain_step` and `ticket_of` in the contract, `sealHash`, `testSealHash`, `chainStep` and `ticketOf` in `packages/shared`. The same vectors are asserted in `contracts/landed/src/test.rs` and `packages/shared/test/golden.test.ts`. Change both or neither. The distance rule (`within` in the contract, `readingOk` in `geo.ts`) must agree too.
- **The x402 gateway is a service account** (`state.gateway`): send from it nowhere else, and never use the issuer as the gateway (a transfer from or to the issuer is a mint or a burn, which the stock facilitator refuses). Settlements are sent from the sponsor account, so they go through the API's `oneAtATime` like every other sponsor call.
- **The browser agent (`apps/web/src/agent.ts`, the For agents page) repeats the spend controls of `scripts/agent.ts`.** If the allowed asset, the cap or the network changes in one, change the other; `apps/web/test/agent.test.ts` and `services/api/test/x402.test.ts` test each. The page's key is a throwaway in `localStorage`; it must stay testnet-only (the page refuses a server that is not on testnet).
- **A slow or lossy connection made every service log `fetch failed` for hours (26 December 2026).** Node gives each address of a host only 250 ms to answer before it abandons that attempt and tries the next. On a link where a lost SYN is sent again after a full second, every attempt was abandoned, and the IPv6 address at the end has no route, so 18 of 20 new connections to the Stellar RPC failed (`ETIMEDOUT` after about 0.8 s) while the server was fine. `packages/shared/src/network.ts` gives each address 4000 ms (`LANDED_CONNECT_ATTEMPT_MS`, 10 to 60000, changes it) and `packages/shared/src/node.ts` applies it when `@landed/shared` loads, so every service and script has it: keep that call, and make a new entry point import `@landed/shared`. `errorText` now adds the cause to a bare "fetch failed" (`fetch failed (ETIMEDOUT)`), and the loops that log failures use `rateLimited` (one line a minute). The API's `rules()` and `members()` read the chain through `readAgain` and `readProfiles` (`services/api/src/logic.ts`): a read the network fails is tried once more, and if it fails again the last good copy is used, because dropping a checker whose read failed made a whole zone look short of checkers ("only one checker free") and `/v1/info` answer 500. The contract's own "no" is never retried. If it comes back, run a few fetches to `https://soroban-testnet.stellar.org` with `node` and with `node --network-family-autoselection-attempt-timeout=4000`, as `network.ts` describes.
- **The web app retries by itself.** `App.tsx` asks for `/v1/info` until it gets it (`apps/web/src/retry.ts`: 2 s, 4 s, 8 s, then every 15 s, and at once when the tab comes back or the network does), and `api.ts` repeats a GET twice (0.4 s, 1.2 s) when the API answers 5xx or cannot be reached. A POST is never repeated by the browser: it may already have reached the chain.
- **The web app is built only when its code is newer than its build.** If a page looks old, `npm run build:web`. `./landed start` does it for you now.
- **The public testnet RPC gets slow.** Every extra chain call a polling program makes is multiplied by seven checkers. Ask the chain only about what is still live; use the API's own events index for the rest (`jobsFor` in `services/api/src/app.ts`).
- **Bytes in the API's event index are not strings.** The indexer stores what `scValToNative` returns, and for bytes that is a Uint8Array, which JSON turns into `{"0":150,"1":226,…}`. Read such a field with `bytesHex` (`services/api/src/logic.ts`), never `typeof x === "string"`. That mistake once stopped a checker whose first picture upload failed from ever retrying it (`jobsFor`).
- **Piping a long run through `tail` hides its exit status.** `npm run evidence | tail` exits 0 whatever the scenarios did; read the line "N of M scenarios passed", or redirect to a file and read `$?`.
- **Never let a simulated checker's upkeep run while the demo is sending it away.** A practice check sends six checkers off duty and then creates a check. If one is put back on duty between that check's simulation and its execution, the draw reads a record the transaction did not declare and `create_check` traps ("key outside of the footprint"). `/control/duty` in `services/checker/src/agent.ts` therefore sets `wantOn = false` first and sets it back, together with `returnAfter`, only when the call is done. A test (`duty control`) holds the count back to prove it.
- **A flow that stops halfway can leave a person on duty.** Their passkey is gone with the browser, so nobody can take them off duty; they are picked, never answer, and a later run times out. `npm run ui-tour` warns at the start if anyone who is not simulated is on duty. The demo can withdraw such a test identity (`POST /internal/identity/revoke`, internal token), or the contract takes them off after one missed check.
- **The container runs as `node`, not root.** The `Dockerfile` hands `/data` to `node` before `VOLUME`, so a new volume is right. A volume an older image filled belongs to root and the app stops with a permission error until `chown -R node:node /data` is run on it (`deploy/README.md`). Anything the app writes at run time must be under `/data`; `/app` is read-only in effect.
- **`deploy/check-env.sh` knows which settings Landed reads.** If the code starts reading another environment variable that a person may set, add it to the known list in the script and its tests (`deploy/test/check-env.test.ts`), or the deploy check will warn about it. Settings the image fixes (`LANDED_STATE_DIR`, `API_PORT` and the like) are refused there on purpose.
- **`vapid.json` in the state folder is the push signing key.** Never commit it (`.landed-*/` is git-ignored, and in Docker it lives in `/data`). A new one means every browser has to turn notifications on again, because a subscription is tied to the key it was made with. It is a throwaway app-server key, not a Stellar key, so `check-env.sh`'s key check does not look for it.
- **`services/api/src/notify.ts` reads the API's `checks` and `events` tables directly** (`check_id`, `requester`, `beneficiary`, `zone`, `question_json`, `appeal_of`; `check_id`, `subject`, `name`, `data`). If you change those columns, change `notify.ts` and the copy of the schema in `services/api/test/notify.test.ts` too. A new chain event a person should hear about goes in `messagesFor` (and `remindersFor` if it sets or cancels a deadline) with a test.
- **The "Who runs what" copy on the Network page (`apps/web/src/WhoRunsWhat.tsx`) restates `docs/TRUST.md`.** If a role gains or loses a power in the contract, change the contract, `docs/TRUST.md` and that panel together. `GET /v1/roles` (`services/api/src/roles.ts`) returns public addresses only: it takes `.public` from the state's key pairs and a test fails if any secret appears in its answer. Keep it that way.
- **Every notification is also a bell entry.** `services/api/src/notify.ts` writes each message to the `inbox` table (`announce`) and only then pushes it, so a new kind of message needs nothing more than a case in `messagesFor`. `ignore` (in `app.ts`: the simulated checkers and this server's own accounts) keeps accounts nobody reads out of it: if you add an account to the state file, add it there too. The bell's read state lives in the browser (`landed.bell.v1:<account>`), not on the server, so nobody can mark another person's notifications read.
- **The signed-in top bar is one row that only just fits at 375 px**: menu, logo, bell, testnet pill. The word "Landed" is hidden beside the logo on phones (`.brand-word`) to make room. Adding anything to the top bar means checking `document.documentElement.scrollWidth` at 375 px.
- **`apps/web/public/sw.js` has no `fetch` handler, on purpose.** Adding one lets the worker serve a stale page or break a load. It must stay at the site root (its scope is `/`), and the API serves it with `no-cache` so a new version reaches people.
- **Hash chains are for one use.** A simulated checker's draw chain is derived from its key and a generation number; a replacement is always the next generation, never an old one (the old links are public). A person's chain root lives in their browser's storage only.
- **The question's hash covers the place.** Change `QuestionRecord` and every check's `question_hash` changes; the geofence in the record must equal the one sent to the contract (both go through `toE6`).
- Money is a `bigint` in code and an integer **string** in JSON. Never a float.
- The contract's invariants are checked after every call in `check_invariants` (test.rs). Keep that test green.
- A simulated checker writes its answer and salt to SQLite **before** sealing. Do not reorder that: without them it can never open its answer.
- The web app keeps a person's sealed answer in the browser until both checkers have sealed. Do not send it to the API earlier.
- `node:sqlite` is imported only through `packages/shared/src/sqlite.ts`.
- Keep `@hono/node-server` at 1.19 or newer (`packages/shared/test/http-abort.test.ts` guards a crash in older versions).
- A state folder without `"product": "checks"` belongs to the payout product. `npm run setup` sets it aside. Never run `upgradeContract` on a payout contract with this code.
- Page text in small caps (`.label`) reads as CAPITALS to `innerText`, so match it without regard to case in `scripts/ui-tour.ts`.
- **The ID desk has two kinds, and its personal data must stay out of everything.** `services/api/src/desk.ts` decides: the simulated desk takes any number; the Dojah desk (`ID_DESK=dojah`) sends a NIN and a selfie to Dojah and signs only on a confirmed match. The NIN and the selfie live in memory for one call: never store, log, echo or put them in an error, and never add a log line that prints a provider's answer body (it holds a name and a birth date). `services/api/test/desk.test.ts` fails if they leak. The Dojah key goes in `Authorization` exactly as it is (a `Bearer` prefix is a 401). A half-set desk stops the API from starting on purpose: do not make it fall back. The scenarios (`npm run evidence`, `smoke`, `ui-tour`) type made-up ID numbers and need the simulated desk; `startStack({ simulatedIdDesk: true })` strips the Dojah settings from the environment. `scripts/fake-dojah.ts` is the fake: keep it in step with Dojah's documented request and answer, and never let it look like Dojah. Anything the desk adds to `/v1/info` `features.identity_desk` is read by `apps/web/src/identity.ts`. The landing page, the README and `docs/TRUST.md` call the desk simulated: true for the simulated desk and Dojah's sandbox, false for `DOJAH_ENV=production`, so change them if production is ever used.
