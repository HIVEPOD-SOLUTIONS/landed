# Testnet evidence

Generated 2026-12-24T00:28:06.417Z by `npm run evidence`. Stellar **testnet** only. The bank and exchange rate are simulated.

- Landed contract: [`CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4`](https://stellar.expert/explorer/testnet/contract/CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4)
- Token (self-issued): `tUSDC` contract [`CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU`](https://stellar.expert/explorer/testnet/contract/CAE2H4XWX4VZ3XMHKI4YB6WZJSPIBDD4XXDDC7PDLWNWVH6THDH7IYLU), issuer `GBLREQWQODK5OI5ZY3IUAHP6AO7KE272PFTNC47N5YHAWX3OHAAGWWJX`
- Deploy transaction: [`a10b19c3e564bb989aa06e880e69609868bca49a4a9e78bf49c29f17086d8d7a`](https://stellar.expert/explorer/testnet/tx/a10b19c3e564bb989aa06e880e69609868bca49a4a9e78bf49c29f17086d8d7a)
- Contract WASM hash: `dfc8218ab64322cb3e5086b1af3906911c0859b8bad245fe8e1bd6c5244318e0`

## normal: passed

Payout `c5aed9bf8b8682d5ee7097c37e1119612ad2719fbfac597b57521e54b78cbac5`, final state **Settled**, 64s.

- payout c5aed9bf8b8682d5ee7097c37e1119612ad2719fbfac597b57521e54b78cbac5
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`895c0fda5b112723…`](https://stellar.expert/explorer/testnet/tx/895c0fda5b112723d9dca6414cc875ad1e66860b651939a492ece6cc754a33d6) |
| confirm_received (sender) | [`c0ddb3016d711c70…`](https://stellar.expert/explorer/testnet/tx/c0ddb3016d711c70ce5facc8d2b2bf87bb4f62f7a6c8e5408e4d19de1b9d6990) |
| proof | [`5f02442d1f474f68…`](https://stellar.expert/explorer/testnet/tx/5f02442d1f474f68c3efce0d449d277d922395b76c3b28d259433f0289f02a83) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 1075.25 | 973.75 |
| providerAWallet | 5700.005 | 5801.305 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4129.665 | 4129.665 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 291.4285709 | 291.4285709 |
| providerBTbillWallet | 45.8095261 | 45.8095261 |
| senderTbillWallet | 5.8095241 | 5.8095241 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.08 | 12.28 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.08 | 310.28 |

## failover: passed

Payout `132f0bb6b2dc802f5a26f18d92a8969da613a265f2727a6d3094c37f81df0a25`, final state **Settled**, 131s.

- payout 132f0bb6b2dc802f5a26f18d92a8969da613a265f2727a6d3094c37f81df0a25
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`58484706cdd93ada…`](https://stellar.expert/explorer/testnet/tx/58484706cdd93ada3fdf54313ff6538fef12ec90ee60849812bdad2434caa022) |
| confirm_received (sender) | [`cd511d253221205d…`](https://stellar.expert/explorer/testnet/tx/cd511d253221205dce9b417dfabe3fa8ae1bdd8f905df25c8cc69be95239377f) |
| penalized | [`26c2251389ae2ff4…`](https://stellar.expert/explorer/testnet/tx/26c2251389ae2ff4d676f0bedff31cfceb3f1c9bef69601fb84d00c7785b61e4) |
| proof | [`9e59654f19234c4e…`](https://stellar.expert/explorer/testnet/tx/9e59654f19234c4ee76a3f0d55f5c7c911db6821286d39988669e4db3cd0c5c1) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 973.75 | 872.25 |
| providerAWallet | 5801.305 | 5801.305 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4129.665 | 4230.965 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 291.4285709 | 289.5238089 |
| providerBTbillWallet | 45.8095261 | 47.7142881 |
| senderTbillWallet | 5.8095241 | 5.8095241 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.28 | 12.48 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.28 | 310.48 |

## bothfail: passed

Payout `a8232885b56df276eaf1fb3f4b85bc08e22efc9bce5375b1bc654f6b1f966a1a`, final state **Refunded**, 189s.

- payout a8232885b56df276eaf1fb3f4b85bc08e22efc9bce5375b1bc654f6b1f966a1a
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed both providers

| Step | Transaction |
|---|---|
| create_payout (sender) | [`b4f44dd4d3e767e4…`](https://stellar.expert/explorer/testnet/tx/b4f44dd4d3e767e4a01f276bd0effeb01d83a33cc5d80aab1a850ff94fe2179f) |
| penalized | [`6e93cf1ab8c61e57…`](https://stellar.expert/explorer/testnet/tx/6e93cf1ab8c61e57340a30daac0bbc01fc85f596f8b49ba7c5a8b6d934c94ccb) |
| penalized | [`9b74547022a7a635…`](https://stellar.expert/explorer/testnet/tx/9b74547022a7a63501f5379e59c31c606bb77d02915873a3bf1b9f1691a47a64) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 872.25 | 874.25 |
| providerAWallet | 5801.305 | 5801.305 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 298.00 | 296.00 |
| providerATbillDeposit | 289.5238089 | 287.6190469 |
| providerBTbillWallet | 0.00 | 47.7142881 |
| senderTbillWallet | 5.8095241 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.48 | 12.48 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.48 | 308.48 |

## baddest: passed

Payout `cdd7c095bf2d214765ee638417cd26ac809e5b307617dd8f1bae9a0c391d704f`, final state **Refunded**, 43s.

- payout cdd7c095bf2d214765ee638417cd26ac809e5b307617dd8f1bae9a0c391d704f
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`453aa0bbb8fc277c…`](https://stellar.expert/explorer/testnet/tx/453aa0bbb8fc277c8e469bd5fac31d7e6fd0614cb21cb60cd33b6bd09f462f7d) |
| refunded | [`33636a63fbab5ac9…`](https://stellar.expert/explorer/testnet/tx/33636a63fbab5ac94aeb2c10c397e55a54f6cdb761534d09d58e96a2df53731d) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 874.25 | 874.25 |
| providerAWallet | 5801.305 | 5801.305 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 287.6190469 | 287.6190469 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.48 | 12.48 |
| insurance | 0.00 | 0.00 |
| contractHolds | 308.48 | 308.48 |

## dispute: passed

Payout `70846e6eca40b102899536d8268264578535c390e62746aadf179c9c2b9363a6`, final state **Refunded**, 61s.

- payout 70846e6eca40b102899536d8268264578535c390e62746aadf179c9c2b9363a6
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- claimant record for the disputing sender: 4 opened, 2 rejected, 2 upheld (flagged as a repeat claimant)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`708814d8bbaaa569…`](https://stellar.expert/explorer/testnet/tx/708814d8bbaaa569b943615264a7fddaca343187706e055dfd129611feeead1e) |
| open_dispute (sender) | [`73208ab6e71d1b86…`](https://stellar.expert/explorer/testnet/tx/73208ab6e71d1b868b0f17dab6b9fd5ccc4c8fb96d608e05ff0692ab22011601) |
| resolve_dispute: sender wins (arbiter) | [`a10d857c8c01c2e3…`](https://stellar.expert/explorer/testnet/tx/a10d857c8c01c2e3990e18b02120780bae9ceedeaff19a2a92c2f2504157e639) |
| proof | [`97a6e1bd083ede75…`](https://stellar.expert/explorer/testnet/tx/97a6e1bd083ede754d2db170ad2186c5b8054e186207efd9a86671915a17a4cb) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 874.25 | 874.25 |
| providerAWallet | 5801.305 | 5801.305 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 287.6190469 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.48 | 12.48 |
| insurance | 0.00 | 0.00 |
| contractHolds | 308.48 | 308.48 |

## deposit: passed

Payout `2ffffd5a684a0805840252b3c73752c40da2a5087a985290d1548d06cada704b`, final state **Settled**, 69s.

- deposit address WBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG6KSZY3IOWCOSDQ7L4
- payout 2ffffd5a684a0805840252b3c73752c40da2a5087a985290d1548d06cada704b

| Step | Transaction |
|---|---|
| create_deposit_payout (sender) | [`6d11c22bf1ef2f5a…`](https://stellar.expert/explorer/testnet/tx/6d11c22bf1ef2f5a10b4d270a48987787e15a6716ab0334a95c4a449db4b910d) |
| token transfer to the W... deposit address (sender wallet) | [`6272511dbcc06195…`](https://stellar.expert/explorer/testnet/tx/6272511dbcc0619521a386171a7dd852acc7d506352fb944b019271bd3d3c935) |
| confirm_received (sender) | [`e1f0b9e7f15f2142…`](https://stellar.expert/explorer/testnet/tx/e1f0b9e7f15f21424b79fdaeee6357852432aa0b18eb5f4ce8114fa1bd72c278) |
| funded | [`2384a752467377bf…`](https://stellar.expert/explorer/testnet/tx/2384a752467377bf2accd9a858bad148f770ec221e314a88e42e94ba86324295) |
| proof | [`384b46abca6bd560…`](https://stellar.expert/explorer/testnet/tx/384b46abca6bd560a03e1215ee22e37653fceeb966f72cdf29ce07d0623c5e5a) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 874.25 | 772.75 |
| providerAWallet | 5801.305 | 5902.605 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.48 | 12.68 |
| insurance | 0.00 | 0.00 |
| contractHolds | 308.48 | 308.68 |

## stray: passed

Payout `91108765f2f5ba3fb1025afdd8c0a3f308ebda0a79b5b27c55cb980155b2b2d3`, final state **Settled**, 110s.

- deposit address WBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG76WKEUYHGGG34NUCC
- payout 91108765f2f5ba3fb1025afdd8c0a3f308ebda0a79b5b27c55cb980155b2b2d3
- unaccounted tokens in the contract afterwards: 0.00

| Step | Transaction |
|---|---|
| create_deposit_payout (sender) | [`35ee8ed1d8313cf8…`](https://stellar.expert/explorer/testnet/tx/35ee8ed1d8313cf869b926f65ede9cc5d487d87caa1e16e45ec89a254b7b0510) |
| WRONG-amount transfer to the deposit address (50 of 101) | [`fbee7c44ed8bac8d…`](https://stellar.expert/explorer/testnet/tx/fbee7c44ed8bac8dabea644b365e68deee5d07447cd3d2d510055f719209bd42) |
| refund_stray: 50.00 sent back | [`6b3e003a9245eff8…`](https://stellar.expert/explorer/testnet/tx/6b3e003a9245eff854696e5cd0c50b0d4443a08e766837645e89848e243bc2b5) |
| exact transfer to the deposit address | [`6da7cb132e4247e1…`](https://stellar.expert/explorer/testnet/tx/6da7cb132e4247e192eb9f00826049ab49109b4045d8bec94a4cde41ce44a42c) |
| confirm_received (sender) | [`d8dde3ed7708e86f…`](https://stellar.expert/explorer/testnet/tx/d8dde3ed7708e86f2225769cd3f0d8432e809ec3f6611e10c6d483df6720d218) |
| funded | [`1f694c06dd68efc8…`](https://stellar.expert/explorer/testnet/tx/1f694c06dd68efc8142eccf5ff177914e4c9f84361d473f4608c2df7ed2046a4) |
| proof | [`151c2315b9fe9a29…`](https://stellar.expert/explorer/testnet/tx/151c2315b9fe9a2994e170466745882e428f56e49bb3948b647a24bbbfcfecb9) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 772.75 | 671.25 |
| providerAWallet | 5902.605 | 6003.905 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.68 | 12.88 |
| insurance | 0.00 | 0.00 |
| contractHolds | 308.68 | 308.88 |

## rejected: passed

Payout `e256bacd2c1cc4d97d49cbe716760b6b04a35011dc858e24786210c89d7a7fcf`, final state **Settled**, 72s.

- payout e256bacd2c1cc4d97d49cbe716760b6b04a35011dc858e24786210c89d7a7fcf
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- claimant record for the disputing sender: 5 opened, 3 rejected, 2 upheld (flagged as a repeat claimant)
- the dispute bond was forfeited to the provider

| Step | Transaction |
|---|---|
| create_payout (sender) | [`aee6667aa9cd06e9…`](https://stellar.expert/explorer/testnet/tx/aee6667aa9cd06e944528bf26d9778d6695be22b3432fed3aae13575cc273c37) |
| open_dispute + bond (sender) | [`4c0ee6368a3b6f26…`](https://stellar.expert/explorer/testnet/tx/4c0ee6368a3b6f2623b97e38ded695f1ce2ca2abc6a07274fe7e2a3b85b39589) |
| resolve_dispute: provider wins, bond forfeited (arbiter) | [`93a885e8baaf3b2d…`](https://stellar.expert/explorer/testnet/tx/93a885e8baaf3b2d3ed576d25afbd44cae2c3dc01bec789f7349a2f15aaa497b) |
| proof | [`ff1e92844be6fe07…`](https://stellar.expert/explorer/testnet/tx/ff1e92844be6fe0777a1f707eb479de0a66b5e1d58333899d3974b92629788f5) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 671.25 | 564.75 |
| providerAWallet | 6003.905 | 6110.205 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 12.88 | 13.08 |
| insurance | 0.00 | 0.00 |
| contractHolds | 308.88 | 309.08 |

## quorum: passed

Payout `e1135c6da6aabb9a35dfbfe83bef6f88eb168e98eb10da15da5d3443606776e1`, final state **Settled**, 50s.

- payout e1135c6da6aabb9a35dfbfe83bef6f88eb168e98eb10da15da5d3443606776e1
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- attestor-1 stopped (2 of 3 left, 2 needed)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`702b30d08245c95a…`](https://stellar.expert/explorer/testnet/tx/702b30d08245c95a797943c7e609c26fb7723c9f366a0cbd8101d6a17120ae7d) |
| confirm_received (sender) | [`7b7b43a9a90cbb48…`](https://stellar.expert/explorer/testnet/tx/7b7b43a9a90cbb48be340e2cba653c700f0565fe919f51a513117c3f08f7e8bd) |
| proof | [`0fc75388c27314da…`](https://stellar.expert/explorer/testnet/tx/0fc75388c27314da667f1b6a5a17e9e254292d47ef916f86e929c88216642d85) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 564.75 | 463.25 |
| providerAWallet | 6110.205 | 6211.505 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 13.08 | 13.28 |
| insurance | 0.00 | 0.00 |
| contractHolds | 309.08 | 309.28 |

## passkey: passed

Payout `3cd4a66acbad88c1691a2594476bed7534db93390d60056289cbaa7eab3fd92b`, final state **Settled**, 69s.

- passkey smart account CBLG25ZRK67QHMJ6UE7ITBNZKDEYQHOXGX4ZX26OSTR6Z5IPYOQHR25P (public key 040ef978ff55efac…)
- payout 3cd4a66acbad88c1691a2594476bed7534db93390d60056289cbaa7eab3fd92b
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- fee paid by the sponsor account GDBFLHZCXYNIMJOQQCHPJBJZESIWGJNJNRI5WHI7XZSRFUNHGVGANYTU
- replay with a different expiry: refused

| Step | Transaction |
|---|---|
| passkey smart account deployed (sponsor pays) | [`CBLG25ZRK67QHMJ6…`](https://stellar.expert/explorer/testnet/contract/CBLG25ZRK67QHMJ6UE7ITBNZKDEYQHOXGX4ZX26OSTR6Z5IPYOQHR25P) |
| create_payout (sender) | [`d3abde664966a6ac…`](https://stellar.expert/explorer/testnet/tx/d3abde664966a6ac1842e3fadf324158cfec21cd872794f08bc57d877a103ebd) |
| confirm_received by the passkey account (fee paid by sponsor) | [`c630122c13e7f1e4…`](https://stellar.expert/explorer/testnet/tx/c630122c13e7f1e4448aacd570701e77621ba0f3dfc23646c54670dc9905f2e9) |
| proof | [`9716109be08613a0…`](https://stellar.expert/explorer/testnet/tx/9716109be08613a0040053621d2a6dadd79faf86067d9bcc13bdf6faa01a6b08) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 463.25 | 361.75 |
| providerAWallet | 6211.505 | 6312.805 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 13.28 | 13.48 |
| insurance | 0.00 | 0.00 |
| contractHolds | 309.28 | 309.48 |

## ownership: passed

Payout `9a704d852b7925defb35745af4d0f3f542bbe0a51d22d9f99b12eb7d94c88357`, final state **Settled**, 116s.

- payout 9a704d852b7925defb35745af4d0f3f542bbe0a51d22d9f99b12eb7d94c88357
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- a new payout while paused: refused as expected (quote failed after 4 tries: POST /v1/payouts -> 502 HostError: Error(Contract, #1))
- pause by a non-owner: refused as expected (pause: HostError: Error(Contract, #48))
- renounce_ownership: refused as expected (renounce_ownership: HostError: Error(Contract, #47))
- pause by the OLD owner: refused as expected (pause: HostError: Error(Contract, #48))
- contract version 4, owner GDDGTXF32DVJSZY4PXKDJQMXBXIKQQR7PASW7RI466ESUWHC2RHECJNS

| Step | Transaction |
|---|---|
| create_payout (sender) | [`a1cea403b6f4b0c9…`](https://stellar.expert/explorer/testnet/tx/a1cea403b6f4b0c986cbd4ba70072f6e6a5ffadea38be751737d846a700d1392) |
| pause (owner) | [`fd2001628e24b89c…`](https://stellar.expert/explorer/testnet/tx/fd2001628e24b89c49bb47aac5c4395ed9eec6dc31ed78bfcee9f158b97069cd) |
| confirm_received while PAUSED (settlement is never blocked) | [`c2497447cf2451f3…`](https://stellar.expert/explorer/testnet/tx/c2497447cf2451f3fc247ae55a1614ee57da4a8858cedf27e90c0a17518fcb9c) |
| unpause (owner) | [`6ee0ba6dfbe2037e…`](https://stellar.expert/explorer/testnet/tx/6ee0ba6dfbe2037e37d6450c9ccaab81304aa856cbbb9717d188b26125ed79c7) |
| transfer_ownership (offer; nothing changes yet) | [`2563f0d1865e8454…`](https://stellar.expert/explorer/testnet/tx/2563f0d1865e84543684526e02b962fb702cbfb1538b7ac10f5dba6aaf5b21ff) |
| accept_ownership (new owner) | [`8cfb8e981245060a…`](https://stellar.expert/explorer/testnet/tx/8cfb8e981245060a93525cecefcb7780f506aa34c672343a3fbbda4c1f3acb16) |
| transfer_ownership back (new owner offers) | [`69871915b0bcd6b8…`](https://stellar.expert/explorer/testnet/tx/69871915b0bcd6b8dc4463faa6b1e06305ba5a09e4bd0ddbb9981ce4fa6d265c) |
| accept_ownership (original owner) | [`04a07d21a1b6b955…`](https://stellar.expert/explorer/testnet/tx/04a07d21a1b6b9552bd1cdbd4a4caf154aa7e767d8cbbcea1b406ba2117463c8) |
| proof | [`7549b2f14706b575…`](https://stellar.expert/explorer/testnet/tx/7549b2f14706b5756ef444b201249ca4b7ac4ffb7c11207197475ee05d3cb938) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 361.75 | 260.25 |
| providerAWallet | 6312.805 | 6414.105 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 13.48 | 13.68 |
| insurance | 0.00 | 0.00 |
| contractHolds | 309.48 | 309.68 |

## multisig: passed

Payout `98baf00240664ac97939eba3afe122ee5033d450679ded65b9b6ec3e0d85ba77`, final state **Settled**, 104s.

- payout 98baf00240664ac97939eba3afe122ee5033d450679ded65b9b6ec3e0d85ba77
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- multisig account CDVPL6PFZNTN5TBOSFJ6XPUWZLLXPE67STLRQWNLKGT7NRFNOOTE5ZQM: 2 of 3 ed25519 keys; it now owns the contract
- pause with ONE of the three keys: refused as expected (pause: HostError: Error(Auth, InvalidAction))
- pause by the old admin key: refused as expected (pause: HostError: Error(Contract, #48))
- pause signed twice by the SAME key: refused as expected (pause: HostError: Error(Auth, InvalidAction))
- ownership is back with GDDGTXF32DVJSZY4PXKDJQMXBXIKQQR7PASW7RI466ESUWHC2RHECJNS

| Step | Transaction |
|---|---|
| create_payout (sender) | [`0068db29e267ef04…`](https://stellar.expert/explorer/testnet/tx/0068db29e267ef04a1439a6f02dbf0633f2d92a1544452101abd25a7c3b996f3) |
| confirm_received (sender) | [`9181a41a7f771660…`](https://stellar.expert/explorer/testnet/tx/9181a41a7f771660737e75b40ed4f83904ed86653e609b947efc74fcf2b85eef) |
| transfer_ownership: the admin offers ownership to the multisig account | [`12b14b373b86b564…`](https://stellar.expert/explorer/testnet/tx/12b14b373b86b564afb0edcc01760e26bed9323da2bf6c435601c191be8f4899) |
| accept_ownership: signed by 2 of 3 keys | [`bfb265a7437cdf2c…`](https://stellar.expert/explorer/testnet/tx/bfb265a7437cdf2c4d3447d0a257f51255601d23b93cc4b42c95b0e40818947e) |
| pause: signed by keys 1 and 3 | [`8228c97298739fca…`](https://stellar.expert/explorer/testnet/tx/8228c97298739fca75ce99863c84f311a4ec2c4592915db1d7a52c9ffa006dcf) |
| unpause: signed by keys 2 and 3 | [`e415a6895a7f6bdf…`](https://stellar.expert/explorer/testnet/tx/e415a6895a7f6bdf127dadf276f4de30d51d136432ff4669f1aa6e4b69396074) |
| transfer_ownership back: signed by 2 of 3 keys | [`4491c9a8962ab3fd…`](https://stellar.expert/explorer/testnet/tx/4491c9a8962ab3fd2aecd5c9e59565914deaf083d7c3f5fc922ca9610ef63137) |
| accept_ownership: the admin takes it back | [`ed2ade6808ec3805…`](https://stellar.expert/explorer/testnet/tx/ed2ade6808ec38057c7725800214f87e128902acd0f29f5736571983dcc3d803) |
| proof | [`9402cc55a73d1165…`](https://stellar.expert/explorer/testnet/tx/9402cc55a73d1165c0e0af7b037591fab0cd76ae9f8aebf9a6715d4b5e94e34a) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 260.25 | 158.75 |
| providerAWallet | 6414.105 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4230.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 268.5714278 |
| providerBTbillWallet | 47.7142881 | 47.7142881 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 13.68 | 13.88 |
| insurance | 0.00 | 0.00 |
| contractHolds | 309.68 | 309.88 |

## failover-repeat-1: passed

Payout `115608e17fc7432f257921b4f6a4b8ecc1701a7583d005e7ec8a5031d4b58b03`, final state **Settled**, 129s.

- payout 115608e17fc7432f257921b4f6a4b8ecc1701a7583d005e7ec8a5031d4b58b03
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`32f8f3e0a91baa7c…`](https://stellar.expert/explorer/testnet/tx/32f8f3e0a91baa7c8e5fe5e9d57cced60fab15ae4d926c24038cd947220afc55) |
| confirm_received (sender) | [`466e369f18d51916…`](https://stellar.expert/explorer/testnet/tx/466e369f18d51916804a60e20bc994e2ce17b34b35f94a3da5027a34bf7df676) |
| penalized | [`65870e6c6db103c7…`](https://stellar.expert/explorer/testnet/tx/65870e6c6db103c7b41884de187316405781c40619f63473dbb06f468d54d76e) |
| proof | [`b98efd12bd64f79a…`](https://stellar.expert/explorer/testnet/tx/b98efd12bd64f79acb41c3d3474eb7fa539cc37ff67b260ac19c30c688d97aa4) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 1158.75 | 1057.25 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4230.965 | 4332.265 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 268.5714278 | 266.6666658 |
| providerBTbillWallet | 47.7142881 | 49.6190501 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 13.88 | 14.08 |
| insurance | 0.00 | 0.00 |
| contractHolds | 309.88 | 310.08 |

## failover-repeat-2: passed

Payout `1cc4181f7e488f083338fa17d326100a0f492277a89f700023285a25d1e56d16`, final state **Settled**, 132s.

- payout 1cc4181f7e488f083338fa17d326100a0f492277a89f700023285a25d1e56d16
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`4f1af31f98ab6e8d…`](https://stellar.expert/explorer/testnet/tx/4f1af31f98ab6e8df5603a9eed941c0206aef47904808c454b0b1dca7f1eea2d) |
| confirm_received (sender) | [`6f2ddeadecac35a4…`](https://stellar.expert/explorer/testnet/tx/6f2ddeadecac35a4ab549685bf050c94a8e3fd0f04f7c0e93375e5d5b03f3ef0) |
| penalized | [`05b205af66335b10…`](https://stellar.expert/explorer/testnet/tx/05b205af66335b1013957ebf9425289b9eb3c96d73c1422eced1e458558483f2) |
| proof | [`b380783b62518410…`](https://stellar.expert/explorer/testnet/tx/b380783b62518410c3455d421b13d4c23b5763c8b862f58614ef3b34da998da2) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 1057.25 | 955.75 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4332.265 | 4433.565 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 266.6666658 | 264.7619038 |
| providerBTbillWallet | 49.6190501 | 51.5238121 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 14.08 | 14.28 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.08 | 310.28 |

## failover-repeat-3: passed

Payout `cfdf645971af9b524962959a3a7b9ccaf81ee98202a1418dc64051f57ef92178`, final state **Settled**, 122s.

- payout cfdf645971af9b524962959a3a7b9ccaf81ee98202a1418dc64051f57ef92178
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`008fbc52a14fe011…`](https://stellar.expert/explorer/testnet/tx/008fbc52a14fe011ec2ed9459dbf1fba8595a44d9726b9a21d7511ee3b9f4473) |
| confirm_received (sender) | [`cf3ea5582079029b…`](https://stellar.expert/explorer/testnet/tx/cf3ea5582079029bb5017f21c04f9df4bbe64f9330fb5d2de4d722b054a32c67) |
| penalized | [`22037a7284be8b7f…`](https://stellar.expert/explorer/testnet/tx/22037a7284be8b7f93f6dc162cbac62ef43d0a1dabce81038f5ac13568bad4c4) |
| proof | [`e248479151d2e46b…`](https://stellar.expert/explorer/testnet/tx/e248479151d2e46b3c1178108c00f318bc0c9897ab293b9e1994a54eead15b70) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 955.75 | 854.25 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4433.565 | 4534.865 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 264.7619038 | 262.8571418 |
| providerBTbillWallet | 51.5238121 | 53.4285741 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 14.28 | 14.48 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.28 | 310.48 |

## failover-repeat-4: passed

Payout `e781573c3ba687871e5860b0c00f99702fac6686974eb954b73148fc0823af1b`, final state **Settled**, 133s.

- payout e781573c3ba687871e5860b0c00f99702fac6686974eb954b73148fc0823af1b
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`1ffab63f3f67ae1a…`](https://stellar.expert/explorer/testnet/tx/1ffab63f3f67ae1a7e6c955a470b588cdcc92e23bcdbef6b4407a5139e46d3ce) |
| confirm_received (sender) | [`387be95c155570aa…`](https://stellar.expert/explorer/testnet/tx/387be95c155570aa539e7ce30c46a5ec697435edb8b4986b95197aab61c18267) |
| penalized | [`b44b2526ac22d286…`](https://stellar.expert/explorer/testnet/tx/b44b2526ac22d286382ab7349e8b596afd8b944ca658b6555111022bfd80cc45) |
| proof | [`3a964b2c54dd4a18…`](https://stellar.expert/explorer/testnet/tx/3a964b2c54dd4a182733f9180eeccf24b2f3c6d875b60b37514eee8ff90c853e) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 854.25 | 752.75 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4534.865 | 4636.165 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 262.8571418 | 260.9523798 |
| providerBTbillWallet | 53.4285741 | 55.3333361 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 14.48 | 14.68 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.48 | 310.68 |

## failover-repeat-5: passed

Payout `ac2bbe6eca6c1a027dd2e0378b2a3726a8a4d6653fad7b10632ce10504423435`, final state **Settled**, 129s.

- payout ac2bbe6eca6c1a027dd2e0378b2a3726a8a4d6653fad7b10632ce10504423435
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`b76ae51cb98d42d9…`](https://stellar.expert/explorer/testnet/tx/b76ae51cb98d42d995c5ff3d83f7172db1c558c1885d744e5c8d46ea62b66e68) |
| confirm_received (sender) | [`c0dd5067295e9445…`](https://stellar.expert/explorer/testnet/tx/c0dd5067295e9445fcacab0a5eb30393f42a8c694c9000f22dbbbcd0e78a53cd) |
| penalized | [`05cc3bb459d5fd50…`](https://stellar.expert/explorer/testnet/tx/05cc3bb459d5fd50809831b6b9b4b59cd9117c0e61a5c786c5129e3506baefb1) |
| proof | [`6377184a5dd0dca0…`](https://stellar.expert/explorer/testnet/tx/6377184a5dd0dca0f7888bd6d3e3e12fdee3aef9c72146dd3bcfb3da16628ffb) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 752.75 | 651.25 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4636.165 | 4737.465 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 260.9523798 | 259.0476178 |
| providerBTbillWallet | 55.3333361 | 57.2380981 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 14.68 | 14.88 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.68 | 310.88 |

## failover-repeat-6: passed

Payout `9d31f065e7868bc876d130367713d492a348e2426ac19e75a0644e5cf46d7a76`, final state **Settled**, 134s.

- payout 9d31f065e7868bc876d130367713d492a348e2426ac19e75a0644e5cf46d7a76
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`dd650eff9ed4cf58…`](https://stellar.expert/explorer/testnet/tx/dd650eff9ed4cf58e3de92f75c96f832a4a521025488b4d5f8ba43f80dfe53d5) |
| confirm_received (sender) | [`30cd96806a11961c…`](https://stellar.expert/explorer/testnet/tx/30cd96806a11961cf2e1ac798553a4c2c445859aa6a2f9cd80ee4b3ab62ec72c) |
| penalized | [`c63bdf670fda198e…`](https://stellar.expert/explorer/testnet/tx/c63bdf670fda198e4e3a8601233b0ed1f75c74dc1a7d2058587c21f9a2fe7753) |
| proof | [`f5e9eed04ea8b054…`](https://stellar.expert/explorer/testnet/tx/f5e9eed04ea8b054be12f740ec7e9c0e75e9d33cbadf6669111a254a35a12b69) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 651.25 | 549.75 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4737.465 | 4838.765 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 259.0476178 | 257.1428558 |
| providerBTbillWallet | 57.2380981 | 59.1428601 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 14.88 | 15.08 |
| insurance | 0.00 | 0.00 |
| contractHolds | 310.88 | 311.08 |

## failover-repeat-7: passed

Payout `2737848e5194b21c886ef8779c5e1ddd6f6b8bb7b2c0f9338c8e6f8da29d64e0`, final state **Settled**, 117s.

- payout 2737848e5194b21c886ef8779c5e1ddd6f6b8bb7b2c0f9338c8e6f8da29d64e0
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`10a101a860a4e3bf…`](https://stellar.expert/explorer/testnet/tx/10a101a860a4e3bff5c5548e3ffb90b424f3a2a629d19e568599de0602c6b7e6) |
| confirm_received (sender) | [`6d5a594b2eead582…`](https://stellar.expert/explorer/testnet/tx/6d5a594b2eead5822e53130620ad4e4ae84ac23dc22dc8ebdeaf320a871e6aab) |
| penalized | [`9a8255006aa8bac2…`](https://stellar.expert/explorer/testnet/tx/9a8255006aa8bac2aad9eee471ffb5ecdc3707b7b351e93bab525f556eb0664c) |
| proof | [`ef942824c880f53c…`](https://stellar.expert/explorer/testnet/tx/ef942824c880f53ced43741d1aa60b583220804b6d9b0a68796effbebcf15964) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 549.75 | 448.25 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4838.765 | 4940.065 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 257.1428558 | 255.2380938 |
| providerBTbillWallet | 59.1428601 | 61.0476221 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 15.08 | 15.28 |
| insurance | 0.00 | 0.00 |
| contractHolds | 311.08 | 311.28 |

## failover-repeat-8: passed

Payout `49a41ffabf999d71296ba56cce83fae655d79c90b3332d5c33271442dc076bf0`, final state **Settled**, 146s.

- payout 49a41ffabf999d71296ba56cce83fae655d79c90b3332d5c33271442dc076bf0
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`c7ad5057f72b8e4c…`](https://stellar.expert/explorer/testnet/tx/c7ad5057f72b8e4cc346f4ceecaf8ba021403f309101c6ce0659bdd4eade850e) |
| confirm_received (sender) | [`85783374faccbac9…`](https://stellar.expert/explorer/testnet/tx/85783374faccbac972c2944ce3db1007cf39e253bb9b44b3ed42d13c9d158dd4) |
| penalized | [`1ca83634b49e87fb…`](https://stellar.expert/explorer/testnet/tx/1ca83634b49e87fbbdf1bb04e1652f88029cf71b8f9ddbcb6923e284756dc0ff) |
| proof | [`488d09d9874b5fb5…`](https://stellar.expert/explorer/testnet/tx/488d09d9874b5fb52b4363c236ecaa799a541a030ca49f76e47ba567c60421d9) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 448.25 | 346.75 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 4940.065 | 5041.365 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 255.2380938 | 253.3333318 |
| providerBTbillWallet | 61.0476221 | 62.9523841 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 15.28 | 15.48 |
| insurance | 0.00 | 0.00 |
| contractHolds | 311.28 | 311.48 |

## failover-repeat-9: passed

Payout `57246e7993b6f286afd4cedd4b3039565c6dab64f3e874206aed32434677db55`, final state **Settled**, 129s.

- payout 57246e7993b6f286afd4cedd4b3039565c6dab64f3e874206aed32434677db55
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`0e8f79724aa7e218…`](https://stellar.expert/explorer/testnet/tx/0e8f79724aa7e218dea00755f06267e028a359da117affe136d887f5d72dfeae) |
| confirm_received (sender) | [`af1ba4bef8925bf4…`](https://stellar.expert/explorer/testnet/tx/af1ba4bef8925bf481dd43f855cdde76ab357e335e764dee670fb387c2aae83f) |
| penalized | [`d6babed788df2989…`](https://stellar.expert/explorer/testnet/tx/d6babed788df29894c09c19f4813ca0cf2228ee66f1b19ffc89c433df5ff93b5) |
| proof | [`5df5cd785e46afa4…`](https://stellar.expert/explorer/testnet/tx/5df5cd785e46afa44d82d9f8a2b5ad4023aecc356afe70a8057495df7cf1d2df) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 346.75 | 245.25 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 5041.365 | 5142.665 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 253.3333318 | 251.4285698 |
| providerBTbillWallet | 62.9523841 | 64.8571461 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 15.48 | 15.68 |
| insurance | 0.00 | 0.00 |
| contractHolds | 311.48 | 311.68 |

## failover-repeat-10: passed

Payout `189013820c151c402b57c73ce773cb4ce933c4ae3c4c68c0719f8dce4a09fe1c`, final state **Settled**, 136s.

- payout 189013820c151c402b57c73ce773cb4ce933c4ae3c4c68c0719f8dce4a09fe1c
- reserve taken: primary 120% (rated Poor), backup 100% (rated Fair)
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`7a5bd3c68641cd2a…`](https://stellar.expert/explorer/testnet/tx/7a5bd3c68641cd2aed34e9ff605d5ba0057773843d0de69f980c0d78f34c3122) |
| confirm_received (sender) | [`d0f044a17f9e6848…`](https://stellar.expert/explorer/testnet/tx/d0f044a17f9e68484233db3def7cb842a55962b6fa1e978aa2848dd6e5226c85) |
| penalized | [`cd48fd55166744ba…`](https://stellar.expert/explorer/testnet/tx/cd48fd55166744ba45e9cfdfc94706f36c159a5ef7ca7145c5d567723f59bc1c) |
| proof | [`d77b2243893b5759…`](https://stellar.expert/explorer/testnet/tx/d77b2243893b575913a342e88b46f48d816cc8a4381f6617fb2833df9fd97c3d) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 245.25 | 143.75 |
| providerAWallet | 6515.405 | 6515.405 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 5142.665 | 5243.965 |
| providerBDeposit | 296.00 | 296.00 |
| providerATbillDeposit | 251.4285698 | 249.5238078 |
| providerBTbillWallet | 64.8571461 | 66.7619081 |
| senderTbillWallet | 7.7142861 | 7.7142861 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 15.68 | 15.88 |
| insurance | 0.00 | 0.00 |
| contractHolds | 311.68 | 311.88 |
