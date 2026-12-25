# Testnet evidence

Written 2026-12-25T21:06:43.152Z by `npm run evidence`. Stellar **testnet** only. Every scenario below ran against this contract and this code, and says when. The contract, the transactions and the balances are real. The checkers are simulated programs, except in the `people` scenario, where passkey accounts do what people's phones would do.

- Landed check contract: [`CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP`](https://stellar.expert/explorer/testnet/contract/CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP)
- Token (self-issued): `tUSDC` contract [`CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W`](https://stellar.expert/explorer/testnet/contract/CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W), issuer `GBTKQT3ISBMLNASRWFPW3A3LPBS2ZSMC5YG3VQCMY7ZXAVXVTRVJFXNC`
- Deploy transaction: [`1a43b73fe8b297c29c90862efb4a9c3a1303c16460b4302ca1f2c8ad4f5358ff`](https://stellar.expert/explorer/testnet/tx/1a43b73fe8b297c29c90862efb4a9c3a1303c16460b4302ca1f2c8ad4f5358ff)
- Contract WASM hash: `7881747122c2269723a08024a70d78c0d71f3c8f4f8cc5595e2fbc7d26a96eb1`

## normal: passed

Check `a93963e7fa02c3aaff7eb42202bb18424343fc413638bf0d1ff674044dcf813e`, final state **Final**, 57s, started 2026-12-25T20:27:36.925Z.

- check a93963e7fa02c3aaff7eb42202bb18424343fc413638bf0d1ff674044dcf813e
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker E (simulated), Checker B (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 5ZZZBB: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code ALNDFA: present)
- OK: only the two picked checkers were needed

| Step | Transaction |
|---|---|
| create_check (requester) | [`1f3a418a9e513178…`](https://stellar.expert/explorer/testnet/tx/1f3a418a9e51317808a4e5cb645bf59b2972055c75b626743cf30ecbe55fa4fa) |
| Checker E (simulated) was picked, with its stake at risk. | [`1f3a418a9e513178…`](https://stellar.expert/explorer/testnet/tx/1f3a418a9e51317808a4e5cb645bf59b2972055c75b626743cf30ecbe55fa4fa) |
| Checker B (simulated) was picked, with its stake at risk. | [`1f3a418a9e513178…`](https://stellar.expert/explorer/testnet/tx/1f3a418a9e51317808a4e5cb645bf59b2972055c75b626743cf30ecbe55fa4fa) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`fe152b7b0978733d…`](https://stellar.expert/explorer/testnet/tx/fe152b7b0978733d863099e0556d7f44196553cdba910a6fbd7a9117c36f4379) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`1542ee7e15dbc4bf…`](https://stellar.expert/explorer/testnet/tx/1542ee7e15dbc4bfbd27c90bbe51db0552edf4305fd5af4781d406d2dc092163) |
| Both answers are sealed. The checkers can now open them. | [`1542ee7e15dbc4bf…`](https://stellar.expert/explorer/testnet/tx/1542ee7e15dbc4bfbd27c90bbe51db0552edf4305fd5af4781d406d2dc092163) |
| Checker E (simulated) answered NO, with a location reading good to 12 m. | [`82d44eea037f1894…`](https://stellar.expert/explorer/testnet/tx/82d44eea037f1894a702ab0b21af8b613cc18dfbf6e29af0895a4e9fa3a482b7) |
| Checker B (simulated) answered NO, with a location reading good to 13 m. | [`ac408afcfe0837f4…`](https://stellar.expert/explorer/testnet/tx/ac408afcfe0837f4dae6cbcd3b2abfda28aeb10160e4647e596a0c735dc1d928) |
| The answer is NO. It is saved on Stellar. | [`ac408afcfe0837f4…`](https://stellar.expert/explorer/testnet/tx/ac408afcfe0837f4dae6cbcd3b2abfda28aeb10160e4647e596a0c735dc1d928) |
| Checker E (simulated) was paid 0.90 tUSDC. | [`ac408afcfe0837f4…`](https://stellar.expert/explorer/testnet/tx/ac408afcfe0837f4dae6cbcd3b2abfda28aeb10160e4647e596a0c735dc1d928) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`ac408afcfe0837f4…`](https://stellar.expert/explorer/testnet/tx/ac408afcfe0837f4dae6cbcd3b2abfda28aeb10160e4647e596a0c735dc1d928) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4743.00 | 4741.00 |
| checkerAWallet | 859.0333333 | 859.0333333 |
| checkerADeposit | 90.00 | 90.00 |
| checkerBWallet | 910.7999999 | 911.6999999 |
| checkerBDeposit | 90.00 | 90.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 869.1000001 | 869.1000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 869.9666666 | 870.8666666 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 895.9666666 | 895.9666666 |
| checkerFDeposit | 100.00 | 100.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 13.60 | 13.80 |
| insurance | 110.00 | 110.00 |
| contractHolds | 1162.60 | 1162.80 |

## liar: passed

Check `f1cb62594e6fb4b55331eb64ac2eb48ef9fd2f90d06c5340e9bfcbcb4466916a`, final state **Final**, 87s, started 2026-12-25T20:28:46.210Z.

- check f1cb62594e6fb4b55331eb64ac2eb48ef9fd2f90d06c5340e9bfcbcb4466916a
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker E (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code BWLPYP: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code ZJ8XP4: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code R9AH69: present)
- OK: the checker who lied (Checker A (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`f6d4c176bdcb463a…`](https://stellar.expert/explorer/testnet/tx/f6d4c176bdcb463a8c6f09776079eac37f2c2f38f91f66caee52e7ec4e218ee8) |
| Checker A (simulated) was picked, with its stake at risk. | [`f6d4c176bdcb463a…`](https://stellar.expert/explorer/testnet/tx/f6d4c176bdcb463a8c6f09776079eac37f2c2f38f91f66caee52e7ec4e218ee8) |
| Checker B (simulated) was picked, with its stake at risk. | [`f6d4c176bdcb463a…`](https://stellar.expert/explorer/testnet/tx/f6d4c176bdcb463a8c6f09776079eac37f2c2f38f91f66caee52e7ec4e218ee8) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`ab84f2bed3bb1483…`](https://stellar.expert/explorer/testnet/tx/ab84f2bed3bb1483435d893ee5a015e93ad1a64190b65287703f7eff393bf87b) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`8476ac292a9c8623…`](https://stellar.expert/explorer/testnet/tx/8476ac292a9c862307e76721b339353a3a34660c6a15990c458f59dd97cf6dfa) |
| Both answers are sealed. The checkers can now open them. | [`8476ac292a9c8623…`](https://stellar.expert/explorer/testnet/tx/8476ac292a9c862307e76721b339353a3a34660c6a15990c458f59dd97cf6dfa) |
| Checker A (simulated) answered NO, with a location reading good to 9 m. | [`b617027a9b589af0…`](https://stellar.expert/explorer/testnet/tx/b617027a9b589af05dd7b77ab7dba019004fec832a3864628137b30122cc2ce5) |
| Checker B (simulated) answered YES, with a location reading good to 6 m. | [`ab20d35dd7966fd3…`](https://stellar.expert/explorer/testnet/tx/ab20d35dd7966fd38deb2e818488221b3a1c5adc2fd2000955e3bc9905f0a345) |
| Checker E (simulated) was picked to give one more answer, in the open. | [`ab20d35dd7966fd3…`](https://stellar.expert/explorer/testnet/tx/ab20d35dd7966fd38deb2e818488221b3a1c5adc2fd2000955e3bc9905f0a345) |
| Checker E (simulated) answered YES in the open, with a location reading good to 8 m. | [`09b6cbd183b29130…`](https://stellar.expert/explorer/testnet/tx/09b6cbd183b29130385fb48778af8fef8ffd29bfa8f36a5dd908043f5c8987aa) |
| Checker A (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`09b6cbd183b29130…`](https://stellar.expert/explorer/testnet/tx/09b6cbd183b29130385fb48778af8fef8ffd29bfa8f36a5dd908043f5c8987aa) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`09b6cbd183b29130…`](https://stellar.expert/explorer/testnet/tx/09b6cbd183b29130385fb48778af8fef8ffd29bfa8f36a5dd908043f5c8987aa) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`09b6cbd183b29130…`](https://stellar.expert/explorer/testnet/tx/09b6cbd183b29130385fb48778af8fef8ffd29bfa8f36a5dd908043f5c8987aa) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`09b6cbd183b29130…`](https://stellar.expert/explorer/testnet/tx/09b6cbd183b29130385fb48778af8fef8ffd29bfa8f36a5dd908043f5c8987aa) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4741.00 | 4739.00 |
| checkerAWallet | 859.0333333 | 859.0333333 |
| checkerADeposit | 90.00 | 85.00 |
| checkerBWallet | 911.6999999 | 915.0999999 |
| checkerBDeposit | 90.00 | 90.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 869.1000001 | 869.1000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 870.8666666 | 874.2666666 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 895.9666666 | 895.9666666 |
| checkerFDeposit | 100.00 | 100.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 13.80 | 14.00 |
| insurance | 110.00 | 110.00 |
| contractHolds | 1162.80 | 1158.00 |

## noshow: passed

Check `bb9cc2fc41b367d44185e88689f33882118b2a8d53365265f1f5ce0f2a288dd6`, final state **Final**, 182s, started 2026-12-25T20:30:18.299Z.

- check bb9cc2fc41b367d44185e88689f33882118b2a8d53365265f1f5ce0f2a288dd6
- waiting out the 120s the checkers have to seal
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker D (simulated), Checker E (simulated))
- OK: they shared 2.80 tUSDC: 1.40 tUSDC and 1.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 5EJCTZ: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 8BPJC2: present)
- OK: the checker who stayed away (Checker B (simulated)) was charged 1.00 tUSDC
- OK: its replacement joined the sealed round, so the two answers stayed independent
- OK: the contract took it off duty in the same step, so it is not drawn for the next check either
- OK: Checker B (simulated) put itself back on duty afterwards

| Step | Transaction |
|---|---|
| create_check (requester) | [`ab2baf5736310241…`](https://stellar.expert/explorer/testnet/tx/ab2baf573631024117303731757563a9d67ac8cf65a70ca728b4906de4e853e9) |
| Checker B (simulated) was picked, with its stake at risk. | [`ab2baf5736310241…`](https://stellar.expert/explorer/testnet/tx/ab2baf573631024117303731757563a9d67ac8cf65a70ca728b4906de4e853e9) |
| Checker D (simulated) was picked, with its stake at risk. | [`ab2baf5736310241…`](https://stellar.expert/explorer/testnet/tx/ab2baf573631024117303731757563a9d67ac8cf65a70ca728b4906de4e853e9) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`1741d8ac8d52050c…`](https://stellar.expert/explorer/testnet/tx/1741d8ac8d52050c1f2318b7a78d65c64ed23b6d0491899923ae4620f01045ea) |
| Checker B (simulated) did not show up. It was charged 1.00 tUSDC, taken off duty and replaced. | [`9ebb49289f9ab3d3…`](https://stellar.expert/explorer/testnet/tx/9ebb49289f9ab3d351f800d9c4274fc7e1a204c6acd62fbb848532adaa9d58d4) |
| Checker E (simulated) was picked, with its stake at risk. | [`9ebb49289f9ab3d3…`](https://stellar.expert/explorer/testnet/tx/9ebb49289f9ab3d351f800d9c4274fc7e1a204c6acd62fbb848532adaa9d58d4) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`6b10eea7df17cb24…`](https://stellar.expert/explorer/testnet/tx/6b10eea7df17cb243afcd5a612fe1812f8a796930c168b39fdcb5b05af058d98) |
| Both answers are sealed. The checkers can now open them. | [`6b10eea7df17cb24…`](https://stellar.expert/explorer/testnet/tx/6b10eea7df17cb243afcd5a612fe1812f8a796930c168b39fdcb5b05af058d98) |
| Checker E (simulated) answered YES, with a location reading good to 22 m. | [`731c7227988bf891…`](https://stellar.expert/explorer/testnet/tx/731c7227988bf89149a4f9a8f1fcdbff48bc3644ee683d0cadb2002578ad2330) |
| Checker D (simulated) answered YES, with a location reading good to 6 m. | [`70bc3a994a1f0a28…`](https://stellar.expert/explorer/testnet/tx/70bc3a994a1f0a2812189abc06c0e9ba80559b5da4889701401d1d3a89fec0df) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 1.00 tUSDC lost by others. | [`70bc3a994a1f0a28…`](https://stellar.expert/explorer/testnet/tx/70bc3a994a1f0a2812189abc06c0e9ba80559b5da4889701401d1d3a89fec0df) |
| Checker D (simulated) was paid 1.40 tUSDC. | [`70bc3a994a1f0a28…`](https://stellar.expert/explorer/testnet/tx/70bc3a994a1f0a2812189abc06c0e9ba80559b5da4889701401d1d3a89fec0df) |
| Checker E (simulated) was paid 1.40 tUSDC. | [`70bc3a994a1f0a28…`](https://stellar.expert/explorer/testnet/tx/70bc3a994a1f0a2812189abc06c0e9ba80559b5da4889701401d1d3a89fec0df) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4739.00 | 4737.00 |
| checkerAWallet | 859.0333333 | 859.0333333 |
| checkerADeposit | 85.00 | 85.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 90.00 | 89.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 869.1000001 | 870.5000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 874.2666666 | 875.6666666 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 895.9666666 | 895.9666666 |
| checkerFDeposit | 100.00 | 100.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 14.00 | 14.20 |
| insurance | 110.00 | 110.00 |
| contractHolds | 1158.00 | 1157.20 |

## hide: passed

Check `144bf54bf9c846c999f3d3fd13ddabf405873fe0dd686aac25a8e472155619ed`, final state **Final**, 123s, started 2026-12-25T20:33:24.526Z.

- check 144bf54bf9c846c999f3d3fd13ddabf405873fe0dd686aac25a8e472155619ed
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker E (simulated), Checker F (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code AGHB8X: present)
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code D95KF6: present)
- OK: the checker who sealed and hid its answer (Checker A (simulated)) was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty
- OK: the timeline says it sealed an answer and never opened it

| Step | Transaction |
|---|---|
| create_check (requester) | [`8ffc8ba433ddbb7d…`](https://stellar.expert/explorer/testnet/tx/8ffc8ba433ddbb7d28689aec230d4454de022114e9c2298e89d291c785c91ce8) |
| Checker A (simulated) was picked, with its stake at risk. | [`8ffc8ba433ddbb7d…`](https://stellar.expert/explorer/testnet/tx/8ffc8ba433ddbb7d28689aec230d4454de022114e9c2298e89d291c785c91ce8) |
| Checker E (simulated) was picked, with its stake at risk. | [`8ffc8ba433ddbb7d…`](https://stellar.expert/explorer/testnet/tx/8ffc8ba433ddbb7d28689aec230d4454de022114e9c2298e89d291c785c91ce8) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`51b9dcae945e4168…`](https://stellar.expert/explorer/testnet/tx/51b9dcae945e4168aa7bab2b24d8e02de38607640ecd9ed806541116c258b45f) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`1cdd4a4b06240154…`](https://stellar.expert/explorer/testnet/tx/1cdd4a4b06240154eb3b651b103a3c5c23597608b776cb7370b04f0ee9d1b653) |
| Both answers are sealed. The checkers can now open them. | [`1cdd4a4b06240154…`](https://stellar.expert/explorer/testnet/tx/1cdd4a4b06240154eb3b651b103a3c5c23597608b776cb7370b04f0ee9d1b653) |
| Checker E (simulated) answered NO, with a location reading good to 8 m. | [`c86d65af8533103f…`](https://stellar.expert/explorer/testnet/tx/c86d65af8533103f3640057fcf81a82bee8e4d0114822a732ef9006465693f14) |
| Checker A (simulated) sealed an answer and never opened it. It was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty. | [`5494549530121e43…`](https://stellar.expert/explorer/testnet/tx/5494549530121e4302fdd57f41a8ae35507fb49fbbf1efbabd4ffe373a041e96) |
| Checker F (simulated) was picked to give one more answer, in the open. | [`5494549530121e43…`](https://stellar.expert/explorer/testnet/tx/5494549530121e4302fdd57f41a8ae35507fb49fbbf1efbabd4ffe373a041e96) |
| Checker F (simulated) answered NO in the open, with a location reading good to 24 m. | [`f525035a2678b918…`](https://stellar.expert/explorer/testnet/tx/f525035a2678b918f76db376bb095bc487b550eafea0247a86cb100d2864d478) |
| The answer is NO. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`f525035a2678b918…`](https://stellar.expert/explorer/testnet/tx/f525035a2678b918f76db376bb095bc487b550eafea0247a86cb100d2864d478) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`f525035a2678b918…`](https://stellar.expert/explorer/testnet/tx/f525035a2678b918f76db376bb095bc487b550eafea0247a86cb100d2864d478) |
| Checker F (simulated) was paid 3.40 tUSDC. | [`f525035a2678b918…`](https://stellar.expert/explorer/testnet/tx/f525035a2678b918f76db376bb095bc487b550eafea0247a86cb100d2864d478) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4737.00 | 4735.00 |
| checkerAWallet | 859.0333333 | 859.0333333 |
| checkerADeposit | 85.00 | 80.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 89.00 | 89.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 870.5000001 | 870.5000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 875.6666666 | 879.0666666 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 895.9666666 | 899.3666666 |
| checkerFDeposit | 100.00 | 100.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 14.20 | 14.40 |
| insurance | 110.00 | 110.00 |
| contractHolds | 1157.20 | 1152.40 |

## refund: passed

Check `8e4fc1bda9b99f6c429eb9333eabac8f612e6398cc36e08da9365256fc34346e`, final state **Refunded**, 174s, started 2026-12-25T20:35:33.320Z.

- check 8e4fc1bda9b99f6c429eb9333eabac8f612e6398cc36e08da9365256fc34346e
- two simulated checkers were sent off duty for this run, leaving two
- OK: no answer was reached and the check was refunded (status Refunded)
- OK: the requester got 3.00 tUSDC: the fee plus the no-show penalty ("No answer was reached. The requester was repaid 3.00 tUSDC, which includes 1.00 tUSDC in penalties.")
- OK: the checker who stayed away (Checker B (simulated)) was taken off duty as well as charged
- OK: the checker who did seal (Checker A (simulated)) lost nothing and has its stake back
- OK: is_yes() gives no answer for a refunded check

| Step | Transaction |
|---|---|
| create_check (requester) | [`b57761abeb8a4e9b…`](https://stellar.expert/explorer/testnet/tx/b57761abeb8a4e9bffe8f1470f02fbe28dc4403c1f128375fae63338970fbfd9) |
| Checker B (simulated) was picked, with its stake at risk. | [`b57761abeb8a4e9b…`](https://stellar.expert/explorer/testnet/tx/b57761abeb8a4e9bffe8f1470f02fbe28dc4403c1f128375fae63338970fbfd9) |
| Checker A (simulated) was picked, with its stake at risk. | [`b57761abeb8a4e9b…`](https://stellar.expert/explorer/testnet/tx/b57761abeb8a4e9bffe8f1470f02fbe28dc4403c1f128375fae63338970fbfd9) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`4ed3b1adbbf62ed5…`](https://stellar.expert/explorer/testnet/tx/4ed3b1adbbf62ed53e38a64eafec731d7970678aa8b7f943f65f877a5aa3f974) |
| Checker B (simulated) did not show up. It was charged 1.00 tUSDC, taken off duty and replaced. | [`84c6a88a10756fb7…`](https://stellar.expert/explorer/testnet/tx/84c6a88a10756fb7fc1ce8fe0d1ccc0496a54e6bccf0c440255d39f1484acb9b) |
| No answer was reached. The requester was repaid 3.00 tUSDC, which includes 1.00 tUSDC in penalties. | [`84c6a88a10756fb7…`](https://stellar.expert/explorer/testnet/tx/84c6a88a10756fb7fc1ce8fe0d1ccc0496a54e6bccf0c440255d39f1484acb9b) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4735.00 | 4736.00 |
| checkerAWallet | 859.0333333 | 859.0333333 |
| checkerADeposit | 80.00 | 80.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 89.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 870.5000001 | 870.5000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 879.0666666 | 879.0666666 |
| checkerEDeposit | 100.00 | 100.00 |
| checkerFWallet | 899.3666666 | 899.3666666 |
| checkerFDeposit | 100.00 | 100.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 14.40 | 14.40 |
| insurance | 110.00 | 110.00 |
| contractHolds | 1152.40 | 1151.40 |

## hiddentest: passed

Check `dba69dbf6cc3f3368fd5b491ca5aafd2cf6a2177baacee602125442595a7a83f`, final state **Final**, 62s, started 2026-12-25T20:39:11.372Z.

- NOTE: a first attempt was stopped by an error, and this is the second attempt. The error: POST /demo/hidden-test -> 502 Lagos · Lekki has only one checker free for a check with this fee right now. A check needs two.
- check dba69dbf6cc3f3368fd5b491ca5aafd2cf6a2177baacee602125442595a7a83f
- OK: the liars won: the answer on chain is YES, which is wrong
- OK: until the examiner opens it, nothing on chain or in the API marks this check as a test
- OK: the examiner opened the seal: known answer NO, 2 checkers failed
- OK: each of the two liars lost its whole stake for the job, 10.00 tUSDC (Checker E (simulated), Checker A (simulated))
- OK: the insurance pool grew by 20.00 tUSDC
- OK: stakes were released when the test was opened

| Step | Transaction |
|---|---|
| Check created. The 2.00 tUSDC fee is locked in the contract, which picked two checkers at random. | [`1fd37b319f30f802…`](https://stellar.expert/explorer/testnet/tx/1fd37b319f30f802c52b326922e0b563ee92c80c8097659a7cc2f64cc227d301) |
| Checker E (simulated) was picked, with its stake at risk. | [`1fd37b319f30f802…`](https://stellar.expert/explorer/testnet/tx/1fd37b319f30f802c52b326922e0b563ee92c80c8097659a7cc2f64cc227d301) |
| Checker A (simulated) was picked, with its stake at risk. | [`1fd37b319f30f802…`](https://stellar.expert/explorer/testnet/tx/1fd37b319f30f802c52b326922e0b563ee92c80c8097659a7cc2f64cc227d301) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`84fe617376c1f807…`](https://stellar.expert/explorer/testnet/tx/84fe617376c1f807ffa6574b089109c636bcc273f08d35e374e3d0ca1060b1a7) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`1d5aedebc043d41d…`](https://stellar.expert/explorer/testnet/tx/1d5aedebc043d41dc71081156f8e6a23f23eb4a502dcb443385a78f77894aec2) |
| Both answers are sealed. The checkers can now open them. | [`1d5aedebc043d41d…`](https://stellar.expert/explorer/testnet/tx/1d5aedebc043d41dc71081156f8e6a23f23eb4a502dcb443385a78f77894aec2) |
| Checker A (simulated) answered YES, with a location reading good to 21 m. | [`5b4137f2ea2d935b…`](https://stellar.expert/explorer/testnet/tx/5b4137f2ea2d935b706d8f6ff1ac1b27edd9e0864c561b756c5aa2338705df8d) |
| Checker E (simulated) answered YES, with a location reading good to 14 m. | [`223e7e8d9e149630…`](https://stellar.expert/explorer/testnet/tx/223e7e8d9e149630b9d892adc66856e5e6d79a381894392f373de82e68f36b4a) |
| The answer is YES. It is saved on Stellar. | [`223e7e8d9e149630…`](https://stellar.expert/explorer/testnet/tx/223e7e8d9e149630b9d892adc66856e5e6d79a381894392f373de82e68f36b4a) |
| Checker E (simulated) was paid 0.90 tUSDC. | [`223e7e8d9e149630…`](https://stellar.expert/explorer/testnet/tx/223e7e8d9e149630b9d892adc66856e5e6d79a381894392f373de82e68f36b4a) |
| Checker A (simulated) was paid 0.90 tUSDC. | [`223e7e8d9e149630…`](https://stellar.expert/explorer/testnet/tx/223e7e8d9e149630b9d892adc66856e5e6d79a381894392f373de82e68f36b4a) |
| A hidden test proved Checker E (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`3666ec246abf8714…`](https://stellar.expert/explorer/testnet/tx/3666ec246abf8714b56d0108c8bf0b2e105c0830f5fadfccfb8f9a15b04457a0) |
| A hidden test proved Checker A (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`3666ec246abf8714…`](https://stellar.expert/explorer/testnet/tx/3666ec246abf8714b56d0108c8bf0b2e105c0830f5fadfccfb8f9a15b04457a0) |
| This was a hidden test. The known answer was NO. 2 checkers failed. | [`3666ec246abf8714…`](https://stellar.expert/explorer/testnet/tx/3666ec246abf8714b56d0108c8bf0b2e105c0830f5fadfccfb8f9a15b04457a0) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4736.00 | 4736.00 |
| checkerAWallet | 859.0333333 | 859.9333333 |
| checkerADeposit | 80.00 | 70.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 870.5000001 | 870.5000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 879.0666666 | 879.9666666 |
| checkerEDeposit | 100.00 | 90.00 |
| checkerFWallet | 899.3666666 | 899.3666666 |
| checkerFDeposit | 100.00 | 100.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 14.40 | 14.60 |
| insurance | 110.00 | 130.00 |
| contractHolds | 1151.40 | 1151.60 |

## repaid: passed

Check `2f4a388a91a38211d77e330fff4e20044d193852949009c7a732b48e48d62ef1`, final state **Final**, 75s, started 2026-12-25T20:40:17.885Z.

- check 2f4a388a91a38211d77e330fff4e20044d193852949009c7a732b48e48d62ef1
- OK: the liars won: the answer on chain is NO, which is wrong
- OK: until the examiner opens it, nothing on chain or in the API marks this check as a test
- OK: the examiner opened the seal: known answer YES, 2 checkers failed
- OK: each of the two liars lost its whole stake for the job, 10.00 tUSDC (Checker A (simulated), Checker F (simulated))
- OK: the honest checker (Checker G (simulated)) lost the vote and 5.00 tUSDC, and got it back when the test was opened
- OK: the timeline shows the repayment
- OK: the insurance pool grew by 15.00 tUSDC: what the liars lost, less the repayment
- OK: stakes were released when the test was opened

| Step | Transaction |
|---|---|
| Check created. The 2.00 tUSDC fee is locked in the contract, which picked two checkers at random. | [`0d0f2f56f860673a…`](https://stellar.expert/explorer/testnet/tx/0d0f2f56f860673a9d17b96c3601aa8c47db25c7ce4c253ae96abe862d837bed) |
| Checker G (simulated) was picked, with its stake at risk. | [`0d0f2f56f860673a…`](https://stellar.expert/explorer/testnet/tx/0d0f2f56f860673a9d17b96c3601aa8c47db25c7ce4c253ae96abe862d837bed) |
| Checker A (simulated) was picked, with its stake at risk. | [`0d0f2f56f860673a…`](https://stellar.expert/explorer/testnet/tx/0d0f2f56f860673a9d17b96c3601aa8c47db25c7ce4c253ae96abe862d837bed) |
| Checker G (simulated) sent a sealed answer. Nobody can read it yet. | [`606f56c4d7a521d4…`](https://stellar.expert/explorer/testnet/tx/606f56c4d7a521d47cb709271d9d1fa48da35ee7df61442d43e467a7d5aa6a9d) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`aea22fa447bf4fce…`](https://stellar.expert/explorer/testnet/tx/aea22fa447bf4fce52b41fb6f5ce8508149f81d8f2ee391924549374061d9e20) |
| Both answers are sealed. The checkers can now open them. | [`aea22fa447bf4fce…`](https://stellar.expert/explorer/testnet/tx/aea22fa447bf4fce52b41fb6f5ce8508149f81d8f2ee391924549374061d9e20) |
| Checker A (simulated) answered NO, with a location reading good to 13 m. | [`37bca497f212aa7b…`](https://stellar.expert/explorer/testnet/tx/37bca497f212aa7bd9932fd96e28668d46e0b99b8983dcf375da27e4371ddfc3) |
| Checker G (simulated) answered YES, with a location reading good to 18 m. | [`79fa4abdca8b2750…`](https://stellar.expert/explorer/testnet/tx/79fa4abdca8b2750331e2cb4ec0c62568aa43d6a4102b04f3885cc05e76d07f4) |
| Checker F (simulated) was picked to give one more answer, in the open. | [`79fa4abdca8b2750…`](https://stellar.expert/explorer/testnet/tx/79fa4abdca8b2750331e2cb4ec0c62568aa43d6a4102b04f3885cc05e76d07f4) |
| Checker F (simulated) answered NO in the open, with a location reading good to 10 m. | [`e6aea1bc83912e58…`](https://stellar.expert/explorer/testnet/tx/e6aea1bc83912e5889a446e703d1bd11068b44fb958fc2eafda00618ddd37952) |
| Checker G (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`e6aea1bc83912e58…`](https://stellar.expert/explorer/testnet/tx/e6aea1bc83912e5889a446e703d1bd11068b44fb958fc2eafda00618ddd37952) |
| The answer is NO. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`e6aea1bc83912e58…`](https://stellar.expert/explorer/testnet/tx/e6aea1bc83912e5889a446e703d1bd11068b44fb958fc2eafda00618ddd37952) |
| Checker A (simulated) was paid 3.40 tUSDC. | [`e6aea1bc83912e58…`](https://stellar.expert/explorer/testnet/tx/e6aea1bc83912e5889a446e703d1bd11068b44fb958fc2eafda00618ddd37952) |
| Checker F (simulated) was paid 3.40 tUSDC. | [`e6aea1bc83912e58…`](https://stellar.expert/explorer/testnet/tx/e6aea1bc83912e5889a446e703d1bd11068b44fb958fc2eafda00618ddd37952) |
| A hidden test proved Checker A (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`043021fe99d4a9c9…`](https://stellar.expert/explorer/testnet/tx/043021fe99d4a9c91fd95dbeb682dabd81f65cefe9fafb69302a2427cfcf0180) |
| A hidden test proved Checker F (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`043021fe99d4a9c9…`](https://stellar.expert/explorer/testnet/tx/043021fe99d4a9c91fd95dbeb682dabd81f65cefe9fafb69302a2427cfcf0180) |
| Checker G (simulated) was right all along and got back 5.00 tUSDC. | [`043021fe99d4a9c9…`](https://stellar.expert/explorer/testnet/tx/043021fe99d4a9c91fd95dbeb682dabd81f65cefe9fafb69302a2427cfcf0180) |
| This was a hidden test. The known answer was YES. 2 checkers failed. | [`043021fe99d4a9c9…`](https://stellar.expert/explorer/testnet/tx/043021fe99d4a9c91fd95dbeb682dabd81f65cefe9fafb69302a2427cfcf0180) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4736.00 | 4736.00 |
| checkerAWallet | 859.9333333 | 863.3333333 |
| checkerADeposit | 70.00 | 60.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 870.5000001 | 870.5000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 879.9666666 | 879.9666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 899.3666666 | 902.7666666 |
| checkerFDeposit | 100.00 | 90.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 14.60 | 14.80 |
| insurance | 130.00 | 145.00 |
| contractHolds | 1151.60 | 1146.80 |

## people: passed

Check `bdd0fe713595dcc151c37f133b6e3f804e029d8013bcfcde034014bdff092d89`, final state **Final**, 97s, started 2026-12-25T20:41:38.940Z.

- check bdd0fe713595dcc151c37f133b6e3f804e029d8013bcfcde034014bdff092d89
- passkey accounts: CD3SCCL4IUDYL6CLZAXKDU3UNLJWFPNMCQE7QUPHR7A5I2QOCZGRGI2C, CAQLB5WLMCHAA56MKSENT6EXTT76DHZFM4PSJULUX67QFFJATIP4P2ZP (checkers) and CCB6WPW6JN5QYEOQ52U4IH72I2SN55KFVTEMTPZ2253Y34EWNEOPZJYB (requester)
- OK: signing in with the passkey opens the account that passkey controls
- OK: signing in to person 1's account with person 2's passkey: refused (POST /v1/passkeys/login -> 401 This passkey does not control that account.)
- OK: the sponsor paid the network fee, so the passkey account needs no XLM
- OK: person 1 sees the job with its one-time code (XP6YFC)
- OK: person 2 sees the job with its one-time code (3GKW52)
- OK: storing a photo that is not the one committed on chain: refused (POST /v1/evidence -> 409 That is not the photo this checker's answer committed to on chain.)
- OK: person 1's photo was stored once its hash was on chain
- OK: person 2's photo was stored once its hash was on chain
- OK: the check is final (status Final)
- OK: the answer on chain is YES, what both people answered (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker CAQL…P2ZP, Checker CD3S…GI2C)
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker CAQL…P2ZP's picture is stored and its SHA-256 is the hash it revealed on chain
- OK: Checker CD3S…GI2C's picture is stored and its SHA-256 is the hash it revealed on chain
- OK: each passkey account's balance rose by 0.90 tUSDC
- OK: both checkers are passkey smart accounts (C…), not simulated checkers

| Step | Transaction |
|---|---|
| create_check (requester's passkey; the sponsor paid the fee) | [`7a32f2ec072dfba6…`](https://stellar.expert/explorer/testnet/tx/7a32f2ec072dfba65f4b51838f9ea8ab966b7c12c41f818ce2287c6eb50e5996) |
| seal_answer (person 1's passkey) | [`67618058aea9bd2a…`](https://stellar.expert/explorer/testnet/tx/67618058aea9bd2a3473341068c60716637ae2a0bc4e356da7ca1a8f03585f66) |
| seal_answer (person 2's passkey) | [`dfc9ba20be6251ce…`](https://stellar.expert/explorer/testnet/tx/dfc9ba20be6251ce326d8569c1339f47964fabf737590beab699ffb9d17579ad) |
| reveal_answer (person 1; needs no signature, sent by the sponsor) | [`188c1c3a3838a54b…`](https://stellar.expert/explorer/testnet/tx/188c1c3a3838a54b8596d0b300271cbfffec195eecbb665b0f19f330ff4c07eb) |
| reveal_answer (person 2; needs no signature, sent by the sponsor) | [`33bc5bb0a7faad4d…`](https://stellar.expert/explorer/testnet/tx/33bc5bb0a7faad4d21d1e225134acb106a03695926e1fafa61e98acea85edb7e) |
| Checker CAQL…P2ZP was picked, with its stake at risk. | [`7a32f2ec072dfba6…`](https://stellar.expert/explorer/testnet/tx/7a32f2ec072dfba65f4b51838f9ea8ab966b7c12c41f818ce2287c6eb50e5996) |
| Checker CD3S…GI2C was picked, with its stake at risk. | [`7a32f2ec072dfba6…`](https://stellar.expert/explorer/testnet/tx/7a32f2ec072dfba65f4b51838f9ea8ab966b7c12c41f818ce2287c6eb50e5996) |
| Checker CD3S…GI2C sent a sealed answer. Nobody can read it yet. | [`67618058aea9bd2a…`](https://stellar.expert/explorer/testnet/tx/67618058aea9bd2a3473341068c60716637ae2a0bc4e356da7ca1a8f03585f66) |
| Checker CAQL…P2ZP sent a sealed answer. Nobody can read it yet. | [`dfc9ba20be6251ce…`](https://stellar.expert/explorer/testnet/tx/dfc9ba20be6251ce326d8569c1339f47964fabf737590beab699ffb9d17579ad) |
| Both answers are sealed. The checkers can now open them. | [`dfc9ba20be6251ce…`](https://stellar.expert/explorer/testnet/tx/dfc9ba20be6251ce326d8569c1339f47964fabf737590beab699ffb9d17579ad) |
| Checker CD3S…GI2C answered YES. | [`188c1c3a3838a54b…`](https://stellar.expert/explorer/testnet/tx/188c1c3a3838a54b8596d0b300271cbfffec195eecbb665b0f19f330ff4c07eb) |
| Checker CAQL…P2ZP answered YES. | [`33bc5bb0a7faad4d…`](https://stellar.expert/explorer/testnet/tx/33bc5bb0a7faad4d21d1e225134acb106a03695926e1fafa61e98acea85edb7e) |
| The answer is YES. It is saved on Stellar. | [`33bc5bb0a7faad4d…`](https://stellar.expert/explorer/testnet/tx/33bc5bb0a7faad4d21d1e225134acb106a03695926e1fafa61e98acea85edb7e) |
| Checker CAQL…P2ZP was paid 0.90 tUSDC. | [`33bc5bb0a7faad4d…`](https://stellar.expert/explorer/testnet/tx/33bc5bb0a7faad4d21d1e225134acb106a03695926e1fafa61e98acea85edb7e) |
| Checker CD3S…GI2C was paid 0.90 tUSDC. | [`33bc5bb0a7faad4d…`](https://stellar.expert/explorer/testnet/tx/33bc5bb0a7faad4d21d1e225134acb106a03695926e1fafa61e98acea85edb7e) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4736.00 | 4736.00 |
| checkerAWallet | 863.3333333 | 863.3333333 |
| checkerADeposit | 60.00 | 60.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 870.5000001 | 870.5000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 879.9666666 | 879.9666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 902.7666666 | 902.7666666 |
| checkerFDeposit | 90.00 | 90.00 |
| checkerGWallet | 885.8000001 | 885.8000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 14.80 | 15.00 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1146.80 | 1147.00 |

## escrow: passed

Check `dd56b6ec33847b7b270febc14908140443467e506ab8be1c527cabbdd06fc31e`, final state **Final**, 160s, started 2026-12-25T20:43:21.919Z.

- check dd56b6ec33847b7b270febc14908140443467e506ab8be1c527cabbdd06fc31e
- example escrow contract CDZAXRQOOXXCR36LI2GZ2DWPS7FEMO6K2MAQA35IGBJGIP2Y6OMYF4CY
- OK: settling the escrow before the question has even been asked: refused (settle: HostError: Error(Contract, #3))
- OK: settling the escrow while the checkers are still out: refused (settle: HostError: Error(Contract, #5))
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker G (simulated), Checker F (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker G (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code GFCDHC: present)
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code W2GKZ7: present)
- OK: settling the escrow while an appeal could still replace the answer: refused (settle: HostError: Error(Contract, #5))
- waiting out the 90s in which the buyer could still appeal
- OK: the seller received 25.00 tUSDC from the escrow, released by Landed's YES (got 25.00 tUSDC)
- OK: the escrow records that it paid the seller
- OK: settling the same escrow twice: refused (settle: HostError: Error(Contract, #4))

| Step | Transaction |
|---|---|
| example escrow contract deployed | [`CDZAXRQOOXXCR36L…`](https://stellar.expert/explorer/testnet/contract/CDZAXRQOOXXCR36LI2GZ2DWPS7FEMO6K2MAQA35IGBJGIP2Y6OMYF4CY) |
| escrow.open: the buyer locks 25.00 tUSDC for the seller against this check | [`8bae566fe5bd11a8…`](https://stellar.expert/explorer/testnet/tx/8bae566fe5bd11a83083aa19d5d50d595e31ad26af864cfcb6b1792ccaedfa7b) |
| create_check (the buyer asks Landed) | [`bc490addc687a1c2…`](https://stellar.expert/explorer/testnet/tx/bc490addc687a1c2c526d0d3cbb2ccef9c66812bb3bad8a46af8d0c50cdd1e0b) |
| escrow.settle: the escrow reads Landed's answer and pays the seller | [`c1bc3c0e1687098f…`](https://stellar.expert/explorer/testnet/tx/c1bc3c0e1687098f7bd0129608989edaad4aad2acef070df59dff76682a441c5) |
| Checker G (simulated) was picked, with its stake at risk. | [`bc490addc687a1c2…`](https://stellar.expert/explorer/testnet/tx/bc490addc687a1c2c526d0d3cbb2ccef9c66812bb3bad8a46af8d0c50cdd1e0b) |
| Checker F (simulated) was picked, with its stake at risk. | [`bc490addc687a1c2…`](https://stellar.expert/explorer/testnet/tx/bc490addc687a1c2c526d0d3cbb2ccef9c66812bb3bad8a46af8d0c50cdd1e0b) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`3f343ab5e7f26d88…`](https://stellar.expert/explorer/testnet/tx/3f343ab5e7f26d888de156bb614f3efe78bbdf6a39db0ee48030b266f049c612) |
| Checker G (simulated) sent a sealed answer. Nobody can read it yet. | [`96950265f23a1553…`](https://stellar.expert/explorer/testnet/tx/96950265f23a1553d1de3f2c628c592e8811984028ddeeeada11eb27b1ca4fc0) |
| Both answers are sealed. The checkers can now open them. | [`96950265f23a1553…`](https://stellar.expert/explorer/testnet/tx/96950265f23a1553d1de3f2c628c592e8811984028ddeeeada11eb27b1ca4fc0) |
| Checker G (simulated) answered YES, with a location reading good to 16 m. | [`e5f4e479fb9742f7…`](https://stellar.expert/explorer/testnet/tx/e5f4e479fb9742f7ee2c32b4e22adf8a5f4ae3f4bff48ec82878317b778caa2e) |
| Checker F (simulated) answered YES, with a location reading good to 10 m. | [`de45901d972c16bf…`](https://stellar.expert/explorer/testnet/tx/de45901d972c16bfb01ef83ef0292a5f97c8de020efb64bf50c2f4dca9b306f4) |
| The answer is YES. It is saved on Stellar. | [`de45901d972c16bf…`](https://stellar.expert/explorer/testnet/tx/de45901d972c16bfb01ef83ef0292a5f97c8de020efb64bf50c2f4dca9b306f4) |
| Checker G (simulated) was paid 0.90 tUSDC. | [`de45901d972c16bf…`](https://stellar.expert/explorer/testnet/tx/de45901d972c16bfb01ef83ef0292a5f97c8de020efb64bf50c2f4dca9b306f4) |
| Checker F (simulated) was paid 0.90 tUSDC. | [`de45901d972c16bf…`](https://stellar.expert/explorer/testnet/tx/de45901d972c16bfb01ef83ef0292a5f97c8de020efb64bf50c2f4dca9b306f4) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4736.00 | 4709.00 |
| checkerAWallet | 863.3333333 | 863.3333333 |
| checkerADeposit | 60.00 | 60.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 870.5000001 | 870.5000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 879.9666666 | 879.9666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 902.7666666 | 903.6666666 |
| checkerFDeposit | 90.00 | 90.00 |
| checkerGWallet | 885.8000001 | 886.7000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 15.00 | 15.20 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1147.00 | 1147.20 |

## ownership: passed

Check `d352f1ffe885be0b9fddcd62e00f77c7b4033354935628dc57d598f56649bea2`, final state **Final**, 110s, started 2026-12-25T20:46:06.780Z.

- check d352f1ffe885be0b9fddcd62e00f77c7b4033354935628dc57d598f56649bea2
- OK: the contract's owner is the admin account
- OK: paused() is true
- OK: a new check while paused: refused (draft failed after 4 tries: POST /v1/actions/tx -> 409 New checks are paused right now.)
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker D (simulated), Checker E (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code Y4L7XB: present)
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code W3WMPX: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code CXL27P: present)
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
| create_check (requester) | [`376ee76be6e14857…`](https://stellar.expert/explorer/testnet/tx/376ee76be6e14857be160eb1e6b8f170194aee59e69d9ccf8cc8dc369bf52b30) |
| pause (owner) | [`0219e510c0f1040c…`](https://stellar.expert/explorer/testnet/tx/0219e510c0f1040c76a5aef765df0a2f97ce5d589203acbc9e8c4df77156194f) |
| unpause (owner) | [`fd58db686c582311…`](https://stellar.expert/explorer/testnet/tx/fd58db686c582311cb626045f605d305643b92c2a7ca72f5473e302021598229) |
| transfer_ownership (offer; nothing changes yet) | [`c2a0785044e8eefb…`](https://stellar.expert/explorer/testnet/tx/c2a0785044e8eefbfd2b8db58dc679091b61e45cb1946b3a8f5e8bb107be999e) |
| accept_ownership (new owner) | [`bfd9501ec4d55179…`](https://stellar.expert/explorer/testnet/tx/bfd9501ec4d55179a56ef7f90f321d339f30592149bf66798b4d92d5b8c476f2) |
| transfer_ownership back (new owner offers) | [`083896c330e089b8…`](https://stellar.expert/explorer/testnet/tx/083896c330e089b866927a8f6bd79fd930b2d880bbfc53289e99a8257a122219) |
| accept_ownership (original owner) | [`317fed3a1c561a2e…`](https://stellar.expert/explorer/testnet/tx/317fed3a1c561a2e12fe7b755efa611dacfe9027c19867d8c762a2e7bd2eca50) |
| Checker A (simulated) was picked, with its stake at risk. | [`376ee76be6e14857…`](https://stellar.expert/explorer/testnet/tx/376ee76be6e14857be160eb1e6b8f170194aee59e69d9ccf8cc8dc369bf52b30) |
| Checker D (simulated) was picked, with its stake at risk. | [`376ee76be6e14857…`](https://stellar.expert/explorer/testnet/tx/376ee76be6e14857be160eb1e6b8f170194aee59e69d9ccf8cc8dc369bf52b30) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`d5498014ea9db671…`](https://stellar.expert/explorer/testnet/tx/d5498014ea9db6718f080032b99f10990fb04557455c1bb2565a0ca0e593c01b) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`36fc17e93d43f816…`](https://stellar.expert/explorer/testnet/tx/36fc17e93d43f81665f4e62ee4d1ac441f208000f5314668dc849fbf8e387781) |
| Both answers are sealed. The checkers can now open them. | [`36fc17e93d43f816…`](https://stellar.expert/explorer/testnet/tx/36fc17e93d43f81665f4e62ee4d1ac441f208000f5314668dc849fbf8e387781) |
| Checker A (simulated) answered NO, with a location reading good to 14 m. | [`9955bb77e902102a…`](https://stellar.expert/explorer/testnet/tx/9955bb77e902102afc62f31a01e6c3466f7cdb720860de66f96575e585821b45) |
| Checker D (simulated) answered YES, with a location reading good to 20 m. | [`9b0ae40225553d7e…`](https://stellar.expert/explorer/testnet/tx/9b0ae40225553d7eae8114d7edcc5db3bab752770fcbe3f8e468e7a86138fc14) |
| Checker E (simulated) was picked to give one more answer, in the open. | [`9b0ae40225553d7e…`](https://stellar.expert/explorer/testnet/tx/9b0ae40225553d7eae8114d7edcc5db3bab752770fcbe3f8e468e7a86138fc14) |
| Checker E (simulated) answered YES in the open, with a location reading good to 19 m. | [`a629735166760568…`](https://stellar.expert/explorer/testnet/tx/a629735166760568acf76b48bc9161cceb3cf6330341a3cd9c504ea2ee509611) |
| Checker A (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`a629735166760568…`](https://stellar.expert/explorer/testnet/tx/a629735166760568acf76b48bc9161cceb3cf6330341a3cd9c504ea2ee509611) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`a629735166760568…`](https://stellar.expert/explorer/testnet/tx/a629735166760568acf76b48bc9161cceb3cf6330341a3cd9c504ea2ee509611) |
| Checker D (simulated) was paid 3.40 tUSDC. | [`a629735166760568…`](https://stellar.expert/explorer/testnet/tx/a629735166760568acf76b48bc9161cceb3cf6330341a3cd9c504ea2ee509611) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`a629735166760568…`](https://stellar.expert/explorer/testnet/tx/a629735166760568acf76b48bc9161cceb3cf6330341a3cd9c504ea2ee509611) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4709.00 | 4707.00 |
| checkerAWallet | 863.3333333 | 863.3333333 |
| checkerADeposit | 60.00 | 55.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 870.5000001 | 873.9000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 879.9666666 | 883.3666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 903.6666666 |
| checkerFDeposit | 90.00 | 90.00 |
| checkerGWallet | 886.7000001 | 886.7000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 15.20 | 15.40 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1147.20 | 1142.40 |

## multisig: passed

No check of its own, 55s, started 2026-12-25T20:48:01.227Z.

- multisig account CBTHLWFYZX5CIAVIVUVIO24XNT6RKQAMC53IRFN6GXGNUDR2QH2GAEYV: 2 of 3 ed25519 keys; it now owns the contract
- OK: pause with ONE of the three keys: refused (pause: HostError: Error(Auth, InvalidAction))
- OK: pause by the old admin key: refused (pause: HostError: Error(Contract, #48))
- OK: pause signed twice by the SAME key: refused (pause: HostError: Error(Auth, InvalidAction))
- OK: the multisig paused the contract
- OK: and unpaused it
- OK: ownership is back with the admin account

| Step | Transaction |
|---|---|
| transfer_ownership: the admin offers ownership to the multisig account | [`b80bdaa369610f8f…`](https://stellar.expert/explorer/testnet/tx/b80bdaa369610f8f8c3fc0879448f8f03aff2654257ebad2cdc1a039cb1c0fdd) |
| accept_ownership: signed by 2 of 3 keys | [`2f48a9168c7813b1…`](https://stellar.expert/explorer/testnet/tx/2f48a9168c7813b15a896afd7627c274812be58e94246e95323ad4fb7630aa5e) |
| pause: signed by keys 1 and 3 | [`2f6d0acc82caadd9…`](https://stellar.expert/explorer/testnet/tx/2f6d0acc82caadd9efe98d17a27296b21982709930d7ca8297b06c5d37406c44) |
| unpause: signed by keys 2 and 3 | [`be9e35fe0174258e…`](https://stellar.expert/explorer/testnet/tx/be9e35fe0174258e0fd7887b8f6963599ff4b16a2dbff45a443f4b7ff1b4cedd) |
| transfer_ownership back: signed by 2 of 3 keys | [`62871dcf36cc6b6e…`](https://stellar.expert/explorer/testnet/tx/62871dcf36cc6b6e56d06c3525ad6ba8d4bdc438a0b86205b6b09b127b9a3d97) |
| accept_ownership: the admin takes it back | [`556ae7d25e7720e6…`](https://stellar.expert/explorer/testnet/tx/556ae7d25e7720e6eeffbadc0e4da9d40ea4d69bc311df064b825abd17c54b97) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4707.00 | 4707.00 |
| checkerAWallet | 863.3333333 | 863.3333333 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 915.0999999 | 915.0999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 873.9000001 | 873.9000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 883.3666666 | 883.3666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 903.6666666 |
| checkerFDeposit | 90.00 | 90.00 |
| checkerGWallet | 886.7000001 | 886.7000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 15.40 | 15.40 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1142.40 | 1142.40 |

## upgrade: passed

Check `3a8be8233b80ad05c739309b8987b2634bb2f90f8abad9613a0192706ae36e3a`, final state **Final**, 150s, started 2026-12-25T20:49:02.405Z.

- check 3a8be8233b80ad05c739309b8987b2634bb2f90f8abad9613a0192706ae36e3a
- upgrade delay 60s, contract version 3, code 7881747122c2269723a08024a70d78c0d71f3c8f4f8cc5595e2fbc7d26a96eb1
- OK: no upgrade is announced to begin with
- OK: an upgrade announced by an account that is not the owner: refused (it failed on chain, transaction 59a01fbd6631d7eda72b62f0c9c05ab4a1ff0abca824f772374ca6d5d36a1bdb)
- OK: anyone can read what is coming and when: not before 2026-12-25T20:50:24.000Z
- OK: running the upgrade before the delay is over: refused (execute_upgrade: HostError: Error(Contract, #43))
- OK: announcing a second upgrade while one is pending: refused (propose_upgrade: HostError: Error(Contract, #44))
- OK: the owner can withdraw an announced upgrade
- OK: running an upgrade that was cancelled: refused (execute_upgrade: HostError: Error(Contract, #42))
- waiting out the 60s delay
- OK: running the upgrade by an account that is not the owner: refused (it failed on chain, transaction 4baf16edf03849391f093db729e39f4da7057e4d11cfe7b602c3f4d5a0edd4a4)
- OK: nothing is pending after it ran
- OK: the contract still answers, with its rules and its 982.00 tUSDC of deposits in place
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker A (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 238QGF: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code G8DZX9: present)

| Step | Transaction |
|---|---|
| propose_upgrade (owner): the code hash and the earliest time are now public | [`c16dcaa80a8d2c23…`](https://stellar.expert/explorer/testnet/tx/c16dcaa80a8d2c2309833c99745620412359d8062f89c4a6bcb9a2fab14c2549) |
| cancel_upgrade (owner) | [`c4a15171b978360e…`](https://stellar.expert/explorer/testnet/tx/c4a15171b978360e5cbd5c9d34dc61c4fd3197bac8a2d862cc31fa3c20902c8a) |
| propose_upgrade (owner), again | [`35f13c476c060c1f…`](https://stellar.expert/explorer/testnet/tx/35f13c476c060c1ff27dcf7959e0cb096885d33e8e1ef410b1150aa41b211cea) |
| execute_upgrade (owner), after the delay | [`44b9ccbba0a57905…`](https://stellar.expert/explorer/testnet/tx/44b9ccbba0a57905f66715e2112d3a6ef69437f4865957b641822df4d0bf4660) |
| create_check (requester), after the upgrade | [`a7aeaf8158b6b4bb…`](https://stellar.expert/explorer/testnet/tx/a7aeaf8158b6b4bbc09cc10c4e7f1f1637af22af6d5ebd5c58dccecf5c4b8a8e) |
| Checker B (simulated) was picked, with its stake at risk. | [`a7aeaf8158b6b4bb…`](https://stellar.expert/explorer/testnet/tx/a7aeaf8158b6b4bbc09cc10c4e7f1f1637af22af6d5ebd5c58dccecf5c4b8a8e) |
| Checker A (simulated) was picked, with its stake at risk. | [`a7aeaf8158b6b4bb…`](https://stellar.expert/explorer/testnet/tx/a7aeaf8158b6b4bbc09cc10c4e7f1f1637af22af6d5ebd5c58dccecf5c4b8a8e) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`e372c8c81319e7b6…`](https://stellar.expert/explorer/testnet/tx/e372c8c81319e7b65e7f8af8d832cd63aadcfd38ecf0a2fc2f921d210bba7e9f) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`21ee52e122941697…`](https://stellar.expert/explorer/testnet/tx/21ee52e122941697be2a39547d1c861a7bdc06e18496b4365f5338701a1b7854) |
| Both answers are sealed. The checkers can now open them. | [`21ee52e122941697…`](https://stellar.expert/explorer/testnet/tx/21ee52e122941697be2a39547d1c861a7bdc06e18496b4365f5338701a1b7854) |
| Checker A (simulated) answered NO, with a location reading good to 25 m. | [`b8adeb33a2410a44…`](https://stellar.expert/explorer/testnet/tx/b8adeb33a2410a44618cddf16145985371cdfaa261cb8ac6b51733df53967f40) |
| Checker B (simulated) answered NO, with a location reading good to 22 m. | [`124c2803920aa921…`](https://stellar.expert/explorer/testnet/tx/124c2803920aa921162d379cd448bf1a999d8f152750453eb8aa0694e0b3a650) |
| The answer is NO. It is saved on Stellar. | [`124c2803920aa921…`](https://stellar.expert/explorer/testnet/tx/124c2803920aa921162d379cd448bf1a999d8f152750453eb8aa0694e0b3a650) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`124c2803920aa921…`](https://stellar.expert/explorer/testnet/tx/124c2803920aa921162d379cd448bf1a999d8f152750453eb8aa0694e0b3a650) |
| Checker A (simulated) was paid 0.90 tUSDC. | [`124c2803920aa921…`](https://stellar.expert/explorer/testnet/tx/124c2803920aa921162d379cd448bf1a999d8f152750453eb8aa0694e0b3a650) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4707.00 | 4705.00 |
| checkerAWallet | 863.3333333 | 864.2333333 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 915.0999999 | 915.9999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 873.9000001 | 873.9000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 883.3666666 | 883.3666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 903.6666666 |
| checkerFDeposit | 90.00 | 90.00 |
| checkerGWallet | 886.7000001 | 886.7000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 15.40 | 15.60 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1142.40 | 1142.60 |

## identity: passed

No check of its own, 51s, started 2026-12-25T20:51:37.321Z.

- OK: the contract has an ID desk set (a simulated one), so joining needs its signed statement
- two new testnet accounts: GA7GPFVXIWDXGA5KRM2IS43LQPISFJB5FSWUJ7BC5NNMZHC5S5GMMPM3 and GB6PJEMIZBA5SODHZ4YTFXTO4VAAD7M7TY2SV6AJ3HCYLF4NRBR3UT35; the made-up ID number is hashed by the desk and never shown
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
| register_checker (with the desk's signed statement) | [`ee4452d13842a5b0…`](https://stellar.expert/explorer/testnet/tx/ee4452d13842a5b0cd37edf246f57466605c69aab568626ad256aedd5adb57bd) |
| revoke_identity (the desk's signature, relayed by anyone) | [`42edd4cd78958b9b…`](https://stellar.expert/explorer/testnet/tx/42edd4cd78958b9b3813651c344e4eec867e084498c879ef3549e4cc83b12e04) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4705.00 | 4705.00 |
| checkerAWallet | 864.2333333 | 864.2333333 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 915.9999999 | 915.9999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 873.9000001 | 873.9000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 883.3666666 | 883.3666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 903.6666666 |
| checkerFDeposit | 90.00 | 90.00 |
| checkerGWallet | 886.7000001 | 886.7000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 15.60 | 15.60 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1142.60 | 1142.60 |

## private: passed

Check `91016bac566c8b0ef08536784a4cc84da62010800318169601eb53b4f492e6ee`, final state **Final**, 57s, started 2026-12-25T20:52:32.923Z.

- check 91016bac566c8b0ef08536784a4cc84da62010800318169601eb53b4f492e6ee
- OK: right after it was asked nobody was picked: the check has no checker on it (0)
- OK: the contract recorded how many checkers could hold a ticket (7) and a seed nobody could know before (a14a4e3b…)
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker E (simulated), Checker B (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code MT4XVN: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 4AB92G: present)
- OK: exactly two checkers took a seat (2 claimed events), and only then did the check show who they were
- OK: every seat was a sealed-round seat; nobody was assigned by the contract

| Step | Transaction |
|---|---|
| create_check (requester), private draw | [`92b17e29de6364a8…`](https://stellar.expert/explorer/testnet/tx/92b17e29de6364a8ebc0313a64010bdd6995550d72cdfec7c707f946f5e55382) |
| Checker E (simulated) held a winning ticket and took a seat. Its sealed answer is in. | [`8fddd01904a31565…`](https://stellar.expert/explorer/testnet/tx/8fddd01904a315656654e1586309014564df2fd22360408b75d7d52f50b1310f) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`8fddd01904a31565…`](https://stellar.expert/explorer/testnet/tx/8fddd01904a315656654e1586309014564df2fd22360408b75d7d52f50b1310f) |
| Checker B (simulated) held a winning ticket and took a seat. Its sealed answer is in. | [`93048b617ba65dc2…`](https://stellar.expert/explorer/testnet/tx/93048b617ba65dc22fa8a9587b41d3247d9a4f96e86c4ae9646d09c4b4c9abf2) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`93048b617ba65dc2…`](https://stellar.expert/explorer/testnet/tx/93048b617ba65dc22fa8a9587b41d3247d9a4f96e86c4ae9646d09c4b4c9abf2) |
| Both answers are sealed. The checkers can now open them. | [`93048b617ba65dc2…`](https://stellar.expert/explorer/testnet/tx/93048b617ba65dc22fa8a9587b41d3247d9a4f96e86c4ae9646d09c4b4c9abf2) |
| Checker E (simulated) answered NO, with a location reading good to 7 m. | [`8904d5999da27af8…`](https://stellar.expert/explorer/testnet/tx/8904d5999da27af83ed53fd0c65b104648d005bf20f113e586de06711ba2fcda) |
| Checker B (simulated) answered NO, with a location reading good to 14 m. | [`fdc372644f27a0f6…`](https://stellar.expert/explorer/testnet/tx/fdc372644f27a0f6507f8cdad7d4d9bc550b2f1dce94735a2343314acc29fe05) |
| The answer is NO. It is saved on Stellar. | [`fdc372644f27a0f6…`](https://stellar.expert/explorer/testnet/tx/fdc372644f27a0f6507f8cdad7d4d9bc550b2f1dce94735a2343314acc29fe05) |
| Checker E (simulated) was paid 0.90 tUSDC. | [`fdc372644f27a0f6…`](https://stellar.expert/explorer/testnet/tx/fdc372644f27a0f6507f8cdad7d4d9bc550b2f1dce94735a2343314acc29fe05) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`fdc372644f27a0f6…`](https://stellar.expert/explorer/testnet/tx/fdc372644f27a0f6507f8cdad7d4d9bc550b2f1dce94735a2343314acc29fe05) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4705.00 | 4703.00 |
| checkerAWallet | 864.2333333 | 864.2333333 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 915.9999999 | 916.8999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 897.0333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 873.9000001 | 873.9000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 883.3666666 | 884.2666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 903.6666666 |
| checkerFDeposit | 90.00 | 90.00 |
| checkerGWallet | 886.7000001 | 886.7000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 15.60 | 15.80 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1142.60 | 1142.80 |

## location: passed

Check `6a212d706cb662f1996d10b23b62861fe861d75f9e863285b2619a232b699e3a`, final state **Final**, 175s, started 2026-12-25T20:53:34.451Z.

- check 6a212d706cb662f1996d10b23b62861fe861d75f9e863285b2619a232b699e3a
- OK: the place and its radius are part of the check (and of the hash of the question)
- OK: both readings were near the place (Checker E (simulated): 39 m, good to 24 m; Checker B (simulated): 58 m, good to 18 m)
- first check 3203ab954e3a693bb7b34be014a6c50f8f2882470a888bc4f9d2100fdc68f98c (both near)
- Checker F (simulated) was told to report a location far from the place
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker E (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code A42GHB: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 2UU58E: present)
- OK: Checker F (simulated)'s answer could not be opened (the contract refused its faraway location), so it was charged 5.00 tUSDC, the same as one who hid its answer
- OK: the two answers that count both came from near the place

| Step | Transaction |
|---|---|
| create_check (requester), photo must be taken within 150 m of the place | [`3545a48c0feb6d60…`](https://stellar.expert/explorer/testnet/tx/3545a48c0feb6d602466dc0ca5a96f9df3c4cabb4bcef6f1e58e5d393e0fbf55) |
| create_check (requester), second check | [`8acbd42fd37e8835…`](https://stellar.expert/explorer/testnet/tx/8acbd42fd37e8835a62f9cc256a4f702b72f6658da613ef4e64195d24eb53d27) |
| Checker F (simulated) was picked, with its stake at risk. | [`8acbd42fd37e8835…`](https://stellar.expert/explorer/testnet/tx/8acbd42fd37e8835a62f9cc256a4f702b72f6658da613ef4e64195d24eb53d27) |
| Checker C (simulated) was picked, with its stake at risk. | [`8acbd42fd37e8835…`](https://stellar.expert/explorer/testnet/tx/8acbd42fd37e8835a62f9cc256a4f702b72f6658da613ef4e64195d24eb53d27) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`a5fd2ba97aa0f3fd…`](https://stellar.expert/explorer/testnet/tx/a5fd2ba97aa0f3fd0f6c52d46a97be1ede91359c1c85c6f1d77641ba11540cdd) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`514d91e96a2e017b…`](https://stellar.expert/explorer/testnet/tx/514d91e96a2e017bb1bf79d9e1bf47bd006887389c99edbb35730d0e3e001142) |
| Both answers are sealed. The checkers can now open them. | [`514d91e96a2e017b…`](https://stellar.expert/explorer/testnet/tx/514d91e96a2e017bb1bf79d9e1bf47bd006887389c99edbb35730d0e3e001142) |
| Checker C (simulated) answered YES, with a location reading good to 14 m. | [`78f9a122cf690467…`](https://stellar.expert/explorer/testnet/tx/78f9a122cf690467a1515cc3ba37a40174bbf6f991242c9c74b51c8b16a0008b) |
| Checker F (simulated) sealed an answer and never opened it. It was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty. | [`a19923eebde97f29…`](https://stellar.expert/explorer/testnet/tx/a19923eebde97f292deac391fa60b0f64a99442acf37bf54a34fabfe1ca9e9f0) |
| Checker E (simulated) was picked to give one more answer, in the open. | [`a19923eebde97f29…`](https://stellar.expert/explorer/testnet/tx/a19923eebde97f292deac391fa60b0f64a99442acf37bf54a34fabfe1ca9e9f0) |
| Checker E (simulated) answered YES in the open, with a location reading good to 15 m. | [`3f952b3d12bfc924…`](https://stellar.expert/explorer/testnet/tx/3f952b3d12bfc9245d4127a99e3201e0fd7c7e2f7f65f65de0a96508580ca8a4) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`3f952b3d12bfc924…`](https://stellar.expert/explorer/testnet/tx/3f952b3d12bfc9245d4127a99e3201e0fd7c7e2f7f65f65de0a96508580ca8a4) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`3f952b3d12bfc924…`](https://stellar.expert/explorer/testnet/tx/3f952b3d12bfc9245d4127a99e3201e0fd7c7e2f7f65f65de0a96508580ca8a4) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`3f952b3d12bfc924…`](https://stellar.expert/explorer/testnet/tx/3f952b3d12bfc9245d4127a99e3201e0fd7c7e2f7f65f65de0a96508580ca8a4) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4703.00 | 4699.00 |
| checkerAWallet | 864.2333333 | 864.2333333 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 916.8999999 | 917.7999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 897.0333334 | 900.4333334 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 873.9000001 | 873.9000001 |
| checkerDDeposit | 100.00 | 100.00 |
| checkerEWallet | 884.2666666 | 888.5666666 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 903.6666666 |
| checkerFDeposit | 90.00 | 85.00 |
| checkerGWallet | 886.7000001 | 886.7000001 |
| checkerGDeposit | 85.00 | 85.00 |
| protocolFees | 15.80 | 16.20 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1142.80 | 1138.20 |

## appeal: passed

Check `bd3df34938dec8e4a5b047a06e34a42d70fc1874b59cbeb3664a7c4304e16d6c`, final state **Final**, 106s, started 2026-12-25T20:56:34.832Z.

- check bd3df34938dec8e4a5b047a06e34a42d70fc1874b59cbeb3664a7c4304e16d6c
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
| create_check (requester) | [`6f7ccb8ba91aa777…`](https://stellar.expert/explorer/testnet/tx/6f7ccb8ba91aa7777c391959bc72379d2a6720b2f4d15d6bf092aa3e397cc197) |
| open_appeal (the requester puts up the bond: 6.00 tUSDC) | [`5f05ca6e28e41360…`](https://stellar.expert/explorer/testnet/tx/5f05ca6e28e413606df50f1811cff110bf92e47cd125fa68cdca7a34658f6fe8) |
| Checker D (simulated) was picked, with its stake at risk. | [`6f7ccb8ba91aa777…`](https://stellar.expert/explorer/testnet/tx/6f7ccb8ba91aa7777c391959bc72379d2a6720b2f4d15d6bf092aa3e397cc197) |
| Checker G (simulated) was picked, with its stake at risk. | [`6f7ccb8ba91aa777…`](https://stellar.expert/explorer/testnet/tx/6f7ccb8ba91aa7777c391959bc72379d2a6720b2f4d15d6bf092aa3e397cc197) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`bbdaa1ee07eb14fb…`](https://stellar.expert/explorer/testnet/tx/bbdaa1ee07eb14fbffc2479f7d55fff6fa39cfadfef04b2021067059f0566a50) |
| Checker G (simulated) sent a sealed answer. Nobody can read it yet. | [`128e6de1c2ebad73…`](https://stellar.expert/explorer/testnet/tx/128e6de1c2ebad73f21c4aefb92883140fd8ab82d34088fd7f8040004ba32cb4) |
| Both answers are sealed. The checkers can now open them. | [`128e6de1c2ebad73…`](https://stellar.expert/explorer/testnet/tx/128e6de1c2ebad73f21c4aefb92883140fd8ab82d34088fd7f8040004ba32cb4) |
| Checker G (simulated) answered YES, with a location reading good to 12 m. | [`f8a024cb8bed97c4…`](https://stellar.expert/explorer/testnet/tx/f8a024cb8bed97c49e1e647b63b8a8ec697e5b84993e55903438de6159c19a1a) |
| Checker D (simulated) answered YES, with a location reading good to 12 m. | [`050d7dcd7dafa449…`](https://stellar.expert/explorer/testnet/tx/050d7dcd7dafa4499883f8d4378c4e81381b01e9369e4efaac6bba45f1adc017) |
| The answer is YES. It is saved on Stellar. | [`050d7dcd7dafa449…`](https://stellar.expert/explorer/testnet/tx/050d7dcd7dafa4499883f8d4378c4e81381b01e9369e4efaac6bba45f1adc017) |
| Checker D (simulated) was paid 0.90 tUSDC. | [`050d7dcd7dafa449…`](https://stellar.expert/explorer/testnet/tx/050d7dcd7dafa4499883f8d4378c4e81381b01e9369e4efaac6bba45f1adc017) |
| Checker G (simulated) was paid 0.90 tUSDC. | [`050d7dcd7dafa449…`](https://stellar.expert/explorer/testnet/tx/050d7dcd7dafa4499883f8d4378c4e81381b01e9369e4efaac6bba45f1adc017) |
| The requester appealed. A bond of 6.00 tUSDC is locked and a panel of fresh checkers will decide. | [`5f05ca6e28e41360…`](https://stellar.expert/explorer/testnet/tx/5f05ca6e28e413606df50f1811cff110bf92e47cd125fa68cdca7a34658f6fe8) |
| Checker D (simulated) gave the answer the appeal panel overturned. It lost 5.00 tUSDC of its stake. | [`2d58b5db9e049043…`](https://stellar.expert/explorer/testnet/tx/2d58b5db9e0490432f8fdf817e4a5742030ebee4f5c2821ddfc94def693b0bd7) |
| Checker G (simulated) gave the answer the appeal panel overturned. It lost 5.00 tUSDC of its stake. | [`2d58b5db9e049043…`](https://stellar.expert/explorer/testnet/tx/2d58b5db9e0490432f8fdf817e4a5742030ebee4f5c2821ddfc94def693b0bd7) |
| The hold period ended and the checkers' stakes were released. | [`2d58b5db9e049043…`](https://stellar.expert/explorer/testnet/tx/2d58b5db9e0490432f8fdf817e4a5742030ebee4f5c2821ddfc94def693b0bd7) |
| The panel overturned the answer: it is now NO. The checkers on the wrong side lost half their stake, 10.00 tUSDC of it went to the panel. The bond was returned. | [`2d58b5db9e049043…`](https://stellar.expert/explorer/testnet/tx/2d58b5db9e0490432f8fdf817e4a5742030ebee4f5c2821ddfc94def693b0bd7) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4699.00 | 4697.00 |
| checkerAWallet | 864.2333333 | 867.5666666 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 917.7999999 | 917.7999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 900.4333334 | 903.7666667 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 873.9000001 | 874.8000001 |
| checkerDDeposit | 100.00 | 95.00 |
| checkerEWallet | 888.5666666 | 891.90 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 903.6666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 886.7000001 | 887.6000001 |
| checkerGDeposit | 85.00 | 80.00 |
| protocolFees | 16.20 | 16.40 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1138.20 | 1128.40 |

## x402: passed

Check `a11dd71dcb9b98800643f2062228bb03566268ae079391dd164bb63dfaa235a8`, final state **Final**, 73s, started 2026-12-25T20:58:26.993Z.

- check a11dd71dcb9b98800643f2062228bb03566268ae079391dd164bb63dfaa235a8
- a new testnet agent account GAXR3LVLWPURYQ4N6OLHVIVMOZJDYQPG3UOB75C7KR5DFLGICC7VUVGG with 1000.00 tUSDC; the gateway is GBXSCU6IERBMQYWPLL37CE4WXAR7Z7U65JJL3SQADSXJE36A3RBNU6CT
- OK: a request that cannot be served (no consent) is refused with 400 before any price is named
- OK: asking without paying is answered 402, with the price in the PAYMENT-REQUIRED header
- OK: the price is the stock x402 'exact' scheme: 2.00 tUSDC of the test token to the gateway account
- OK: the stock x402 client paid and got the check back in the same call (HTTP 200)
- OK: the PAYMENT-RESPONSE header is a settlement receipt naming the agent as payer
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker F (simulated), Checker E (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker F (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code HZGTR2: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code JG3287: present)
- OK: on chain the gateway signed as requester and the agent is named beneficiary, so refunds and appeals go to the agent
- OK: the agent paid exactly the fee, 2.00 tUSDC, and nothing else (down 2.00 tUSDC)
- OK: the gateway is back where it started: it fronted 2.00 tUSDC and was repaid it (2000.00 tUSDC then 2000.00 tUSDC)

| Step | Transaction |
|---|---|
| x402 settlement: the agent's payment of the fee to the gateway | [`3c38ffe8044d711a…`](https://stellar.expert/explorer/testnet/tx/3c38ffe8044d711a6930e1c04414bc769c24a4373e55acb7cfe82cdb49b95e6b) |
| create_check (signed by the gateway, which fronted the fee) | [`86a33428aaae6fbb…`](https://stellar.expert/explorer/testnet/tx/86a33428aaae6fbb14e687658fa23bdf058c68e2bc4a4d3bbb6996af3ccc90d2) |
| Checker F (simulated) was picked, with its stake at risk. | [`86a33428aaae6fbb…`](https://stellar.expert/explorer/testnet/tx/86a33428aaae6fbb14e687658fa23bdf058c68e2bc4a4d3bbb6996af3ccc90d2) |
| Checker E (simulated) was picked, with its stake at risk. | [`86a33428aaae6fbb…`](https://stellar.expert/explorer/testnet/tx/86a33428aaae6fbb14e687658fa23bdf058c68e2bc4a4d3bbb6996af3ccc90d2) |
| Checker F (simulated) sent a sealed answer. Nobody can read it yet. | [`de944f7d47bc661e…`](https://stellar.expert/explorer/testnet/tx/de944f7d47bc661e3539bf6a5068bbdd7d99738a31f5de92a1f8ebdeea0099d8) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`4d3f131cd925b64a…`](https://stellar.expert/explorer/testnet/tx/4d3f131cd925b64abd6f60ce5ffe0e0850d63e5eb647f9658aadb9f491f14d1a) |
| Both answers are sealed. The checkers can now open them. | [`4d3f131cd925b64a…`](https://stellar.expert/explorer/testnet/tx/4d3f131cd925b64abd6f60ce5ffe0e0850d63e5eb647f9658aadb9f491f14d1a) |
| Checker E (simulated) answered YES, with a location reading good to 25 m. | [`71fb7cb46f6548da…`](https://stellar.expert/explorer/testnet/tx/71fb7cb46f6548da3aa048d588dce629d83fe36ded23b112a6f0a42c820aff94) |
| Checker F (simulated) answered YES, with a location reading good to 23 m. | [`c8a6a9a659cc59a1…`](https://stellar.expert/explorer/testnet/tx/c8a6a9a659cc59a1e3e91a3d61f81cf831d91089c390f60117a7e6cf50aa6706) |
| The answer is YES. It is saved on Stellar. | [`c8a6a9a659cc59a1…`](https://stellar.expert/explorer/testnet/tx/c8a6a9a659cc59a1e3e91a3d61f81cf831d91089c390f60117a7e6cf50aa6706) |
| Checker F (simulated) was paid 0.90 tUSDC. | [`c8a6a9a659cc59a1…`](https://stellar.expert/explorer/testnet/tx/c8a6a9a659cc59a1e3e91a3d61f81cf831d91089c390f60117a7e6cf50aa6706) |
| Checker E (simulated) was paid 0.90 tUSDC. | [`c8a6a9a659cc59a1…`](https://stellar.expert/explorer/testnet/tx/c8a6a9a659cc59a1e3e91a3d61f81cf831d91089c390f60117a7e6cf50aa6706) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4697.00 | 4697.00 |
| checkerAWallet | 867.5666666 | 867.5666666 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 917.7999999 | 917.7999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 903.7666667 | 903.7666667 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 874.8000001 | 874.8000001 |
| checkerDDeposit | 95.00 | 95.00 |
| checkerEWallet | 891.90 | 892.80 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 903.6666666 | 904.5666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 887.6000001 | 887.6000001 |
| checkerGDeposit | 80.00 | 80.00 |
| protocolFees | 16.40 | 16.60 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1128.40 | 1128.60 |

## liar-repeat-1: passed

Check `5d2274f118ae855ef59e879639919cb02c44b11e379dcab5c7793eb15efbf277`, final state **Final**, 78s, started 2026-12-25T20:59:45.638Z.

- check 5d2274f118ae855ef59e879639919cb02c44b11e379dcab5c7793eb15efbf277
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker E (simulated), Checker B (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 5ZZR47: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code BRMABG: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 8RBSRN: present)
- OK: the checker who lied (Checker D (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`52a36ff6568321c2…`](https://stellar.expert/explorer/testnet/tx/52a36ff6568321c23f9ebde74c041e73f23ded2c5204ebd7b33eefbdd797aebf) |
| Checker D (simulated) was picked, with its stake at risk. | [`52a36ff6568321c2…`](https://stellar.expert/explorer/testnet/tx/52a36ff6568321c23f9ebde74c041e73f23ded2c5204ebd7b33eefbdd797aebf) |
| Checker E (simulated) was picked, with its stake at risk. | [`52a36ff6568321c2…`](https://stellar.expert/explorer/testnet/tx/52a36ff6568321c23f9ebde74c041e73f23ded2c5204ebd7b33eefbdd797aebf) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`c310e7e4aaa82e8e…`](https://stellar.expert/explorer/testnet/tx/c310e7e4aaa82e8efb4d1a3d71083f80e722a72bc9c2a599f894c8c60c4869b5) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`7beca36bcc7c4b2c…`](https://stellar.expert/explorer/testnet/tx/7beca36bcc7c4b2c08771f7f41974c9d0a7b6674ca182cfdfbbf95b68ca56c99) |
| Both answers are sealed. The checkers can now open them. | [`7beca36bcc7c4b2c…`](https://stellar.expert/explorer/testnet/tx/7beca36bcc7c4b2c08771f7f41974c9d0a7b6674ca182cfdfbbf95b68ca56c99) |
| Checker E (simulated) answered YES, with a location reading good to 12 m. | [`8f48e3b2efbaecb4…`](https://stellar.expert/explorer/testnet/tx/8f48e3b2efbaecb4d96ea26560875c3d3ea53db8b9745320c971a64d6227f44c) |
| Checker D (simulated) answered NO, with a location reading good to 21 m. | [`b0ae339bbb9b3637…`](https://stellar.expert/explorer/testnet/tx/b0ae339bbb9b363739aa601509387b46ed3dca276e458d9e7bc8365b20793ab8) |
| Checker B (simulated) was picked to give one more answer, in the open. | [`b0ae339bbb9b3637…`](https://stellar.expert/explorer/testnet/tx/b0ae339bbb9b363739aa601509387b46ed3dca276e458d9e7bc8365b20793ab8) |
| Checker B (simulated) answered YES in the open, with a location reading good to 19 m. | [`ebfd549c7471cfdf…`](https://stellar.expert/explorer/testnet/tx/ebfd549c7471cfdf242ae7dd02eebbcb5e85f34d27a2cf8cc45eba7a8a32444c) |
| Checker D (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`ebfd549c7471cfdf…`](https://stellar.expert/explorer/testnet/tx/ebfd549c7471cfdf242ae7dd02eebbcb5e85f34d27a2cf8cc45eba7a8a32444c) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`ebfd549c7471cfdf…`](https://stellar.expert/explorer/testnet/tx/ebfd549c7471cfdf242ae7dd02eebbcb5e85f34d27a2cf8cc45eba7a8a32444c) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`ebfd549c7471cfdf…`](https://stellar.expert/explorer/testnet/tx/ebfd549c7471cfdf242ae7dd02eebbcb5e85f34d27a2cf8cc45eba7a8a32444c) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`ebfd549c7471cfdf…`](https://stellar.expert/explorer/testnet/tx/ebfd549c7471cfdf242ae7dd02eebbcb5e85f34d27a2cf8cc45eba7a8a32444c) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4697.00 | 4695.00 |
| checkerAWallet | 867.5666666 | 867.5666666 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 917.7999999 | 921.1999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 903.7666667 | 903.7666667 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 874.8000001 | 874.8000001 |
| checkerDDeposit | 95.00 | 90.00 |
| checkerEWallet | 892.80 | 896.20 |
| checkerEDeposit | 90.00 | 90.00 |
| checkerFWallet | 904.5666666 | 904.5666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 887.6000001 | 887.6000001 |
| checkerGDeposit | 80.00 | 80.00 |
| protocolFees | 16.60 | 16.80 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1128.60 | 1123.80 |

## liar-repeat-2: passed

Check `ce686a0ea4b6a161d3e1a270b5e95bd535da62f2a30eaf2175afc375515e31c9`, final state **Final**, 75s, started 2026-12-25T21:01:12.279Z.

- check ce686a0ea4b6a161d3e1a270b5e95bd535da62f2a30eaf2175afc375515e31c9
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker G (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code R45RZC: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code B2BT82: present)
- OK: Checker G (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code YPS6YQ: present)
- OK: the checker who lied (Checker E (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`ce4802c311764a8d…`](https://stellar.expert/explorer/testnet/tx/ce4802c311764a8de293772af68b5d9a41ee6cf080b3710f4dc441e5f7b5599d) |
| Checker E (simulated) was picked, with its stake at risk. | [`ce4802c311764a8d…`](https://stellar.expert/explorer/testnet/tx/ce4802c311764a8de293772af68b5d9a41ee6cf080b3710f4dc441e5f7b5599d) |
| Checker B (simulated) was picked, with its stake at risk. | [`ce4802c311764a8d…`](https://stellar.expert/explorer/testnet/tx/ce4802c311764a8de293772af68b5d9a41ee6cf080b3710f4dc441e5f7b5599d) |
| Checker E (simulated) sent a sealed answer. Nobody can read it yet. | [`9a171410c8e34140…`](https://stellar.expert/explorer/testnet/tx/9a171410c8e341406a69b74b9b8d595aacb07a6c712420f20d851423bef7bd62) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`0533c6e856483c9a…`](https://stellar.expert/explorer/testnet/tx/0533c6e856483c9ac6adc83a679b1e76e60e7c7d6022ef1f18b32a7c0c9fa304) |
| Both answers are sealed. The checkers can now open them. | [`0533c6e856483c9a…`](https://stellar.expert/explorer/testnet/tx/0533c6e856483c9ac6adc83a679b1e76e60e7c7d6022ef1f18b32a7c0c9fa304) |
| Checker E (simulated) answered NO, with a location reading good to 16 m. | [`63edd03db0b324e9…`](https://stellar.expert/explorer/testnet/tx/63edd03db0b324e979cadf3c03f97dd226ba5a8d650b97dcc49a86b18599fa77) |
| Checker B (simulated) answered YES, with a location reading good to 17 m. | [`f2f3c429f7042621…`](https://stellar.expert/explorer/testnet/tx/f2f3c429f70426219c49bbef944ba4e70ea5b416446f655cdd5fdf43c8724f26) |
| Checker G (simulated) was picked to give one more answer, in the open. | [`f2f3c429f7042621…`](https://stellar.expert/explorer/testnet/tx/f2f3c429f70426219c49bbef944ba4e70ea5b416446f655cdd5fdf43c8724f26) |
| Checker G (simulated) answered YES in the open, with a location reading good to 21 m. | [`287f3d57ea808af7…`](https://stellar.expert/explorer/testnet/tx/287f3d57ea808af75d884433b0a5bc0168d96834a6975da747a05f80a3f6d69d) |
| Checker E (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`287f3d57ea808af7…`](https://stellar.expert/explorer/testnet/tx/287f3d57ea808af75d884433b0a5bc0168d96834a6975da747a05f80a3f6d69d) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`287f3d57ea808af7…`](https://stellar.expert/explorer/testnet/tx/287f3d57ea808af75d884433b0a5bc0168d96834a6975da747a05f80a3f6d69d) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`287f3d57ea808af7…`](https://stellar.expert/explorer/testnet/tx/287f3d57ea808af75d884433b0a5bc0168d96834a6975da747a05f80a3f6d69d) |
| Checker G (simulated) was paid 3.40 tUSDC. | [`287f3d57ea808af7…`](https://stellar.expert/explorer/testnet/tx/287f3d57ea808af75d884433b0a5bc0168d96834a6975da747a05f80a3f6d69d) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4695.00 | 4693.00 |
| checkerAWallet | 867.5666666 | 867.5666666 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 921.1999999 | 924.5999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 903.7666667 | 903.7666667 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 874.8000001 | 874.8000001 |
| checkerDDeposit | 90.00 | 90.00 |
| checkerEWallet | 896.20 | 896.20 |
| checkerEDeposit | 90.00 | 85.00 |
| checkerFWallet | 904.5666666 | 904.5666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 887.6000001 | 891.0000001 |
| checkerGDeposit | 80.00 | 80.00 |
| protocolFees | 16.80 | 17.00 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1123.80 | 1119.00 |

## liar-repeat-3: passed

Check `56a3eeac13975c6952c6edadf4268d612bfef7ddae525e1128f9cfa480511eb5`, final state **Final**, 78s, started 2026-12-25T21:02:31.565Z.

- check 56a3eeac13975c6952c6edadf4268d612bfef7ddae525e1128f9cfa480511eb5
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker A (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 7C6CVF: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code GYKM3U: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 4TQ5PR: present)
- OK: the checker who lied (Checker D (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`f93b51f1641bc5f7…`](https://stellar.expert/explorer/testnet/tx/f93b51f1641bc5f7f1bf9461a2abd9091ac5992dd7019c88bed7a525cbaa8db0) |
| Checker D (simulated) was picked, with its stake at risk. | [`f93b51f1641bc5f7…`](https://stellar.expert/explorer/testnet/tx/f93b51f1641bc5f7f1bf9461a2abd9091ac5992dd7019c88bed7a525cbaa8db0) |
| Checker C (simulated) was picked, with its stake at risk. | [`f93b51f1641bc5f7…`](https://stellar.expert/explorer/testnet/tx/f93b51f1641bc5f7f1bf9461a2abd9091ac5992dd7019c88bed7a525cbaa8db0) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`b4855b0479920dbf…`](https://stellar.expert/explorer/testnet/tx/b4855b0479920dbfa1af5de1c8e2232b639f7afca35b5581a457da02d123bd90) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`3dbb3ef5570eb60e…`](https://stellar.expert/explorer/testnet/tx/3dbb3ef5570eb60eb734b389bc5d728973cb3eb9a2176da5e2ae16d6ee2570e7) |
| Both answers are sealed. The checkers can now open them. | [`3dbb3ef5570eb60e…`](https://stellar.expert/explorer/testnet/tx/3dbb3ef5570eb60eb734b389bc5d728973cb3eb9a2176da5e2ae16d6ee2570e7) |
| Checker D (simulated) answered NO, with a location reading good to 7 m. | [`43e8ceac1a31a29f…`](https://stellar.expert/explorer/testnet/tx/43e8ceac1a31a29f0e7c3a8b5dd4cbdd34c1f9bc4704f5a8ad6ed5ff73a891ea) |
| Checker C (simulated) answered YES, with a location reading good to 18 m. | [`d943c2fe29a4af95…`](https://stellar.expert/explorer/testnet/tx/d943c2fe29a4af95dd114b378985024a1cbb1ec1c95bd1c3db18ed0b2cfb5867) |
| Checker A (simulated) was picked to give one more answer, in the open. | [`d943c2fe29a4af95…`](https://stellar.expert/explorer/testnet/tx/d943c2fe29a4af95dd114b378985024a1cbb1ec1c95bd1c3db18ed0b2cfb5867) |
| Checker A (simulated) answered YES in the open, with a location reading good to 15 m. | [`019c53eb648bb2ef…`](https://stellar.expert/explorer/testnet/tx/019c53eb648bb2ef0f1768c644b905cfa1be9c62a46861e78830d7f70c8a722e) |
| Checker D (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`019c53eb648bb2ef…`](https://stellar.expert/explorer/testnet/tx/019c53eb648bb2ef0f1768c644b905cfa1be9c62a46861e78830d7f70c8a722e) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`019c53eb648bb2ef…`](https://stellar.expert/explorer/testnet/tx/019c53eb648bb2ef0f1768c644b905cfa1be9c62a46861e78830d7f70c8a722e) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`019c53eb648bb2ef…`](https://stellar.expert/explorer/testnet/tx/019c53eb648bb2ef0f1768c644b905cfa1be9c62a46861e78830d7f70c8a722e) |
| Checker A (simulated) was paid 3.40 tUSDC. | [`019c53eb648bb2ef…`](https://stellar.expert/explorer/testnet/tx/019c53eb648bb2ef0f1768c644b905cfa1be9c62a46861e78830d7f70c8a722e) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4693.00 | 4691.00 |
| checkerAWallet | 867.5666666 | 870.9666666 |
| checkerADeposit | 55.00 | 55.00 |
| checkerBWallet | 924.5999999 | 924.5999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 903.7666667 | 907.1666667 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 874.8000001 | 874.8000001 |
| checkerDDeposit | 90.00 | 85.00 |
| checkerEWallet | 896.20 | 896.20 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 904.5666666 | 904.5666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 891.0000001 | 891.0000001 |
| checkerGDeposit | 80.00 | 80.00 |
| protocolFees | 17.00 | 17.20 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1119.00 | 1114.20 |

## liar-repeat-4: passed

Check `35c3def8f10cdf6b5c5d68abab4a1e73b5cd64e686c8d9b63b96ec1d1d2f31ed`, final state **Final**, 88s, started 2026-12-25T21:03:55.775Z.

- check 35c3def8f10cdf6b5c5d68abab4a1e73b5cd64e686c8d9b63b96ec1d1d2f31ed
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker D (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code NP5BLP: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 3HF92C: present)
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code SRHCCZ: present)
- OK: the checker who lied (Checker A (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`99afb447d2fa9e2a…`](https://stellar.expert/explorer/testnet/tx/99afb447d2fa9e2a239f494bd429057c82be0fbdb9c2358e7ac1e48d3f1047bc) |
| Checker A (simulated) was picked, with its stake at risk. | [`99afb447d2fa9e2a…`](https://stellar.expert/explorer/testnet/tx/99afb447d2fa9e2a239f494bd429057c82be0fbdb9c2358e7ac1e48d3f1047bc) |
| Checker B (simulated) was picked, with its stake at risk. | [`99afb447d2fa9e2a…`](https://stellar.expert/explorer/testnet/tx/99afb447d2fa9e2a239f494bd429057c82be0fbdb9c2358e7ac1e48d3f1047bc) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`255274550f598d3c…`](https://stellar.expert/explorer/testnet/tx/255274550f598d3cb80f70a86128432fd462bd0ce7a09de9b25251b47780e8cf) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`0d156c0102033e10…`](https://stellar.expert/explorer/testnet/tx/0d156c0102033e10160b75af29226de364f5194768e3c1e7ee4f0f0872add43e) |
| Both answers are sealed. The checkers can now open them. | [`0d156c0102033e10…`](https://stellar.expert/explorer/testnet/tx/0d156c0102033e10160b75af29226de364f5194768e3c1e7ee4f0f0872add43e) |
| Checker A (simulated) answered NO, with a location reading good to 19 m. | [`a39bba95323ca139…`](https://stellar.expert/explorer/testnet/tx/a39bba95323ca13960835773c66677b1f367ebbd7cd583f8f711012ac3bdc90f) |
| Checker B (simulated) answered YES, with a location reading good to 16 m. | [`b2a4b0cf8b4d907f…`](https://stellar.expert/explorer/testnet/tx/b2a4b0cf8b4d907fcda014f3c04f633d30084c366c27b5f32f39187a4257f9e4) |
| Checker D (simulated) was picked to give one more answer, in the open. | [`b2a4b0cf8b4d907f…`](https://stellar.expert/explorer/testnet/tx/b2a4b0cf8b4d907fcda014f3c04f633d30084c366c27b5f32f39187a4257f9e4) |
| Checker D (simulated) answered YES in the open, with a location reading good to 24 m. | [`bdb75c8c9149cf6e…`](https://stellar.expert/explorer/testnet/tx/bdb75c8c9149cf6ea3a8e4c97351f4e23fb472fa5530ee5c7d56a77fc874c589) |
| Checker A (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`bdb75c8c9149cf6e…`](https://stellar.expert/explorer/testnet/tx/bdb75c8c9149cf6ea3a8e4c97351f4e23fb472fa5530ee5c7d56a77fc874c589) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`bdb75c8c9149cf6e…`](https://stellar.expert/explorer/testnet/tx/bdb75c8c9149cf6ea3a8e4c97351f4e23fb472fa5530ee5c7d56a77fc874c589) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`bdb75c8c9149cf6e…`](https://stellar.expert/explorer/testnet/tx/bdb75c8c9149cf6ea3a8e4c97351f4e23fb472fa5530ee5c7d56a77fc874c589) |
| Checker D (simulated) was paid 3.40 tUSDC. | [`bdb75c8c9149cf6e…`](https://stellar.expert/explorer/testnet/tx/bdb75c8c9149cf6ea3a8e4c97351f4e23fb472fa5530ee5c7d56a77fc874c589) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4691.00 | 4689.00 |
| checkerAWallet | 870.9666666 | 870.9666666 |
| checkerADeposit | 55.00 | 50.00 |
| checkerBWallet | 924.5999999 | 927.9999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 907.1666667 | 907.1666667 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 874.8000001 | 878.2000001 |
| checkerDDeposit | 85.00 | 85.00 |
| checkerEWallet | 896.20 | 896.20 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 904.5666666 | 904.5666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 891.0000001 | 891.0000001 |
| checkerGDeposit | 80.00 | 80.00 |
| protocolFees | 17.20 | 17.40 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1114.20 | 1109.40 |

## liar-repeat-5: passed

Check `3cf4dc454ab2c29075ae2193121716bdf81cca29187118f9ed77cc63bef38ed7`, final state **Final**, 70s, started 2026-12-25T21:05:28.139Z.

- check 3cf4dc454ab2c29075ae2193121716bdf81cca29187118f9ed77cc63bef38ed7
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker E (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code VVEHMM: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 77E3LC: present)
- OK: Checker E (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code CGWLDP: present)
- OK: the checker who lied (Checker A (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`e1dafd3253a6aa6d…`](https://stellar.expert/explorer/testnet/tx/e1dafd3253a6aa6dbbd30b4044179426dc7dc91ac1da0fe94030472bc6b35e3f) |
| Checker A (simulated) was picked, with its stake at risk. | [`e1dafd3253a6aa6d…`](https://stellar.expert/explorer/testnet/tx/e1dafd3253a6aa6dbbd30b4044179426dc7dc91ac1da0fe94030472bc6b35e3f) |
| Checker C (simulated) was picked, with its stake at risk. | [`e1dafd3253a6aa6d…`](https://stellar.expert/explorer/testnet/tx/e1dafd3253a6aa6dbbd30b4044179426dc7dc91ac1da0fe94030472bc6b35e3f) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`97315f97d3cc9ae5…`](https://stellar.expert/explorer/testnet/tx/97315f97d3cc9ae5d2e39bba59746bd95b0cf407614f8790248723c9cade315f) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`37bb29eeaba9a1d0…`](https://stellar.expert/explorer/testnet/tx/37bb29eeaba9a1d022c1afb7461b3d12b29c786089abfc7681d91a8f965bc359) |
| Both answers are sealed. The checkers can now open them. | [`37bb29eeaba9a1d0…`](https://stellar.expert/explorer/testnet/tx/37bb29eeaba9a1d022c1afb7461b3d12b29c786089abfc7681d91a8f965bc359) |
| Checker A (simulated) answered NO, with a location reading good to 13 m. | [`f06b67152dd8ee86…`](https://stellar.expert/explorer/testnet/tx/f06b67152dd8ee862736ad5617f64cc161b7744564d9828157c980f98536b409) |
| Checker C (simulated) answered YES, with a location reading good to 18 m. | [`439fb774b1153a19…`](https://stellar.expert/explorer/testnet/tx/439fb774b1153a192a95f6dba76d0f3cc274c33e967fc135a871eb2542056856) |
| Checker E (simulated) was picked to give one more answer, in the open. | [`439fb774b1153a19…`](https://stellar.expert/explorer/testnet/tx/439fb774b1153a192a95f6dba76d0f3cc274c33e967fc135a871eb2542056856) |
| Checker E (simulated) answered YES in the open, with a location reading good to 7 m. | [`10411fa22f2b036c…`](https://stellar.expert/explorer/testnet/tx/10411fa22f2b036c9de22a0425e5964a1d9eb28af8ef9bda8636d223b38143e3) |
| Checker A (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`10411fa22f2b036c…`](https://stellar.expert/explorer/testnet/tx/10411fa22f2b036c9de22a0425e5964a1d9eb28af8ef9bda8636d223b38143e3) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`10411fa22f2b036c…`](https://stellar.expert/explorer/testnet/tx/10411fa22f2b036c9de22a0425e5964a1d9eb28af8ef9bda8636d223b38143e3) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`10411fa22f2b036c…`](https://stellar.expert/explorer/testnet/tx/10411fa22f2b036c9de22a0425e5964a1d9eb28af8ef9bda8636d223b38143e3) |
| Checker E (simulated) was paid 3.40 tUSDC. | [`10411fa22f2b036c…`](https://stellar.expert/explorer/testnet/tx/10411fa22f2b036c9de22a0425e5964a1d9eb28af8ef9bda8636d223b38143e3) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4689.00 | 4687.00 |
| checkerAWallet | 870.9666666 | 870.9666666 |
| checkerADeposit | 50.00 | 45.00 |
| checkerBWallet | 927.9999999 | 927.9999999 |
| checkerBDeposit | 88.00 | 88.00 |
| checkerCWallet | 907.1666667 | 910.5666667 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 878.2000001 | 878.2000001 |
| checkerDDeposit | 85.00 | 85.00 |
| checkerEWallet | 896.20 | 899.60 |
| checkerEDeposit | 85.00 | 85.00 |
| checkerFWallet | 904.5666666 | 904.5666666 |
| checkerFDeposit | 85.00 | 85.00 |
| checkerGWallet | 891.0000001 | 891.0000001 |
| checkerGDeposit | 80.00 | 80.00 |
| protocolFees | 17.40 | 17.60 |
| insurance | 145.00 | 145.00 |
| contractHolds | 1109.40 | 1104.60 |
