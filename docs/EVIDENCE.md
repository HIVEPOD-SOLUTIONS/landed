# Testnet evidence

Written 2026-12-25T19:09:00.906Z by `npm run evidence`. Stellar **testnet** only. Every scenario below ran against this contract and this code, and says when. The contract, the transactions and the balances are real. The checkers are simulated programs, except in the `people` scenario, where passkey accounts do what people's phones would do.

- Landed check contract: [`CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP`](https://stellar.expert/explorer/testnet/contract/CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP)
- Token (self-issued): `tUSDC` contract [`CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W`](https://stellar.expert/explorer/testnet/contract/CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W), issuer `GBTKQT3ISBMLNASRWFPW3A3LPBS2ZSMC5YG3VQCMY7ZXAVXVTRVJFXNC`
- Deploy transaction: [`1a43b73fe8b297c29c90862efb4a9c3a1303c16460b4302ca1f2c8ad4f5358ff`](https://stellar.expert/explorer/testnet/tx/1a43b73fe8b297c29c90862efb4a9c3a1303c16460b4302ca1f2c8ad4f5358ff)
- Contract WASM hash: `7881747122c2269723a08024a70d78c0d71f3c8f4f8cc5595e2fbc7d26a96eb1`

## normal: passed

Check `c846cae67e34ef044869fa5fdde85125ac7d890c9668ec520525a2f43ec70273`, final state **Final**, 59s, started 2026-12-25T18:22:34.555Z.

- check c846cae67e34ef044869fa5fdde85125ac7d890c9668ec520525a2f43ec70273
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker G (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 2ZYZ5R: present)
- OK: Checker G (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code C7KATN: present)
- OK: only the two picked checkers were needed

| Step | Transaction |
|---|---|
| create_check (requester) | [`91714d4c32cbde84…`](https://stellar.expert/explorer/testnet/tx/91714d4c32cbde846ba38590cfd581b5afcea68c323e6a3e0b7a5e80acd8ee78) |
| Checker C (simulated) was picked, with its stake at risk. | [`91714d4c32cbde84…`](https://stellar.expert/explorer/testnet/tx/91714d4c32cbde846ba38590cfd581b5afcea68c323e6a3e0b7a5e80acd8ee78) |
| Checker G (simulated) was picked, with its stake at risk. | [`91714d4c32cbde84…`](https://stellar.expert/explorer/testnet/tx/91714d4c32cbde846ba38590cfd581b5afcea68c323e6a3e0b7a5e80acd8ee78) |
| Checker G (simulated) sent a sealed answer. Nobody can read it yet. | [`d8800b17c979ab98…`](https://stellar.expert/explorer/testnet/tx/d8800b17c979ab98cb37b6b5ec7a04b8d8e8c69d2aecf2eb26e825cd7fd6ba43) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`95ac0e64482525ed…`](https://stellar.expert/explorer/testnet/tx/95ac0e64482525ed26227ee704c71ff06a027a7a2dec9873f63723532b7edd6f) |
| Both answers are sealed. The checkers can now open them. | [`95ac0e64482525ed…`](https://stellar.expert/explorer/testnet/tx/95ac0e64482525ed26227ee704c71ff06a027a7a2dec9873f63723532b7edd6f) |
| Checker G (simulated) answered NO, with a location reading good to 14 m. | [`4428d90f320ff7cd…`](https://stellar.expert/explorer/testnet/tx/4428d90f320ff7cd15915d0453242de00b760cceb3147f30bc9f4e0cd0e79ceb) |
| Checker C (simulated) answered NO, with a location reading good to 6 m. | [`23a0590b5cb9b791…`](https://stellar.expert/explorer/testnet/tx/23a0590b5cb9b7918417451a381d25147ee8ec22946aa4008c0e7e462a752bbc) |
| The answer is NO. It is saved on Stellar. | [`23a0590b5cb9b791…`](https://stellar.expert/explorer/testnet/tx/23a0590b5cb9b7918417451a381d25147ee8ec22946aa4008c0e7e462a752bbc) |
| Checker C (simulated) was paid 0.90 tUSDC. | [`23a0590b5cb9b791…`](https://stellar.expert/explorer/testnet/tx/23a0590b5cb9b7918417451a381d25147ee8ec22946aa4008c0e7e462a752bbc) |
| Checker G (simulated) was paid 0.90 tUSDC. | [`23a0590b5cb9b791…`](https://stellar.expert/explorer/testnet/tx/23a0590b5cb9b7918417451a381d25147ee8ec22946aa4008c0e7e462a752bbc) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4842.00 | 4840.00 |
| checkerAWallet | 844.8666666 | 844.8666666 |
| checkerADeposit | 95.00 | 95.00 |
| checkerBWallet | 920.20 | 920.20 |
| checkerBDeposit | 80.00 | 80.00 |
| checkerCWallet | 876.10 | 877.00 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 90.00 | 90.00 |
| checkerEWallet | 880.3333333 | 880.3333333 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 897.0666666 | 897.0666666 |
| checkerFDeposit | 100.00 | 100.00 |
| checkerGWallet | 889.3666667 | 890.2666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 4.60 | 4.80 |
| insurance | 20.00 | 20.00 |
| contractHolds | 768.60 | 768.80 |

## liar: passed

Check `df8d404ffaf5bfda9ce57e15273ae335c53123aa139753fbeaaf16acc8ef2d60`, final state **Final**, 84s, started 2026-12-25T18:23:39.380Z.

- check df8d404ffaf5bfda9ce57e15273ae335c53123aa139753fbeaaf16acc8ef2d60
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker E (simulated), Checker B (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 2V2Q9X: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code SDKEJZ: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 56E7ZT: present)
- OK: the checker who lied (Checker F (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`de4164b1beea3826…`](https://stellar.expert/explorer/testnet/tx/de4164b1beea3826bc6f34e114f5468b8b3e75daabe40b3b330a0325e3a940be) |
| Checker F (simulated) was picked, with its stake at risk. | [`de4164b1beea3826…`](https://stellar.expert/explorer/testnet/tx/de4164b1beea3826bc6f34e114f5468b8b3e75daabe40b3b330a0325e3a940be) |
| Checker E (simulated) was picked, with its stake at risk. | [`de4164b1beea3826…`](https://stellar.expert/explorer/testnet/tx/de4164b1beea3826bc6f34e114f5468b8b3e75daabe40b3b330a0325e3a940be) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`f41e9db2dee8ae72…`](https://stellar.expert/explorer/testnet/tx/f41e9db2dee8ae729e39998093a62a15b397bc321f7f0459a7fd8adb4b5060a4) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`995add4eaa04f140…`](https://stellar.expert/explorer/testnet/tx/995add4eaa04f140848ed6dd1ab94aa047ec0fcd5759392b79a3dcf84f54739d) |
| Both answers are sealed. The checkers can now open them. | [`995add4eaa04f140…`](https://stellar.expert/explorer/testnet/tx/995add4eaa04f140848ed6dd1ab94aa047ec0fcd5759392b79a3dcf84f54739d) |
| Checker E (simulated) answered YES, with a location reading good to 23 m. | [`f8b2928eca834647…`](https://stellar.expert/explorer/testnet/tx/f8b2928eca83464766e77e479ee2e59fc0a48040f624f791da830f82033ce569) |
| Checker F (simulated) answered NO, with a location reading good to 9 m. | [`4af5c5427a5411c7…`](https://stellar.expert/explorer/testnet/tx/4af5c5427a5411c7dbc1d151f9d9ee1b2bf9d919f6629701a1c99b572a1ef2d9) |
| Checker B (simulated) was picked to give one more answer, in the open. | [`4af5c5427a5411c7…`](https://stellar.expert/explorer/testnet/tx/4af5c5427a5411c7dbc1d151f9d9ee1b2bf9d919f6629701a1c99b572a1ef2d9) |
| Checker B (simulated) answered YES in the open, with a location reading good to 19 m. | [`d787e4715ac8080a…`](https://stellar.expert/explorer/testnet/tx/d787e4715ac8080aaa3db583d27c9a267e571d7f024b59b948903f02c8384e6e) |
| Checker F (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`d787e4715ac8080a…`](https://stellar.expert/explorer/testnet/tx/d787e4715ac8080aaa3db583d27c9a267e571d7f024b59b948903f02c8384e6e) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`d787e4715ac8080a…`](https://stellar.expert/explorer/testnet/tx/d787e4715ac8080aaa3db583d27c9a267e571d7f024b59b948903f02c8384e6e) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`d787e4715ac8080a…`](https://stellar.expert/explorer/testnet/tx/d787e4715ac8080aaa3db583d27c9a267e571d7f024b59b948903f02c8384e6e) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`d787e4715ac8080a…`](https://stellar.expert/explorer/testnet/tx/d787e4715ac8080aaa3db583d27c9a267e571d7f024b59b948903f02c8384e6e) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4840.00 | 4838.00 |
| checkerAWallet | 844.8666666 | 844.8666666 |
| checkerADeposit | 95.00 | 95.00 |
| checkerBWallet | 920.20 | 923.60 |
| checkerBDeposit | 80.00 | 80.00 |
| checkerCWallet | 877.00 | 877.00 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 90.00 | 90.00 |
| checkerEWallet | 880.3333333 | 883.7333333 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 897.0666666 | 897.0666666 |
| checkerFDeposit | 100.00 | 95.00 |
| checkerGWallet | 890.2666667 | 890.2666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 4.80 | 5.00 |
| insurance | 20.00 | 20.00 |
| contractHolds | 768.80 | 764.00 |

## noshow: passed

Check `483f2b15104dfd83d835c040777ff993290903ddbf6e4202c3af27bff2043fe3`, final state **Final**, 186s, started 2026-12-25T18:25:08.879Z.

- check 483f2b15104dfd83d835c040777ff993290903ddbf6e4202c3af27bff2043fe3
- waiting out the 120s the checkers have to seal
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker A (simulated))
- OK: they shared 2.80 tUSDC: 1.40 tUSDC and 1.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 2HMT52: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code L9PUMB: present)
- OK: the checker who stayed away (Checker D (simulated)) was charged 1.00 tUSDC
- OK: its replacement joined the sealed round, so the two answers stayed independent
- OK: the contract took it off duty in the same step, so it is not drawn for the next check either
- OK: Checker D (simulated) put itself back on duty afterwards

| Step | Transaction |
|---|---|
| create_check (requester) | [`4c87bbfe3cbc0308…`](https://stellar.expert/explorer/testnet/tx/4c87bbfe3cbc03087ec95e33733caa0ba9acefed1287066f0638220a3ae0e0e3) |
| Checker D (simulated) was picked, with its stake at risk. | [`4c87bbfe3cbc0308…`](https://stellar.expert/explorer/testnet/tx/4c87bbfe3cbc03087ec95e33733caa0ba9acefed1287066f0638220a3ae0e0e3) |
| Checker B (simulated) was picked, with its stake at risk. | [`4c87bbfe3cbc0308…`](https://stellar.expert/explorer/testnet/tx/4c87bbfe3cbc03087ec95e33733caa0ba9acefed1287066f0638220a3ae0e0e3) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`8dc031edd55b55fc…`](https://stellar.expert/explorer/testnet/tx/8dc031edd55b55fc3fff23d7f76643b9573b5a99302eb16ff104745aa1925a07) |
| Checker D (simulated) did not show up. It was charged 1.00 tUSDC, taken off duty and replaced. | [`eb7d16af1182b7cc…`](https://stellar.expert/explorer/testnet/tx/eb7d16af1182b7cc7a63d63932dea09cbba410b7d0df44523d1456a07e4993aa) |
| Checker A (simulated) was picked, with its stake at risk. | [`eb7d16af1182b7cc…`](https://stellar.expert/explorer/testnet/tx/eb7d16af1182b7cc7a63d63932dea09cbba410b7d0df44523d1456a07e4993aa) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`16a19f47896f5864…`](https://stellar.expert/explorer/testnet/tx/16a19f47896f58645a73f94c2986d32e7a47111a90276f9a8417973aaede9b35) |
| Both answers are sealed. The checkers can now open them. | [`16a19f47896f5864…`](https://stellar.expert/explorer/testnet/tx/16a19f47896f58645a73f94c2986d32e7a47111a90276f9a8417973aaede9b35) |
| Checker A (simulated) answered YES, with a location reading good to 13 m. | [`c506fa31988f0c51…`](https://stellar.expert/explorer/testnet/tx/c506fa31988f0c51feaecc22fdd8392c1ebc312e34dc007bd90c6e17bebc5e55) |
| Checker B (simulated) answered YES, with a location reading good to 8 m. | [`e61a4112d324aab2…`](https://stellar.expert/explorer/testnet/tx/e61a4112d324aab2ac47b3eb5e79db8e1a3cb64e14718c4b3b99cb94f12be10c) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 1.00 tUSDC lost by others. | [`e61a4112d324aab2…`](https://stellar.expert/explorer/testnet/tx/e61a4112d324aab2ac47b3eb5e79db8e1a3cb64e14718c4b3b99cb94f12be10c) |
| Checker B (simulated) was paid 1.40 tUSDC. | [`e61a4112d324aab2…`](https://stellar.expert/explorer/testnet/tx/e61a4112d324aab2ac47b3eb5e79db8e1a3cb64e14718c4b3b99cb94f12be10c) |
| Checker A (simulated) was paid 1.40 tUSDC. | [`e61a4112d324aab2…`](https://stellar.expert/explorer/testnet/tx/e61a4112d324aab2ac47b3eb5e79db8e1a3cb64e14718c4b3b99cb94f12be10c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4838.00 | 4836.00 |
| checkerAWallet | 844.8666666 | 846.2666666 |
| checkerADeposit | 95.00 | 95.00 |
| checkerBWallet | 923.60 | 925.00 |
| checkerBDeposit | 80.00 | 80.00 |
| checkerCWallet | 877.00 | 877.00 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 90.00 | 89.00 |
| checkerEWallet | 883.7333333 | 883.7333333 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 897.0666666 | 897.0666666 |
| checkerFDeposit | 95.00 | 95.00 |
| checkerGWallet | 890.2666667 | 890.2666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 5.00 | 5.20 |
| insurance | 20.00 | 20.00 |
| contractHolds | 764.00 | 763.20 |

## hide: passed

Check `461c968e7f90c4859b5772fb28ae7beec6ed12223ce08fae9121ede95d9e1b67`, final state **Final**, 129s, started 2026-12-25T18:28:20.152Z.

- check 461c968e7f90c4859b5772fb28ae7beec6ed12223ce08fae9121ede95d9e1b67
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker G (simulated), Checker F (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker G (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code C9VAJT: present)
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code X9QK4L: present)
- OK: the checker who sealed and hid its answer (Checker A (simulated)) was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty
- OK: the timeline says it sealed an answer and never opened it

| Step | Transaction |
|---|---|
| create_check (requester) | [`2af014586c956102…`](https://stellar.expert/explorer/testnet/tx/2af014586c956102309663e595af38493cc6ab32a323c8a16a807c871f2141bd) |
| Checker A (simulated) was picked, with its stake at risk. | [`2af014586c956102…`](https://stellar.expert/explorer/testnet/tx/2af014586c956102309663e595af38493cc6ab32a323c8a16a807c871f2141bd) |
| Checker G (simulated) was picked, with its stake at risk. | [`2af014586c956102…`](https://stellar.expert/explorer/testnet/tx/2af014586c956102309663e595af38493cc6ab32a323c8a16a807c871f2141bd) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`5219ec8fe89095bf…`](https://stellar.expert/explorer/testnet/tx/5219ec8fe89095bf966301dbfe8311e8f807ebc54f7a7b294741c9d31352e787) |
| Checker G (simulated) sent a sealed answer. Nobody can read it yet. | [`ca1936d21b2460ab…`](https://stellar.expert/explorer/testnet/tx/ca1936d21b2460ab04e32cde7e8fa89c351f7be99a4fd4d84ca506b900c59cba) |
| Both answers are sealed. The checkers can now open them. | [`ca1936d21b2460ab…`](https://stellar.expert/explorer/testnet/tx/ca1936d21b2460ab04e32cde7e8fa89c351f7be99a4fd4d84ca506b900c59cba) |
| Checker G (simulated) answered NO, with a location reading good to 25 m. | [`aa6685c7772ac315…`](https://stellar.expert/explorer/testnet/tx/aa6685c7772ac315b4c5f410ee05be6ad0ae8a5ba086d1e0c5567af6e2255bdb) |
| Checker A (simulated) sealed an answer and never opened it. It was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty. | [`420a64b3c7eb3e22…`](https://stellar.expert/explorer/testnet/tx/420a64b3c7eb3e22c75c94f489006596c87966306b027f81c0588f68a5ee8292) |
| Checker F (simulated) was picked to give one more answer, in the open. | [`420a64b3c7eb3e22…`](https://stellar.expert/explorer/testnet/tx/420a64b3c7eb3e22c75c94f489006596c87966306b027f81c0588f68a5ee8292) |
| Checker F (simulated) answered NO in the open, with a location reading good to 9 m. | [`3daefc6f05f162dd…`](https://stellar.expert/explorer/testnet/tx/3daefc6f05f162dda520d9ecd03b276275c0c62f68946da11c27e91d1129cf38) |
| The answer is NO. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`3daefc6f05f162dd…`](https://stellar.expert/explorer/testnet/tx/3daefc6f05f162dda520d9ecd03b276275c0c62f68946da11c27e91d1129cf38) |
| Checker G (simulated) was paid 3.40 tUSDC. | [`3daefc6f05f162dd…`](https://stellar.expert/explorer/testnet/tx/3daefc6f05f162dda520d9ecd03b276275c0c62f68946da11c27e91d1129cf38) |
| Checker F (simulated) was paid 3.40 tUSDC. | [`3daefc6f05f162dd…`](https://stellar.expert/explorer/testnet/tx/3daefc6f05f162dda520d9ecd03b276275c0c62f68946da11c27e91d1129cf38) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4836.00 | 4834.00 |
| checkerAWallet | 846.2666666 | 846.2666666 |
| checkerADeposit | 95.00 | 90.00 |
| checkerBWallet | 925.00 | 925.00 |
| checkerBDeposit | 80.00 | 80.00 |
| checkerCWallet | 877.00 | 877.00 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 883.7333333 | 883.7333333 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 897.0666666 | 900.4666666 |
| checkerFDeposit | 95.00 | 95.00 |
| checkerGWallet | 890.2666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 5.20 | 5.40 |
| insurance | 20.00 | 20.00 |
| contractHolds | 763.20 | 758.40 |

## refund: passed

Check `460511933a8c41ce4fa6698334c65259ac80c39cd5fc08c6c40c7aa2eda53beb`, final state **Refunded**, 169s, started 2026-12-25T18:30:33.581Z.

- check 460511933a8c41ce4fa6698334c65259ac80c39cd5fc08c6c40c7aa2eda53beb
- two simulated checkers were sent off duty for this run, leaving two
- OK: no answer was reached and the check was refunded (status Refunded)
- OK: the requester got 3.00 tUSDC: the fee plus the no-show penalty ("No answer was reached. The requester was repaid 3.00 tUSDC, which includes 1.00 tUSDC in penalties.")
- OK: the checker who stayed away (Checker A (simulated)) was taken off duty as well as charged
- OK: the checker who did seal (Checker B (simulated)) lost nothing and has its stake back
- OK: is_yes() gives no answer for a refunded check

| Step | Transaction |
|---|---|
| create_check (requester) | [`f7b5b432a79616cf…`](https://stellar.expert/explorer/testnet/tx/f7b5b432a79616cfd3a22ee93b870585037ae8ffcd54e1c3092736bdbab00105) |
| Checker A (simulated) was picked, with its stake at risk. | [`f7b5b432a79616cf…`](https://stellar.expert/explorer/testnet/tx/f7b5b432a79616cfd3a22ee93b870585037ae8ffcd54e1c3092736bdbab00105) |
| Checker B (simulated) was picked, with its stake at risk. | [`f7b5b432a79616cf…`](https://stellar.expert/explorer/testnet/tx/f7b5b432a79616cfd3a22ee93b870585037ae8ffcd54e1c3092736bdbab00105) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`da5c8959f3026a49…`](https://stellar.expert/explorer/testnet/tx/da5c8959f3026a4969a67dc32e02a93e918b73c7f2d224d2d2953865dc5f3edd) |
| Checker A (simulated) did not show up. It was charged 1.00 tUSDC, taken off duty and replaced. | [`740672241f77a06e…`](https://stellar.expert/explorer/testnet/tx/740672241f77a06eb68f8f05ce702f67f0c7f40ffad6e4fab4997990aa4a5e27) |
| No answer was reached. The requester was repaid 3.00 tUSDC, which includes 1.00 tUSDC in penalties. | [`740672241f77a06e…`](https://stellar.expert/explorer/testnet/tx/740672241f77a06eb68f8f05ce702f67f0c7f40ffad6e4fab4997990aa4a5e27) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4834.00 | 4835.00 |
| checkerAWallet | 846.2666666 | 846.2666666 |
| checkerADeposit | 90.00 | 89.00 |
| checkerBWallet | 925.00 | 925.00 |
| checkerBDeposit | 80.00 | 80.00 |
| checkerCWallet | 877.00 | 877.00 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 883.7333333 | 883.7333333 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 900.4666666 | 900.4666666 |
| checkerFDeposit | 95.00 | 95.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 5.40 | 5.40 |
| insurance | 20.00 | 20.00 |
| contractHolds | 758.40 | 757.40 |

## hiddentest: passed

Check `01b6c92501775053a65e5b3389309ec479f9e955b1ca99c78513d319c0f976c5`, final state **Final**, 66s, started 2026-12-25T18:33:27.870Z.

- check 01b6c92501775053a65e5b3389309ec479f9e955b1ca99c78513d319c0f976c5
- OK: the liars won: the answer on chain is YES, which is wrong
- OK: until the examiner opens it, nothing on chain or in the API marks this check as a test
- OK: the examiner opened the seal: known answer NO, 2 checkers failed
- OK: each of the two liars lost its whole stake for the job, 10.00 tUSDC (Checker F (simulated), Checker B (simulated))
- OK: the insurance pool grew by 20.00 tUSDC
- OK: stakes were released when the test was opened

| Step | Transaction |
|---|---|
| Check created. The 2.00 tUSDC fee is locked in the contract, which picked two checkers at random. | [`22087774bdac67b9…`](https://stellar.expert/explorer/testnet/tx/22087774bdac67b94f162394e212e41c0a5a3dfd15c123c235269f12f837cdec) |
| Checker F (simulated) was picked, with its stake at risk. | [`22087774bdac67b9…`](https://stellar.expert/explorer/testnet/tx/22087774bdac67b94f162394e212e41c0a5a3dfd15c123c235269f12f837cdec) |
| Checker B (simulated) was picked, with its stake at risk. | [`22087774bdac67b9…`](https://stellar.expert/explorer/testnet/tx/22087774bdac67b94f162394e212e41c0a5a3dfd15c123c235269f12f837cdec) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`229e610311fdd2b9…`](https://stellar.expert/explorer/testnet/tx/229e610311fdd2b9580f36d040db7857cd976fef9e2d221d6170e66383f97ad6) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`14f1cab250bfb76a…`](https://stellar.expert/explorer/testnet/tx/14f1cab250bfb76abf57852c8b4af97ae9576208d37117ece096cadd5c24e823) |
| Both answers are sealed. The checkers can now open them. | [`14f1cab250bfb76a…`](https://stellar.expert/explorer/testnet/tx/14f1cab250bfb76abf57852c8b4af97ae9576208d37117ece096cadd5c24e823) |
| Checker B (simulated) answered YES, with a location reading good to 16 m. | [`8ecfe0c515e52f35…`](https://stellar.expert/explorer/testnet/tx/8ecfe0c515e52f35b108da3c411eacca8a33c8ea01d88eb450de136e4feda8b7) |
| Checker F (simulated) answered YES, with a location reading good to 14 m. | [`185d6554ed6aba23…`](https://stellar.expert/explorer/testnet/tx/185d6554ed6aba232a7ebef2a27221003baa345b550ff4dc292c939b8061a11e) |
| The answer is YES. It is saved on Stellar. | [`185d6554ed6aba23…`](https://stellar.expert/explorer/testnet/tx/185d6554ed6aba232a7ebef2a27221003baa345b550ff4dc292c939b8061a11e) |
| Checker F (simulated) was paid 0.90 tUSDC. | [`185d6554ed6aba23…`](https://stellar.expert/explorer/testnet/tx/185d6554ed6aba232a7ebef2a27221003baa345b550ff4dc292c939b8061a11e) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`185d6554ed6aba23…`](https://stellar.expert/explorer/testnet/tx/185d6554ed6aba232a7ebef2a27221003baa345b550ff4dc292c939b8061a11e) |
| A hidden test proved Checker F (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`7a04ac20b68191af…`](https://stellar.expert/explorer/testnet/tx/7a04ac20b68191af3e109dc42534c89d3198d97c41716aa9e1ce44add399c323) |
| A hidden test proved Checker B (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`7a04ac20b68191af…`](https://stellar.expert/explorer/testnet/tx/7a04ac20b68191af3e109dc42534c89d3198d97c41716aa9e1ce44add399c323) |
| This was a hidden test. The known answer was NO. 2 checkers failed. | [`7a04ac20b68191af…`](https://stellar.expert/explorer/testnet/tx/7a04ac20b68191af3e109dc42534c89d3198d97c41716aa9e1ce44add399c323) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4835.00 | 4835.00 |
| checkerAWallet | 846.2666666 | 846.2666666 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 925.00 | 925.90 |
| checkerBDeposit | 80.00 | 70.00 |
| checkerCWallet | 877.00 | 877.00 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 883.7333333 | 883.7333333 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 900.4666666 | 901.3666666 |
| checkerFDeposit | 95.00 | 85.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 5.40 | 5.60 |
| insurance | 20.00 | 40.00 |
| contractHolds | 757.40 | 757.60 |

## repaid: passed

Check `9500468576e3eca4e67d0681b634dfa4a39fc02e5d741b72e5d01756f781ca3f`, final state **Final**, 85s, started 2026-12-25T18:34:38.322Z.

- check 9500468576e3eca4e67d0681b634dfa4a39fc02e5d741b72e5d01756f781ca3f
- OK: the liars won: the answer on chain is NO, which is wrong
- OK: until the examiner opens it, nothing on chain or in the API marks this check as a test
- OK: the examiner opened the seal: known answer YES, 2 checkers failed
- OK: each of the two liars lost its whole stake for the job, 10.00 tUSDC (Checker E (simulated), Checker C (simulated))
- OK: the honest checker (Checker G (simulated)) lost the vote and 5.00 tUSDC, and got it back when the test was opened
- OK: the timeline shows the repayment
- OK: the insurance pool grew by 15.00 tUSDC: what the liars lost, less the repayment
- OK: stakes were released when the test was opened

| Step | Transaction |
|---|---|
| Check created. The 2.00 tUSDC fee is locked in the contract, which picked two checkers at random. | [`a54b7d2632dd32d1…`](https://stellar.expert/explorer/testnet/tx/a54b7d2632dd32d181449f3b6dbee0b220e7e012782b7a7bccaaa90fc5c91c8d) |
| Checker G (simulated) was picked, with its stake at risk. | [`a54b7d2632dd32d1…`](https://stellar.expert/explorer/testnet/tx/a54b7d2632dd32d181449f3b6dbee0b220e7e012782b7a7bccaaa90fc5c91c8d) |
| Checker E (simulated) was picked, with its stake at risk. | [`a54b7d2632dd32d1…`](https://stellar.expert/explorer/testnet/tx/a54b7d2632dd32d181449f3b6dbee0b220e7e012782b7a7bccaaa90fc5c91c8d) |
| Checker G (simulated) sent a sealed answer. Nobody can read it yet. | [`0802055102cac571…`](https://stellar.expert/explorer/testnet/tx/0802055102cac571ae33ec06a6369feb114ee16f0215504b9e863cd6cfb5d6b1) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`6f8da6f04173678f…`](https://stellar.expert/explorer/testnet/tx/6f8da6f04173678fdbaeaf0f05a6c1313e0af2930733025da8960f9613578240) |
| Both answers are sealed. The checkers can now open them. | [`6f8da6f04173678f…`](https://stellar.expert/explorer/testnet/tx/6f8da6f04173678fdbaeaf0f05a6c1313e0af2930733025da8960f9613578240) |
| Checker E (simulated) answered NO, with a location reading good to 20 m. | [`ab80280c0ee2608a…`](https://stellar.expert/explorer/testnet/tx/ab80280c0ee2608a26e7d47ec1ab5c020cf1dcdd3bd0d686dea03902807df5fc) |
| Checker G (simulated) answered YES, with a location reading good to 6 m. | [`087d496f7678cc5a…`](https://stellar.expert/explorer/testnet/tx/087d496f7678cc5afc430442cb00664c446103bf6c94a9cb3eff566acaec0299) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`087d496f7678cc5a…`](https://stellar.expert/explorer/testnet/tx/087d496f7678cc5afc430442cb00664c446103bf6c94a9cb3eff566acaec0299) |
| Checker C (simulated) answered NO in the open, with a location reading good to 22 m. | [`bbad52b0973e4fb6…`](https://stellar.expert/explorer/testnet/tx/bbad52b0973e4fb6827608cc4b09da0313884f61a2d7f1ba71ac83cf7a50e6ad) |
| Checker G (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`bbad52b0973e4fb6…`](https://stellar.expert/explorer/testnet/tx/bbad52b0973e4fb6827608cc4b09da0313884f61a2d7f1ba71ac83cf7a50e6ad) |
| The answer is NO. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`bbad52b0973e4fb6…`](https://stellar.expert/explorer/testnet/tx/bbad52b0973e4fb6827608cc4b09da0313884f61a2d7f1ba71ac83cf7a50e6ad) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`bbad52b0973e4fb6…`](https://stellar.expert/explorer/testnet/tx/bbad52b0973e4fb6827608cc4b09da0313884f61a2d7f1ba71ac83cf7a50e6ad) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`bbad52b0973e4fb6…`](https://stellar.expert/explorer/testnet/tx/bbad52b0973e4fb6827608cc4b09da0313884f61a2d7f1ba71ac83cf7a50e6ad) |
| A hidden test proved Checker E (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`71d52827bde043e1…`](https://stellar.expert/explorer/testnet/tx/71d52827bde043e17b8846ab954d6fceaaa62109c13f49d63f6c82e148efc888) |
| A hidden test proved Checker C (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`71d52827bde043e1…`](https://stellar.expert/explorer/testnet/tx/71d52827bde043e17b8846ab954d6fceaaa62109c13f49d63f6c82e148efc888) |
| Checker G (simulated) was right all along and got back 5.00 tUSDC. | [`71d52827bde043e1…`](https://stellar.expert/explorer/testnet/tx/71d52827bde043e17b8846ab954d6fceaaa62109c13f49d63f6c82e148efc888) |
| This was a hidden test. The known answer was YES. 2 checkers failed. | [`71d52827bde043e1…`](https://stellar.expert/explorer/testnet/tx/71d52827bde043e17b8846ab954d6fceaaa62109c13f49d63f6c82e148efc888) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4835.00 | 4835.00 |
| checkerAWallet | 846.2666666 | 846.2666666 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 925.90 | 925.90 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 877.00 | 880.40 |
| checkerCDeposit | 100.00 | 90.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 883.7333333 | 887.1333333 |
| checkerEDeposit | 100.00 | 90.00 |
| checkerFWallet | 901.3666666 | 901.3666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 5.60 | 5.80 |
| insurance | 40.00 | 55.00 |
| contractHolds | 757.60 | 752.80 |

## people: passed

Check `23e75254244ad2e16127455b3f9b4c6bec9bb1eefe1349421e062b239878ab30`, final state **Final**, 73s, started 2026-12-25T19:04:58.070Z.

- NOTE: an earlier run of this scenario (started 2026-12-25T18:36:07.276Z) did not pass, and this is a later run. What went wrong then: FAILED: person 1 sees the job with its one-time code (undefined)
- check 23e75254244ad2e16127455b3f9b4c6bec9bb1eefe1349421e062b239878ab30
- passkey accounts: CD3SCCL4IUDYL6CLZAXKDU3UNLJWFPNMCQE7QUPHR7A5I2QOCZGRGI2C, CAQLB5WLMCHAA56MKSENT6EXTT76DHZFM4PSJULUX67QFFJATIP4P2ZP (checkers) and CCB6WPW6JN5QYEOQ52U4IH72I2SN55KFVTEMTPZ2253Y34EWNEOPZJYB (requester)
- OK: signing in with the passkey opens the account that passkey controls
- OK: signing in to person 1's account with person 2's passkey: refused (POST /v1/passkeys/login -> 401 This passkey does not control that account.)
- OK: the sponsor paid the network fee, so the passkey account needs no XLM
- OK: person 1 sees the job with its one-time code (T4DF3G)
- OK: person 2 sees the job with its one-time code (HWTDRH)
- OK: storing a photo that is not the one committed on chain: refused (POST /v1/evidence -> 409 That is not the photo this checker's answer committed to on chain.)
- OK: person 1's photo was stored once its hash was on chain
- OK: person 2's photo was stored once its hash was on chain
- OK: the check is final (status Final)
- OK: the answer on chain is YES, what both people answered (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker CD3S…GI2C, Checker CAQL…P2ZP)
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker CD3S…GI2C's picture is stored and its SHA-256 is the hash it revealed on chain
- OK: Checker CAQL…P2ZP's picture is stored and its SHA-256 is the hash it revealed on chain
- OK: each passkey account's balance rose by 0.90 tUSDC
- OK: both checkers are passkey smart accounts (C…), not simulated checkers

| Step | Transaction |
|---|---|
| create_check (requester's passkey; the sponsor paid the fee) | [`fb665f0b29853ba9…`](https://stellar.expert/explorer/testnet/tx/fb665f0b29853ba93d5a6daa2b96449603a94b395fa37c1106f0b591f6f765b9) |
| seal_answer (person 1's passkey) | [`b39cf6bf951e62f9…`](https://stellar.expert/explorer/testnet/tx/b39cf6bf951e62f9b51234dc9ce820b32fadc1f82543f1728f5629cb13a77489) |
| seal_answer (person 2's passkey) | [`cbe3e28dff892acd…`](https://stellar.expert/explorer/testnet/tx/cbe3e28dff892acdcc5468d0081de77cbf091a01d374820645639fd6586925f3) |
| reveal_answer (person 1; needs no signature, sent by the sponsor) | [`a69e744b0c1b3574…`](https://stellar.expert/explorer/testnet/tx/a69e744b0c1b3574eefa7a053c347f133c56eb03d9ba0c6636db018c1661114c) |
| reveal_answer (person 2; needs no signature, sent by the sponsor) | [`3590ad12587cc046…`](https://stellar.expert/explorer/testnet/tx/3590ad12587cc0469dd6af0ea8a3412c772968dc799aaf3492b8bcb5389adbf3) |
| Checker CD3S…GI2C was picked, with its stake at risk. | [`fb665f0b29853ba9…`](https://stellar.expert/explorer/testnet/tx/fb665f0b29853ba93d5a6daa2b96449603a94b395fa37c1106f0b591f6f765b9) |
| Checker CAQL…P2ZP was picked, with its stake at risk. | [`fb665f0b29853ba9…`](https://stellar.expert/explorer/testnet/tx/fb665f0b29853ba93d5a6daa2b96449603a94b395fa37c1106f0b591f6f765b9) |
| Checker CD3S…GI2C sent a sealed answer. Nobody can read it yet. | [`b39cf6bf951e62f9…`](https://stellar.expert/explorer/testnet/tx/b39cf6bf951e62f9b51234dc9ce820b32fadc1f82543f1728f5629cb13a77489) |
| Checker CAQL…P2ZP sent a sealed answer. Nobody can read it yet. | [`cbe3e28dff892acd…`](https://stellar.expert/explorer/testnet/tx/cbe3e28dff892acdcc5468d0081de77cbf091a01d374820645639fd6586925f3) |
| Both answers are sealed. The checkers can now open them. | [`cbe3e28dff892acd…`](https://stellar.expert/explorer/testnet/tx/cbe3e28dff892acdcc5468d0081de77cbf091a01d374820645639fd6586925f3) |
| Checker CD3S…GI2C answered YES. | [`a69e744b0c1b3574…`](https://stellar.expert/explorer/testnet/tx/a69e744b0c1b3574eefa7a053c347f133c56eb03d9ba0c6636db018c1661114c) |
| Checker CAQL…P2ZP answered YES. | [`3590ad12587cc046…`](https://stellar.expert/explorer/testnet/tx/3590ad12587cc0469dd6af0ea8a3412c772968dc799aaf3492b8bcb5389adbf3) |
| The answer is YES. It is saved on Stellar. | [`3590ad12587cc046…`](https://stellar.expert/explorer/testnet/tx/3590ad12587cc0469dd6af0ea8a3412c772968dc799aaf3492b8bcb5389adbf3) |
| Checker CD3S…GI2C was paid 0.90 tUSDC. | [`3590ad12587cc046…`](https://stellar.expert/explorer/testnet/tx/3590ad12587cc0469dd6af0ea8a3412c772968dc799aaf3492b8bcb5389adbf3) |
| Checker CAQL…P2ZP was paid 0.90 tUSDC. | [`3590ad12587cc046…`](https://stellar.expert/explorer/testnet/tx/3590ad12587cc0469dd6af0ea8a3412c772968dc799aaf3492b8bcb5389adbf3) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4786.00 | 4786.00 |
| checkerAWallet | 858.20 | 858.20 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 934.4333333 | 934.4333333 |
| checkerBDeposit | 65.00 | 65.00 |
| checkerCWallet | 902.60 | 902.60 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 895.5666668 | 895.5666668 |
| checkerDDeposit | 79.00 | 79.00 |
| checkerEWallet | 894.8333333 | 894.8333333 |
| checkerEDeposit | 75.00 | 75.00 |
| checkerFWallet | 915.7999999 | 915.7999999 |
| checkerFDeposit | 80.00 | 80.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 95.00 | 95.00 |
| protocolFees | 8.60 | 8.80 |
| insurance | 55.00 | 55.00 |
| contractHolds | 810.60 | 810.80 |

## escrow: passed

Check `f3e4eac829ad7ea21c29c436be11f673334a7bcb5663336707e5d5ba3bb622a8`, final state **Final**, 157s, started 2026-12-25T19:06:15.628Z.

- NOTE: an earlier run of this scenario (started 2026-12-25T18:37:41.983Z) did not pass, and this is a later run. What went wrong then: FAILED: they shared 1.80 tUSDC: 0.00 tUSDC and 0.00 tUSDC
- check f3e4eac829ad7ea21c29c436be11f673334a7bcb5663336707e5d5ba3bb622a8
- example escrow contract CDBKSQT4YPUYNCQND3F5YJDCD65XPZBDRJYMRXW4FXLOABA7Q36XX33I
- OK: settling the escrow before the question has even been asked: refused (settle: HostError: Error(Contract, #3))
- OK: settling the escrow while the checkers are still out: refused (settle: HostError: Error(Contract, #5))
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker D (simulated), Checker B (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code T55Q9C: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code QGM3UX: present)
- OK: settling the escrow while an appeal could still replace the answer: refused (settle: HostError: Error(Contract, #5))
- waiting out the 90s in which the buyer could still appeal
- OK: the seller received 25.00 tUSDC from the escrow, released by Landed's YES (got 25.00 tUSDC)
- OK: the escrow records that it paid the seller
- OK: settling the same escrow twice: refused (settle: HostError: Error(Contract, #4))

| Step | Transaction |
|---|---|
| example escrow contract deployed | [`CDBKSQT4YPUYNCQN…`](https://stellar.expert/explorer/testnet/contract/CDBKSQT4YPUYNCQND3F5YJDCD65XPZBDRJYMRXW4FXLOABA7Q36XX33I) |
| escrow.open: the buyer locks 25.00 tUSDC for the seller against this check | [`b5fcbac9a473779f…`](https://stellar.expert/explorer/testnet/tx/b5fcbac9a473779f9df12f902042bc1dfaf52d6f106b0da29ff725c11d0a594c) |
| create_check (the buyer asks Landed) | [`eafe43d43cf050f0…`](https://stellar.expert/explorer/testnet/tx/eafe43d43cf050f0e14f3298c0f10388d6f50328cc83b4d9b0ba3654f2ddc9a7) |
| escrow.settle: the escrow reads Landed's answer and pays the seller | [`191be5d2e5e63907…`](https://stellar.expert/explorer/testnet/tx/191be5d2e5e63907ac36b4d49c9e48f819e38b4eee19c6fed441b29b27d2ea2c) |
| Checker D (simulated) was picked, with its stake at risk. | [`eafe43d43cf050f0…`](https://stellar.expert/explorer/testnet/tx/eafe43d43cf050f0e14f3298c0f10388d6f50328cc83b4d9b0ba3654f2ddc9a7) |
| Checker B (simulated) was picked, with its stake at risk. | [`eafe43d43cf050f0…`](https://stellar.expert/explorer/testnet/tx/eafe43d43cf050f0e14f3298c0f10388d6f50328cc83b4d9b0ba3654f2ddc9a7) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`53b4cb38102f7138…`](https://stellar.expert/explorer/testnet/tx/53b4cb38102f7138e3408640e590339217b7596203b9fe5bf12cf49838ee7d22) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`93b41ca82c926e54…`](https://stellar.expert/explorer/testnet/tx/93b41ca82c926e545135a436609288bd3191fa8eff3a65db632f4a7c60d039af) |
| Both answers are sealed. The checkers can now open them. | [`93b41ca82c926e54…`](https://stellar.expert/explorer/testnet/tx/93b41ca82c926e545135a436609288bd3191fa8eff3a65db632f4a7c60d039af) |
| Checker B (simulated) answered YES, with a location reading good to 10 m. | [`61752ad5b67b7d4e…`](https://stellar.expert/explorer/testnet/tx/61752ad5b67b7d4e1ccdc31bbe9ebe9bb5f13e49ad1ab319f2758f64d8edd752) |
| Checker D (simulated) answered YES, with a location reading good to 15 m. | [`e4276f1f0dfa77a2…`](https://stellar.expert/explorer/testnet/tx/e4276f1f0dfa77a20d05e0fed514c3206ff74ba09176624bc25bc0b738104699) |
| The answer is YES. It is saved on Stellar. | [`e4276f1f0dfa77a2…`](https://stellar.expert/explorer/testnet/tx/e4276f1f0dfa77a20d05e0fed514c3206ff74ba09176624bc25bc0b738104699) |
| Checker D (simulated) was paid 0.90 tUSDC. | [`e4276f1f0dfa77a2…`](https://stellar.expert/explorer/testnet/tx/e4276f1f0dfa77a20d05e0fed514c3206ff74ba09176624bc25bc0b738104699) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`e4276f1f0dfa77a2…`](https://stellar.expert/explorer/testnet/tx/e4276f1f0dfa77a20d05e0fed514c3206ff74ba09176624bc25bc0b738104699) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4786.00 | 4759.00 |
| checkerAWallet | 858.20 | 858.20 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 934.4333333 | 935.3333333 |
| checkerBDeposit | 65.00 | 65.00 |
| checkerCWallet | 902.60 | 902.60 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 895.5666668 | 896.4666668 |
| checkerDDeposit | 79.00 | 79.00 |
| checkerEWallet | 894.8333333 | 894.8333333 |
| checkerEDeposit | 75.00 | 75.00 |
| checkerFWallet | 915.7999999 | 915.7999999 |
| checkerFDeposit | 80.00 | 80.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 95.00 | 95.00 |
| protocolFees | 8.80 | 9.00 |
| insurance | 55.00 | 55.00 |
| contractHolds | 810.80 | 811.00 |

## ownership: passed

Check `e25db1d9ed086dd45b812b780beda384f6a893d94afbcb855fb1408f99408f92`, final state **Final**, 99s, started 2026-12-25T18:40:32.658Z.

- check e25db1d9ed086dd45b812b780beda384f6a893d94afbcb855fb1408f99408f92
- OK: the contract's owner is the admin account
- OK: paused() is true
- OK: a new check while paused: refused (draft failed after 4 tries: POST /v1/actions/tx -> 409 New checks are paused right now.)
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker F (simulated), Checker C (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code G72Y2E: present)
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code YVHLJP: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code V68ECP: present)
- OK: the contract was still paused when that check finished
- OK: pause by a non-owner: refused (pause: HostError: Error(Contract, #48))
- OK: renounce_ownership: refused (renounce_ownership: HostError: Error(Contract, #47))
- OK: the owner does not change until the offer is accepted
- OK: the new owner is in place after accepting
- OK: pause by the OLD owner: refused (pause: HostError: Error(Contract, #48))
- OK: ownership is back with the admin account
- contract version 3

| Step | Transaction |
|---|---|
| create_check (requester) | [`c1eb4a371e12d378…`](https://stellar.expert/explorer/testnet/tx/c1eb4a371e12d3788ee94acb7cfb2042a8c245f79835defe6150326628aa0ff6) |
| pause (owner) | [`8b8b32d8e4aaea71…`](https://stellar.expert/explorer/testnet/tx/8b8b32d8e4aaea71cce757842d34bcd232bd1e19118f6464186cdc017fc808e6) |
| unpause (owner) | [`8b47a903405b0ee1…`](https://stellar.expert/explorer/testnet/tx/8b47a903405b0ee1fd7612c3ea8ed5121431b11d639f4fecd9bf3523cb0beab4) |
| transfer_ownership (offer; nothing changes yet) | [`0516d6cf3fd3102f…`](https://stellar.expert/explorer/testnet/tx/0516d6cf3fd3102fb01334dd6bd0924295a14f8bf9db0283d071c640bdb752c3) |
| accept_ownership (new owner) | [`9789fc1ac94baa31…`](https://stellar.expert/explorer/testnet/tx/9789fc1ac94baa3157cb84c9af81d8ae0e617dbc6f264f7de93c727582fab0eb) |
| transfer_ownership back (new owner offers) | [`63c7e167a865494d…`](https://stellar.expert/explorer/testnet/tx/63c7e167a865494de086d2e918013ae937589b76991586bc25bb6e3a215a8338) |
| accept_ownership (original owner) | [`5a0a2542dbb22959…`](https://stellar.expert/explorer/testnet/tx/5a0a2542dbb22959b0ec01e60e817a6c7336e866f196502d8647c9291a716401) |
| Checker E (simulated) was picked, with its stake at risk. | [`c1eb4a371e12d378…`](https://stellar.expert/explorer/testnet/tx/c1eb4a371e12d3788ee94acb7cfb2042a8c245f79835defe6150326628aa0ff6) |
| Checker F (simulated) was picked, with its stake at risk. | [`c1eb4a371e12d378…`](https://stellar.expert/explorer/testnet/tx/c1eb4a371e12d3788ee94acb7cfb2042a8c245f79835defe6150326628aa0ff6) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`3013031f8e003d01…`](https://stellar.expert/explorer/testnet/tx/3013031f8e003d01f64718e68be5731ef243454f7a0def262662c927a1a665a3) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`089167d9875f6e03…`](https://stellar.expert/explorer/testnet/tx/089167d9875f6e03ebe4970e44b623180e2de508a7cc6db4fb1904b6970e7a95) |
| Both answers are sealed. The checkers can now open them. | [`089167d9875f6e03…`](https://stellar.expert/explorer/testnet/tx/089167d9875f6e03ebe4970e44b623180e2de508a7cc6db4fb1904b6970e7a95) |
| Checker E (simulated) answered NO, with a location reading good to 7 m. | [`3013faa73af920e2…`](https://stellar.expert/explorer/testnet/tx/3013faa73af920e2532982fa097e33bfc04915720c6f80c242dcaf2016ea25b5) |
| Checker F (simulated) answered YES, with a location reading good to 23 m. | [`7da27d2e0a9be671…`](https://stellar.expert/explorer/testnet/tx/7da27d2e0a9be671bb34c8b2fcbded0dec0e3abe3811901d98682d3c6585570c) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`7da27d2e0a9be671…`](https://stellar.expert/explorer/testnet/tx/7da27d2e0a9be671bb34c8b2fcbded0dec0e3abe3811901d98682d3c6585570c) |
| Checker C (simulated) answered YES in the open, with a location reading good to 24 m. | [`5065067c4181a206…`](https://stellar.expert/explorer/testnet/tx/5065067c4181a206cb107bdfa8784077e2a138c2fcebb3d504c2f15fa5669afc) |
| Checker E (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`5065067c4181a206…`](https://stellar.expert/explorer/testnet/tx/5065067c4181a206cb107bdfa8784077e2a138c2fcebb3d504c2f15fa5669afc) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`5065067c4181a206…`](https://stellar.expert/explorer/testnet/tx/5065067c4181a206cb107bdfa8784077e2a138c2fcebb3d504c2f15fa5669afc) |
| Checker F (simulated) was paid 3.40 tUSDC. | [`5065067c4181a206…`](https://stellar.expert/explorer/testnet/tx/5065067c4181a206cb107bdfa8784077e2a138c2fcebb3d504c2f15fa5669afc) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`5065067c4181a206…`](https://stellar.expert/explorer/testnet/tx/5065067c4181a206cb107bdfa8784077e2a138c2fcebb3d504c2f15fa5669afc) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4808.00 | 4806.00 |
| checkerAWallet | 847.1666666 | 847.1666666 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 926.80 | 926.80 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 880.40 | 883.80 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 887.1333333 | 887.1333333 |
| checkerEDeposit | 90.00 | 85.00 |
| checkerFWallet | 901.3666666 | 904.7666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 6.20 | 6.40 |
| insurance | 55.00 | 55.00 |
| contractHolds | 853.20 | 848.40 |

## multisig: passed

No check of its own, 55s, started 2026-12-25T18:42:16.064Z.

- multisig account CAECCPPCEERF5TJC3O4I3HBMINMKYJ4TIMLU7YCXMPJJ6O55RZO345CI: 2 of 3 ed25519 keys; it now owns the contract
- OK: pause with ONE of the three keys: refused (pause: HostError: Error(Auth, InvalidAction))
- OK: pause by the old admin key: refused (pause: HostError: Error(Contract, #48))
- OK: pause signed twice by the SAME key: refused (pause: HostError: Error(Auth, InvalidAction))
- OK: the multisig paused the contract
- OK: and unpaused it
- OK: ownership is back with the admin account

| Step | Transaction |
|---|---|
| transfer_ownership: the admin offers ownership to the multisig account | [`7309ac19ae3c3ecf…`](https://stellar.expert/explorer/testnet/tx/7309ac19ae3c3ecfd33c0e0ea6aa551e3cdb0349d6149786c5f29ef804d9858e) |
| accept_ownership: signed by 2 of 3 keys | [`29598dbdc6cf9ca2…`](https://stellar.expert/explorer/testnet/tx/29598dbdc6cf9ca2c328683294d396a754bc404d45c83b8ab3e4cfd00e8a9d4c) |
| pause: signed by keys 1 and 3 | [`f5e39b03fcdd30ba…`](https://stellar.expert/explorer/testnet/tx/f5e39b03fcdd30ba8ced95e535911b2540ad424d968bbcc303f8e1207c9aad32) |
| unpause: signed by keys 2 and 3 | [`7209bc036c3aa0d7…`](https://stellar.expert/explorer/testnet/tx/7209bc036c3aa0d7ed856190ff65dd953432ba1892bae667a304144ca8fd3bc8) |
| transfer_ownership back: signed by 2 of 3 keys | [`b623b9b5144585d9…`](https://stellar.expert/explorer/testnet/tx/b623b9b5144585d9e0c39006a06c6347eabfe822cd9882b0ef1e55d7f72be2ed) |
| accept_ownership: the admin takes it back | [`a4ad350febaea070…`](https://stellar.expert/explorer/testnet/tx/a4ad350febaea0705cb2294c62e1a9da349c9913f916a7a3704d85eb674692ef) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4806.00 | 4806.00 |
| checkerAWallet | 847.1666666 | 847.1666666 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 926.80 | 926.80 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 883.80 | 883.80 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 887.1333333 | 887.1333333 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 904.7666666 | 904.7666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 6.40 | 6.40 |
| insurance | 55.00 | 55.00 |
| contractHolds | 848.40 | 848.40 |

## upgrade: passed

Check `25d4f0ccff84694b71eca4ad7de43dbeabf278c584fbde34c8d458b3cb28c63f`, final state **Final**, 149s, started 2026-12-25T18:43:15.798Z.

- check 25d4f0ccff84694b71eca4ad7de43dbeabf278c584fbde34c8d458b3cb28c63f
- upgrade delay 60s, contract version 3, code 7881747122c2269723a08024a70d78c0d71f3c8f4f8cc5595e2fbc7d26a96eb1
- OK: no upgrade is announced to begin with
- OK: an upgrade announced by an account that is not the owner: refused (it failed on chain, transaction f04021d273156b228e47a43073b584a00d3a406996bc8ac12d8db8459768e37e)
- OK: anyone can read what is coming and when: not before 2026-12-25T18:44:34.000Z
- OK: running the upgrade before the delay is over: refused (execute_upgrade: HostError: Error(Contract, #43))
- OK: announcing a second upgrade while one is pending: refused (propose_upgrade: HostError: Error(Contract, #44))
- OK: the owner can withdraw an announced upgrade
- OK: running an upgrade that was cancelled: refused (execute_upgrade: HostError: Error(Contract, #42))
- waiting out the 60s delay
- OK: running the upgrade by an account that is not the owner: refused (it failed on chain, transaction 4a4c8297397f505eabb64e45673c36be1c699eaf0a7423ee16ad47c24ec6319c)
- OK: nothing is pending after it ran
- OK: the contract still answers, with its rules and its 787.00 tUSDC of deposits in place
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker C (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 8UHH4U: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code K5J7C4: present)

| Step | Transaction |
|---|---|
| propose_upgrade (owner): the code hash and the earliest time are now public | [`98f95fbc646e4cb3…`](https://stellar.expert/explorer/testnet/tx/98f95fbc646e4cb356deedf3a9339d637d69d7c304f05d6e97b007652db4a6fc) |
| cancel_upgrade (owner) | [`40d9bf857c0aaf72…`](https://stellar.expert/explorer/testnet/tx/40d9bf857c0aaf725ebb5c20c6997c41aa153448351a787de3519deacafdc6d9) |
| propose_upgrade (owner), again | [`34a9fc08511b781c…`](https://stellar.expert/explorer/testnet/tx/34a9fc08511b781cb8c3672b5867c0ad967b31e7ffff33ceca6e156f667fe7d4) |
| execute_upgrade (owner), after the delay | [`dd18fac8a7f59d62…`](https://stellar.expert/explorer/testnet/tx/dd18fac8a7f59d62a34100c4de84c8f7a7f9168b72b0e6376a6c405cc5c9d24a) |
| create_check (requester), after the upgrade | [`cbe7818636bab5d9…`](https://stellar.expert/explorer/testnet/tx/cbe7818636bab5d9f85e731385a2c34da9d8bb2c45fb28a5273cadf932c712a4) |
| Checker B (simulated) was picked, with its stake at risk. | [`cbe7818636bab5d9…`](https://stellar.expert/explorer/testnet/tx/cbe7818636bab5d9f85e731385a2c34da9d8bb2c45fb28a5273cadf932c712a4) |
| Checker C (simulated) was picked, with its stake at risk. | [`cbe7818636bab5d9…`](https://stellar.expert/explorer/testnet/tx/cbe7818636bab5d9f85e731385a2c34da9d8bb2c45fb28a5273cadf932c712a4) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`343df33efd05399d…`](https://stellar.expert/explorer/testnet/tx/343df33efd05399d66caead073c2f68f7f450438e234a0e386c79a9f7b589669) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`4056bd5dc6a3f03d…`](https://stellar.expert/explorer/testnet/tx/4056bd5dc6a3f03dc737051e93f0cf680fc503eea779c848468eb12ee74a2a79) |
| Both answers are sealed. The checkers can now open them. | [`4056bd5dc6a3f03d…`](https://stellar.expert/explorer/testnet/tx/4056bd5dc6a3f03dc737051e93f0cf680fc503eea779c848468eb12ee74a2a79) |
| Checker B (simulated) answered NO, with a location reading good to 9 m. | [`9f10c447d456a5de…`](https://stellar.expert/explorer/testnet/tx/9f10c447d456a5de7bdbf3d53e774666f411fb740993431d2683df8e4faff227) |
| Checker C (simulated) answered NO, with a location reading good to 11 m. | [`5e88b4004e9ba13f…`](https://stellar.expert/explorer/testnet/tx/5e88b4004e9ba13ff22aa45bb84044179ab4e2dcb767a7774881924b7f2e873c) |
| The answer is NO. It is saved on Stellar. | [`5e88b4004e9ba13f…`](https://stellar.expert/explorer/testnet/tx/5e88b4004e9ba13ff22aa45bb84044179ab4e2dcb767a7774881924b7f2e873c) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`5e88b4004e9ba13f…`](https://stellar.expert/explorer/testnet/tx/5e88b4004e9ba13ff22aa45bb84044179ab4e2dcb767a7774881924b7f2e873c) |
| Checker C (simulated) was paid 0.90 tUSDC. | [`5e88b4004e9ba13f…`](https://stellar.expert/explorer/testnet/tx/5e88b4004e9ba13ff22aa45bb84044179ab4e2dcb767a7774881924b7f2e873c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4806.00 | 4804.00 |
| checkerAWallet | 847.1666666 | 847.1666666 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 926.80 | 927.70 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 883.80 | 884.70 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 887.1333333 | 887.1333333 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 904.7666666 | 904.7666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 6.40 | 6.60 |
| insurance | 55.00 | 55.00 |
| contractHolds | 848.40 | 848.60 |

## identity: passed

No check of its own, 33s, started 2026-12-25T18:45:50.027Z.

- OK: the contract has an ID desk set (a simulated one), so joining needs its signed statement
- two new testnet accounts: GDMPW7HZTLCNNQQD5I5NNRDAHOLMSOZGOHQB25IWX6MVACYRKLT3RXOI and GB6EGXLQIOCUUQZUFVQOAMBUNBJ6SIA2T5T5O6FMJABPAY26UIJ52FCV; the made-up ID number is hashed by the desk and never shown
- OK: joining without the ID desk's statement: refused (POST /v1/actions/tx -> 409 This account needs a signed identity statement from the ID desk to join or go on du)
- OK: the desk signed a hash of the ID number, not the number
- OK: the contract recorded the identity and when the statement runs out
- OK: the desk signing the same ID number for a second account: refused (POST /v1/identity/attest -> 409 This ID number already belongs to another checker account. One person, one che)
- OK: the second account using the first account's signed statement: refused (POST /v1/actions/tx -> 409 call: HostError: Error(Crypto, InvalidInput))
- OK: the first account joining a second time: refused (POST /v1/actions/tx -> 409 That account is already a checker.)
- OK: the desk withdrew the identity (signature relayed on chain)
- OK: the account holding it was suspended and taken off duty at once
- OK: and it no longer holds a seat in the zone
- OK: going back on duty after the identity was withdrawn: refused (POST /v1/actions/tx -> 409 This checker is suspended, so it cannot go on duty. A suspension comes from failed )
- OK: the contract's owner lifting a suspension that came from the desk: refused (reinstate_checker: HostError: Error(Contract, #30))
- OK: the desk signing the withdrawn ID number for a new account: refused (POST /v1/identity/attest -> 403 The ID desk withdrew this ID number, so it cannot be used again.)

| Step | Transaction |
|---|---|
| register_checker (with the desk's signed statement) | [`6d757919b415427b…`](https://stellar.expert/explorer/testnet/tx/6d757919b415427bcd5d8a3b7e787648e586ba358854e450815184a78c8f0519) |
| revoke_identity (the desk's signature, relayed by anyone) | [`3b922dd87a59a944…`](https://stellar.expert/explorer/testnet/tx/3b922dd87a59a944f6dfd7e42222d1c9d7ebc08f7549fa9a9e7d519bbe5b6785) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4804.00 | 4804.00 |
| checkerAWallet | 847.1666666 | 847.1666666 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 927.70 | 927.70 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 884.70 | 884.70 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 887.1333333 | 887.1333333 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 904.7666666 | 904.7666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 6.60 | 6.60 |
| insurance | 55.00 | 55.00 |
| contractHolds | 848.60 | 848.60 |

## private: passed

Check `f859d482c22e410c04ccefe05fc29e999d700a80fb3ba67f1184a3498a1a54bf`, final state **Final**, 55s, started 2026-12-25T18:46:27.992Z.

- check f859d482c22e410c04ccefe05fc29e999d700a80fb3ba67f1184a3498a1a54bf
- OK: right after it was asked nobody was picked: the check has no checker on it (0)
- OK: the contract recorded how many checkers could hold a ticket (7) and a seed nobody could know before (ae1a02e9…)
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker A (simulated), Checker F (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 96X3H3: present)
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code CCQXGD: present)
- OK: exactly two checkers took a seat (2 claimed events), and only then did the check show who they were
- OK: every seat was a sealed-round seat; nobody was assigned by the contract

| Step | Transaction |
|---|---|
| create_check (requester), private draw | [`892fe64a75056b57…`](https://stellar.expert/explorer/testnet/tx/892fe64a75056b578db8eff232f925b3e0ec2525dd5d5a653ea5f0646ad88aee) |
| Checker A (simulated) held a winning ticket and took a seat. Its sealed answer is in. | [`a5a523d02d06bb31…`](https://stellar.expert/explorer/testnet/tx/a5a523d02d06bb31df66945b78fcfb35ae44f5c4b8da87b2122fc3c3487592f0) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`a5a523d02d06bb31…`](https://stellar.expert/explorer/testnet/tx/a5a523d02d06bb31df66945b78fcfb35ae44f5c4b8da87b2122fc3c3487592f0) |
| Checker F (simulated) held a winning ticket and took a seat. Its sealed answer is in. | [`29c9181a064b8165…`](https://stellar.expert/explorer/testnet/tx/29c9181a064b8165e2ae693604c840303a450a08af1dec8819ecd120796749c3) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`29c9181a064b8165…`](https://stellar.expert/explorer/testnet/tx/29c9181a064b8165e2ae693604c840303a450a08af1dec8819ecd120796749c3) |
| Both answers are sealed. The checkers can now open them. | [`29c9181a064b8165…`](https://stellar.expert/explorer/testnet/tx/29c9181a064b8165e2ae693604c840303a450a08af1dec8819ecd120796749c3) |
| Checker A (simulated) answered NO, with a location reading good to 7 m. | [`33ac1d51faab1cc8…`](https://stellar.expert/explorer/testnet/tx/33ac1d51faab1cc805134df4d3e073fffcfd31bf6b3befad023f6d2cd93c73ca) |
| Checker F (simulated) answered NO, with a location reading good to 14 m. | [`1b5242a92197a8ad…`](https://stellar.expert/explorer/testnet/tx/1b5242a92197a8ad96d907bef291c7dc32303e6b8ea7b2e71f55641e5afa867a) |
| The answer is NO. It is saved on Stellar. | [`1b5242a92197a8ad…`](https://stellar.expert/explorer/testnet/tx/1b5242a92197a8ad96d907bef291c7dc32303e6b8ea7b2e71f55641e5afa867a) |
| Checker A (simulated) was paid 0.90 tUSDC. | [`1b5242a92197a8ad…`](https://stellar.expert/explorer/testnet/tx/1b5242a92197a8ad96d907bef291c7dc32303e6b8ea7b2e71f55641e5afa867a) |
| Checker F (simulated) was paid 0.90 tUSDC. | [`1b5242a92197a8ad…`](https://stellar.expert/explorer/testnet/tx/1b5242a92197a8ad96d907bef291c7dc32303e6b8ea7b2e71f55641e5afa867a) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4804.00 | 4802.00 |
| checkerAWallet | 847.1666666 | 848.0666666 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 927.70 | 927.70 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 884.70 | 884.70 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 892.8666668 | 892.8666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 887.1333333 | 887.1333333 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 904.7666666 | 905.6666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 893.6666667 | 893.6666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 6.60 | 6.80 |
| insurance | 55.00 | 55.00 |
| contractHolds | 848.60 | 848.80 |

## location: passed

Check `18f7978f727e59709214297059ddb4a7d23204dff6bae83efb7067f4a295f2ab`, final state **Final**, 151s, started 2026-12-25T18:47:27.309Z.

- check 18f7978f727e59709214297059ddb4a7d23204dff6bae83efb7067f4a295f2ab
- OK: the place and its radius are part of the check (and of the hash of the question)
- OK: both readings were near the place (Checker G (simulated): 55 m, good to 13 m; Checker D (simulated): 23 m, good to 11 m)
- first check 708a83ea1fea06bb850e83739cbd49be4f80bf9e0db020d2531307fbae76143e (both near)
- Checker A (simulated) was told to report a location far from the place
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker F (simulated), Checker C (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 99JCZW: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code VW3Q9L: present)
- OK: Checker A (simulated)'s answer could not be opened (the contract refused its faraway location), so it was charged 5.00 tUSDC, the same as one who hid its answer
- OK: the two answers that count both came from near the place

| Step | Transaction |
|---|---|
| create_check (requester), photo must be taken within 150 m of the place | [`f0cb53ac7bdd4fca…`](https://stellar.expert/explorer/testnet/tx/f0cb53ac7bdd4fca58717382035c70951ebf474ec7bfcd2d9c28769b149545c8) |
| create_check (requester), second check | [`b2c94912060616aa…`](https://stellar.expert/explorer/testnet/tx/b2c94912060616aa8d69bb9085c69e14e1db7708a31991fb947e8b3733013e49) |
| Checker A (simulated) was picked, with its stake at risk. | [`b2c94912060616aa…`](https://stellar.expert/explorer/testnet/tx/b2c94912060616aa8d69bb9085c69e14e1db7708a31991fb947e8b3733013e49) |
| Checker F (simulated) was picked, with its stake at risk. | [`b2c94912060616aa…`](https://stellar.expert/explorer/testnet/tx/b2c94912060616aa8d69bb9085c69e14e1db7708a31991fb947e8b3733013e49) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`60fc904fc84a2d20…`](https://stellar.expert/explorer/testnet/tx/60fc904fc84a2d201b324288d1979ba019f5b1535d173c2d1dbaae98e9c4f481) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`7531a7b4934c1bf0…`](https://stellar.expert/explorer/testnet/tx/7531a7b4934c1bf0b5437bddb20d6fe2682967acd1463ca740d2549f5f0cb1b1) |
| Both answers are sealed. The checkers can now open them. | [`7531a7b4934c1bf0…`](https://stellar.expert/explorer/testnet/tx/7531a7b4934c1bf0b5437bddb20d6fe2682967acd1463ca740d2549f5f0cb1b1) |
| Checker F (simulated) answered YES, with a location reading good to 14 m. | [`2fc009896ac0e870…`](https://stellar.expert/explorer/testnet/tx/2fc009896ac0e87081da75ca15e9eaa7bfd42341d07d52ac9ac572f0944dc8cb) |
| Checker A (simulated) sealed an answer and never opened it. It was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty. | [`e07fc58dcb639ed4…`](https://stellar.expert/explorer/testnet/tx/e07fc58dcb639ed425b6b7783e04f7d40d5048fde090e927b8c48440fa75451c) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`e07fc58dcb639ed4…`](https://stellar.expert/explorer/testnet/tx/e07fc58dcb639ed425b6b7783e04f7d40d5048fde090e927b8c48440fa75451c) |
| Checker C (simulated) answered YES in the open, with a location reading good to 12 m. | [`c6759b19ed301486…`](https://stellar.expert/explorer/testnet/tx/c6759b19ed30148649fb54038309aa182aaf92749400840f08641a118aac13fe) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`c6759b19ed301486…`](https://stellar.expert/explorer/testnet/tx/c6759b19ed30148649fb54038309aa182aaf92749400840f08641a118aac13fe) |
| Checker F (simulated) was paid 3.40 tUSDC. | [`c6759b19ed301486…`](https://stellar.expert/explorer/testnet/tx/c6759b19ed30148649fb54038309aa182aaf92749400840f08641a118aac13fe) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`c6759b19ed301486…`](https://stellar.expert/explorer/testnet/tx/c6759b19ed30148649fb54038309aa182aaf92749400840f08641a118aac13fe) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4802.00 | 4798.00 |
| checkerAWallet | 848.0666666 | 848.0666666 |
| checkerADeposit | 89.00 | 84.00 |
| checkerBWallet | 927.70 | 927.70 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 884.70 | 888.10 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 892.8666668 | 893.7666668 |
| checkerDDeposit | 89.00 | 89.00 |
| checkerEWallet | 887.1333333 | 887.1333333 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 905.6666666 | 909.0666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 893.6666667 | 894.5666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 6.80 | 7.20 |
| insurance | 55.00 | 55.00 |
| contractHolds | 848.80 | 844.20 |

## appeal: passed

Check `07078faf78321d8e906d38498570de66282419d930431e37ea98020601707dab`, final state **Final**, 98s, started 2026-12-25T18:50:06.552Z.

- check 07078faf78321d8e906d38498570de66282419d930431e37ea98020601707dab
- OK: two checkers lied the same way: the answer on chain is YES, which is wrong, and they were paid
- OK: the requester is offered an appeal while the winners' stakes are held
- OK: an appeal by someone who did not ask: refused (POST /v1/actions/tx -> 409 Only the person who asked can appeal.)
- OK: the appeal is open and points at its panel
- OK: releasing the winners' stakes while the appeal is open: refused (release_stakes: HostError: Error(Contract, #32))
- OK: a second appeal of the same answer: refused (POST /v1/actions/tx -> 409 This answer was already appealed.)
- OK: the panel of three said NO, the truth (status Final, answer no)
- OK: the panel is three checkers who answered nothing before: neither of the liars is on it
- OK: the answer on the first check was replaced by the panel's: NO
- OK: another contract reading is_yes() now gets NO
- OK: GET /v1/results says the answer is settled and was overturned
- OK: each liar lost 5.00 tUSDC, half its stake, the usual price of a wrong answer
- OK: the panel shared exactly what the liars lost: 10.00 tUSDC (10.00 tUSDC)
- OK: the bond came back: the requester is down only the 2.00 tUSDC fee for the first answer (down 2.00 tUSDC)
- OK: the stakes held for the first answer were released with the verdict

| Step | Transaction |
|---|---|
| create_check (requester) | [`6572a0e7eaf69d37…`](https://stellar.expert/explorer/testnet/tx/6572a0e7eaf69d375d711f51721a6a0ef00906b4de95d5b42032d42d9c7ab86c) |
| open_appeal (the requester puts up the bond: 6.00 tUSDC) | [`950c116134334c86…`](https://stellar.expert/explorer/testnet/tx/950c116134334c86857006f769b917965c1fe363a726eea4f7f0e370880c68bd) |
| Checker E (simulated) was picked, with its stake at risk. | [`6572a0e7eaf69d37…`](https://stellar.expert/explorer/testnet/tx/6572a0e7eaf69d375d711f51721a6a0ef00906b4de95d5b42032d42d9c7ab86c) |
| Checker D (simulated) was picked, with its stake at risk. | [`6572a0e7eaf69d37…`](https://stellar.expert/explorer/testnet/tx/6572a0e7eaf69d375d711f51721a6a0ef00906b4de95d5b42032d42d9c7ab86c) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`d90323ea56822b54…`](https://stellar.expert/explorer/testnet/tx/d90323ea56822b54dd8f35848bc221baec753b01dba565ff9f88b0e536a1ed0b) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`1101ca4262fa1df3…`](https://stellar.expert/explorer/testnet/tx/1101ca4262fa1df3efb7e5a89528eebbc1d73909be420ab40236b7b6c4c97636) |
| Both answers are sealed. The checkers can now open them. | [`1101ca4262fa1df3…`](https://stellar.expert/explorer/testnet/tx/1101ca4262fa1df3efb7e5a89528eebbc1d73909be420ab40236b7b6c4c97636) |
| Checker E (simulated) answered YES, with a location reading good to 17 m. | [`224045d1ba81da15…`](https://stellar.expert/explorer/testnet/tx/224045d1ba81da157b1102c4e60057df17674b3503308da03333e74feb0b15d9) |
| Checker D (simulated) answered YES, with a location reading good to 9 m. | [`8ddfa5b21a75d3bf…`](https://stellar.expert/explorer/testnet/tx/8ddfa5b21a75d3bf333f796afe9729626c1eddb356361f5abdd1d2cb96e06318) |
| The answer is YES. It is saved on Stellar. | [`8ddfa5b21a75d3bf…`](https://stellar.expert/explorer/testnet/tx/8ddfa5b21a75d3bf333f796afe9729626c1eddb356361f5abdd1d2cb96e06318) |
| Checker E (simulated) was paid 0.90 tUSDC. | [`8ddfa5b21a75d3bf…`](https://stellar.expert/explorer/testnet/tx/8ddfa5b21a75d3bf333f796afe9729626c1eddb356361f5abdd1d2cb96e06318) |
| Checker D (simulated) was paid 0.90 tUSDC. | [`8ddfa5b21a75d3bf…`](https://stellar.expert/explorer/testnet/tx/8ddfa5b21a75d3bf333f796afe9729626c1eddb356361f5abdd1d2cb96e06318) |
| The requester appealed. A bond of 6.00 tUSDC is locked and a panel of fresh checkers will decide. | [`950c116134334c86…`](https://stellar.expert/explorer/testnet/tx/950c116134334c86857006f769b917965c1fe363a726eea4f7f0e370880c68bd) |
| Checker E (simulated) gave the answer the appeal panel overturned. It lost 5.00 tUSDC of its stake. | [`2f155a6a9bd7dadf…`](https://stellar.expert/explorer/testnet/tx/2f155a6a9bd7dadf32ded16e02b21eaa9bb0c480d3e35acb587752706a7fd480) |
| Checker D (simulated) gave the answer the appeal panel overturned. It lost 5.00 tUSDC of its stake. | [`2f155a6a9bd7dadf…`](https://stellar.expert/explorer/testnet/tx/2f155a6a9bd7dadf32ded16e02b21eaa9bb0c480d3e35acb587752706a7fd480) |
| The hold period ended and the checkers' stakes were released. | [`2f155a6a9bd7dadf…`](https://stellar.expert/explorer/testnet/tx/2f155a6a9bd7dadf32ded16e02b21eaa9bb0c480d3e35acb587752706a7fd480) |
| The panel overturned the answer: it is now NO. The checkers on the wrong side lost half their stake, 10.00 tUSDC of it went to the panel. The bond was returned. | [`2f155a6a9bd7dadf…`](https://stellar.expert/explorer/testnet/tx/2f155a6a9bd7dadf32ded16e02b21eaa9bb0c480d3e35acb587752706a7fd480) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4798.00 | 4796.00 |
| checkerAWallet | 848.0666666 | 851.40 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 927.70 | 931.0333333 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 888.10 | 888.10 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 893.7666668 | 894.6666668 |
| checkerDDeposit | 89.00 | 84.00 |
| checkerEWallet | 887.1333333 | 888.0333333 |
| checkerEDeposit | 85.00 | 80.00 |
| checkerFWallet | 909.0666666 | 912.3999999 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 7.20 | 7.40 |
| insurance | 55.00 | 55.00 |
| contractHolds | 844.20 | 834.40 |

## x402: passed

Check `0d02b9bb6ff622750f00b2158a7ac645f4782e23547eee5bac64f92228b7aec6`, final state **Final**, 70s, started 2026-12-25T18:51:49.153Z.

- check 0d02b9bb6ff622750f00b2158a7ac645f4782e23547eee5bac64f92228b7aec6
- a new testnet agent account GDFF647AAXRL24UESEIUEP4MTW4UE7IQNA3NMYESK5H4GZSCGZ2UIXUL with 1000.00 tUSDC; the gateway is GBXSCU6IERBMQYWPLL37CE4WXAR7Z7U65JJL3SQADSXJE36A3RBNU6CT
- OK: a request that cannot be served (no consent) is refused with 400 before any price is named
- OK: asking without paying is answered 402, with the price in the PAYMENT-REQUIRED header
- OK: the price is the stock x402 'exact' scheme: 2.00 tUSDC of the test token to the gateway account
- OK: the stock x402 client paid and got the check back in the same call (HTTP 200)
- OK: the PAYMENT-RESPONSE header is a settlement receipt naming the agent as payer
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker D (simulated), Checker C (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code GEQEC9: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code CS2TM6: present)
- OK: on chain the gateway signed as requester and the agent is named beneficiary, so refunds and appeals go to the agent
- OK: the agent paid exactly the fee, 2.00 tUSDC, and nothing else (down 2.00 tUSDC)
- OK: the gateway is back where it started: it fronted 2.00 tUSDC and was repaid it (2000.00 tUSDC then 2000.00 tUSDC)

| Step | Transaction |
|---|---|
| x402 settlement: the agent's payment of the fee to the gateway | [`36d0b58c44b61bb6…`](https://stellar.expert/explorer/testnet/tx/36d0b58c44b61bb64bc30d724c34dad0d67688c10e995481c5a947d99a6b0ce1) |
| create_check (signed by the gateway, which fronted the fee) | [`0d9cb6a5670bf0f5…`](https://stellar.expert/explorer/testnet/tx/0d9cb6a5670bf0f532a995e56bf48e3259d49131c6af8f08182503b4fbc0ef88) |
| Checker D (simulated) was picked, with its stake at risk. | [`0d9cb6a5670bf0f5…`](https://stellar.expert/explorer/testnet/tx/0d9cb6a5670bf0f532a995e56bf48e3259d49131c6af8f08182503b4fbc0ef88) |
| Checker C (simulated) was picked, with its stake at risk. | [`0d9cb6a5670bf0f5…`](https://stellar.expert/explorer/testnet/tx/0d9cb6a5670bf0f532a995e56bf48e3259d49131c6af8f08182503b4fbc0ef88) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`46cf14c41ce03e30…`](https://stellar.expert/explorer/testnet/tx/46cf14c41ce03e30db5017bdb38f29d87050b50b082f90590845c9a19d8cdc9f) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`1cf83aeddf6ac60c…`](https://stellar.expert/explorer/testnet/tx/1cf83aeddf6ac60c6bc18f7866eba6d1b54ab6991a68900e5639118cdd8e9cee) |
| Both answers are sealed. The checkers can now open them. | [`1cf83aeddf6ac60c…`](https://stellar.expert/explorer/testnet/tx/1cf83aeddf6ac60c6bc18f7866eba6d1b54ab6991a68900e5639118cdd8e9cee) |
| Checker D (simulated) answered YES, with a location reading good to 10 m. | [`840db738bcd26d69…`](https://stellar.expert/explorer/testnet/tx/840db738bcd26d69466f96c20def915fa98aaa9d7ee4f09743fbc6c24b3c0517) |
| Checker C (simulated) answered YES, with a location reading good to 6 m. | [`06703ed797fa2676…`](https://stellar.expert/explorer/testnet/tx/06703ed797fa2676310979bb9f6eeb22085610504291008c914dd32c32db81aa) |
| The answer is YES. It is saved on Stellar. | [`06703ed797fa2676…`](https://stellar.expert/explorer/testnet/tx/06703ed797fa2676310979bb9f6eeb22085610504291008c914dd32c32db81aa) |
| Checker D (simulated) was paid 0.90 tUSDC. | [`06703ed797fa2676…`](https://stellar.expert/explorer/testnet/tx/06703ed797fa2676310979bb9f6eeb22085610504291008c914dd32c32db81aa) |
| Checker C (simulated) was paid 0.90 tUSDC. | [`06703ed797fa2676…`](https://stellar.expert/explorer/testnet/tx/06703ed797fa2676310979bb9f6eeb22085610504291008c914dd32c32db81aa) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4796.00 | 4796.00 |
| checkerAWallet | 851.40 | 851.40 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 931.0333333 | 931.0333333 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 888.10 | 889.00 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 894.6666668 | 895.5666668 |
| checkerDDeposit | 84.00 | 84.00 |
| checkerEWallet | 888.0333333 | 888.0333333 |
| checkerEDeposit | 80.00 | 80.00 |
| checkerFWallet | 912.3999999 | 912.3999999 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 7.40 | 7.60 |
| insurance | 55.00 | 55.00 |
| contractHolds | 834.40 | 834.60 |

## liar-repeat-1: passed

Check `a096c3636d86e65d74b00a8de161ff0dd9c91c4434df09222219e974beb37b04`, final state **Final**, 69s, started 2026-12-25T18:53:04.586Z.

- check a096c3636d86e65d74b00a8de161ff0dd9c91c4434df09222219e974beb37b04
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker B (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code D4JG5K: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code HK4ME3: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code QC393W: present)
- OK: the checker who lied (Checker F (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`2a4f8ea6ab1006f2…`](https://stellar.expert/explorer/testnet/tx/2a4f8ea6ab1006f216e438271173af5934afac5a74d17fe0deff30ba90ce36e0) |
| Checker F (simulated) was picked, with its stake at risk. | [`2a4f8ea6ab1006f2…`](https://stellar.expert/explorer/testnet/tx/2a4f8ea6ab1006f216e438271173af5934afac5a74d17fe0deff30ba90ce36e0) |
| Checker C (simulated) was picked, with its stake at risk. | [`2a4f8ea6ab1006f2…`](https://stellar.expert/explorer/testnet/tx/2a4f8ea6ab1006f216e438271173af5934afac5a74d17fe0deff30ba90ce36e0) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`8c325aa531eef42e…`](https://stellar.expert/explorer/testnet/tx/8c325aa531eef42eff56bea30f383616e3a2dca626eee438f04cba0849065aa1) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`52d6e3f47f3e51be…`](https://stellar.expert/explorer/testnet/tx/52d6e3f47f3e51be2da882738796d4aad3dc5517f1a6810b0ea61d25436e791a) |
| Both answers are sealed. The checkers can now open them. | [`52d6e3f47f3e51be…`](https://stellar.expert/explorer/testnet/tx/52d6e3f47f3e51be2da882738796d4aad3dc5517f1a6810b0ea61d25436e791a) |
| Checker F (simulated) answered NO, with a location reading good to 13 m. | [`4852adbf6a6ee3da…`](https://stellar.expert/explorer/testnet/tx/4852adbf6a6ee3da58c6fc6550a3188dbd3ed4fb67bacab4b28205b419eeaa69) |
| Checker C (simulated) answered YES, with a location reading good to 20 m. | [`d96283620738c84f…`](https://stellar.expert/explorer/testnet/tx/d96283620738c84f60dd79881ceb62f7273f64af2ab1a1bafbc62cccab1524d2) |
| Checker B (simulated) was picked to give one more answer, in the open. | [`d96283620738c84f…`](https://stellar.expert/explorer/testnet/tx/d96283620738c84f60dd79881ceb62f7273f64af2ab1a1bafbc62cccab1524d2) |
| Checker B (simulated) answered YES in the open, with a location reading good to 19 m. | [`d2b860dda8e7a5c2…`](https://stellar.expert/explorer/testnet/tx/d2b860dda8e7a5c298fae7eb49e294580e09cc26ae91d1eb9c5deff55e9cff57) |
| Checker F (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`d2b860dda8e7a5c2…`](https://stellar.expert/explorer/testnet/tx/d2b860dda8e7a5c298fae7eb49e294580e09cc26ae91d1eb9c5deff55e9cff57) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`d2b860dda8e7a5c2…`](https://stellar.expert/explorer/testnet/tx/d2b860dda8e7a5c298fae7eb49e294580e09cc26ae91d1eb9c5deff55e9cff57) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`d2b860dda8e7a5c2…`](https://stellar.expert/explorer/testnet/tx/d2b860dda8e7a5c298fae7eb49e294580e09cc26ae91d1eb9c5deff55e9cff57) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`d2b860dda8e7a5c2…`](https://stellar.expert/explorer/testnet/tx/d2b860dda8e7a5c298fae7eb49e294580e09cc26ae91d1eb9c5deff55e9cff57) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4796.00 | 4794.00 |
| checkerAWallet | 851.40 | 851.40 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 931.0333333 | 934.4333333 |
| checkerBDeposit | 70.00 | 70.00 |
| checkerCWallet | 889.00 | 892.40 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 895.5666668 | 895.5666668 |
| checkerDDeposit | 84.00 | 84.00 |
| checkerEWallet | 888.0333333 | 888.0333333 |
| checkerEDeposit | 80.00 | 80.00 |
| checkerFWallet | 912.3999999 | 912.3999999 |
| checkerFDeposit | 85.00 | 80.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 7.60 | 7.80 |
| insurance | 55.00 | 55.00 |
| contractHolds | 834.60 | 829.80 |

## liar-repeat-2: passed

Check `113e26412edcba62882f4647b82f0c303a2ac2b50034ff8e01aee6e44fb582e7`, final state **Final**, 73s, started 2026-12-25T18:54:19.330Z.

- check 113e26412edcba62882f4647b82f0c303a2ac2b50034ff8e01aee6e44fb582e7
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker A (simulated), Checker F (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 7DPHSM: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code T729FU: present)
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 5SXR4R: present)
- OK: the checker who lied (Checker B (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`9e72a87f4684f416…`](https://stellar.expert/explorer/testnet/tx/9e72a87f4684f416dfec9afa7091133b82782c6c4d867f99650c290fc87f3dae) |
| Checker B (simulated) was picked, with its stake at risk. | [`9e72a87f4684f416…`](https://stellar.expert/explorer/testnet/tx/9e72a87f4684f416dfec9afa7091133b82782c6c4d867f99650c290fc87f3dae) |
| Checker A (simulated) was picked, with its stake at risk. | [`9e72a87f4684f416…`](https://stellar.expert/explorer/testnet/tx/9e72a87f4684f416dfec9afa7091133b82782c6c4d867f99650c290fc87f3dae) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`63019e8eefa3521a…`](https://stellar.expert/explorer/testnet/tx/63019e8eefa3521ab34478a16daaea01884b4d8107d5bf42b346ba541a40732f) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`97bd3417255ab13b…`](https://stellar.expert/explorer/testnet/tx/97bd3417255ab13b34ae83ea388aea540eb0565a7623b337247123db4bda29ff) |
| Both answers are sealed. The checkers can now open them. | [`97bd3417255ab13b…`](https://stellar.expert/explorer/testnet/tx/97bd3417255ab13b34ae83ea388aea540eb0565a7623b337247123db4bda29ff) |
| Checker A (simulated) answered YES, with a location reading good to 17 m. | [`deccdd758483950e…`](https://stellar.expert/explorer/testnet/tx/deccdd758483950eae64cc307672150ce08d98762644ecbd99967481c9703505) |
| Checker B (simulated) answered NO, with a location reading good to 13 m. | [`01c22a589efc288d…`](https://stellar.expert/explorer/testnet/tx/01c22a589efc288dbca656474a87bb30b5ca49e165ddcfda927c81dece6f7229) |
| Checker F (simulated) was picked to give one more answer, in the open. | [`01c22a589efc288d…`](https://stellar.expert/explorer/testnet/tx/01c22a589efc288dbca656474a87bb30b5ca49e165ddcfda927c81dece6f7229) |
| Checker F (simulated) answered YES in the open, with a location reading good to 10 m. | [`2ddb908d68fb1d4a…`](https://stellar.expert/explorer/testnet/tx/2ddb908d68fb1d4a0ae8b70d13d09b75902cdcd539fe4c30e91c8d7ec1b0d46a) |
| Checker B (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`2ddb908d68fb1d4a…`](https://stellar.expert/explorer/testnet/tx/2ddb908d68fb1d4a0ae8b70d13d09b75902cdcd539fe4c30e91c8d7ec1b0d46a) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`2ddb908d68fb1d4a…`](https://stellar.expert/explorer/testnet/tx/2ddb908d68fb1d4a0ae8b70d13d09b75902cdcd539fe4c30e91c8d7ec1b0d46a) |
| Checker A (simulated) was paid 3.40 tUSDC. | [`2ddb908d68fb1d4a…`](https://stellar.expert/explorer/testnet/tx/2ddb908d68fb1d4a0ae8b70d13d09b75902cdcd539fe4c30e91c8d7ec1b0d46a) |
| Checker F (simulated) was paid 3.40 tUSDC. | [`2ddb908d68fb1d4a…`](https://stellar.expert/explorer/testnet/tx/2ddb908d68fb1d4a0ae8b70d13d09b75902cdcd539fe4c30e91c8d7ec1b0d46a) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4794.00 | 4792.00 |
| checkerAWallet | 851.40 | 854.80 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 934.4333333 | 934.4333333 |
| checkerBDeposit | 70.00 | 65.00 |
| checkerCWallet | 892.40 | 892.40 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 895.5666668 | 895.5666668 |
| checkerDDeposit | 84.00 | 84.00 |
| checkerEWallet | 888.0333333 | 888.0333333 |
| checkerEDeposit | 80.00 | 80.00 |
| checkerFWallet | 912.3999999 | 915.7999999 |
| checkerFDeposit | 80.00 | 80.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 7.80 | 8.00 |
| insurance | 55.00 | 55.00 |
| contractHolds | 829.80 | 825.00 |

## liar-repeat-3: passed

Check `63c28cb24eeba323f1ca825b9166cfb06bdfda85d689d21b15093983fa08a493`, final state **Final**, 71s, started 2026-12-25T18:55:36.952Z.

- check 63c28cb24eeba323f1ca825b9166cfb06bdfda85d689d21b15093983fa08a493
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker E (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code SD5PJQ: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code H7PB5Y: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 8JXA6L: present)
- OK: the checker who lied (Checker D (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`55f9c76a1afb326e…`](https://stellar.expert/explorer/testnet/tx/55f9c76a1afb326ef07c0487c446aed553510c70422dbcddf798c0fb5fd94635) |
| Checker D (simulated) was picked, with its stake at risk. | [`55f9c76a1afb326e…`](https://stellar.expert/explorer/testnet/tx/55f9c76a1afb326ef07c0487c446aed553510c70422dbcddf798c0fb5fd94635) |
| Checker C (simulated) was picked, with its stake at risk. | [`55f9c76a1afb326e…`](https://stellar.expert/explorer/testnet/tx/55f9c76a1afb326ef07c0487c446aed553510c70422dbcddf798c0fb5fd94635) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`cc228900de3b4921…`](https://stellar.expert/explorer/testnet/tx/cc228900de3b4921367c6a22d89a0f5294bf598bc43560c4d4b11dcc20f8d74a) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`ccbf3547aa2fcdc7…`](https://stellar.expert/explorer/testnet/tx/ccbf3547aa2fcdc7f2e78097834f677ebb873f64fc71aa41966667ff0662e5bc) |
| Both answers are sealed. The checkers can now open them. | [`ccbf3547aa2fcdc7…`](https://stellar.expert/explorer/testnet/tx/ccbf3547aa2fcdc7f2e78097834f677ebb873f64fc71aa41966667ff0662e5bc) |
| Checker D (simulated) answered NO, with a location reading good to 20 m. | [`f7b53fa321559bf3…`](https://stellar.expert/explorer/testnet/tx/f7b53fa321559bf39c00458f36b7974f24e4729c573407fc9cb7b3a250321bce) |
| Checker C (simulated) answered YES, with a location reading good to 13 m. | [`c1b2da00f4ce0733…`](https://stellar.expert/explorer/testnet/tx/c1b2da00f4ce0733416e52a4337fe5483b3b94951c4b5a1b0159f499ef90faa3) |
| Checker E (simulated) was picked to give one more answer, in the open. | [`c1b2da00f4ce0733…`](https://stellar.expert/explorer/testnet/tx/c1b2da00f4ce0733416e52a4337fe5483b3b94951c4b5a1b0159f499ef90faa3) |
| Checker E (simulated) answered YES in the open, with a location reading good to 25 m. | [`d84ed14ffdbfac35…`](https://stellar.expert/explorer/testnet/tx/d84ed14ffdbfac35b01cc125f369b6c41fd6c38a464fb2e099dcc5112ce04a2c) |
| Checker D (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`d84ed14ffdbfac35…`](https://stellar.expert/explorer/testnet/tx/d84ed14ffdbfac35b01cc125f369b6c41fd6c38a464fb2e099dcc5112ce04a2c) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`d84ed14ffdbfac35…`](https://stellar.expert/explorer/testnet/tx/d84ed14ffdbfac35b01cc125f369b6c41fd6c38a464fb2e099dcc5112ce04a2c) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`d84ed14ffdbfac35…`](https://stellar.expert/explorer/testnet/tx/d84ed14ffdbfac35b01cc125f369b6c41fd6c38a464fb2e099dcc5112ce04a2c) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`d84ed14ffdbfac35…`](https://stellar.expert/explorer/testnet/tx/d84ed14ffdbfac35b01cc125f369b6c41fd6c38a464fb2e099dcc5112ce04a2c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4792.00 | 4790.00 |
| checkerAWallet | 854.80 | 854.80 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 934.4333333 | 934.4333333 |
| checkerBDeposit | 65.00 | 65.00 |
| checkerCWallet | 892.40 | 895.80 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 895.5666668 | 895.5666668 |
| checkerDDeposit | 84.00 | 79.00 |
| checkerEWallet | 888.0333333 | 891.4333333 |
| checkerEDeposit | 80.00 | 80.00 |
| checkerFWallet | 915.7999999 | 915.7999999 |
| checkerFDeposit | 80.00 | 80.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 100.00 | 100.00 |
| protocolFees | 8.00 | 8.20 |
| insurance | 55.00 | 55.00 |
| contractHolds | 825.00 | 820.20 |

## liar-repeat-4: passed

Check `6e70485617f1722624cf7e933074e2754a44796e36b521143b75b0574f40052d`, final state **Final**, 77s, started 2026-12-25T18:56:51.766Z.

- check 6e70485617f1722624cf7e933074e2754a44796e36b521143b75b0574f40052d
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker E (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker G (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code WNV7T2: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code DL4KZ5: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code YWEXLX: present)
- OK: the checker who lied (Checker G (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`78a6bef47041e4d1…`](https://stellar.expert/explorer/testnet/tx/78a6bef47041e4d1d1711432bec9696203ab88caa6b9d3c4a6da74027cca8234) |
| Checker G (simulated) was picked, with its stake at risk. | [`78a6bef47041e4d1…`](https://stellar.expert/explorer/testnet/tx/78a6bef47041e4d1d1711432bec9696203ab88caa6b9d3c4a6da74027cca8234) |
| Checker C (simulated) was picked, with its stake at risk. | [`78a6bef47041e4d1…`](https://stellar.expert/explorer/testnet/tx/78a6bef47041e4d1d1711432bec9696203ab88caa6b9d3c4a6da74027cca8234) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`60df63b8c802af94…`](https://stellar.expert/explorer/testnet/tx/60df63b8c802af94e6721aa58172b07326d4c7296c5650cf636995e5e125c502) |
| Checker G (simulated) sent a sealed answer. Nobody can read it yet. | [`6180322771876bff…`](https://stellar.expert/explorer/testnet/tx/6180322771876bffbe6ca152db05404ac686cadee60caad5a6ad6256c560fa11) |
| Both answers are sealed. The checkers can now open them. | [`6180322771876bff…`](https://stellar.expert/explorer/testnet/tx/6180322771876bffbe6ca152db05404ac686cadee60caad5a6ad6256c560fa11) |
| Checker G (simulated) answered NO, with a location reading good to 18 m. | [`235a50f2ea0935b4…`](https://stellar.expert/explorer/testnet/tx/235a50f2ea0935b43e0bdc2f467cbe3dd464d30235be4a55fb0e0c6e2f49136e) |
| Checker C (simulated) answered YES, with a location reading good to 9 m. | [`fb6c96f0b004099d…`](https://stellar.expert/explorer/testnet/tx/fb6c96f0b004099d3fdf3a7841304648c52966ef4227eadba021a210749e9974) |
| Checker E (simulated) was picked to give one more answer, in the open. | [`fb6c96f0b004099d…`](https://stellar.expert/explorer/testnet/tx/fb6c96f0b004099d3fdf3a7841304648c52966ef4227eadba021a210749e9974) |
| Checker E (simulated) answered YES in the open, with a location reading good to 24 m. | [`ae0dbe71f025c923…`](https://stellar.expert/explorer/testnet/tx/ae0dbe71f025c9230ac3ea17c802bc1cca347a0dc4cd73dd128fd12bc2152a91) |
| Checker G (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`ae0dbe71f025c923…`](https://stellar.expert/explorer/testnet/tx/ae0dbe71f025c9230ac3ea17c802bc1cca347a0dc4cd73dd128fd12bc2152a91) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`ae0dbe71f025c923…`](https://stellar.expert/explorer/testnet/tx/ae0dbe71f025c9230ac3ea17c802bc1cca347a0dc4cd73dd128fd12bc2152a91) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`ae0dbe71f025c923…`](https://stellar.expert/explorer/testnet/tx/ae0dbe71f025c9230ac3ea17c802bc1cca347a0dc4cd73dd128fd12bc2152a91) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`ae0dbe71f025c923…`](https://stellar.expert/explorer/testnet/tx/ae0dbe71f025c9230ac3ea17c802bc1cca347a0dc4cd73dd128fd12bc2152a91) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4790.00 | 4788.00 |
| checkerAWallet | 854.80 | 854.80 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 934.4333333 | 934.4333333 |
| checkerBDeposit | 65.00 | 65.00 |
| checkerCWallet | 895.80 | 899.20 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 895.5666668 | 895.5666668 |
| checkerDDeposit | 79.00 | 79.00 |
| checkerEWallet | 891.4333333 | 894.8333333 |
| checkerEDeposit | 80.00 | 80.00 |
| checkerFWallet | 915.7999999 | 915.7999999 |
| checkerFDeposit | 80.00 | 80.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 100.00 | 95.00 |
| protocolFees | 8.20 | 8.40 |
| insurance | 55.00 | 55.00 |
| contractHolds | 820.20 | 815.40 |

## liar-repeat-5: passed

Check `807d19aed5f1a13a1edf7c61c9dfbd15854009fc5b397f6b675647917e3f30e4`, final state **Final**, 74s, started 2026-12-25T18:58:13.644Z.

- check 807d19aed5f1a13a1edf7c61c9dfbd15854009fc5b397f6b675647917e3f30e4
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker A (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 2HCMFR: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code G8CQVM: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 9DVF97: present)
- OK: the checker who lied (Checker E (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`9d243f0059711732…`](https://stellar.expert/explorer/testnet/tx/9d243f0059711732f2e62870ed3dafd9e0b246af58d18ab6d581a5200aa6e118) |
| Checker E (simulated) was picked, with its stake at risk. | [`9d243f0059711732…`](https://stellar.expert/explorer/testnet/tx/9d243f0059711732f2e62870ed3dafd9e0b246af58d18ab6d581a5200aa6e118) |
| Checker C (simulated) was picked, with its stake at risk. | [`9d243f0059711732…`](https://stellar.expert/explorer/testnet/tx/9d243f0059711732f2e62870ed3dafd9e0b246af58d18ab6d581a5200aa6e118) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`e1a0d8794e35246c…`](https://stellar.expert/explorer/testnet/tx/e1a0d8794e35246c52ac0f6f59a14309db1a2a1e40d901b11ca32cc35f45aa39) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`9ca05845cb8847c0…`](https://stellar.expert/explorer/testnet/tx/9ca05845cb8847c0f17469190bd2e0d03ec3207730e2e840c9418c2f7614e3d0) |
| Both answers are sealed. The checkers can now open them. | [`9ca05845cb8847c0…`](https://stellar.expert/explorer/testnet/tx/9ca05845cb8847c0f17469190bd2e0d03ec3207730e2e840c9418c2f7614e3d0) |
| Checker E (simulated) answered NO, with a location reading good to 8 m. | [`4efeaccbad2db1db…`](https://stellar.expert/explorer/testnet/tx/4efeaccbad2db1dbe2bb58eff165bf26b0a75cad24b31d7f9d586c8c54647e4e) |
| Checker C (simulated) answered YES, with a location reading good to 23 m. | [`d6a572fefd953c1b…`](https://stellar.expert/explorer/testnet/tx/d6a572fefd953c1b0ef9364572f85bd86d19fcc9b7fae973154e4c6e60dc2ed0) |
| Checker A (simulated) was picked to give one more answer, in the open. | [`d6a572fefd953c1b…`](https://stellar.expert/explorer/testnet/tx/d6a572fefd953c1b0ef9364572f85bd86d19fcc9b7fae973154e4c6e60dc2ed0) |
| Checker A (simulated) answered YES in the open, with a location reading good to 15 m. | [`c0f74e4a445ca67c…`](https://stellar.expert/explorer/testnet/tx/c0f74e4a445ca67c5d0551c96cecac8e7fb53dae11bdc662c9aa8101d5335a04) |
| Checker E (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`c0f74e4a445ca67c…`](https://stellar.expert/explorer/testnet/tx/c0f74e4a445ca67c5d0551c96cecac8e7fb53dae11bdc662c9aa8101d5335a04) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`c0f74e4a445ca67c…`](https://stellar.expert/explorer/testnet/tx/c0f74e4a445ca67c5d0551c96cecac8e7fb53dae11bdc662c9aa8101d5335a04) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`c0f74e4a445ca67c…`](https://stellar.expert/explorer/testnet/tx/c0f74e4a445ca67c5d0551c96cecac8e7fb53dae11bdc662c9aa8101d5335a04) |
| Checker A (simulated) was paid 3.40 tUSDC. | [`c0f74e4a445ca67c…`](https://stellar.expert/explorer/testnet/tx/c0f74e4a445ca67c5d0551c96cecac8e7fb53dae11bdc662c9aa8101d5335a04) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4788.00 | 4786.00 |
| checkerAWallet | 854.80 | 858.20 |
| checkerADeposit | 84.00 | 84.00 |
| checkerBWallet | 934.4333333 | 934.4333333 |
| checkerBDeposit | 65.00 | 65.00 |
| checkerCWallet | 899.20 | 902.60 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 895.5666668 | 895.5666668 |
| checkerDDeposit | 79.00 | 79.00 |
| checkerEWallet | 894.8333333 | 894.8333333 |
| checkerEDeposit | 80.00 | 75.00 |
| checkerFWallet | 915.7999999 | 915.7999999 |
| checkerFDeposit | 80.00 | 80.00 |
| checkerGWallet | 894.5666667 | 894.5666667 |
| checkerGDeposit | 95.00 | 95.00 |
| protocolFees | 8.40 | 8.60 |
| insurance | 55.00 | 55.00 |
| contractHolds | 815.40 | 810.60 |
