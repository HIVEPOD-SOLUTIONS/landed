# Testnet evidence

Generated 2026-12-23T10:26:50.299Z by `npm run evidence`. Stellar **testnet** only. The bank and exchange rate are simulated.

- Landed contract: [`CD47GZ7Z4KOJSXSGCOPWGHYW75ZPSILDN2WKISY2RJM3PKHARRMX2RZQ`](https://stellar.expert/explorer/testnet/contract/CD47GZ7Z4KOJSXSGCOPWGHYW75ZPSILDN2WKISY2RJM3PKHARRMX2RZQ)
- Token (self-issued): `tUSDC` contract [`CD2ZRDDYDOQ3MOXL2UDFODSVEXGZQ2FIDY2TU4GDPV4BQSO7IZBCD7CK`](https://stellar.expert/explorer/testnet/contract/CD2ZRDDYDOQ3MOXL2UDFODSVEXGZQ2FIDY2TU4GDPV4BQSO7IZBCD7CK), issuer `GDQPZ473FEJ6ETAFIV3E7B4MVQWZGV25HXWROEJ43JPBIUHKV34PKFEK`
- Deploy transaction: [`2f92ad89c36c91b48d4f31bde052c818abd91f711e979c396399ba38dd473023`](https://stellar.expert/explorer/testnet/tx/2f92ad89c36c91b48d4f31bde052c818abd91f711e979c396399ba38dd473023)
- Contract WASM hash: `5f37300718783b307b83c59837b1c71634aefa7962621022bc2ead857d4909aa`

## normal: passed

Payout `22971344ecde521b88d54e7bd82eae15045406a123b3fa5f9e7c4410e98cd5ad`, final state **Settled**, 50s.

- payout 22971344ecde521b88d54e7bd82eae15045406a123b3fa5f9e7c4410e98cd5ad

| Step | Transaction |
|---|---|
| create_payout (sender) | [`423fc0b6fcc48e41…`](https://stellar.expert/explorer/testnet/tx/423fc0b6fcc48e41af45f174745cb169eacc7b8cc9410a47cfe0f792f2cc0c07) |
| confirm_received (sender) | [`580cf005a3a92b54…`](https://stellar.expert/explorer/testnet/tx/580cf005a3a92b5411e09178f3f39272979d8ecb9952a2dd741bd6b59aea9ed7) |
| proof | [`45fb37a099d90daf…`](https://stellar.expert/explorer/testnet/tx/45fb37a099d90dafbee2ba1aa95f1d9be04510a07998b43d640a0ef007c43a01) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 5000.00 | 4899.00 |
| providerAWallet | 2000.00 | 2100.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1700.00 | 1700.00 |
| providerBDeposit | 300.00 | 300.00 |
| providerATbillDeposit | 320.00 | 320.00 |
| providerBTbillWallet | 0.00 | 0.00 |
| senderTbillWallet | 0.00 | 0.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.00 | 0.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.00 | 300.20 |

## failover: passed

Payout `dc74b7bba7f574f5cf626a9f49c584131aa75170526ebe2162689e6297575cda`, final state **Settled**, 115s.

- payout dc74b7bba7f574f5cf626a9f49c584131aa75170526ebe2162689e6297575cda
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`37214fcb6688b561…`](https://stellar.expert/explorer/testnet/tx/37214fcb6688b56101bbfdf9035e3596675e1719f5d1f4e70c0e3a94ab325f9d) |
| confirm_received (sender) | [`9264fb0692901474…`](https://stellar.expert/explorer/testnet/tx/9264fb0692901474c708269329a397bce33ffbcb6cb63df80a2b7a107e50e121) |
| penalized | [`e23d21d9b547f47a…`](https://stellar.expert/explorer/testnet/tx/e23d21d9b547f47aa263932653b727923e2f32d0c1e912c352039c5ff97fb3fb) |
| proof | [`d1049a02e6027c41…`](https://stellar.expert/explorer/testnet/tx/d1049a02e6027c415465c7021035a849bb3878cd5a49d84ea195f8eaac6f6a41) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4899.00 | 4798.00 |
| providerAWallet | 2100.80 | 2100.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1700.00 | 1800.80 |
| providerBDeposit | 300.00 | 300.00 |
| providerATbillDeposit | 320.00 | 318.095238 |
| providerBTbillWallet | 0.00 | 1.904762 |
| senderTbillWallet | 0.00 | 0.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.20 | 0.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.20 | 300.40 |

## bothfail: passed

Payout `13ae3ba4867fa9d8f9f417ccfc43a9aff5a2c3de6ed927dcb5a654d67c1d6742`, final state **Refunded**, 180s.

- payout 13ae3ba4867fa9d8f9f417ccfc43a9aff5a2c3de6ed927dcb5a654d67c1d6742
- killed both providers

| Step | Transaction |
|---|---|
| create_payout (sender) | [`0f51251c709921e7…`](https://stellar.expert/explorer/testnet/tx/0f51251c709921e75875f0e85890d31a4af840ee9ddb9b8ebaf23a84b55597ee) |
| penalized | [`b66d327f5768412c…`](https://stellar.expert/explorer/testnet/tx/b66d327f5768412c32e6b34294014740abe9ddad4115f0b297fde5ed7e9759c9) |
| penalized | [`6e1def59e285e423…`](https://stellar.expert/explorer/testnet/tx/6e1def59e285e4238c904223391ff9cbf89461463c0735bc4bc1ec26e3bb076b) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4798.00 | 4800.00 |
| providerAWallet | 2100.80 | 2100.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 300.00 | 298.00 |
| providerATbillDeposit | 318.095238 | 316.190476 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 0.00 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.40 | 0.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.40 | 298.40 |

## baddest: passed

Payout `dcafecc6e978307792fe9ececaa4f7edd32af0f8bf2acbfc8bd9bc525a5060ce`, final state **Refunded**, 39s.

- payout dcafecc6e978307792fe9ececaa4f7edd32af0f8bf2acbfc8bd9bc525a5060ce

| Step | Transaction |
|---|---|
| create_payout (sender) | [`f972e1257f57a1c2…`](https://stellar.expert/explorer/testnet/tx/f972e1257f57a1c240290b83f8bd5a30914a3488a33d4616745bdeef5973be90) |
| refunded | [`d8f768cd57ef666f…`](https://stellar.expert/explorer/testnet/tx/d8f768cd57ef666f6a593e1e557ae939ff233f651c37d91a705e67afd3ba2e2b) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4800.00 | 4800.00 |
| providerAWallet | 2100.80 | 2100.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 316.190476 | 316.190476 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.40 | 0.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 298.40 | 298.40 |

## dispute: passed

Payout `fb758a17a7cbca25b062110b9b8cda31d49686cef1e4a03b4a1ad54aae199bd8`, final state **Refunded**, 50s.

- payout fb758a17a7cbca25b062110b9b8cda31d49686cef1e4a03b4a1ad54aae199bd8

| Step | Transaction |
|---|---|
| create_payout (sender) | [`70ef4c61205bbcb9…`](https://stellar.expert/explorer/testnet/tx/70ef4c61205bbcb9c98eddde5876f90e371853d99f83228f04b097451b7837de) |
| open_dispute (sender) | [`a4c7f65d5007b08c…`](https://stellar.expert/explorer/testnet/tx/a4c7f65d5007b08cba17064a98861b1159d4ee04db253909de7d1d702af4ac7a) |
| resolve_dispute: sender wins (arbiter) | [`c3fe3e3b0a302d3a…`](https://stellar.expert/explorer/testnet/tx/c3fe3e3b0a302d3af9a24f53a6ecfec79c8cdc197340ba5f0a18846ef57ddb87) |
| proof | [`09f2949cfc02674f…`](https://stellar.expert/explorer/testnet/tx/09f2949cfc02674f3e85dcd33893580caf6d5122dc59b0f8c700036e7c76f649) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4800.00 | 4800.00 |
| providerAWallet | 2100.80 | 2100.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 316.190476 | 297.1428569 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.40 | 0.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 298.40 | 298.40 |

## deposit: passed

Payout `f9f576989f3b4046aeda6a0fa20a4bb80886bcd10e4565fa61dc0446695fabba`, final state **Settled**, 55s.

- deposit address WD47GZ7Z4KOJSXSGCOPWGHYW75ZPSILDN2WKISY2RJM3PKHARRMX2TIOISP32JJAJIWOA
- payout f9f576989f3b4046aeda6a0fa20a4bb80886bcd10e4565fa61dc0446695fabba

| Step | Transaction |
|---|---|
| create_deposit_payout (sender) | [`0b241df851f7ae8f…`](https://stellar.expert/explorer/testnet/tx/0b241df851f7ae8f68f49531babe5e8bea680e195d49e5cf1acd6ce3dd047141) |
| token transfer to the W... deposit address (sender wallet) | [`efd1c7c0f9ba4022…`](https://stellar.expert/explorer/testnet/tx/efd1c7c0f9ba40227a2362e496b8f5e945025824edcfd32b6f4be02122d0bdf2) |
| confirm_received (sender) | [`105a7b79e9c513ce…`](https://stellar.expert/explorer/testnet/tx/105a7b79e9c513ce5d2ea8efa84226aa84bebb0b08257182aa6001e75aeb2431) |
| funded | [`1119bb1687ba97c3…`](https://stellar.expert/explorer/testnet/tx/1119bb1687ba97c32fc374013b5e292d76291af1ed4d141bb417dd213fd10308) |
| proof | [`e246c073b67eb19a…`](https://stellar.expert/explorer/testnet/tx/e246c073b67eb19a6ef37ab4073bddf00b63e7eb16c2aa3377487676a33692e7) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4800.00 | 4699.00 |
| providerAWallet | 2100.80 | 2201.60 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 297.1428569 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.40 | 0.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 298.40 | 298.60 |

## stray: passed

Payout `4ad631ffd1b3db32f4fe744f554536e804f432753cfa381e9da2b3cce6b305e5`, final state **Settled**, 85s.

- deposit address WD47GZ7Z4KOJSXSGCOPWGHYW75ZPSILDN2WKISY2RJM3PKHARRMX33SUYY5HZ6DHOZVWA
- payout 4ad631ffd1b3db32f4fe744f554536e804f432753cfa381e9da2b3cce6b305e5
- unaccounted tokens in the contract afterwards: 0.00

| Step | Transaction |
|---|---|
| create_deposit_payout (sender) | [`9bb17d2cda2a19cf…`](https://stellar.expert/explorer/testnet/tx/9bb17d2cda2a19cf86ad68ab80e85ef8c6048247e2fe6b56c9b175010b4449df) |
| WRONG-amount transfer to the deposit address (50 of 101) | [`9b867ac6f9c5850e…`](https://stellar.expert/explorer/testnet/tx/9b867ac6f9c5850e70cf56981b7949fddae6c31df480fda9a3bee93bfc5afa0d) |
| refund_stray: 50.00 sent back | [`295d127587cbf622…`](https://stellar.expert/explorer/testnet/tx/295d127587cbf6223dfc2e305eb18edcdc2c1535833ce5e3c0014ea50fa99b85) |
| exact transfer to the deposit address | [`6abdacaeddae24b7…`](https://stellar.expert/explorer/testnet/tx/6abdacaeddae24b758555930d2e45449c0f95bdea5149c4b9bb97bbb92c4ca78) |
| confirm_received (sender) | [`2900a4a4ab9d537a…`](https://stellar.expert/explorer/testnet/tx/2900a4a4ab9d537a4626c7b881cd7976dd7a65bece02714c04c6ba67f5c8da28) |
| funded | [`be46886b0c3a5c51…`](https://stellar.expert/explorer/testnet/tx/be46886b0c3a5c51fa5549736bd112197ceb5eb9d2728cccbc032364895ea1fd) |
| proof | [`0004c3f2cfcbb250…`](https://stellar.expert/explorer/testnet/tx/0004c3f2cfcbb2504761a2f4869bd273b3dd95716228ed87399350c7e2b1f3fb) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4699.00 | 4598.00 |
| providerAWallet | 2201.60 | 2302.40 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 297.1428569 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.60 | 0.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 298.60 | 298.80 |

## rejected: passed

Payout `a5630d511868c661f1e398100653457b683f4f84a0f2f6ce7347498ea56653e8`, final state **Settled**, 49s.

- payout a5630d511868c661f1e398100653457b683f4f84a0f2f6ce7347498ea56653e8
- the dispute bond was forfeited to the provider

| Step | Transaction |
|---|---|
| create_payout (sender) | [`9e6a38835b38ab8f…`](https://stellar.expert/explorer/testnet/tx/9e6a38835b38ab8f4c871a6c3d0b3ce9216f939942c042e2f50933a4ecac70a4) |
| open_dispute + bond (sender) | [`5658537f28e34888…`](https://stellar.expert/explorer/testnet/tx/5658537f28e348881f7eff3faf393739114aaa0e85719320dde115ed1716e743) |
| resolve_dispute: provider wins, bond forfeited (arbiter) | [`ecaf3885520393be…`](https://stellar.expert/explorer/testnet/tx/ecaf3885520393beb7bb88f0b18a224c4da79de54edcf06ddedb3ce0e042cbb8) |
| proof | [`240e247963bd6c3a…`](https://stellar.expert/explorer/testnet/tx/240e247963bd6c3a9688f2f3a75cdb8f46c6fdbdc4cc7de68c6ce5afa56a729c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4598.00 | 4492.00 |
| providerAWallet | 2302.40 | 2408.20 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 297.1428569 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.80 | 1.00 |
| insurance | 0.00 | 0.00 |
| contractHolds | 298.80 | 299.00 |

## quorum: passed

Payout `3ef14137b98729c975d30af05a31d48912bc12b3b27bfde8b08a12efa3a55265`, final state **Settled**, 41s.

- payout 3ef14137b98729c975d30af05a31d48912bc12b3b27bfde8b08a12efa3a55265
- attestor-1 stopped (2 of 3 left, 2 needed)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`f0afd66e5c5e7072…`](https://stellar.expert/explorer/testnet/tx/f0afd66e5c5e7072b6d11aa69df82b2348a6d2d9e2271a36be6d3b8f1f0da827) |
| confirm_received (sender) | [`c333a055c895726b…`](https://stellar.expert/explorer/testnet/tx/c333a055c895726b95d286b673eea64be0a15828287f57f7ce5a585764b128d3) |
| proof | [`8e6cfbe1b4d56e10…`](https://stellar.expert/explorer/testnet/tx/8e6cfbe1b4d56e109a71b1afac983d8f41b6a3e910d08427e3d46a1ad5543ece) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4492.00 | 4391.00 |
| providerAWallet | 2408.20 | 2509.00 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 297.1428569 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 1.00 | 1.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 299.00 | 299.20 |

## passkey: passed

Payout `302df86a854faec2d7bf65b5f165c6353bd091a4fefbf92822939f35ef24ce83`, final state **Settled**, 54s.

- passkey smart account CAPAJCZBLESVRY233KEMWPQKONDCSH3L2N2HGJGT4OMXPQD2AJA2QFAW (public key 0498c50b228ebc82…)
- payout 302df86a854faec2d7bf65b5f165c6353bd091a4fefbf92822939f35ef24ce83
- fee paid by the sponsor account GBHNO5BYBZ277ASO34GHTWBEW5W3OOB4WJ6YXWA35KPC2UVD4ZUU4NIE
- replay with a different expiry: refused

| Step | Transaction |
|---|---|
| passkey smart account deployed (sponsor pays) | [`CAPAJCZBLESVRY23…`](https://stellar.expert/explorer/testnet/contract/CAPAJCZBLESVRY233KEMWPQKONDCSH3L2N2HGJGT4OMXPQD2AJA2QFAW) |
| create_payout (sender) | [`053565af0d1d6cf0…`](https://stellar.expert/explorer/testnet/tx/053565af0d1d6cf01a24c1ecfa70d88ecd48dcdcd9b3bd65e0ddbe3b669de344) |
| confirm_received by the passkey account (fee paid by sponsor) | [`c917b1a28d277586…`](https://stellar.expert/explorer/testnet/tx/c917b1a28d277586f4418558986a1877ad412bed099fdcad779e334916b9b717) |
| proof | [`c00f79059c8e884d…`](https://stellar.expert/explorer/testnet/tx/c00f79059c8e884df30928658447273eef41dc4ec44768ccf702ecab032879da) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4391.00 | 4290.00 |
| providerAWallet | 2509.00 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1800.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 297.1428569 |
| providerBTbillWallet | 1.904762 | 1.904762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 1.20 | 1.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 299.20 | 299.40 |

## failover-repeat-1: passed

Payout `62829097b6cd34f91fafe6ae77eaefe2d3868bc130935463d1809fc0a0f90a2b`, final state **Settled**, 124s.

- payout 62829097b6cd34f91fafe6ae77eaefe2d3868bc130935463d1809fc0a0f90a2b
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`aeee493996d261e1…`](https://stellar.expert/explorer/testnet/tx/aeee493996d261e12e7dffb0918bf79c2a3f61b28014d7137c5d8601f11602b0) |
| confirm_received (sender) | [`622ecec921d4ee8d…`](https://stellar.expert/explorer/testnet/tx/622ecec921d4ee8dc4c3f519a60946b7ba81bd4b75f9876f2fbb0893ff41c1bc) |
| penalized | [`c70f384cafc467fb…`](https://stellar.expert/explorer/testnet/tx/c70f384cafc467fbc0970d6e6dab9deda4366905ba4ced17913ddcbb11525366) |
| proof | [`16cafc8331e50a2a…`](https://stellar.expert/explorer/testnet/tx/16cafc8331e50a2a20d4ac75094825a3823fc63fc8bbb47f6e23341c6bad819c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4290.00 | 4189.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1800.80 | 1901.60 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 297.1428569 | 295.2380949 |
| providerBTbillWallet | 1.904762 | 3.809524 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 1.40 | 1.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 299.40 | 299.60 |

## failover-repeat-2: passed

Payout `3e8030ee127ed34e7ff983f0fd0a8734498c3601ffc43640749d7b7478a5359b`, final state **Settled**, 120s.

- payout 3e8030ee127ed34e7ff983f0fd0a8734498c3601ffc43640749d7b7478a5359b
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`e1dbbda6c8ea9866…`](https://stellar.expert/explorer/testnet/tx/e1dbbda6c8ea9866c3de5b14dcde8b1a8ba05d9cc23927b0625b36702c445e79) |
| confirm_received (sender) | [`f2d8a76696791e4d…`](https://stellar.expert/explorer/testnet/tx/f2d8a76696791e4dc03b48fc52a485201e436fa398424d15a804d02eb292d012) |
| penalized | [`7a00f92cefe96590…`](https://stellar.expert/explorer/testnet/tx/7a00f92cefe96590782f58096f6d620069541f35770a4714e1e85845e199b212) |
| proof | [`bdbf026ba04b8e2c…`](https://stellar.expert/explorer/testnet/tx/bdbf026ba04b8e2cdec14d83eed83b46622d1aee78cae8f886fc69b92a69b6c2) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4189.00 | 4088.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 1901.60 | 2002.40 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 295.2380949 | 293.3333329 |
| providerBTbillWallet | 3.809524 | 5.714286 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 1.60 | 1.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 299.60 | 299.80 |

## failover-repeat-3: passed

Payout `ca61d22a2ba98b17abba5ab11ae1dc22d2d76345e1c1ee9bb448b0143ed264eb`, final state **Settled**, 123s.

- payout ca61d22a2ba98b17abba5ab11ae1dc22d2d76345e1c1ee9bb448b0143ed264eb
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`7b757cb62b404380…`](https://stellar.expert/explorer/testnet/tx/7b757cb62b4043806678d1b3d21977219cec2d047b66e0f7773252f59d8c59a6) |
| confirm_received (sender) | [`838c0a3da92cf135…`](https://stellar.expert/explorer/testnet/tx/838c0a3da92cf1354fb7ed2da3062e1f4464aac5d40bb83ae589f0f29556aeb5) |
| penalized | [`460aeff66d93e618…`](https://stellar.expert/explorer/testnet/tx/460aeff66d93e61846f3bfc10ab7cb9db09c73c60bed0a4712f221763c3de420) |
| proof | [`b21eaed75721be4a…`](https://stellar.expert/explorer/testnet/tx/b21eaed75721be4a7b4f1260cb32d8ac4ebd5eacf8a01429b690ab39899c76c9) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 4088.00 | 3987.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2002.40 | 2103.20 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 293.3333329 | 291.4285709 |
| providerBTbillWallet | 5.714286 | 7.619048 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 1.80 | 2.00 |
| insurance | 0.00 | 0.00 |
| contractHolds | 299.80 | 300.00 |

## failover-repeat-4: passed

Payout `61a17bc1c65401ca023b3040b41c0b034fa35c9166b068440c3b3ea025bb081e`, final state **Settled**, 111s.

- payout 61a17bc1c65401ca023b3040b41c0b034fa35c9166b068440c3b3ea025bb081e
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`295cd91e0aebd279…`](https://stellar.expert/explorer/testnet/tx/295cd91e0aebd2790c1ca4c4b4f2f49d92588a9b343716c1ba75815b103c6dc4) |
| confirm_received (sender) | [`3c48bbec9e1cece0…`](https://stellar.expert/explorer/testnet/tx/3c48bbec9e1cece05dfdbe83d49cc714b689d6c717772787b8e79edb2d7db81a) |
| penalized | [`eef2d2b3b3b608eb…`](https://stellar.expert/explorer/testnet/tx/eef2d2b3b3b608ebf8aedc122e29ad5ef15452192fa25c8a8f99872e44c26181) |
| proof | [`5d63930076dd947e…`](https://stellar.expert/explorer/testnet/tx/5d63930076dd947e8fc66e60c84ac30e7a456a19983b21504431849216d70431) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3987.00 | 3886.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2103.20 | 2204.00 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 291.4285709 | 289.5238089 |
| providerBTbillWallet | 7.619048 | 9.52381 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 2.00 | 2.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.00 | 300.20 |

## failover-repeat-5: passed

Payout `f4652906cd4e94cc63a7601b5583e72891396b62a658f380d0a71e010768cd63`, final state **Settled**, 116s.

- payout f4652906cd4e94cc63a7601b5583e72891396b62a658f380d0a71e010768cd63
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`6cb7e5a0f48f2617…`](https://stellar.expert/explorer/testnet/tx/6cb7e5a0f48f2617b965443350cbf50b0cd00ce22da98f1cd0af2f9937ce7b1e) |
| confirm_received (sender) | [`359d06f58e9509f1…`](https://stellar.expert/explorer/testnet/tx/359d06f58e9509f16467de0f57aef7e7bbc8bb503ae0cafbc5963e3eadc86a4f) |
| penalized | [`36764735e4ababfd…`](https://stellar.expert/explorer/testnet/tx/36764735e4ababfdc05cbcd01cda35c638a9df77d52350a0bbe000043e273e44) |
| proof | [`b40988f0b56fa2c5…`](https://stellar.expert/explorer/testnet/tx/b40988f0b56fa2c5220a98c2f6097ae72ae8ea3a78044a584d4f661f6d3cb061) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3886.00 | 3785.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2204.00 | 2304.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 289.5238089 | 287.6190469 |
| providerBTbillWallet | 9.52381 | 11.428572 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 2.20 | 2.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.20 | 300.40 |

## failover-repeat-6: passed

Payout `c7006d2599eee005b4dcb6567c28038760455e066ba67e4044ac8143b4099bd4`, final state **Settled**, 125s.

- payout c7006d2599eee005b4dcb6567c28038760455e066ba67e4044ac8143b4099bd4
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`4fa6e7eda9486362…`](https://stellar.expert/explorer/testnet/tx/4fa6e7eda9486362e758dbbb6de80668d895f02190d9111ffde6b715d93abdb4) |
| confirm_received (sender) | [`3f9253d49fea9bbb…`](https://stellar.expert/explorer/testnet/tx/3f9253d49fea9bbba8c78c7a0d72deaa8e667540f71592245eb78ca9af5ef1a3) |
| penalized | [`e82bb617d4a3e86c…`](https://stellar.expert/explorer/testnet/tx/e82bb617d4a3e86cdcd642e4828f3cd2ce4902b2afc0f3ca92d042ec9d0b7dcf) |
| proof | [`98b4ef12a8624be0…`](https://stellar.expert/explorer/testnet/tx/98b4ef12a8624be0351daf62dd3dac4480000dbd472ee34bb145d86ad9a7c094) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3785.00 | 3684.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2304.80 | 2405.60 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 287.6190469 | 285.7142849 |
| providerBTbillWallet | 11.428572 | 13.333334 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 2.40 | 2.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.40 | 300.60 |

## failover-repeat-7: passed

Payout `b07027e54381e369aac8436ea6e5077bfa39e8325ee81ffb1c17c40d461a1090`, final state **Settled**, 114s.

- payout b07027e54381e369aac8436ea6e5077bfa39e8325ee81ffb1c17c40d461a1090
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`e5f6f432967bc220…`](https://stellar.expert/explorer/testnet/tx/e5f6f432967bc220f3ecd81350055e8bd399f8d18ae143c2ab544485464e2a3b) |
| confirm_received (sender) | [`dd3824372f2d67d0…`](https://stellar.expert/explorer/testnet/tx/dd3824372f2d67d0a7a512040220877c1557764a7a91a1f51931dd603559def3) |
| penalized | [`606de5207fa8056d…`](https://stellar.expert/explorer/testnet/tx/606de5207fa8056dea1258ccfb21609e0bbc4706ae32c91ebc23eaa5b5822b8d) |
| proof | [`a3e6bf1618a342a5…`](https://stellar.expert/explorer/testnet/tx/a3e6bf1618a342a51054166efdd866abcc20179dd923f09527b9c617a0ad1ba0) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3684.00 | 3583.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2405.60 | 2506.40 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 285.7142849 | 283.8095229 |
| providerBTbillWallet | 13.333334 | 15.238096 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 2.60 | 2.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.60 | 300.80 |

## failover-repeat-8: passed

Payout `6b076603db703c9e668aff8e23d0d64fe80efcacf60fd2f66f1ff6987a3b111f`, final state **Settled**, 125s.

- payout 6b076603db703c9e668aff8e23d0d64fe80efcacf60fd2f66f1ff6987a3b111f
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`86afacde08df6baa…`](https://stellar.expert/explorer/testnet/tx/86afacde08df6baa434826d240789c1ed400d873396193fad204edac2b7eca0f) |
| confirm_received (sender) | [`4e10b82cfb4a0d46…`](https://stellar.expert/explorer/testnet/tx/4e10b82cfb4a0d46cf7ec0d0ca1120c6605c97e554fd374294befaf4fc9cf1b0) |
| penalized | [`45c4ca049e2767cc…`](https://stellar.expert/explorer/testnet/tx/45c4ca049e2767cc6e7aff34c3b546506dc9b125e637c3a0d31ef5866b312eef) |
| proof | [`0fa36781d3453168…`](https://stellar.expert/explorer/testnet/tx/0fa36781d345316817919d1b04381469b7320e6ea9c8fdf45799bbb0ca7cd1f2) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3583.00 | 3482.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2506.40 | 2607.20 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 283.8095229 | 281.9047609 |
| providerBTbillWallet | 15.238096 | 17.142858 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 2.80 | 3.00 |
| insurance | 0.00 | 0.00 |
| contractHolds | 300.80 | 301.00 |

## failover-repeat-9: passed

Payout `a9d0faf20848fc19ddbae3fe2612d473ef59f94f9401f58b973bff94ba05fcc2`, final state **Settled**, 124s.

- payout a9d0faf20848fc19ddbae3fe2612d473ef59f94f9401f58b973bff94ba05fcc2
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`004c55225bf82a45…`](https://stellar.expert/explorer/testnet/tx/004c55225bf82a4523d1d34891dd5c00e1f3b5f679f05ceab0d42563cddef7fc) |
| confirm_received (sender) | [`2268073fc42168cb…`](https://stellar.expert/explorer/testnet/tx/2268073fc42168cb82388737a05930463ae131e33e298e86555d05968c6f65f2) |
| penalized | [`3a5761a3754f1eed…`](https://stellar.expert/explorer/testnet/tx/3a5761a3754f1eed28c9c467732b7eec52ecc0972c540340ce1e7d978ba262f3) |
| proof | [`c72b8f20fa2bcc57…`](https://stellar.expert/explorer/testnet/tx/c72b8f20fa2bcc57af6651610b05419aac5059d35bd1ba6a4daec86372bf59fb) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3482.00 | 3381.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2607.20 | 2708.00 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 281.9047609 | 279.9999989 |
| providerBTbillWallet | 17.142858 | 19.04762 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 3.00 | 3.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 301.00 | 301.20 |

## failover-repeat-10: passed

Payout `26db257256971ee9293d9ce0c6b9e981ae3e6abaaedf3e419f29a54cbadeeebf`, final state **Settled**, 116s.

- payout 26db257256971ee9293d9ce0c6b9e981ae3e6abaaedf3e419f29a54cbadeeebf
- killed provider A right after the payout was created
- A's late penalty was charged in mTBILL: "Provider A missed its deadline and was charged a 1.904762 mTBILL late penalty."

| Step | Transaction |
|---|---|
| create_payout (sender) | [`9a332650e905c1cc…`](https://stellar.expert/explorer/testnet/tx/9a332650e905c1cc6aef810a3eff77ded03e0ae6bf1d8782c3899d1ee33ca420) |
| confirm_received (sender) | [`74e4b793c485fb07…`](https://stellar.expert/explorer/testnet/tx/74e4b793c485fb073c027838895c9899f400022f09f52c2fa49335b0c0b2c70c) |
| penalized | [`335ded329342c4e8…`](https://stellar.expert/explorer/testnet/tx/335ded329342c4e8d55c8fe11d803dd855005de3044457301f813959240b0122) |
| proof | [`59412dc14ddb2d1b…`](https://stellar.expert/explorer/testnet/tx/59412dc14ddb2d1ba3d60b80265752e2a4a8662e114aecf5ed99ee15dd78c55c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 3381.00 | 3280.00 |
| providerAWallet | 2609.80 | 2609.80 |
| providerADeposit | 0.00 | 0.00 |
| providerBWallet | 2708.00 | 2808.80 |
| providerBDeposit | 298.00 | 298.00 |
| providerATbillDeposit | 279.9999989 | 278.0952369 |
| providerBTbillWallet | 19.04762 | 20.952382 |
| senderTbillWallet | 1.904762 | 1.904762 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 3.20 | 3.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 301.20 | 301.40 |
