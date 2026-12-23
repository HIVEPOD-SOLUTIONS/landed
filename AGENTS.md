# AGENTS.md

Instructions for an AI agent (or a new contributor) working in this repository. The product spec is the PRD; this file is the short version of how to work safely here.

## Rules

1. **Testnet only.** Never request, create or commit a mainnet key. Never commit a secret. `.landed/` is gitignored and holds throwaway testnet keys.
2. **Do not change the money rules** (PRD sections 6 and 7, `contracts/landed/src/lib.rs`) without asking the human owner. The six worked examples in `contracts/landed/src/test.rs` are fixtures: if one changes, the rules changed.
3. **Never invent** a contract ID, transaction hash, address or test result. Evidence comes from `npm run evidence`, which writes `docs/EVIDENCE.md`.
4. **Label every mock** in the interface and README: the bank, the exchange rate and the fee are simulated.
5. If an API differs from the PRD, follow the official docs and record the change in `DECISIONS.md`.
6. P0 is the product. Do not build anything listed under the PRD's non-goals.

## Layout

```
contracts/landed/      Soroban contract (Rust) and all contract tests
contracts/mock-oracle/ mock T-bill price oracle (hand-set, demo only)
contracts/passkey-account/ WebAuthn (P-256) smart account for passkey confirmation
packages/shared/       types, XDR encoding, golden vectors, chain client, node helpers
services/mock-bank/    SIMULATED bank (idempotent transfers, pending/success/failed/invalid)
services/attestor/     one process per attestor (M-of-N); checks the bank, signs paid_v1 / bad_dest_v1
services/provider/     one codebase, run as provider A and B
services/keeper/       calls fail_over / refund_expired / finalize / resolve_timeout
services/api/          quotes, unsigned transactions, event index, SSE
apps/web/              React demo UI
scripts/               setup, stack, demo, scenarios, evidence
artifacts/landed.wasm  built contract (committed so the demo needs no Rust)
```

## Commands

```bash
npm install
npm run build:contract   # stellar contract build (needs stellar-cli 30+); refreshes every WASM in artifacts/
npm run test:contract    # cargo test -p landed  (91 tests incl. golden vectors and randomised invariant tests)
npm run test:ts          # vitest (service, keeper, attestor, provider and shared tests)
npm run typecheck
npm run demo             # one command: setup + services + web on http://localhost:4000
npm run evidence         # runs the testnet scenarios, writes docs/EVIDENCE.md
npm run smoke            # failover scenario against an already-running `npm run demo`
npm run ui-tour          # real Chrome drives the web app (virtual WebAuthn passkey, failover, deposit) and saves docs/screenshots/
npm run upgrade          # upgrade the deployed contract IN PLACE (timelocked); build first with npm run build:contract
```

`cargo build` alone will not build the contract: `soroban-sdk` 30 requires stellar-cli.

## Things that bite

- **Upgrades must keep the stored data layout.** Adding a function is safe. Changing a stored struct (`Payout`, `Provider`, `Rules`, `Totals`, `DataKey`) breaks reading old data: that needs a redeploy, or a migration function. `npm run upgrade` checks readability after executing. Bump `VERSION` in `contracts/landed/src/lib.rs` whenever you ship new behaviour.
- **Rust and TypeScript must hash identically.** A `#[contracttype]` struct is an `ScVal::Map` sorted by key. `packages/shared/golden/vectors.json` is produced by the Rust test and verified by `packages/shared/test/golden.test.ts`. If you touch `Quote` or `Attestation`, update both languages and regenerate the vectors (the Rust test prints the new values when they differ).
- Money is a `bigint` in code and an integer **string** in JSON. Never a float.
- The contract's invariants are checked after every call in `check_invariants` (test.rs). Keep that test green.
- Provider agents write their intent to SQLite **before** calling the bank. Do not reorder that.
- `node:sqlite` is imported only through `packages/shared/src/sqlite.ts`.
- **`LANDED_STATE_DIR` sticks to your shell.** If you exported it for another deployment (for example `.landed-circle`), `npm run demo` will run against that one. `unset LANDED_STATE_DIR` to use the default `.landed`.
- Keep `@hono/node-server` at 1.19 or newer: 1.13.7 crashed the whole process when a client hung up on a slow POST that never read its body (`packages/shared/test/http-abort.test.ts` guards this).
- Killing a provider in the demo stops its agent only. It never touches the contract.
