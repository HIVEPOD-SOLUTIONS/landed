> **Archived run, contract version 1 (before deposit addresses).** This is the P0 build of the contract: 5 scenarios plus 10 repeated failover runs, **15 of 15 passed**, with two keepers running at the same time. The shipped contract has since gained deposit-address payouts; its own run is in [EVIDENCE.md](EVIDENCE.md).

# Testnet evidence

Generated 2026-12-22T21:49:42.950Z by `npm run evidence`. Stellar **testnet** only. The bank and exchange rate are simulated.

- Fallback Pay contract: [`CB6RDZLFQREW7E7FISSAFATH6PZ2357TTW2YMJH2H6YYWCCDGFIOVE42`](https://stellar.expert/explorer/testnet/contract/CB6RDZLFQREW7E7FISSAFATH6PZ2357TTW2YMJH2H6YYWCCDGFIOVE42)
- Token (self-issued): `tUSDC` contract [`CBELWG6PULR6DCVZP3UWNXRLBTPJAWVCWIA6LMPDGKW3GZZS2PIR6QP6`](https://stellar.expert/explorer/testnet/contract/CBELWG6PULR6DCVZP3UWNXRLBTPJAWVCWIA6LMPDGKW3GZZS2PIR6QP6), issuer `GA4BM2DKL2UGUD7MOXSRR67HO3XE5U3NITNIYCUZFY6AB6NKPT7DYEPW`
- Deploy transaction: [`c0f0e4c53d087a705b4e73b977434277610f865836166dd34fb57388face21c1`](https://stellar.expert/explorer/testnet/tx/c0f0e4c53d087a705b4e73b977434277610f865836166dd34fb57388face21c1)
- Contract WASM hash: `b7f47a55474be0b6268841a3376ceaa95881b6b47a77c97b63621602ec7d16dc`

## normal: passed

Payout `39ac7305dc932b060b6df7b66462409a028009aa5c5d06a5e5b022495094b357`, final state **Settled**, 50s.

- payout 39ac7305dc932b060b6df7b66462409a028009aa5c5d06a5e5b022495094b357

| Step | Transaction |
|---|---|
| create_payout (sender) | [`6a8d33adbf84f6a9…`](https://stellar.expert/explorer/testnet/tx/6a8d33adbf84f6a918cf8b459ffd698bdbab212fdee079a1809f06c30ba4eb69) |
| confirm_received (sender) | [`45c808bfec989fa0…`](https://stellar.expert/explorer/testnet/tx/45c808bfec989fa0620f60fb42a2eb69e0aaa425f280923857b2254a0b710fde) |
| proof | [`55de9d7873ec0574…`](https://stellar.expert/explorer/testnet/tx/55de9d7873ec057436c9e0621a301d88d160d8f98c4ecb756a54ac998802e1d9) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4701.00 | 4600.00 |
| providerAWallet | 1875.60 | 1976.40 |
| providerADeposit | 300.00 | 300.00 |
| providerBWallet | 1903.60 | 1903.60 |
| providerBDeposit | 300.00 | 300.00 |
| protocolFees | 0.80 | 1.00 |
| insurance | 20.00 | 20.00 |
| contractHolds | 620.80 | 621.00 |

## failover: passed

Payout `c732a79622fe5d856731b228ebfbf223a661493cb236c587f11717bea7751189`, final state **Settled**, 115s.

- payout c732a79622fe5d856731b228ebfbf223a661493cb236c587f11717bea7751189
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`020f9982bda247f6…`](https://stellar.expert/explorer/testnet/tx/020f9982bda247f692e403a8a11e87c429925826feb6821365512c5f1e90d69b) |
| confirm_received (sender) | [`58c7d694cb490d38…`](https://stellar.expert/explorer/testnet/tx/58c7d694cb490d38e9d55320073ddb4a19e78b4cfb77b8f630699d4eca17be6e) |
| penalized | [`40c4b2886aed10b4…`](https://stellar.expert/explorer/testnet/tx/40c4b2886aed10b44360b4a41ed56057d091ceea580a7b759f220147c29920a9) |
| proof | [`cab54ad7355c1230…`](https://stellar.expert/explorer/testnet/tx/cab54ad7355c1230b3b7c93a3865a5974116a9cc5469505c91916a11fae9d139) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4600.00 | 4499.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 300.00 | 298.00 |
| providerBWallet | 1903.60 | 2006.40 |
| providerBDeposit | 300.00 | 300.00 |
| protocolFees | 1.00 | 1.20 |
| insurance | 20.00 | 20.00 |
| contractHolds | 621.00 | 619.20 |

## bothfail: passed

Payout `7418a2ced1b5aa3bfe07b5111e3909bc25689ec7fe927e5053ac5bb9ca6a3662`, final state **Refunded**, 171s.

- payout 7418a2ced1b5aa3bfe07b5111e3909bc25689ec7fe927e5053ac5bb9ca6a3662
- killed both providers

| Step | Transaction |
|---|---|
| create_payout (sender) | [`821b16fff080876d…`](https://stellar.expert/explorer/testnet/tx/821b16fff080876d996ac3fdcec89365c1c26e24db329eeebc52deab1fff86b1) |
| penalized | [`2d93fdc4e1807145…`](https://stellar.expert/explorer/testnet/tx/2d93fdc4e1807145751f9385c5bf43c78147831d92096cf898df799674106f35) |
| penalized | [`eb0d23ab14666cbf…`](https://stellar.expert/explorer/testnet/tx/eb0d23ab14666cbf1bb264dc7ecb42e8d50824599c662c2293fe7c4ced588f10) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4499.00 | 4503.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 298.00 | 296.00 |
| providerBWallet | 2006.40 | 2006.40 |
| providerBDeposit | 300.00 | 298.00 |
| protocolFees | 1.20 | 1.20 |
| insurance | 20.00 | 20.00 |
| contractHolds | 619.20 | 615.20 |

## baddest: passed

Payout `fd1f779e9a7fa97fb1f2230663a38660aa9c01e7ccf097d07f2add5b9bf57517`, final state **Refunded**, 40s.

- payout fd1f779e9a7fa97fb1f2230663a38660aa9c01e7ccf097d07f2add5b9bf57517

| Step | Transaction |
|---|---|
| create_payout (sender) | [`d2536dc8b03c9783…`](https://stellar.expert/explorer/testnet/tx/d2536dc8b03c9783bae8cec1589c331ef2ac2165d50dabb23b9a4e8d2e4f090a) |
| refunded | [`81b3ffbe80f03ecf…`](https://stellar.expert/explorer/testnet/tx/81b3ffbe80f03ecfe8beca0f6f8b670144dee8f820262b83602ba9bf9cecd470) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4503.00 | 4503.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 296.00 | 296.00 |
| providerBWallet | 2006.40 | 2006.40 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 1.20 | 1.20 |
| insurance | 20.00 | 20.00 |
| contractHolds | 615.20 | 615.20 |

## dispute: passed

Payout `6469988b681d864056d3faff131ad6f87742e42d56113d18c4b902b598cbefda`, final state **Refunded**, 51s.

- payout 6469988b681d864056d3faff131ad6f87742e42d56113d18c4b902b598cbefda

| Step | Transaction |
|---|---|
| create_payout (sender) | [`c5f8ef9b539a78c1…`](https://stellar.expert/explorer/testnet/tx/c5f8ef9b539a78c18d30a7e3dff4a0fca4ee7530a1a5250bbfa4d572c35ea1b0) |
| open_dispute (sender) | [`1fca8ec56b5c2c7e…`](https://stellar.expert/explorer/testnet/tx/1fca8ec56b5c2c7efb44655c778bc14b23eaa8b383acec257f769a838bf3e2c3) |
| resolve_dispute: sender wins (arbiter) | [`a7f1e189ce3968de…`](https://stellar.expert/explorer/testnet/tx/a7f1e189ce3968de31c35f6fd2109f600f3fd07631a7325d952286ff17f7d90d) |
| proof | [`34bf83a13572bd81…`](https://stellar.expert/explorer/testnet/tx/34bf83a13572bd81b51fac3b641aba5a1c5be40040c2c5c13dcfd065d82c4d74) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4503.00 | 4503.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 296.00 | 276.00 |
| providerBWallet | 2006.40 | 2006.40 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 1.20 | 1.20 |
| insurance | 20.00 | 40.00 |
| contractHolds | 615.20 | 615.20 |

## failover-repeat-1: passed

Payout `5dd0b40c3026be1b01c041ee129e219614d29bca3902df853091e0e5c07df5e9`, final state **Settled**, 117s.

- payout 5dd0b40c3026be1b01c041ee129e219614d29bca3902df853091e0e5c07df5e9
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`87f1e80ad624fe60…`](https://stellar.expert/explorer/testnet/tx/87f1e80ad624fe60f63e42d8dd7a25262ccd6a36535dd45077e8a6039b74dda6) |
| confirm_received (sender) | [`4133f606a22a5d2e…`](https://stellar.expert/explorer/testnet/tx/4133f606a22a5d2e662bfa36a3b001b78f82e12f1819ee63951b00f55292be47) |
| penalized | [`19b1e1fd67be78c2…`](https://stellar.expert/explorer/testnet/tx/19b1e1fd67be78c278613ca5862613dbc4ffc2cdfd94e75cf784de3c2d2aeff9) |
| proof | [`286831b72175bbf1…`](https://stellar.expert/explorer/testnet/tx/286831b72175bbf1451908688dc55a870e7c5f3027717ac81b6de4496d39469d) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4503.00 | 4402.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 276.00 | 274.00 |
| providerBWallet | 2006.40 | 2109.20 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 1.20 | 1.40 |
| insurance | 40.00 | 40.00 |
| contractHolds | 615.20 | 613.40 |

## failover-repeat-2: passed

Payout `8b03346ad2859b1bcfb859012698edac0644dbc2586cb8b5ff87f6f30e032b13`, final state **Settled**, 116s.

- payout 8b03346ad2859b1bcfb859012698edac0644dbc2586cb8b5ff87f6f30e032b13
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`a6b4f0f5ee5d5030…`](https://stellar.expert/explorer/testnet/tx/a6b4f0f5ee5d5030b9aedff7465f0b51975aea83362acbfca4847d5926f2af76) |
| confirm_received (sender) | [`d02b1a96f415724a…`](https://stellar.expert/explorer/testnet/tx/d02b1a96f415724a7e39b3e3887cc4c0068c4c7e5fb6223869d95a6df1841ed7) |
| penalized | [`2f61af3fc56edd25…`](https://stellar.expert/explorer/testnet/tx/2f61af3fc56edd252543e95a810439e31521f0d3ff889e2b6567bcd78f132a4d) |
| proof | [`ea1e5eafab5415ae…`](https://stellar.expert/explorer/testnet/tx/ea1e5eafab5415ae291506321526b7c9966d16e646c0168f0caaded28dc66e43) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4402.00 | 4301.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 274.00 | 272.00 |
| providerBWallet | 2109.20 | 2212.00 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 1.40 | 1.60 |
| insurance | 40.00 | 40.00 |
| contractHolds | 613.40 | 611.60 |

## failover-repeat-3: passed

Payout `833c5e02577afd0f6b5e12fe0fb7bef2c4da2cf1d6fe7d2cba035f739a9e441f`, final state **Settled**, 114s.

- payout 833c5e02577afd0f6b5e12fe0fb7bef2c4da2cf1d6fe7d2cba035f739a9e441f
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`a202d82ae4008dda…`](https://stellar.expert/explorer/testnet/tx/a202d82ae4008dda7fb58b6b7e7bb3a166680103bf81a8fbb33bb1ed4fdc4220) |
| confirm_received (sender) | [`9d4d69e76061fc53…`](https://stellar.expert/explorer/testnet/tx/9d4d69e76061fc53f1cd50a83bef5770616bcc6c3234354fb35255910788c8ec) |
| penalized | [`2ec708b49a8ab467…`](https://stellar.expert/explorer/testnet/tx/2ec708b49a8ab4676dcc3cf5fd242092627f21b83198b191289741207ad76f24) |
| proof | [`a1a17b55a429b176…`](https://stellar.expert/explorer/testnet/tx/a1a17b55a429b176150c907b2af6201adc20598d1ad69c3ebbe0663699b0cb8b) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4301.00 | 4200.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 272.00 | 270.00 |
| providerBWallet | 2212.00 | 2314.80 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 1.60 | 1.80 |
| insurance | 40.00 | 40.00 |
| contractHolds | 611.60 | 609.80 |

## failover-repeat-4: passed

Payout `8f4105c854892d451a57f9721a5afa7c3de0f3226998da03f3005d6760459eba`, final state **Settled**, 115s.

- payout 8f4105c854892d451a57f9721a5afa7c3de0f3226998da03f3005d6760459eba
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`ec3402e9a483a603…`](https://stellar.expert/explorer/testnet/tx/ec3402e9a483a60320d4d4c5919c5aa0452cc31122d11677bef6dc6a2b575a6a) |
| confirm_received (sender) | [`81f0e47859539268…`](https://stellar.expert/explorer/testnet/tx/81f0e47859539268e7ca2041f70ad08824b05e7233fe57d4304a66668a37746a) |
| penalized | [`a30d572015ff74b8…`](https://stellar.expert/explorer/testnet/tx/a30d572015ff74b874fa24daf14518b53b7346400e5a0f9ee4a36376dced2b16) |
| proof | [`d173ec9008157728…`](https://stellar.expert/explorer/testnet/tx/d173ec9008157728601067dcb373b4b08714ee64eb88033e9a9b026481516bdb) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4200.00 | 4099.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 270.00 | 268.00 |
| providerBWallet | 2314.80 | 2417.60 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 1.80 | 2.00 |
| insurance | 40.00 | 40.00 |
| contractHolds | 609.80 | 608.00 |

## failover-repeat-5: passed

Payout `479646c3299402a995337f1c4efd6291d283bce065099497f39b3372827cf7f9`, final state **Settled**, 115s.

- payout 479646c3299402a995337f1c4efd6291d283bce065099497f39b3372827cf7f9
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`fff2f2fb39430920…`](https://stellar.expert/explorer/testnet/tx/fff2f2fb3943092002d9c58b69fda2193cd25a0587db097db4f644f1fb285e8d) |
| confirm_received (sender) | [`0a86f677d28ebaa0…`](https://stellar.expert/explorer/testnet/tx/0a86f677d28ebaa0ed4c629f9244ebc0d341281e0be8b2d85354f0052e33a110) |
| penalized | [`bbe24ad457f5d3f2…`](https://stellar.expert/explorer/testnet/tx/bbe24ad457f5d3f2fdcefca1ad64bfbd363c0b56992f57b78c047c74e009c0d5) |
| proof | [`463d6c4313f3b902…`](https://stellar.expert/explorer/testnet/tx/463d6c4313f3b90206afd574884f2d899de4a326c8d5cdcc8168177bd9b59d0c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4099.00 | 3998.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 268.00 | 266.00 |
| providerBWallet | 2417.60 | 2520.40 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 2.00 | 2.20 |
| insurance | 40.00 | 40.00 |
| contractHolds | 608.00 | 606.20 |

## failover-repeat-6: passed

Payout `01255baf1ce9b82ddd7cb64f11aa6cbfc75932e0c6b3e010db050619caf2c044`, final state **Settled**, 111s.

- payout 01255baf1ce9b82ddd7cb64f11aa6cbfc75932e0c6b3e010db050619caf2c044
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`26a6705120957feb…`](https://stellar.expert/explorer/testnet/tx/26a6705120957febb5fce1e6b952e1daacd5f0fe27633e9138992050477ac914) |
| confirm_received (sender) | [`47e28e01e38f25b6…`](https://stellar.expert/explorer/testnet/tx/47e28e01e38f25b6bf132cdd5c8ab8c91afca99a9f5f0a05e11bec8fb0a257d0) |
| penalized | [`e22415f5516fbb1b…`](https://stellar.expert/explorer/testnet/tx/e22415f5516fbb1b884ed534fd08575e0650fb127c69b3e57d050ab5bbb4de0d) |
| proof | [`95997c75de9f30ac…`](https://stellar.expert/explorer/testnet/tx/95997c75de9f30ac3a9d1bbc92c4b751ac5a5f1ab6bda91489c894f6702db777) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3998.00 | 3897.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 266.00 | 264.00 |
| providerBWallet | 2520.40 | 2623.20 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 2.20 | 2.40 |
| insurance | 40.00 | 40.00 |
| contractHolds | 606.20 | 604.40 |

## failover-repeat-7: passed

Payout `eb50986f95f45356394dd180eac2608c88d3526fad0761f813b6686535367e41`, final state **Settled**, 116s.

- payout eb50986f95f45356394dd180eac2608c88d3526fad0761f813b6686535367e41
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`95ce01b9942b99eb…`](https://stellar.expert/explorer/testnet/tx/95ce01b9942b99eb6e52dc63a77f9c16399b774396cf88790f3f5340aa2e55bc) |
| confirm_received (sender) | [`c6a764191e2f3cc0…`](https://stellar.expert/explorer/testnet/tx/c6a764191e2f3cc06b51146c649907c0a3e3e2a967081066829c9a9a5af3ab21) |
| penalized | [`d7b74faab7006579…`](https://stellar.expert/explorer/testnet/tx/d7b74faab700657930bf9b5222b6dc1ff0403b26945c5fadd3f17f6c55caf27a) |
| proof | [`9c6df30c9f348cf1…`](https://stellar.expert/explorer/testnet/tx/9c6df30c9f348cf14959d81cc6b563f5baca7e18f9fc3e92ef7afb98046e05d8) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3897.00 | 3796.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 264.00 | 262.00 |
| providerBWallet | 2623.20 | 2726.00 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 2.40 | 2.60 |
| insurance | 40.00 | 40.00 |
| contractHolds | 604.40 | 602.60 |

## failover-repeat-8: passed

Payout `8fd28e8949ff2f776901629444e075cff62aa06574016c10736067e6021050b2`, final state **Settled**, 115s.

- payout 8fd28e8949ff2f776901629444e075cff62aa06574016c10736067e6021050b2
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`22a31d4c4cef1c90…`](https://stellar.expert/explorer/testnet/tx/22a31d4c4cef1c902fb71c0d96605f2b2147418cae036be809c43c25bb2784fa) |
| confirm_received (sender) | [`91abc9fb633f48f2…`](https://stellar.expert/explorer/testnet/tx/91abc9fb633f48f29ffebac4a464d0d7e09ad6e1ebb47b36c4dac7caa621af90) |
| penalized | [`b6a2ba7628660bba…`](https://stellar.expert/explorer/testnet/tx/b6a2ba7628660bbabc38817ee1050377f3e7c973fd74208b9473c740257318af) |
| proof | [`b760acfbeee12e72…`](https://stellar.expert/explorer/testnet/tx/b760acfbeee12e727b6b53c7d0cc33cf81c5d81144a98d129be68427303f42bd) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3796.00 | 3695.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 262.00 | 260.00 |
| providerBWallet | 2726.00 | 2828.80 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 2.60 | 2.80 |
| insurance | 40.00 | 40.00 |
| contractHolds | 602.60 | 600.80 |

## failover-repeat-9: passed

Payout `4a6844f55e4e7ea305517f0b1844bde9e899aae9297c4efdfff6544adfa670c9`, final state **Settled**, 116s.

- payout 4a6844f55e4e7ea305517f0b1844bde9e899aae9297c4efdfff6544adfa670c9
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`68f6d94ec773534a…`](https://stellar.expert/explorer/testnet/tx/68f6d94ec773534adefdf62f390b694886fee326ec16d45b3c7565e6b96acb23) |
| confirm_received (sender) | [`3d23cc93dce3f90a…`](https://stellar.expert/explorer/testnet/tx/3d23cc93dce3f90af878b97d679e50b3e29da1334554879074484c65b3e04b1d) |
| penalized | [`878675e6934808c3…`](https://stellar.expert/explorer/testnet/tx/878675e6934808c34e99e162aece58f6b5267de18bb182ce79163e4e6b983161) |
| proof | [`48816bf576761cbf…`](https://stellar.expert/explorer/testnet/tx/48816bf576761cbfade8cd10e177c85161ff72bee1da005dc4b38580b41a4106) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3695.00 | 3594.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 260.00 | 258.00 |
| providerBWallet | 2828.80 | 2931.60 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 2.80 | 3.00 |
| insurance | 40.00 | 40.00 |
| contractHolds | 600.80 | 599.00 |

## failover-repeat-10: passed

Payout `a5c01f78a3bf9e5463717df983c14020dbab2ed0f0ab5671d9bfbfcb21502744`, final state **Settled**, 116s.

- payout a5c01f78a3bf9e5463717df983c14020dbab2ed0f0ab5671d9bfbfcb21502744
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`3e9a916b0904a5f1…`](https://stellar.expert/explorer/testnet/tx/3e9a916b0904a5f16eb702510732d71dc8956c1e7f1635fd616d06fc1480ce80) |
| confirm_received (sender) | [`fa32f81752dfb3be…`](https://stellar.expert/explorer/testnet/tx/fa32f81752dfb3be2e89d88773594ad9a766214f0aa4ae39ef9c2d91e60ec466) |
| penalized | [`4b420a7d8abfa593…`](https://stellar.expert/explorer/testnet/tx/4b420a7d8abfa593f0ef6e75b563c28ab231d53ebc8af878a90abdae5c3ca1d8) |
| proof | [`2102415c7f8ff996…`](https://stellar.expert/explorer/testnet/tx/2102415c7f8ff996acf21e4dc551c8c0bf240c3e605944bc01df007f1c2914c5) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3594.00 | 3493.00 |
| providerAWallet | 1976.40 | 1976.40 |
| providerADeposit | 258.00 | 256.00 |
| providerBWallet | 2931.60 | 3034.40 |
| providerBDeposit | 298.00 | 298.00 |
| protocolFees | 3.00 | 3.20 |
| insurance | 40.00 | 40.00 |
| contractHolds | 599.00 | 597.20 |
