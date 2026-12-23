# Testnet evidence

Generated 2026-12-23T13:16:09.491Z by `npm run evidence`. Stellar **testnet** only. The bank and exchange rate are simulated.

- Fallback Pay contract: [`CC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JM2CH`](https://stellar.expert/explorer/testnet/contract/CC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JM2CH)
- Token (circle): `USDC` contract [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA), issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
- Deploy transaction: [`73d9f5fb30b3d8d3630a1e27a5faef20c38ad87b69f7d9ddbc4337b87b77d019`](https://stellar.expert/explorer/testnet/tx/73d9f5fb30b3d8d3630a1e27a5faef20c38ad87b69f7d9ddbc4337b87b77d019)
- Contract WASM hash: `b129071c5d2c49864c5744ebde6fd3050d6ba0e89deeeb1b733bc2d1c6080880`

## normal: passed

Payout `c912efb313055f057920e35d00a532de7c12f7cf4023083238ede816b1a47e48`, final state **Settled**, 48s.

- payout c912efb313055f057920e35d00a532de7c12f7cf4023083238ede816b1a47e48

| Step | Transaction |
|---|---|
| create_payout (sender) | [`bc42943c101f8392…`](https://stellar.expert/explorer/testnet/tx/bc42943c101f8392fc5ebe2f930c25b2aa72136db578143060f63a9c8f67b875) |
| confirm_received (sender) | [`9c98c07e337f290a…`](https://stellar.expert/explorer/testnet/tx/9c98c07e337f290a05844ddedcef8ee16d0c45387f2bd41a80f5fa113e215411) |
| proof | [`4acf0ed6d65991f1…`](https://stellar.expert/explorer/testnet/tx/4acf0ed6d65991f1bf79e7c4dad741cdd588ee0caca5b13a0524e42b8244f186) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 40.00 | 34.95 |
| providerAWallet | 25.00 | 30.04 |
| providerADeposit | 15.00 | 15.00 |
| providerBWallet | 25.00 | 25.00 |
| providerBDeposit | 15.00 | 15.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.00 | 0.01 |
| insurance | 0.00 | 0.00 |
| contractHolds | 30.00 | 30.01 |

## failover: passed

Payout `f27d6fbcac767c5762a8ab7ad004e7c6531e145ce15b2d89cf3ea67cf442864b`, final state **Settled**, 115s.

- payout f27d6fbcac767c5762a8ab7ad004e7c6531e145ce15b2d89cf3ea67cf442864b
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`49454f0a182097ed…`](https://stellar.expert/explorer/testnet/tx/49454f0a182097ed2f4f90953f0336c8c73af476b75dbee963db4336c43c0ac0) |
| confirm_received (sender) | [`8d195e0cb4d4d840…`](https://stellar.expert/explorer/testnet/tx/8d195e0cb4d4d840744267372cb51bc6cc312e7787f037a7279b7fa29575fac4) |
| penalized | [`c9b62bc1e946f13c…`](https://stellar.expert/explorer/testnet/tx/c9b62bc1e946f13c1050535f55a7e229f986a40ca1c81b22a1e677e50c427e8f) |
| proof | [`afff7874b2adaf3e…`](https://stellar.expert/explorer/testnet/tx/afff7874b2adaf3e8527c9e96cc28f57d6a0a4f31bb21b5ad45a655c8387253f) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 34.95 | 29.90 |
| providerAWallet | 30.04 | 30.04 |
| providerADeposit | 15.00 | 14.90 |
| providerBWallet | 25.00 | 30.14 |
| providerBDeposit | 15.00 | 15.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.01 | 0.02 |
| insurance | 0.00 | 0.00 |
| contractHolds | 30.01 | 29.92 |

## bothfail: passed

Payout `2c673ebd5f14327aa87229324131ddd5549bd8bf1b10983fcea0650bfe6aaa47`, final state **Refunded**, 171s.

- payout 2c673ebd5f14327aa87229324131ddd5549bd8bf1b10983fcea0650bfe6aaa47
- killed both providers

| Step | Transaction |
|---|---|
| create_payout (sender) | [`ad46009167a328f0…`](https://stellar.expert/explorer/testnet/tx/ad46009167a328f0fa71ed38663faad9320ff3698fa124f7921b69c9651325bf) |
| penalized | [`d28298a9fa13b6f9…`](https://stellar.expert/explorer/testnet/tx/d28298a9fa13b6f95236e2446c40423903e28155c297bb674181500613319dba) |
| penalized | [`91ac349262439b71…`](https://stellar.expert/explorer/testnet/tx/91ac349262439b7139c8e0d252c45ca6619395830cd4ebf293d025309fadeea0) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 29.90 | 30.10 |
| providerAWallet | 30.04 | 30.04 |
| providerADeposit | 14.90 | 14.80 |
| providerBWallet | 30.14 | 30.14 |
| providerBDeposit | 15.00 | 14.90 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.02 | 0.02 |
| insurance | 0.00 | 0.00 |
| contractHolds | 29.92 | 29.72 |

## baddest: passed

Payout `413eb65b81ca08a08aaf8e74ffc4ef4fa54ecadab8f74f242514a0a54c601484`, final state **Refunded**, 37s.

- payout 413eb65b81ca08a08aaf8e74ffc4ef4fa54ecadab8f74f242514a0a54c601484

| Step | Transaction |
|---|---|
| create_payout (sender) | [`ffe651b6c555aa92…`](https://stellar.expert/explorer/testnet/tx/ffe651b6c555aa92c35d9d38369cc4838ba532bfcd47cc058ae10a88d593dc38) |
| refunded | [`e7d61233bc9672a4…`](https://stellar.expert/explorer/testnet/tx/e7d61233bc9672a4b0ec7382a9dddd51e0468d75c48949af18ea0a21a266b400) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 30.10 | 30.10 |
| providerAWallet | 30.04 | 30.04 |
| providerADeposit | 14.80 | 14.80 |
| providerBWallet | 30.14 | 30.14 |
| providerBDeposit | 14.90 | 14.90 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.02 | 0.02 |
| insurance | 0.00 | 0.00 |
| contractHolds | 29.72 | 29.72 |

## dispute: passed

Payout `1944e4b819ca27d55cbc25d2b99ba49b263fdeba35e419d491964b3fbd5360b0`, final state **Refunded**, 46s.

- payout 1944e4b819ca27d55cbc25d2b99ba49b263fdeba35e419d491964b3fbd5360b0

| Step | Transaction |
|---|---|
| create_payout (sender) | [`a5d3e4f8405c7a4c…`](https://stellar.expert/explorer/testnet/tx/a5d3e4f8405c7a4c3e1b69f361953fde208a13c82c07ac6cb63d8dbb8aaa7b40) |
| open_dispute (sender) | [`50a27888b30d719b…`](https://stellar.expert/explorer/testnet/tx/50a27888b30d719b3686333178a3986feed1c90d5d208023d40a09f17cb01a3c) |
| resolve_dispute: sender wins (arbiter) | [`2340a15c82daca67…`](https://stellar.expert/explorer/testnet/tx/2340a15c82daca677129e57968d64aa57c2538e5616622a848f038635d62c578) |
| proof | [`f83c7f80faaf2789…`](https://stellar.expert/explorer/testnet/tx/f83c7f80faaf278954af771d924f1b8f78a4dc8d51b876d730cceaecd9dc7fe4) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 30.10 | 30.10 |
| providerAWallet | 30.04 | 30.04 |
| providerADeposit | 14.80 | 13.80 |
| providerBWallet | 30.14 | 30.14 |
| providerBDeposit | 14.90 | 14.90 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.02 | 0.02 |
| insurance | 0.00 | 1.00 |
| contractHolds | 29.72 | 29.72 |

## rejected: passed

Payout `c9afa39cbf04450c66a42100ff5893bdd9fa24ee38ae82f418ea121cc9a1dade`, final state **Settled**, 46s.

- payout c9afa39cbf04450c66a42100ff5893bdd9fa24ee38ae82f418ea121cc9a1dade
- the dispute bond was forfeited to the provider

| Step | Transaction |
|---|---|
| create_payout (sender) | [`bc1abeaf7094545f…`](https://stellar.expert/explorer/testnet/tx/bc1abeaf7094545f4db5a727139f6cb9b5271eaef13767bd0cde869659ab438a) |
| open_dispute + bond (sender) | [`c3134fe004d6989d…`](https://stellar.expert/explorer/testnet/tx/c3134fe004d6989d652d09546a9ba32523b940cc3cdd9714829a16f55fdc2731) |
| resolve_dispute: provider wins, bond forfeited (arbiter) | [`f006861e8abceb9c…`](https://stellar.expert/explorer/testnet/tx/f006861e8abceb9c4fc8ed5b8c3fc1cc67052926fcd8c78331d358e054754452) |
| proof | [`5e0b4ac3a9853444…`](https://stellar.expert/explorer/testnet/tx/5e0b4ac3a9853444e8a0a361b24c564d0523d90c721eb80b0957be25e887cf22) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 30.10 | 24.80 |
| providerAWallet | 30.04 | 35.33 |
| providerADeposit | 13.80 | 13.80 |
| providerBWallet | 30.14 | 30.14 |
| providerBDeposit | 14.90 | 14.90 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.02 | 0.03 |
| insurance | 1.00 | 1.00 |
| contractHolds | 29.72 | 29.73 |

## deposit: passed

Payout `90d2f232d159396d0bfb1ef696e634d32d7963d3119da826e8e2f407397df828`, final state **Settled**, 56s.

- deposit address WC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JMG3UCIEFBFMJ5BIYE
- payout 90d2f232d159396d0bfb1ef696e634d32d7963d3119da826e8e2f407397df828

| Step | Transaction |
|---|---|
| create_deposit_payout (sender) | [`ba5c3bf07232f24d…`](https://stellar.expert/explorer/testnet/tx/ba5c3bf07232f24d72aadec6ec983f8b9486b3d6fab84eee7c22c6dd99aa409f) |
| token transfer to the W... deposit address (sender wallet) | [`57a97271768b6714…`](https://stellar.expert/explorer/testnet/tx/57a97271768b67142171a35a4b08379886adf28093d71e83d406eea280afbab3) |
| confirm_received (sender) | [`97d7b2b3f938deac…`](https://stellar.expert/explorer/testnet/tx/97d7b2b3f938deac59c13f0bd854f60cb655c25e19d7c9af823c96ba2964ed9c) |
| funded | [`1d699d7cf7980f47…`](https://stellar.expert/explorer/testnet/tx/1d699d7cf7980f47ebd3d36f5c352e316c5af27817b7a9820d667a5293ea6f69) |
| proof | [`d83f3ed82825a79b…`](https://stellar.expert/explorer/testnet/tx/d83f3ed82825a79bf0c40c01f47bd60fd4078f590ca7fd7bf1fb77cbf7a91af3) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 24.80 | 19.75 |
| providerAWallet | 35.33 | 40.37 |
| providerADeposit | 13.80 | 13.80 |
| providerBWallet | 30.14 | 30.14 |
| providerBDeposit | 14.90 | 14.90 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.03 | 0.04 |
| insurance | 1.00 | 1.00 |
| contractHolds | 29.73 | 29.74 |

## quorum: passed

Payout `7d95e50d31cb091cafc8d48a3335d99db01faf0e4e4e413188d927b321c10983`, final state **Settled**, 48s.

- payout 7d95e50d31cb091cafc8d48a3335d99db01faf0e4e4e413188d927b321c10983
- attestor-1 stopped (2 of 3 left, 2 needed)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`d2194cfd04dc2802…`](https://stellar.expert/explorer/testnet/tx/d2194cfd04dc28022db2f105805cc08da5d81d8502549ff4787fda4cf2d0418a) |
| confirm_received (sender) | [`95214d5b48178cf0…`](https://stellar.expert/explorer/testnet/tx/95214d5b48178cf021843730fd5976ebaa8e5527450fa99355aadc06494405b7) |
| proof | [`ac2b673684373827…`](https://stellar.expert/explorer/testnet/tx/ac2b67368437382775efcadb714dd6525f240081e33add0ff730aca2d8977dea) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 19.75 | 14.70 |
| providerAWallet | 40.37 | 45.41 |
| providerADeposit | 13.80 | 13.80 |
| providerBWallet | 30.14 | 30.14 |
| providerBDeposit | 14.90 | 14.90 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.04 | 0.05 |
| insurance | 1.00 | 1.00 |
| contractHolds | 29.74 | 29.75 |

## passkey: passed

Payout `298f56e441b77d8221d386d10048427a3caf07afd9eced046a080577555a39e7`, final state **Settled**, 55s.

- passkey smart account CDLGQUNJO7R6JXIU3GSVUDIVQ5IJBVJS46POV4LF3YU6BQRXAY7HANTC (public key 044e08f039f18994…)
- payout 298f56e441b77d8221d386d10048427a3caf07afd9eced046a080577555a39e7
- fee paid by the sponsor account GA2UVMARBBFXPISRCOT4BPLYP7EIBCI4Q55MCZFBOISRAXBVUUILREIM
- replay with a different expiry: refused

| Step | Transaction |
|---|---|
| passkey smart account deployed (sponsor pays) | [`CDLGQUNJO7R6JXIU…`](https://stellar.expert/explorer/testnet/contract/CDLGQUNJO7R6JXIU3GSVUDIVQ5IJBVJS46POV4LF3YU6BQRXAY7HANTC) |
| create_payout (sender) | [`946e29df3938cb88…`](https://stellar.expert/explorer/testnet/tx/946e29df3938cb882d5510f532f8122a3a7fd48af378a3ef1aaf485ddc28847f) |
| confirm_received by the passkey account (fee paid by sponsor) | [`4e2adcb38beb7e7f…`](https://stellar.expert/explorer/testnet/tx/4e2adcb38beb7e7f1fe8861dbdb824afae06768a3c425bb7f6fa210b757b27a7) |
| proof | [`89d195d92a032555…`](https://stellar.expert/explorer/testnet/tx/89d195d92a032555e1fcff11e7bcac0f9c37f0d1629c6d1f1213b4e69eb2a9c6) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 14.70 | 9.65 |
| providerAWallet | 45.41 | 50.45 |
| providerADeposit | 13.80 | 13.80 |
| providerBWallet | 30.14 | 30.14 |
| providerBDeposit | 14.90 | 14.90 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.05 | 0.06 |
| insurance | 1.00 | 1.00 |
| contractHolds | 29.75 | 29.76 |
