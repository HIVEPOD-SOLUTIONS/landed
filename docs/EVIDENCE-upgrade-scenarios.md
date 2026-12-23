# Testnet evidence

Generated 2026-12-23T11:34:36.336Z by `npm run evidence`. Stellar **testnet** only. The bank and exchange rate are simulated.

- Fallback Pay contract: [`CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4`](https://stellar.expert/explorer/testnet/contract/CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4)
- Token (self-issued): `tUSDC` contract [`CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU`](https://stellar.expert/explorer/testnet/contract/CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU), issuer `GBLREQWQODK5OI5ZY3IUAHP6AO7KE272PFTNC47N5YHAWX3OHAAGWWJX`
- Deploy transaction: [`a10b19c3e564bb989aa06e880e69609868bca49a4a9e78bf49c29f17086d8d7a`](https://stellar.expert/explorer/testnet/tx/a10b19c3e564bb989aa06e880e69609868bca49a4a9e78bf49c29f17086d8d7a)
- Contract WASM hash: `b129071c5d2c49864c5744ebde6fd3050d6ba0e89deeeb1b733bc2d1c6080880`

## normal: passed

Payout `4b6f7d8282bec672565946d21f0f8ca8bd17e8c8928b7a7415db5bb37c3cd32e`, final state **Settled**, 50s.

- payout 4b6f7d8282bec672565946d21f0f8ca8bd17e8c8928b7a7415db5bb37c3cd32e

| Step | Transaction |
|---|---|
| create_payout (sender) | [`045946c30fd4648c…`](https://stellar.expert/explorer/testnet/tx/045946c30fd4648cd5233bd956a3ce97c4935dbab129fb3af334c532c118510b) |
| confirm_received (sender) | [`ea56934403b11628…`](https://stellar.expert/explorer/testnet/tx/ea56934403b11628129e641250a97344164135db61655d48d29485bbbd2335bd) |
| proof | [`df2a4a79ba730068…`](https://stellar.expert/explorer/testnet/tx/df2a4a79ba73006832c11752018aed55002f1e2f6ce4c6deb93abcc7ad5767b5) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4899.00 | 4798.00 |
| providerAWallet | 2100.80 | 2201.60 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1700.00 | 1700.00 |
| providerBDeposit | 300.00 | 300.00 |
| providerATbillDeposit | 320.00 | 320.00 |
| providerBTbillWallet | 0.00 | 0.00 |
| senderTbillWallet | 0.00 | 0.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.20 | 0.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.20 | 300.40 |

## failover: passed

Payout `8f2713d91e03ec4b92fc0546647db658e3d2de85f82941a821934a77042ceab5`, final state **Settled**, 148s.

- payout 8f2713d91e03ec4b92fc0546647db658e3d2de85f82941a821934a77042ceab5
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`fe237bfe0dd198eb…`](https://stellar.expert/explorer/testnet/tx/fe237bfe0dd198eb11fb7a2ecfc553af609e97fc6432284e53b20a568a70437e) |
| confirm_received (sender) | [`d9ac70e9d194bb9d…`](https://stellar.expert/explorer/testnet/tx/d9ac70e9d194bb9d72988560e9b32c405519be2fadca0483a1bde5315086455a) |
| penalized | [`d3eccc02a6404012…`](https://stellar.expert/explorer/testnet/tx/d3eccc02a6404012a926f481bbfcf5c9956b6bb66021e1f17680c6e06d0cb918) |
| proof | [`70a8650ff0c82c47…`](https://stellar.expert/explorer/testnet/tx/70a8650ff0c82c471a63526bd90e3e6725641ebb12d6a7ce5a31f167607b2d59) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4798.00 | 4697.00 |
| providerAWallet | 2201.60 | 2201.60 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1700.00 | 1800.80 |
| providerBDeposit | 300.00 | 300.00 |
| providerATbillDeposit | 320.00 | 318.095238 |
| providerBTbillWallet | 0.00 | 1.904762 |
| senderTbillWallet | 0.00 | 0.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.40 | 0.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.40 | 300.60 |

## dispute: passed

Payout `3ead1b16d1ec1a90b0253a328c77ea0577918c04f63bf45b25469b0abb415f5f`, final state **Refunded**, 60s.

- payout 3ead1b16d1ec1a90b0253a328c77ea0577918c04f63bf45b25469b0abb415f5f

| Step | Transaction |
|---|---|
| create_payout (sender) | [`c21e5ce1f30c225c…`](https://stellar.expert/explorer/testnet/tx/c21e5ce1f30c225c16e08e40063588857aec55d9ed9c11dda4ab6c99476986ad) |
| open_dispute (sender) | [`49613beafbcde976…`](https://stellar.expert/explorer/testnet/tx/49613beafbcde9761c6511ab4c31dea0245db6fc297439581c59f71ff47038f0) |
| resolve_dispute: sender wins (arbiter) | [`60d696dfd81761dc…`](https://stellar.expert/explorer/testnet/tx/60d696dfd81761dc3c22d99fe7e70e11df46dd25378eed142af1f0219f635616) |
| proof | [`ad7480db5832384d…`](https://stellar.expert/explorer/testnet/tx/ad7480db5832384d8a70cd711d1868f021328dd49d61429af5a729455007d566) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4697.00 | 4697.00 |
| providerAWallet | 2201.60 | 2201.60 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 300.00 | 300.00 |
| providerATbillDeposit | 318.095238 | 299.0476189 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 0.00 | 0.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.60 | 0.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.60 | 300.60 |
