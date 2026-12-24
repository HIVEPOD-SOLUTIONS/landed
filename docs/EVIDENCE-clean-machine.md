# Clean-machine test of the final build

Date: 23 December 2026. Stellar testnet. Method: a fresh `git clone` of this repository into an empty directory, `npm install`, `npm run demo` (which deployed a **new** contract, `CBJCPVXZKNTHNJUGYMBA5XZY5BMREQ6HMJXZQRMAE5R65MK3GBYC3KCZ`, code `b129071c…`, 2-of-3 attestors, mock T-bill), then `npm run smoke`, which creates a payout, presses **Kill provider A** through the demo API and waits for provider B to finish. No state was copied from the development checkout.

## Result

| Attempt | Outcome |
|---|---|
| 1 | **Failed before the payout started.** The first transaction (the sender's `create_payout`) was accepted by the network but never included in a ledger: `ended NOT_FOUND` after 40 seconds. Checking the hash afterwards showed `NOT_FOUND`, and RPC was healthy, so the network had dropped it. |
| 2 | **Passed**: failover, settled in 120 s. Transactions: [`create_payout`](https://stellar.expert/explorer/testnet/tx/a571de940001939cb9d14ec8dea4b8226d85d4fd9823f15ab56db115a846deb0), [`penalized`](https://stellar.expert/explorer/testnet/tx/69d00b19ce7139e2400814730e44b90efc9384b3dfb2464168f0f699fccbfd22), [`proof`](https://stellar.expert/explorer/testnet/tx/aedf685103c32593db6789658d8d8c67b75d2bfe0b7032eb9be27c7cff9f0c6b), [`confirm_received`](https://stellar.expert/explorer/testnet/tx/d54fe39908c03278982e221ac7c5cbec604ecd9fc001aaad25cf172764a33898). |

## What the failed attempt led to

Attempt 1 exposed a real weakness: the client waited for a dropped transaction and then gave up. It now **re-sends the same signed transaction** (same hash, so it can only be applied once) up to four times before reporting failure, and does not re-send one that failed on chain. This is `packages/shared/src/submit.ts`, with unit tests. Earlier long runs (20 of 20 scenarios) did not hit a dropped transaction; this is a rare testnet event, not something the design depends on, but a demo should survive it.

## Real-browser check of the same build

`npm run ui-tour` ran against this clean-clone demo in headless Chrome 148: the recipient-passkey flow (the web app's own `navigator.credentials` code against Chrome's virtual WebAuthn authenticator, confirming a payout on testnet), a failover with the Kill button at 375 px, and a deposit-address payout. 7 of 7 checks passed in a single run (an earlier run's deposit flow failed because of a bug in the tour script, which had left provider A killed; fixed and re-run).

## Re-run on 24 December 2026, contract version 4

The same test, repeated on the final code. A fresh `git clone` of the repository at commit `b665129` (the public repository also clones without any login and shows the same commit), then `npm install` (210 packages, 45 s), `npm run demo` (it deployed a brand-new contract, `CDV2NIAVDD5YDBLJSLQ63FPZZBU4R6OA47Q72BLBRLJSW7YKZFMAHMNV`, with no saved state) and `npm run smoke`.

- `npm run smoke`: **PASS**, the failover settled in 140 s.
- create_payout: [`2fd3637d…`](https://stellar.expert/explorer/testnet/tx/2fd3637dbc0e796673697a9d38db81aad2dd700d5361e96159037d196f30383f)
- penalized (provider A, killed): [`e1945f81…`](https://stellar.expert/explorer/testnet/tx/e1945f811c537d393e3bcd21951594726adb268e0c71b5f152cbb1b51b495c2c)
- proof (provider B): [`2850c2d3…`](https://stellar.expert/explorer/testnet/tx/2850c2d3b673ed46b829763c0a22d85dd1c6febc1e3898ef7757e2c9e048127e)
- confirm_received: [`0fc715ba…`](https://stellar.expert/explorer/testnet/tx/0fc715ba79f9248a93d6458c93306eef6cfa1af854da8bc154a25b82e077ac42)

Not re-run on the clean clone: `npm run ui-tour` (it passed 9 of 9 on the working copy, see `docs/EVIDENCE.md` notes) and the full scenario evidence.
