# Testnet evidence

Generated 2026-12-23T21:47:41.634Z by `npm run evidence`. Stellar **testnet** only. The bank and exchange rate are simulated.

- Landed contract: [`CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4`](https://stellar.expert/explorer/testnet/contract/CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4)
- Token (self-issued): `tUSDC` contract [`CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU`](https://stellar.expert/explorer/testnet/contract/CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU), issuer `GBLREQWQODK5OI5ZY3IUAHP6AO7KE272PFTNC47N5YHAWX3OHAAGWWJX`
- Deploy transaction: [`a10b19c3e564bb989aa06e880e69609868bca49a4a9e78bf49c29f17086d8d7a`](https://stellar.expert/explorer/testnet/tx/a10b19c3e564bb989aa06e880e69609868bca49a4a9e78bf49c29f17086d8d7a)
- Contract WASM hash: `11d89568ff6738286969c153f3418f13dd718d5c438746fa97d3239ebee91456`

## normal: passed

Payout `c15ed2dd67130a284f6641300d4b14206a4e29881bcd1afab1f72465dc5e5086`, final state **Settled**, 47s.

- payout c15ed2dd67130a284f6641300d4b14206a4e29881bcd1afab1f72465dc5e5086

| Step | Transaction |
|---|---|
| create_payout (sender) | [`8c70bf0af3d597d8…`](https://stellar.expert/explorer/testnet/tx/8c70bf0af3d597d878e31eb9699008103c696a079fb851ba60b6da0c8fc794e6) |
| confirm_received (sender) | [`c8fb2da72a47c91e…`](https://stellar.expert/explorer/testnet/tx/c8fb2da72a47c91e94bf18e514587b8381be45a8680f19e4d4fedf1ffdd4000a) |
| proof | [`951fa8a3eb6caec2…`](https://stellar.expert/explorer/testnet/tx/951fa8a3eb6caec26d90a6743937f8b8faa69975c08c2629b9f0349dc443a880) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3476.50 | 3375.00 |
| providerAWallet | 3825.90 | 3927.20 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2609.20 | 2609.20 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 297.1428569 |
| providerBTbillWallet | 17.142858 | 17.142858 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 5.40 | 5.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.40 | 303.60 |

## failover: passed

Payout `28beca54350f02485f4ea2c4632167eb3ea99284be0ad7fa424da4a9ad8f6a53`, final state **Settled**, 123s.

- payout 28beca54350f02485f4ea2c4632167eb3ea99284be0ad7fa424da4a9ad8f6a53
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`fd6c309777bba5c7…`](https://stellar.expert/explorer/testnet/tx/fd6c309777bba5c7aa48fe03f91aa1e222638432ec057bb75f7777cc751f767d) |
| confirm_received (sender) | [`e1e520a4933f2a68…`](https://stellar.expert/explorer/testnet/tx/e1e520a4933f2a685d0b4f6cfd0d497695e0881f4bf4f6ef0b6a430c31238c3e) |
| penalized | [`7a5b0ba5c3900c78…`](https://stellar.expert/explorer/testnet/tx/7a5b0ba5c3900c78f91cfd7d92b2ea4b1bc905d87458955c3ca3e65e4b3e7290) |
| proof | [`11aecdfdcf7b0852…`](https://stellar.expert/explorer/testnet/tx/11aecdfdcf7b0852c4b103fa496dadf6250f666588d8e33dad9dfb9eddb63b7e) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3375.00 | 3273.50 |
| providerAWallet | 3927.20 | 3927.20 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2609.20 | 2710.50 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 295.2380949 |
| providerBTbillWallet | 17.142858 | 19.04762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 5.60 | 5.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.60 | 303.80 |

## bothfail: passed

Payout `432833fa54b18e58612094813607e2f75028006c49d46cc0a4dbff385e1fc93e`, final state **Refunded**, 182s.

- payout 432833fa54b18e58612094813607e2f75028006c49d46cc0a4dbff385e1fc93e
- killed both providers

| Step | Transaction |
|---|---|
| create_payout (sender) | [`1a75f5528599b353…`](https://stellar.expert/explorer/testnet/tx/1a75f5528599b3533db5b722f4c0c18b757cb45edc56e7a0bc81bb9089af89f5) |
| penalized | [`167262d49933f8e9…`](https://stellar.expert/explorer/testnet/tx/167262d49933f8e95de4b5f31ac99e602fc793fc41c93c04a4fc818e73dba62f) |
| penalized | [`5443eb015bdf3ac0…`](https://stellar.expert/explorer/testnet/tx/5443eb015bdf3ac079aa923c0880939fa24be4ab676d3fcae4b607602eaddcff) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3273.50 | 3275.50 |
| providerAWallet | 3927.20 | 3927.20 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 298.00 | 296.00 |
| providerATbillDeposit | 295.2380949 | 293.3333329 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 1.904762 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 5.80 | 5.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.80 | 301.80 |

## baddest: passed

Payout `9657507d895f5459129c4ec1fdd0793074b9cc7d28453d53543472e7b4f5e227`, final state **Refunded**, 43s.

- payout 9657507d895f5459129c4ec1fdd0793074b9cc7d28453d53543472e7b4f5e227

| Step | Transaction |
|---|---|
| create_payout (sender) | [`b88c1617bb650669…`](https://stellar.expert/explorer/testnet/tx/b88c1617bb6506698fe33d9739e234c88bb2f19e8f83c5cced02ec02f85b73e0) |
| refunded | [`f3cd1865345ba267…`](https://stellar.expert/explorer/testnet/tx/f3cd1865345ba2678c5da09177527bfac1e5fbcad694b272391b9ad62efa8910) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3275.50 | 3275.50 |
| providerAWallet | 3927.20 | 3927.20 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 293.3333329 | 293.3333329 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 5.80 | 5.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 301.80 | 301.80 |

## dispute: passed

Payout `0827f22ab94a74ee88bf4d299a7b04df3409410db4c8cfc547678d90bf6a7b56`, final state **Refunded**, 53s.

- payout 0827f22ab94a74ee88bf4d299a7b04df3409410db4c8cfc547678d90bf6a7b56

| Step | Transaction |
|---|---|
| create_payout (sender) | [`58cd678452fe8b34…`](https://stellar.expert/explorer/testnet/tx/58cd678452fe8b3490fba16a8220bfbf143e377803c83001d5073f04d3427c10) |
| open_dispute (sender) | [`7117619bf92a56cf…`](https://stellar.expert/explorer/testnet/tx/7117619bf92a56cf2cd162f952bf4980a03018e67fca0f34439ddebc518459f3) |
| resolve_dispute: sender wins (arbiter) | [`79e8f114bd0cee92…`](https://stellar.expert/explorer/testnet/tx/79e8f114bd0cee925f852e7cae3f96aead57c39a19bd71d839661b7cff59b8a7) |
| proof | [`d6cc72e5ea04c9de…`](https://stellar.expert/explorer/testnet/tx/d6cc72e5ea04c9def0c046f90506530e6c4d933804fad36286f512160db87085) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3275.50 | 3275.50 |
| providerAWallet | 3927.20 | 3927.20 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 293.3333329 | 274.2857138 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 5.80 | 5.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 301.80 | 301.80 |

## deposit: passed

Payout `50f6fbc0d24e6bd29beba9d3830e80c10a88d66740c5b3bacd9b4581208cc260`, final state **Settled**, 63s.

- deposit address WBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG6Z4XNNEYDUFX3HAMY
- payout 50f6fbc0d24e6bd29beba9d3830e80c10a88d66740c5b3bacd9b4581208cc260

| Step | Transaction |
|---|---|
| create_deposit_payout (sender) | [`c7dbf78322f447b0…`](https://stellar.expert/explorer/testnet/tx/c7dbf78322f447b0242d4e301d2d6d15e8b9e0123dc6dd33af3b8ebbb196e8b3) |
| token transfer to the W... deposit address (sender wallet) | [`7c82fbf71b0f5d72…`](https://stellar.expert/explorer/testnet/tx/7c82fbf71b0f5d72ad43030d7bfb1174a791e1a9d334704ed612ced9c2a0ad57) |
| confirm_received (sender) | [`fc79ae98a507417c…`](https://stellar.expert/explorer/testnet/tx/fc79ae98a507417cbac756c2579bf3b41a500b0469d252d9bb29a863e774f101) |
| funded | [`53d87b9f56a8a0a2…`](https://stellar.expert/explorer/testnet/tx/53d87b9f56a8a0a293ddf9c6aa7bf58d0faf59e6fb92b7cc06811b6c3a9795e2) |
| proof | [`799683c14c77ea9d…`](https://stellar.expert/explorer/testnet/tx/799683c14c77ea9dd19529a3abdf4708a6f66dc3bec40e32223dfe34f3383310) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3275.50 | 3174.00 |
| providerAWallet | 3927.20 | 4028.50 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 274.2857138 | 274.2857138 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 5.80 | 6.00 |
| insurance | 0.00 | 0.00 |
| contractHolds | 301.80 | 302.00 |

## stray: passed

Payout `194e73d3830d3a43d091507496b85ee3a8a482493fcc3e220537fe0043d79318`, final state **Settled**, 87s.

- deposit address WBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG6I3GIEGRTVKGT67CS
- payout 194e73d3830d3a43d091507496b85ee3a8a482493fcc3e220537fe0043d79318
- unaccounted tokens in the contract afterwards: 0.00

| Step | Transaction |
|---|---|
| create_deposit_payout (sender) | [`6aae0782bde1b6b1…`](https://stellar.expert/explorer/testnet/tx/6aae0782bde1b6b123f0a754734e930dda5d1be062d6972587d4166d58c2abd0) |
| WRONG-amount transfer to the deposit address (50 of 101) | [`bd7358d63ba5c94e…`](https://stellar.expert/explorer/testnet/tx/bd7358d63ba5c94eab60fe7dba60eb02ddaa74cd242eb49aa7c27347f7a7922b) |
| refund_stray: 50.00 sent back | [`9f49048f79395f43…`](https://stellar.expert/explorer/testnet/tx/9f49048f79395f43a5a82653986a598e893bc1d55cfefebb55e897e37f01556f) |
| exact transfer to the deposit address | [`3bb9bc1ce0cc5c72…`](https://stellar.expert/explorer/testnet/tx/3bb9bc1ce0cc5c7298c9700f27e15bc3ed9d551943f31e62be7f47a378bc5db3) |
| confirm_received (sender) | [`74993427c31fe1d3…`](https://stellar.expert/explorer/testnet/tx/74993427c31fe1d35df29dd14180f63851d453660dddd5b93f6206264ce22e95) |
| funded | [`5e435a87d73b23f3…`](https://stellar.expert/explorer/testnet/tx/5e435a87d73b23f332e82723841d4e8186931717bdc0a1031f8eba7840ba8b29) |
| proof | [`8fa3e29971cef3db…`](https://stellar.expert/explorer/testnet/tx/8fa3e29971cef3db37ec7a3f168395d67aef4a5084addecf4ee3d3dda5b45154) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3174.00 | 3072.50 |
| providerAWallet | 4028.50 | 4129.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 274.2857138 | 274.2857138 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 6.00 | 6.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 302.00 | 302.20 |

## rejected: passed

Payout `88cf54c4c59293c2c021719c55edf1a51c3a5e27e11c60cc9882d8b7424b26ea`, final state **Settled**, 55s.

- payout 88cf54c4c59293c2c021719c55edf1a51c3a5e27e11c60cc9882d8b7424b26ea
- the dispute bond was forfeited to the provider

| Step | Transaction |
|---|---|
| create_payout (sender) | [`84120b5c3d9eb93a…`](https://stellar.expert/explorer/testnet/tx/84120b5c3d9eb93ad8ef87b1f5b2b1df61329366fedd228c7376d9d238691952) |
| open_dispute + bond (sender) | [`294bfdee24a3c05e…`](https://stellar.expert/explorer/testnet/tx/294bfdee24a3c05ea72392d867405d4a105c1d8c19eb2ba2fc5b93d284efe016) |
| resolve_dispute: provider wins, bond forfeited (arbiter) | [`7bdd1da234f4c993…`](https://stellar.expert/explorer/testnet/tx/7bdd1da234f4c993eedc0fc588793b96e144be1f8e3cd6466d0cf1941219928f) |
| proof | [`8555efeaf4417512…`](https://stellar.expert/explorer/testnet/tx/8555efeaf44175120bc3c60019228f93fc82ea1f4b99e9c2daed34d8319dc629) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3072.50 | 2966.00 |
| providerAWallet | 4129.80 | 4236.10 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 274.2857138 | 274.2857138 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 6.20 | 6.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 302.20 | 302.40 |

## quorum: passed

Payout `2a857bd9f7259b507fc8574c3947e8ca5a4fa984fd5369c8126eef2cfe4d20cb`, final state **Settled**, 53s.

- payout 2a857bd9f7259b507fc8574c3947e8ca5a4fa984fd5369c8126eef2cfe4d20cb
- attestor-1 stopped (2 of 3 left, 2 needed)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`ffd449dae1183fd3…`](https://stellar.expert/explorer/testnet/tx/ffd449dae1183fd338b699abe78730b1ccce60c9c8ab90a169531e3455a29b3d) |
| confirm_received (sender) | [`5f61bf464b78c992…`](https://stellar.expert/explorer/testnet/tx/5f61bf464b78c99268e3db977db04e65a44e5f5491f65d5b993b97a94e625f7e) |
| proof | [`c08e4f7e094d1ffc…`](https://stellar.expert/explorer/testnet/tx/c08e4f7e094d1ffc76f6d9a3427b8d42d3803b2bcfcf53b174e0d849359a3600) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2966.00 | 2864.50 |
| providerAWallet | 4236.10 | 4337.40 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 274.2857138 | 274.2857138 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 6.40 | 6.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 302.40 | 302.60 |

## passkey: passed

Payout `99acf8288ba909bea16e640440ee879b241b3224f9ea61737f5b7ac40ad61a4f`, final state **Settled**, 70s.

- passkey smart account CB56PFCPNNRODHZ3E4TSRD4BCIMYNDBXRVBUGIIDK5A6EH6PW7WLOA5P (public key 04fccb918319d1ec…)
- payout 99acf8288ba909bea16e640440ee879b241b3224f9ea61737f5b7ac40ad61a4f
- fee paid by the sponsor account GDBFLHZCXYNIMJOQQCHPJBJZESIWGJNJNRI5WHI7XZSRFUNHGVGANYTU
- replay with a different expiry: refused

| Step | Transaction |
|---|---|
| passkey smart account deployed (sponsor pays) | [`CB56PFCPNNRODHZ3…`](https://stellar.expert/explorer/testnet/contract/CB56PFCPNNRODHZ3E4TSRD4BCIMYNDBXRVBUGIIDK5A6EH6PW7WLOA5P) |
| create_payout (sender) | [`fc597b901210b782…`](https://stellar.expert/explorer/testnet/tx/fc597b901210b7820f85ccfe877d16a54c1b0d57353100a9e351411eab320abc) |
| confirm_received by the passkey account (fee paid by sponsor) | [`3c101cbe49e0e0aa…`](https://stellar.expert/explorer/testnet/tx/3c101cbe49e0e0aa74907d440c29a3bbe786534dd90e7d087d1faa8f5ab8c0b9) |
| proof | [`f64161488b2b139f…`](https://stellar.expert/explorer/testnet/tx/f64161488b2b139f01fda2a3cb383a4b00953d900bfa31d5b5e43830bfaefbc9) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2864.50 | 2763.00 |
| providerAWallet | 4337.40 | 4438.70 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 274.2857138 | 274.2857138 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 6.60 | 6.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 302.60 | 302.80 |

## ownership: passed

Payout `83123f34c56fa5168de13b70df5726079ec7a216b33dcc898c867ca464292152`, final state **Settled**, 118s.

- payout 83123f34c56fa5168de13b70df5726079ec7a216b33dcc898c867ca464292152
- a new payout while paused: refused as expected (quote failed after 4 tries: POST /v1/payouts -> 502 HostError: Error(Contract, #1))
- pause by a non-owner: refused as expected (pause: HostError: Error(Contract, #48))
- renounce_ownership: refused as expected (renounce_ownership: HostError: Error(Contract, #47))
- pause by the OLD owner: refused as expected (pause: HostError: Error(Contract, #48))
- contract version 3, owner GDDGTXF32DVJSZY4PXKDJQMXBXIKQQR7PASW7RI466ESUWHC2RHECJNS

| Step | Transaction |
|---|---|
| create_payout (sender) | [`05285ca96e0163a5…`](https://stellar.expert/explorer/testnet/tx/05285ca96e0163a5063166e6ba10bbb52335a13831e716f1caf251625288f912) |
| pause (owner) | [`8c1e7c9191778256…`](https://stellar.expert/explorer/testnet/tx/8c1e7c91917782569dd210f5ca02d98a2fed23ca9a97e87a6fae62cd9df335a6) |
| confirm_received while PAUSED (settlement is never blocked) | [`c4bfc7af970fccaf…`](https://stellar.expert/explorer/testnet/tx/c4bfc7af970fccaf58b060b0f748c80bed08c7289f54d88c75b4f376cfc94f9d) |
| unpause (owner) | [`076f50f99cfac15d…`](https://stellar.expert/explorer/testnet/tx/076f50f99cfac15dbdea9af890c75d143ed25b25218998fe2ada4c2c4678f519) |
| transfer_ownership (offer; nothing changes yet) | [`d80dedee6d213fee…`](https://stellar.expert/explorer/testnet/tx/d80dedee6d213fee4859dd266567845eed439fc121dd1fe657546f3a2da8f729) |
| accept_ownership (new owner) | [`cf27ef34304dd8b0…`](https://stellar.expert/explorer/testnet/tx/cf27ef34304dd8b002339d103f31b50f4dfd9633b890c7f146eb4bfafb575697) |
| transfer_ownership back (new owner offers) | [`6d80ce7e652c51e9…`](https://stellar.expert/explorer/testnet/tx/6d80ce7e652c51e9080689739a59b828ce8725574f04057005ba91177e720956) |
| accept_ownership (original owner) | [`a168dbbc67ffd9b7…`](https://stellar.expert/explorer/testnet/tx/a168dbbc67ffd9b7b103e9b35147714af5adfe2a9e6649618b82eaa99cce4038) |
| proof | [`f0eaa871d15f89de…`](https://stellar.expert/explorer/testnet/tx/f0eaa871d15f89dece487bfa9533c0d8a08a98e504976fb1d2085d7dd80ca359) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2763.00 | 2661.50 |
| providerAWallet | 4438.70 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2710.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 274.2857138 | 274.2857138 |
| providerBTbillWallet | 19.04762 | 19.04762 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 6.80 | 7.00 |
| insurance | 0.00 | 0.00 |
| contractHolds | 302.80 | 303.00 |

## failover-repeat-1: passed

Payout `525163f95460ac29a9c3be4e36704baf958c5497fc604da3c9579ecc3cb280a4`, final state **Settled**, 124s.

- payout 525163f95460ac29a9c3be4e36704baf958c5497fc604da3c9579ecc3cb280a4
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`77b48ce0736e9c18…`](https://stellar.expert/explorer/testnet/tx/77b48ce0736e9c18b9826f0afb6a1b598d23184b28c148f4a47b770a77eb9aa0) |
| confirm_received (sender) | [`ae17c7ed862abc11…`](https://stellar.expert/explorer/testnet/tx/ae17c7ed862abc11cedcd1c3281477bc104f7f5cf0214f955c36f43e31c92a40) |
| penalized | [`1987be0c1733f0e7…`](https://stellar.expert/explorer/testnet/tx/1987be0c1733f0e7ec761e818e43720f5f358ce5e7b14e7bfc36a8f333abbf95) |
| proof | [`f0459da2ecbb1d00…`](https://stellar.expert/explorer/testnet/tx/f0459da2ecbb1d00a2010a767538b62c576ccbfa3c99efc06b00fe314ccb836f) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2661.50 | 2560.00 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2710.50 | 2811.80 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 274.2857138 | 272.3809518 |
| providerBTbillWallet | 19.04762 | 20.952382 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 7.00 | 7.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.00 | 303.20 |

## failover-repeat-2: passed

Payout `2c102c46f9318d0b4cff0b9274777dc32a4dcca7ea4322def79712eb60277613`, final state **Settled**, 122s.

- payout 2c102c46f9318d0b4cff0b9274777dc32a4dcca7ea4322def79712eb60277613
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`1cefbeabe1910a21…`](https://stellar.expert/explorer/testnet/tx/1cefbeabe1910a2194c6683ab5a259f6a3490919908fa1ad9ec82962fbd370ff) |
| confirm_received (sender) | [`57bea57a118e32a5…`](https://stellar.expert/explorer/testnet/tx/57bea57a118e32a56766e88cbb0120b303258aea84b54e43ea572e7abcf41cbc) |
| penalized | [`3188e4f9a1c9b410…`](https://stellar.expert/explorer/testnet/tx/3188e4f9a1c9b4102dbe262d2f3299e20d6027be4a435c30eab26de3d49ef745) |
| proof | [`5094f1fda5ef572f…`](https://stellar.expert/explorer/testnet/tx/5094f1fda5ef572fc6d032cc3e4ee0df844d60628c23763e3d9d25196806a75c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2560.00 | 2458.50 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2811.80 | 2913.10 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 272.3809518 | 270.4761898 |
| providerBTbillWallet | 20.952382 | 22.857144 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 7.20 | 7.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.20 | 303.40 |

## failover-repeat-3: passed

Payout `35a700fc711c74511b311d320b02e2343f8f01385d1720ff7b45504695319149`, final state **Settled**, 119s.

- payout 35a700fc711c74511b311d320b02e2343f8f01385d1720ff7b45504695319149
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`d95cd5d6f94af855…`](https://stellar.expert/explorer/testnet/tx/d95cd5d6f94af8557507114799216e74c4753950609041f19df542b5427ca80b) |
| confirm_received (sender) | [`dc9ea4e6e05bc45c…`](https://stellar.expert/explorer/testnet/tx/dc9ea4e6e05bc45c514ea96f9532e26a20d22063ea4d6f899aa70221257895a8) |
| penalized | [`f9f912a7f625d859…`](https://stellar.expert/explorer/testnet/tx/f9f912a7f625d85999a54d1e2ec96695f279f89398d073e41ef88e8ab26cd9ea) |
| proof | [`e4074e6b9c4ad6ed…`](https://stellar.expert/explorer/testnet/tx/e4074e6b9c4ad6ed9e8e65bd244ac4a2eb6ed8cf48c678975aa52c8436866aac) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2458.50 | 2357.00 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2913.10 | 3014.40 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 270.4761898 | 268.5714278 |
| providerBTbillWallet | 22.857144 | 24.761906 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 7.40 | 7.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.40 | 303.60 |

## failover-repeat-4: passed

Payout `189c966c01ef684e0aa6b36eefdf127371287bdc1ec92fb8ed1b984dd0eba922`, final state **Settled**, 124s.

- payout 189c966c01ef684e0aa6b36eefdf127371287bdc1ec92fb8ed1b984dd0eba922
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`76fc041d9bd4688a…`](https://stellar.expert/explorer/testnet/tx/76fc041d9bd4688a48d3b737275694412da5ddc7631fd85336a532672ca6f672) |
| confirm_received (sender) | [`c83eb7f5ebaa1f35…`](https://stellar.expert/explorer/testnet/tx/c83eb7f5ebaa1f35856a0af8d1bb1366fdfbc1e6cfdbfef5af072db050c4fe3b) |
| penalized | [`2bcf04355633f337…`](https://stellar.expert/explorer/testnet/tx/2bcf04355633f337eafd8fddfc1bf2e59a69c1357c0cf67cb093dd02d6c914ae) |
| proof | [`2bb081fc5dac42fb…`](https://stellar.expert/explorer/testnet/tx/2bb081fc5dac42fb04c4999943178a6a4b857daaabf3782fe63b546fd8019876) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2357.00 | 2255.50 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 3014.40 | 3115.70 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 266.6666658 |
| providerBTbillWallet | 24.761906 | 26.666668 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 7.60 | 7.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.60 | 303.80 |

## failover-repeat-5: passed

Payout `396d4a75162cc3c752ba706db1655cb1aad8640eca6471697cc25047c47e884d`, final state **Settled**, 118s.

- payout 396d4a75162cc3c752ba706db1655cb1aad8640eca6471697cc25047c47e884d
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`edbc9b672e912f7a…`](https://stellar.expert/explorer/testnet/tx/edbc9b672e912f7ac34b94c9972dbabf4c1ee5c9d05cb937132126d3b8e7b1fb) |
| confirm_received (sender) | [`653e8701a72f0445…`](https://stellar.expert/explorer/testnet/tx/653e8701a72f04459b429dfd167723f325de9ef0bc78cbc6616d7c1acc2f22ef) |
| penalized | [`9acc1bd8c5223fe8…`](https://stellar.expert/explorer/testnet/tx/9acc1bd8c5223fe8b93a7a82d945e1320b68add1bb1c42b9932a871952d3ce69) |
| proof | [`66db89a973092d69…`](https://stellar.expert/explorer/testnet/tx/66db89a973092d69f842443eebc9e5f525568ea510c75a74995988a93a12b1b2) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2255.50 | 2154.00 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 3115.70 | 3217.00 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 266.6666658 | 264.7619038 |
| providerBTbillWallet | 26.666668 | 28.57143 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 7.80 | 8.00 |
| insurance | 0.00 | 0.00 |
| contractHolds | 303.80 | 304.00 |

## failover-repeat-6: passed

Payout `6d1fde7793aa0f6c00052468455c8c19bf839b22c3997e7dd86f87bb6c3a25a0`, final state **Settled**, 118s.

- payout 6d1fde7793aa0f6c00052468455c8c19bf839b22c3997e7dd86f87bb6c3a25a0
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`37a14b7be8fe693a…`](https://stellar.expert/explorer/testnet/tx/37a14b7be8fe693a430121bcd535f93ea4f8760804a2d0fa4abf3900813e45d9) |
| confirm_received (sender) | [`c5684c8a6f6c0277…`](https://stellar.expert/explorer/testnet/tx/c5684c8a6f6c0277be8a53bb2f6c5005677574c753dab1f28345264baa91de97) |
| penalized | [`3867528198463d7a…`](https://stellar.expert/explorer/testnet/tx/3867528198463d7a9dbed73811d1a4452034a45fe0f9a57046419ffbb2576385) |
| proof | [`fdbb6a77d8fcf670…`](https://stellar.expert/explorer/testnet/tx/fdbb6a77d8fcf6704d6d9e1048703068ce06dca10d97bcf896bbbea4939e4873) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2154.00 | 2052.50 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 3217.00 | 3318.30 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 264.7619038 | 262.8571418 |
| providerBTbillWallet | 28.57143 | 30.476192 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 8.00 | 8.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 304.00 | 304.20 |

## failover-repeat-7: passed

Payout `a96e6a3b02c4a16ee6dd2123dc77f0776196ac436470d13bdd486db159c88ad6`, final state **Settled**, 127s.

- payout a96e6a3b02c4a16ee6dd2123dc77f0776196ac436470d13bdd486db159c88ad6
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`919f5da2b36461de…`](https://stellar.expert/explorer/testnet/tx/919f5da2b36461dead848475416cee7ef1be679df11d88463294d0e8619d3970) |
| confirm_received (sender) | [`d0807a534e92b673…`](https://stellar.expert/explorer/testnet/tx/d0807a534e92b673ae6312ca7435b33f73e9552f3addaceb86bb6326c43d324c) |
| penalized | [`cdb39d4c712802b6…`](https://stellar.expert/explorer/testnet/tx/cdb39d4c712802b66ba230be98ab43b95b10ad1ba1eca0b676ed70f4dc885645) |
| proof | [`e2494997f8f03c46…`](https://stellar.expert/explorer/testnet/tx/e2494997f8f03c469d5f5e34322f0f0038f76e5a256a177e021e7bcdc5696b8a) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 2052.50 | 1951.00 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 3318.30 | 3419.60 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 262.8571418 | 260.9523798 |
| providerBTbillWallet | 30.476192 | 32.380954 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 8.20 | 8.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 304.20 | 304.40 |

## failover-repeat-8: passed

Payout `dcec2c663c65dc9bf158e5337b9fb95b482d8bcccef637fa723b9300534cb68d`, final state **Settled**, 122s.

- payout dcec2c663c65dc9bf158e5337b9fb95b482d8bcccef637fa723b9300534cb68d
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`f79354c111ed7f74…`](https://stellar.expert/explorer/testnet/tx/f79354c111ed7f74ceeacb07a0d262869bc8d64ea73cb5e53a3bb8832e4b45de) |
| confirm_received (sender) | [`dfbddcbdbedf691b…`](https://stellar.expert/explorer/testnet/tx/dfbddcbdbedf691b22293595f4e804379b70b3f093737e8bcf293e4c2cbe3e6b) |
| penalized | [`e7cf0da07fb35d53…`](https://stellar.expert/explorer/testnet/tx/e7cf0da07fb35d53ba184d7e3c7aa1c45aaade678bef14f15dbcd172ba55cd69) |
| proof | [`766c965eb1c25f23…`](https://stellar.expert/explorer/testnet/tx/766c965eb1c25f23f6bb67f2ab067d6959efaae589942c31984d7cf2717bebde) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 1951.00 | 1849.50 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 3419.60 | 3520.90 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 260.9523798 | 259.0476178 |
| providerBTbillWallet | 32.380954 | 34.285716 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 8.40 | 8.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 304.40 | 304.60 |

## failover-repeat-9: passed

Payout `54502e9e4d8fbfd88baa36630aa1e69d79f40308a9b5e5daec3dc07ffddba2ac`, final state **Settled**, 119s.

- payout 54502e9e4d8fbfd88baa36630aa1e69d79f40308a9b5e5daec3dc07ffddba2ac
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`be032d138446fb6c…`](https://stellar.expert/explorer/testnet/tx/be032d138446fb6c8432fab17b7629a263c5e02f6ad1e656f80d3fb9094284b2) |
| confirm_received (sender) | [`f89d11b04b7f6294…`](https://stellar.expert/explorer/testnet/tx/f89d11b04b7f629438c1435f1510f8420854bce6665390afed432503752cff56) |
| penalized | [`d54ea97773fe22ad…`](https://stellar.expert/explorer/testnet/tx/d54ea97773fe22ad8514f287aa53411201806a68844cdb89a4aefe0832147fc7) |
| proof | [`2dbe6070ee432b82…`](https://stellar.expert/explorer/testnet/tx/2dbe6070ee432b8271536a516b45d7cb71e1a5be1a567470d7cc27cfb3b823f5) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 1849.50 | 1748.00 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 3520.90 | 3622.20 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 259.0476178 | 257.1428558 |
| providerBTbillWallet | 34.285716 | 36.190478 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 8.60 | 8.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 304.60 | 304.80 |

## failover-repeat-10: passed

Payout `7d208ab9352ce6da1971f44c08d14910d237cd11cea81cc2c422f35d57608fb1`, final state **Settled**, 127s.

- payout 7d208ab9352ce6da1971f44c08d14910d237cd11cea81cc2c422f35d57608fb1
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`8cb176b853ad1277…`](https://stellar.expert/explorer/testnet/tx/8cb176b853ad1277113d512755a0e2d830158789b6d26ee97b606e4a324a9713) |
| confirm_received (sender) | [`3175d9af9823dcf7…`](https://stellar.expert/explorer/testnet/tx/3175d9af9823dcf7b46e9e83becc07c5291ec4d89851f7754696486965f91576) |
| penalized | [`a9e4a3e46c4fa38d…`](https://stellar.expert/explorer/testnet/tx/a9e4a3e46c4fa38d34c323b1c50fa0a53a6e535b214ce35133e031eee0218543) |
| proof | [`5e8657db31e3fcac…`](https://stellar.expert/explorer/testnet/tx/5e8657db31e3fcac6dc6ad1143dbe4b3302dd56f1f74fe732e04008b5ec7997d) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 1748.00 | 1646.50 |
| providerAWallet | 4540.00 | 4540.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 3622.20 | 3723.50 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 257.1428558 | 255.2380938 |
| providerBTbillWallet | 36.190478 | 38.09524 |
| senderTbillWallet | 3.809524 | 3.809524 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 8.80 | 9.00 |
| insurance | 0.00 | 0.00 |
| contractHolds | 304.80 | 305.00 |
