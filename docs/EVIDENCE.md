# Testnet evidence

Written 2026-12-25T12:58:50.244Z by `npm run evidence`. Stellar **testnet** only. Every scenario below ran against this contract and this code, and says when. The contract, the transactions and the balances are real. The checkers are simulated programs, except in the `people` scenario, where passkey accounts do what people's phones would do.

- Landed check contract: [`CC4M5IL57M2STNV357773VMV5YZY3BJXDPZDKY6FI7EHYH47O7KR6OY6`](https://stellar.expert/explorer/testnet/contract/CC4M5IL57M2STNV357773VMV5YZY3BJXDPZDKY6FI7EHYH47O7KR6OY6)
- Token (self-issued): `tUSDC` contract [`CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W`](https://stellar.expert/explorer/testnet/contract/CDHIAWSZ4Y2KRUEL37YUZDZZ6HFH6LKHOIZLGX544H34F3OMFE6EZM3W), issuer `GBTKQT3ISBMLNASRWFPW3A3LPBS2ZSMC5YG3VQCMY7ZXAVXVTRVJFXNC`
- Deploy transaction: [`7ea58010a22478eff189d73bcb16ad618d87cca476199a6ddd92c6ad3dcf52a7`](https://stellar.expert/explorer/testnet/tx/7ea58010a22478eff189d73bcb16ad618d87cca476199a6ddd92c6ad3dcf52a7)
- Contract WASM hash: `7499b4a59033597552c836362d5ada26f4c2df2a03ba66eb069b96a343ecb3ea`

## normal: passed

Check `255ebb8e2501cab9b30834c5d20d56fed6b9d29ee33208d74f26484ee3d71423`, final state **Final**, 48s, started 2026-12-25T12:13:54.741Z.

- check 255ebb8e2501cab9b30834c5d20d56fed6b9d29ee33208d74f26484ee3d71423
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker A (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 9XZC5Q: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code FJK2XN: present)
- OK: only the two picked checkers were needed

| Step | Transaction |
|---|---|
| create_check (requester) | [`f933cbecef47f74e…`](https://stellar.expert/explorer/testnet/tx/f933cbecef47f74e870370f4ce633b00903957ee4b29c0d1b83b9d7de004c7ea) |
| Checker B (simulated) was picked, with its stake at risk. | [`f933cbecef47f74e…`](https://stellar.expert/explorer/testnet/tx/f933cbecef47f74e870370f4ce633b00903957ee4b29c0d1b83b9d7de004c7ea) |
| Checker A (simulated) was picked, with its stake at risk. | [`f933cbecef47f74e…`](https://stellar.expert/explorer/testnet/tx/f933cbecef47f74e870370f4ce633b00903957ee4b29c0d1b83b9d7de004c7ea) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`44f35c5d3836405a…`](https://stellar.expert/explorer/testnet/tx/44f35c5d3836405ae0e546ab54ceddade7c8b4625c00db3d0ff70a662c848a95) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`f609deccba289089…`](https://stellar.expert/explorer/testnet/tx/f609deccba289089cefaa72f9d055649d2b8758c23a647f3ba1d561fefb5fcc2) |
| Both answers are sealed. The checkers can now open them. | [`f609deccba289089…`](https://stellar.expert/explorer/testnet/tx/f609deccba289089cefaa72f9d055649d2b8758c23a647f3ba1d561fefb5fcc2) |
| Checker A (simulated) answered NO. | [`571dc49c081b8999…`](https://stellar.expert/explorer/testnet/tx/571dc49c081b89992a6ee6136aa01fb2c8b0dcd6cbf9c031f68c97c28bf1b118) |
| Checker B (simulated) answered NO. | [`8ca40363742fb501…`](https://stellar.expert/explorer/testnet/tx/8ca40363742fb5016f79109613e6d45eef48944f040b53bfb234aa425e169150) |
| The answer is NO. It is saved on Stellar. | [`8ca40363742fb501…`](https://stellar.expert/explorer/testnet/tx/8ca40363742fb5016f79109613e6d45eef48944f040b53bfb234aa425e169150) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`8ca40363742fb501…`](https://stellar.expert/explorer/testnet/tx/8ca40363742fb5016f79109613e6d45eef48944f040b53bfb234aa425e169150) |
| Checker A (simulated) was paid 0.90 tUSDC. | [`8ca40363742fb501…`](https://stellar.expert/explorer/testnet/tx/8ca40363742fb5016f79109613e6d45eef48944f040b53bfb234aa425e169150) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4873.00 | 4871.00 |
| checkerAWallet | 852.40 | 853.30 |
| checkerADeposit | 100.00 | 100.00 |
| checkerBWallet | 917.30 | 918.20 |
| checkerBDeposit | 100.00 | 100.00 |
| checkerCWallet | 862.90 | 862.90 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 890.40 | 890.40 |
| checkerDDeposit | 100.00 | 100.00 |
| protocolFees | 0.00 | 0.20 |
| insurance | 0.00 | 0.00 |
| contractHolds | 400.00 | 400.20 |

## liar: passed

Check `504bb21e880d53f86215621a181e8a9016dc1f2469ed8898f899bcaa614abf18`, final state **Final**, 67s, started 2026-12-25T12:14:45.109Z.

- check 504bb21e880d53f86215621a181e8a9016dc1f2469ed8898f899bcaa614abf18
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker A (simulated), Checker C (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 86K9XP: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code G47FT5: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 8UPGGM: present)
- OK: the checker who lied (Checker B (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`5664ae14ac8b7f1f…`](https://stellar.expert/explorer/testnet/tx/5664ae14ac8b7f1fc1182dd685ce042523c0e20413f665d815b9efcf393e6c41) |
| Checker B (simulated) was picked, with its stake at risk. | [`5664ae14ac8b7f1f…`](https://stellar.expert/explorer/testnet/tx/5664ae14ac8b7f1fc1182dd685ce042523c0e20413f665d815b9efcf393e6c41) |
| Checker A (simulated) was picked, with its stake at risk. | [`5664ae14ac8b7f1f…`](https://stellar.expert/explorer/testnet/tx/5664ae14ac8b7f1fc1182dd685ce042523c0e20413f665d815b9efcf393e6c41) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`f98021972f4d4c7c…`](https://stellar.expert/explorer/testnet/tx/f98021972f4d4c7c450c9a1a43239c6bec9f1722522c8a78c2fe881ec095eb35) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`1201df354d42a686…`](https://stellar.expert/explorer/testnet/tx/1201df354d42a68659fac7480b29d27bf9ff2bfd59ad1d2d4a1640cff4ad7e4e) |
| Both answers are sealed. The checkers can now open them. | [`1201df354d42a686…`](https://stellar.expert/explorer/testnet/tx/1201df354d42a68659fac7480b29d27bf9ff2bfd59ad1d2d4a1640cff4ad7e4e) |
| Checker A (simulated) answered YES. | [`0a7b2ce565039f6e…`](https://stellar.expert/explorer/testnet/tx/0a7b2ce565039f6ed794d471bb148b3f0b489f7c2aacbabb8b704c2192809939) |
| Checker B (simulated) answered NO. | [`3a2bfffea7583c4d…`](https://stellar.expert/explorer/testnet/tx/3a2bfffea7583c4d74d11ec0635dd47d102092a74aa8a4a4019539a85e10e497) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`3a2bfffea7583c4d…`](https://stellar.expert/explorer/testnet/tx/3a2bfffea7583c4d74d11ec0635dd47d102092a74aa8a4a4019539a85e10e497) |
| Checker C (simulated) answered YES in the open. | [`4d89cccd593a8916…`](https://stellar.expert/explorer/testnet/tx/4d89cccd593a8916313a2cfa5de090e8a8f98d9e458cea622a923b1dfc02b858) |
| Checker B (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`4d89cccd593a8916…`](https://stellar.expert/explorer/testnet/tx/4d89cccd593a8916313a2cfa5de090e8a8f98d9e458cea622a923b1dfc02b858) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`4d89cccd593a8916…`](https://stellar.expert/explorer/testnet/tx/4d89cccd593a8916313a2cfa5de090e8a8f98d9e458cea622a923b1dfc02b858) |
| Checker A (simulated) was paid 3.40 tUSDC. | [`4d89cccd593a8916…`](https://stellar.expert/explorer/testnet/tx/4d89cccd593a8916313a2cfa5de090e8a8f98d9e458cea622a923b1dfc02b858) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`4d89cccd593a8916…`](https://stellar.expert/explorer/testnet/tx/4d89cccd593a8916313a2cfa5de090e8a8f98d9e458cea622a923b1dfc02b858) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4871.00 | 4869.00 |
| checkerAWallet | 853.30 | 856.70 |
| checkerADeposit | 100.00 | 100.00 |
| checkerBWallet | 918.20 | 918.20 |
| checkerBDeposit | 100.00 | 95.00 |
| checkerCWallet | 862.90 | 866.30 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 890.40 | 890.40 |
| checkerDDeposit | 100.00 | 100.00 |
| protocolFees | 0.20 | 0.40 |
| insurance | 0.00 | 0.00 |
| contractHolds | 400.20 | 395.40 |

## noshow: passed

Check `f107600ccb855d7e822a4d83829d8c3e8bbfebfa100327d81317e962270ce53b`, final state **Final**, 178s, started 2026-12-25T12:15:55.085Z.

- check f107600ccb855d7e822a4d83829d8c3e8bbfebfa100327d81317e962270ce53b
- waiting out the 120s the checkers have to seal
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker A (simulated), Checker D (simulated))
- OK: they shared 2.80 tUSDC: 1.40 tUSDC and 1.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 2EKWJ5: present)
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code BJLRNB: present)
- OK: the checker who stayed away (Checker B (simulated)) was charged 1.00 tUSDC
- OK: its replacement joined the sealed round, so the two answers stayed independent
- OK: the contract took it off duty in the same step, so it is not drawn for the next check either
- OK: Checker B (simulated) put itself back on duty afterwards

| Step | Transaction |
|---|---|
| create_check (requester) | [`94715ea034e330a3…`](https://stellar.expert/explorer/testnet/tx/94715ea034e330a3a1bd0fee1b8a49418ffdd930802acebfc5e576f5e8e7f61d) |
| Checker B (simulated) was picked, with its stake at risk. | [`94715ea034e330a3…`](https://stellar.expert/explorer/testnet/tx/94715ea034e330a3a1bd0fee1b8a49418ffdd930802acebfc5e576f5e8e7f61d) |
| Checker A (simulated) was picked, with its stake at risk. | [`94715ea034e330a3…`](https://stellar.expert/explorer/testnet/tx/94715ea034e330a3a1bd0fee1b8a49418ffdd930802acebfc5e576f5e8e7f61d) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`4b7691895eb6289c…`](https://stellar.expert/explorer/testnet/tx/4b7691895eb6289cc72f70a269cf2e10062376c818eee1eccc359277bf6fbc29) |
| Checker B (simulated) did not show up. It was charged 1.00 tUSDC, taken off duty and replaced. | [`c6eb045a706531e1…`](https://stellar.expert/explorer/testnet/tx/c6eb045a706531e1987498cc60d9db49c5ee409b9d3958e72d200d9f2c623f48) |
| Checker D (simulated) was picked, with its stake at risk. | [`c6eb045a706531e1…`](https://stellar.expert/explorer/testnet/tx/c6eb045a706531e1987498cc60d9db49c5ee409b9d3958e72d200d9f2c623f48) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`5835a2b741330d6b…`](https://stellar.expert/explorer/testnet/tx/5835a2b741330d6b2761e15c45dc731be0fc557c05029c1bdd01cd961d952abe) |
| Both answers are sealed. The checkers can now open them. | [`5835a2b741330d6b…`](https://stellar.expert/explorer/testnet/tx/5835a2b741330d6b2761e15c45dc731be0fc557c05029c1bdd01cd961d952abe) |
| Checker A (simulated) answered YES. | [`974e6dd9f1cad771…`](https://stellar.expert/explorer/testnet/tx/974e6dd9f1cad771e5c869432450a819d34d8c5abe3c16f54df6119010368627) |
| Checker D (simulated) answered YES. | [`9634e7a42f64d1d2…`](https://stellar.expert/explorer/testnet/tx/9634e7a42f64d1d26c2dfb4cc35ffe6803236717ba43f7179cac45cd1474ddc8) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 1.00 tUSDC lost by others. | [`9634e7a42f64d1d2…`](https://stellar.expert/explorer/testnet/tx/9634e7a42f64d1d26c2dfb4cc35ffe6803236717ba43f7179cac45cd1474ddc8) |
| Checker A (simulated) was paid 1.40 tUSDC. | [`9634e7a42f64d1d2…`](https://stellar.expert/explorer/testnet/tx/9634e7a42f64d1d26c2dfb4cc35ffe6803236717ba43f7179cac45cd1474ddc8) |
| Checker D (simulated) was paid 1.40 tUSDC. | [`9634e7a42f64d1d2…`](https://stellar.expert/explorer/testnet/tx/9634e7a42f64d1d26c2dfb4cc35ffe6803236717ba43f7179cac45cd1474ddc8) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4869.00 | 4867.00 |
| checkerAWallet | 856.70 | 858.10 |
| checkerADeposit | 100.00 | 100.00 |
| checkerBWallet | 918.20 | 918.20 |
| checkerBDeposit | 95.00 | 94.00 |
| checkerCWallet | 866.30 | 866.30 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 890.40 | 891.80 |
| checkerDDeposit | 100.00 | 100.00 |
| protocolFees | 0.40 | 0.60 |
| insurance | 0.00 | 0.00 |
| contractHolds | 395.40 | 394.60 |

## hide: passed

Check `ddc21b7d48e4c0bad6021a6696b2cdeb21aa84e542eb8722471e04bd4c31a081`, final state **Final**, 112s, started 2026-12-25T12:18:55.732Z.

- check ddc21b7d48e4c0bad6021a6696b2cdeb21aa84e542eb8722471e04bd4c31a081
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker C (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code TS8VCG: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 7GXU5Q: present)
- OK: the checker who sealed and hid its answer (Checker A (simulated)) was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty
- OK: the timeline says it sealed an answer and never opened it

| Step | Transaction |
|---|---|
| create_check (requester) | [`693afa4df88a7926…`](https://stellar.expert/explorer/testnet/tx/693afa4df88a7926729ac6c77fc5d5cb983b3a0647c8d42ad3a29b958793c2e4) |
| Checker A (simulated) was picked, with its stake at risk. | [`693afa4df88a7926…`](https://stellar.expert/explorer/testnet/tx/693afa4df88a7926729ac6c77fc5d5cb983b3a0647c8d42ad3a29b958793c2e4) |
| Checker B (simulated) was picked, with its stake at risk. | [`693afa4df88a7926…`](https://stellar.expert/explorer/testnet/tx/693afa4df88a7926729ac6c77fc5d5cb983b3a0647c8d42ad3a29b958793c2e4) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`bb8efcb37bda5bf8…`](https://stellar.expert/explorer/testnet/tx/bb8efcb37bda5bf80298e8e5c971933d6b9d8a868f358bd324be27045e210cd6) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`a585a427631a1af7…`](https://stellar.expert/explorer/testnet/tx/a585a427631a1af7bccf8f12f0be1edf7dfb0d1e140e14c6e597e3d280e87802) |
| Both answers are sealed. The checkers can now open them. | [`a585a427631a1af7…`](https://stellar.expert/explorer/testnet/tx/a585a427631a1af7bccf8f12f0be1edf7dfb0d1e140e14c6e597e3d280e87802) |
| Checker B (simulated) answered NO. | [`1d41cd4bbb21697c…`](https://stellar.expert/explorer/testnet/tx/1d41cd4bbb21697cb6271b212bf81c3cf0a67d2ee2393315ccbf09aa23db66f3) |
| Checker A (simulated) sealed an answer and never opened it. It was charged 5.00 tUSDC, the same as a wrong answer, and taken off duty. | [`a4e79f49e45080e5…`](https://stellar.expert/explorer/testnet/tx/a4e79f49e45080e53dac23fbfd7ced55c02db6a7c2524e185767c7f7e4d36571) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`a4e79f49e45080e5…`](https://stellar.expert/explorer/testnet/tx/a4e79f49e45080e53dac23fbfd7ced55c02db6a7c2524e185767c7f7e4d36571) |
| Checker C (simulated) answered NO in the open. | [`413448091364265f…`](https://stellar.expert/explorer/testnet/tx/413448091364265f98620b7435a9f3b9503af8567e1f9a0abd9483e0aae6ab0f) |
| The answer is NO. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`413448091364265f…`](https://stellar.expert/explorer/testnet/tx/413448091364265f98620b7435a9f3b9503af8567e1f9a0abd9483e0aae6ab0f) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`413448091364265f…`](https://stellar.expert/explorer/testnet/tx/413448091364265f98620b7435a9f3b9503af8567e1f9a0abd9483e0aae6ab0f) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`413448091364265f…`](https://stellar.expert/explorer/testnet/tx/413448091364265f98620b7435a9f3b9503af8567e1f9a0abd9483e0aae6ab0f) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4867.00 | 4865.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 100.00 | 95.00 |
| checkerBWallet | 918.20 | 921.60 |
| checkerBDeposit | 94.00 | 94.00 |
| checkerCWallet | 866.30 | 869.70 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 891.80 | 891.80 |
| checkerDDeposit | 100.00 | 100.00 |
| protocolFees | 0.60 | 0.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 394.60 | 389.80 |

## refund: passed

Check `137cb7890292f88675ed3189b5a00d076dc228453384bd6ece18828f8f66e135`, final state **Refunded**, 161s, started 2026-12-25T12:20:50.779Z.

- check 137cb7890292f88675ed3189b5a00d076dc228453384bd6ece18828f8f66e135
- two simulated checkers were sent off duty for this run, leaving two
- OK: no answer was reached and the check was refunded (status Refunded)
- OK: the requester got 3.00 tUSDC: the fee plus the no-show penalty ("No answer was reached. The requester was repaid 3.00 tUSDC, which includes 1.00 tUSDC in penalties.")
- OK: the checker who stayed away (Checker A (simulated)) was taken off duty as well as charged
- OK: the checker who did seal (Checker B (simulated)) lost nothing and has its stake back
- OK: is_yes() gives no answer for a refunded check

| Step | Transaction |
|---|---|
| create_check (requester) | [`9717a435abaf6830…`](https://stellar.expert/explorer/testnet/tx/9717a435abaf683007b70c5940333ad04a76dae7abe67d69501efde774091724) |
| Checker A (simulated) was picked, with its stake at risk. | [`9717a435abaf6830…`](https://stellar.expert/explorer/testnet/tx/9717a435abaf683007b70c5940333ad04a76dae7abe67d69501efde774091724) |
| Checker B (simulated) was picked, with its stake at risk. | [`9717a435abaf6830…`](https://stellar.expert/explorer/testnet/tx/9717a435abaf683007b70c5940333ad04a76dae7abe67d69501efde774091724) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`5a890a28d6ce0b86…`](https://stellar.expert/explorer/testnet/tx/5a890a28d6ce0b8635c4713845f1d09aee8756f95e063cab3be92210f47b5c27) |
| Checker A (simulated) did not show up. It was charged 1.00 tUSDC, taken off duty and replaced. | [`a70d90272f5c7de5…`](https://stellar.expert/explorer/testnet/tx/a70d90272f5c7de50001c4064e6e9b930c3c6b13ad6021cc54ab788d7d6881cc) |
| No answer was reached. The requester was repaid 3.00 tUSDC, which includes 1.00 tUSDC in penalties. | [`a70d90272f5c7de5…`](https://stellar.expert/explorer/testnet/tx/a70d90272f5c7de50001c4064e6e9b930c3c6b13ad6021cc54ab788d7d6881cc) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4865.00 | 4866.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 95.00 | 94.00 |
| checkerBWallet | 921.60 | 921.60 |
| checkerBDeposit | 94.00 | 94.00 |
| checkerCWallet | 869.70 | 869.70 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 891.80 | 891.80 |
| checkerDDeposit | 100.00 | 100.00 |
| protocolFees | 0.80 | 0.80 |
| insurance | 0.00 | 0.00 |
| contractHolds | 389.80 | 388.80 |

## hiddentest: passed

Check `767dc7f2b5501485d7cb74b36477dce52cbb0a1835738cea87a19c56d5bbf4f6`, final state **Final**, 52s, started 2026-12-25T12:23:34.530Z.

- check 767dc7f2b5501485d7cb74b36477dce52cbb0a1835738cea87a19c56d5bbf4f6
- OK: the liars won: the answer on chain is YES, which is wrong
- OK: until the examiner opens it, nothing on chain or in the API marks this check as a test
- OK: the examiner opened the seal: known answer NO, 2 checkers failed
- OK: each of the two liars lost its whole stake for the job, 10.00 tUSDC (Checker B (simulated), Checker D (simulated))
- OK: the insurance pool grew by 20.00 tUSDC
- OK: stakes were released when the test was opened

| Step | Transaction |
|---|---|
| Check created. The 2.00 tUSDC fee is locked in the contract, which picked two checkers at random. | [`b9d78aad56c3d407…`](https://stellar.expert/explorer/testnet/tx/b9d78aad56c3d40724e346476315db8d22ae3c5e1f69077802daf7d2129aa5b9) |
| Checker B (simulated) was picked, with its stake at risk. | [`b9d78aad56c3d407…`](https://stellar.expert/explorer/testnet/tx/b9d78aad56c3d40724e346476315db8d22ae3c5e1f69077802daf7d2129aa5b9) |
| Checker D (simulated) was picked, with its stake at risk. | [`b9d78aad56c3d407…`](https://stellar.expert/explorer/testnet/tx/b9d78aad56c3d40724e346476315db8d22ae3c5e1f69077802daf7d2129aa5b9) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`b84f37c6f2a47e4b…`](https://stellar.expert/explorer/testnet/tx/b84f37c6f2a47e4bbebe44adbd812762553dee2d842d9c2eb2626eeb41b5f33a) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`52817ed53cf863e8…`](https://stellar.expert/explorer/testnet/tx/52817ed53cf863e87fdb6f130fe439167cfb9a42dd73ecf42a2f3a4d95a95c8b) |
| Both answers are sealed. The checkers can now open them. | [`52817ed53cf863e8…`](https://stellar.expert/explorer/testnet/tx/52817ed53cf863e87fdb6f130fe439167cfb9a42dd73ecf42a2f3a4d95a95c8b) |
| Checker B (simulated) answered YES. | [`9a6989905e637a1f…`](https://stellar.expert/explorer/testnet/tx/9a6989905e637a1ffeb9d49b2d7140ef5092cf09d8e7caead66d5eb0d681dd33) |
| Checker D (simulated) answered YES. | [`7f0c16052a392659…`](https://stellar.expert/explorer/testnet/tx/7f0c16052a392659939b5f66a8f4cdfea9aa8f55e8ae07ae9dd2e5864159e16f) |
| The answer is YES. It is saved on Stellar. | [`7f0c16052a392659…`](https://stellar.expert/explorer/testnet/tx/7f0c16052a392659939b5f66a8f4cdfea9aa8f55e8ae07ae9dd2e5864159e16f) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`7f0c16052a392659…`](https://stellar.expert/explorer/testnet/tx/7f0c16052a392659939b5f66a8f4cdfea9aa8f55e8ae07ae9dd2e5864159e16f) |
| Checker D (simulated) was paid 0.90 tUSDC. | [`7f0c16052a392659…`](https://stellar.expert/explorer/testnet/tx/7f0c16052a392659939b5f66a8f4cdfea9aa8f55e8ae07ae9dd2e5864159e16f) |
| A hidden test proved Checker B (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`192c120e4e222052…`](https://stellar.expert/explorer/testnet/tx/192c120e4e222052ed695fe8c83920b1d4e8a27e6605d198f327ddd9185421fb) |
| A hidden test proved Checker D (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`192c120e4e222052…`](https://stellar.expert/explorer/testnet/tx/192c120e4e222052ed695fe8c83920b1d4e8a27e6605d198f327ddd9185421fb) |
| This was a hidden test. The known answer was NO. 2 checkers failed. | [`192c120e4e222052…`](https://stellar.expert/explorer/testnet/tx/192c120e4e222052ed695fe8c83920b1d4e8a27e6605d198f327ddd9185421fb) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4866.00 | 4866.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 94.00 | 94.00 |
| checkerBWallet | 921.60 | 922.50 |
| checkerBDeposit | 94.00 | 84.00 |
| checkerCWallet | 869.70 | 869.70 |
| checkerCDeposit | 100.00 | 100.00 |
| checkerDWallet | 891.80 | 892.70 |
| checkerDDeposit | 100.00 | 90.00 |
| protocolFees | 0.80 | 1.00 |
| insurance | 0.00 | 20.00 |
| contractHolds | 388.80 | 389.00 |

## repaid: passed

Check `14393efe0706a95b5a5f0c135bf4bf69816a11d09056eab453b3e651a7ee004b`, final state **Final**, 72s, started 2026-12-25T12:24:29.584Z.

- check 14393efe0706a95b5a5f0c135bf4bf69816a11d09056eab453b3e651a7ee004b
- OK: the liars won: the answer on chain is NO, which is wrong
- OK: until the examiner opens it, nothing on chain or in the API marks this check as a test
- OK: the examiner opened the seal: known answer YES, 2 checkers failed
- OK: each of the two liars lost its whole stake for the job, 10.00 tUSDC (Checker D (simulated), Checker C (simulated))
- OK: the honest checker (Checker B (simulated)) lost the vote and 5.00 tUSDC, and got it back when the test was opened
- OK: the timeline shows the repayment
- OK: the insurance pool grew by 15.00 tUSDC: what the liars lost, less the repayment
- OK: stakes were released when the test was opened

| Step | Transaction |
|---|---|
| Check created. The 2.00 tUSDC fee is locked in the contract, which picked two checkers at random. | [`55de09b781c58e8c…`](https://stellar.expert/explorer/testnet/tx/55de09b781c58e8cd2ed3643f9b4eaca38d907c4880359c977bfa7367a08752c) |
| Checker B (simulated) was picked, with its stake at risk. | [`55de09b781c58e8c…`](https://stellar.expert/explorer/testnet/tx/55de09b781c58e8cd2ed3643f9b4eaca38d907c4880359c977bfa7367a08752c) |
| Checker D (simulated) was picked, with its stake at risk. | [`55de09b781c58e8c…`](https://stellar.expert/explorer/testnet/tx/55de09b781c58e8cd2ed3643f9b4eaca38d907c4880359c977bfa7367a08752c) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`2c66029423613631…`](https://stellar.expert/explorer/testnet/tx/2c660294236136313fa68385f51ee9bb0b732256c3443a3a66d270934ddd367e) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`dda180bbe2f45afd…`](https://stellar.expert/explorer/testnet/tx/dda180bbe2f45afd5c5a8b1a00f063c6cafbfa56ac332ce37c9d45ca761ed82f) |
| Both answers are sealed. The checkers can now open them. | [`dda180bbe2f45afd…`](https://stellar.expert/explorer/testnet/tx/dda180bbe2f45afd5c5a8b1a00f063c6cafbfa56ac332ce37c9d45ca761ed82f) |
| Checker B (simulated) answered YES. | [`0c20d0bfeec6701b…`](https://stellar.expert/explorer/testnet/tx/0c20d0bfeec6701bd6ffbfed924e57faae9af081275ccc71312aa5f2e8912185) |
| Checker D (simulated) answered NO. | [`bca995c1dae46ed6…`](https://stellar.expert/explorer/testnet/tx/bca995c1dae46ed64882a1b817f77f4091a93c1c475dc37cfe40756a39fd370c) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`bca995c1dae46ed6…`](https://stellar.expert/explorer/testnet/tx/bca995c1dae46ed64882a1b817f77f4091a93c1c475dc37cfe40756a39fd370c) |
| Checker C (simulated) answered NO in the open. | [`cc37e2f84b22428b…`](https://stellar.expert/explorer/testnet/tx/cc37e2f84b22428b2bc04d113810edf7deb6e202a057c35dfaeac29ed2ad6c6e) |
| Checker B (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`cc37e2f84b22428b…`](https://stellar.expert/explorer/testnet/tx/cc37e2f84b22428b2bc04d113810edf7deb6e202a057c35dfaeac29ed2ad6c6e) |
| The answer is NO. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`cc37e2f84b22428b…`](https://stellar.expert/explorer/testnet/tx/cc37e2f84b22428b2bc04d113810edf7deb6e202a057c35dfaeac29ed2ad6c6e) |
| Checker D (simulated) was paid 3.40 tUSDC. | [`cc37e2f84b22428b…`](https://stellar.expert/explorer/testnet/tx/cc37e2f84b22428b2bc04d113810edf7deb6e202a057c35dfaeac29ed2ad6c6e) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`cc37e2f84b22428b…`](https://stellar.expert/explorer/testnet/tx/cc37e2f84b22428b2bc04d113810edf7deb6e202a057c35dfaeac29ed2ad6c6e) |
| A hidden test proved Checker D (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`66a205b90d6c9c93…`](https://stellar.expert/explorer/testnet/tx/66a205b90d6c9c931b443f00ff4e6f4ace5082e6b3bfc22b7aa8938e76d1c263) |
| A hidden test proved Checker C (simulated) wrong. It lost 10.00 tUSDC of its stake. | [`66a205b90d6c9c93…`](https://stellar.expert/explorer/testnet/tx/66a205b90d6c9c931b443f00ff4e6f4ace5082e6b3bfc22b7aa8938e76d1c263) |
| Checker B (simulated) was right all along and got back 5.00 tUSDC. | [`66a205b90d6c9c93…`](https://stellar.expert/explorer/testnet/tx/66a205b90d6c9c931b443f00ff4e6f4ace5082e6b3bfc22b7aa8938e76d1c263) |
| This was a hidden test. The known answer was YES. 2 checkers failed. | [`66a205b90d6c9c93…`](https://stellar.expert/explorer/testnet/tx/66a205b90d6c9c931b443f00ff4e6f4ace5082e6b3bfc22b7aa8938e76d1c263) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4866.00 | 4866.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 94.00 | 94.00 |
| checkerBWallet | 922.50 | 922.50 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 869.70 | 873.10 |
| checkerCDeposit | 100.00 | 90.00 |
| checkerDWallet | 892.70 | 896.10 |
| checkerDDeposit | 90.00 | 80.00 |
| protocolFees | 1.00 | 1.20 |
| insurance | 20.00 | 35.00 |
| contractHolds | 389.00 | 384.20 |

## people: passed

Check `a90374eed3397ce5999ea91b98228c21f86844f5bc3ec55153c96a916fdf5e2f`, final state **Final**, 77s, started 2026-12-25T12:25:44.383Z.

- check a90374eed3397ce5999ea91b98228c21f86844f5bc3ec55153c96a916fdf5e2f
- passkey accounts: CD3SCCL4IUDYL6CLZAXKDU3UNLJWFPNMCQE7QUPHR7A5I2QOCZGRGI2C, CAQLB5WLMCHAA56MKSENT6EXTT76DHZFM4PSJULUX67QFFJATIP4P2ZP (checkers) and CCB6WPW6JN5QYEOQ52U4IH72I2SN55KFVTEMTPZ2253Y34EWNEOPZJYB (requester)
- OK: signing in with the passkey opens the account that passkey controls
- OK: signing in to person 1's account with person 2's passkey: refused (POST /v1/passkeys/login -> 401 This passkey does not control that account.)
- OK: the sponsor paid the network fee, so the passkey account needs no XLM
- OK: person 1 sees the job with its one-time code (6E6U9M)
- OK: person 2 sees the job with its one-time code (MQSFFY)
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
| register_checker (person 1, passkey, fee sponsored) | [`5875bc9f15e01036…`](https://stellar.expert/explorer/testnet/tx/5875bc9f15e010367a7fc1f089d4740d24ec40fc84aed88f58d26e836135b064) |
| deposit (person 1, passkey, fee sponsored) | [`49e5ec4935ccd742…`](https://stellar.expert/explorer/testnet/tx/49e5ec4935ccd742d51bfef87fac24174e2f9dba108ea4a12cab8558abdd7bcd) |
| register_checker (person 2, passkey, fee sponsored) | [`ffaf26bb87bc423b…`](https://stellar.expert/explorer/testnet/tx/ffaf26bb87bc423ba178a1e6414e5f50ecd9c4ad6c30de7dc0176dd82acf63e0) |
| deposit (person 2, passkey, fee sponsored) | [`d655b9880173bda6…`](https://stellar.expert/explorer/testnet/tx/d655b9880173bda6a3fcb9ec13daecf509598f5fb96d53c3ec2716d22c643a20) |
| create_check (requester's passkey; the sponsor paid the fee) | [`d00e06be9a3cf54c…`](https://stellar.expert/explorer/testnet/tx/d00e06be9a3cf54c1ec2c494e922d5ffedf17011315d71845ab153fb11d217de) |
| seal_answer (person 1's passkey) | [`dfa1359bfb7295fa…`](https://stellar.expert/explorer/testnet/tx/dfa1359bfb7295fa27071f1c420aaf9d497332ccc50eb06671adc100d50c270f) |
| seal_answer (person 2's passkey) | [`a569c595af29588c…`](https://stellar.expert/explorer/testnet/tx/a569c595af29588c37989d7b9ef490a897b9a34bfdd4346ff9c19803f79aef2c) |
| reveal_answer (person 1; needs no signature, sent by the sponsor) | [`a4ba1891aa601449…`](https://stellar.expert/explorer/testnet/tx/a4ba1891aa60144989d0f359d23434c2cb47650adf2c7d7ac437e4bc5ca6a779) |
| reveal_answer (person 2; needs no signature, sent by the sponsor) | [`c7410c7b398a740f…`](https://stellar.expert/explorer/testnet/tx/c7410c7b398a740f162d71eea2054b807293a28639b78171a56d7258e6c369a7) |
| Checker CD3S…GI2C was picked, with its stake at risk. | [`d00e06be9a3cf54c…`](https://stellar.expert/explorer/testnet/tx/d00e06be9a3cf54c1ec2c494e922d5ffedf17011315d71845ab153fb11d217de) |
| Checker CAQL…P2ZP was picked, with its stake at risk. | [`d00e06be9a3cf54c…`](https://stellar.expert/explorer/testnet/tx/d00e06be9a3cf54c1ec2c494e922d5ffedf17011315d71845ab153fb11d217de) |
| Checker CD3S…GI2C sent a sealed answer. Nobody can read it yet. | [`dfa1359bfb7295fa…`](https://stellar.expert/explorer/testnet/tx/dfa1359bfb7295fa27071f1c420aaf9d497332ccc50eb06671adc100d50c270f) |
| Checker CAQL…P2ZP sent a sealed answer. Nobody can read it yet. | [`a569c595af29588c…`](https://stellar.expert/explorer/testnet/tx/a569c595af29588c37989d7b9ef490a897b9a34bfdd4346ff9c19803f79aef2c) |
| Both answers are sealed. The checkers can now open them. | [`a569c595af29588c…`](https://stellar.expert/explorer/testnet/tx/a569c595af29588c37989d7b9ef490a897b9a34bfdd4346ff9c19803f79aef2c) |
| Checker CD3S…GI2C answered YES. | [`a4ba1891aa601449…`](https://stellar.expert/explorer/testnet/tx/a4ba1891aa60144989d0f359d23434c2cb47650adf2c7d7ac437e4bc5ca6a779) |
| Checker CAQL…P2ZP answered YES. | [`c7410c7b398a740f…`](https://stellar.expert/explorer/testnet/tx/c7410c7b398a740f162d71eea2054b807293a28639b78171a56d7258e6c369a7) |
| The answer is YES. It is saved on Stellar. | [`c7410c7b398a740f…`](https://stellar.expert/explorer/testnet/tx/c7410c7b398a740f162d71eea2054b807293a28639b78171a56d7258e6c369a7) |
| Checker CD3S…GI2C was paid 0.90 tUSDC. | [`c7410c7b398a740f…`](https://stellar.expert/explorer/testnet/tx/c7410c7b398a740f162d71eea2054b807293a28639b78171a56d7258e6c369a7) |
| Checker CAQL…P2ZP was paid 0.90 tUSDC. | [`c7410c7b398a740f…`](https://stellar.expert/explorer/testnet/tx/c7410c7b398a740f162d71eea2054b807293a28639b78171a56d7258e6c369a7) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4866.00 | 4866.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 94.00 | 94.00 |
| checkerBWallet | 922.50 | 922.50 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 873.10 | 873.10 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 896.10 | 896.10 |
| checkerDDeposit | 80.00 | 80.00 |
| protocolFees | 1.20 | 1.40 |
| insurance | 35.00 | 35.00 |
| contractHolds | 384.20 | 484.40 |

## escrow: passed

Check `678ace3746ba8fc70479af47549b4c32e9d157d08a482b2581c7c4c0730eb882`, final state **Final**, 73s, started 2026-12-25T12:27:04.103Z.

- check 678ace3746ba8fc70479af47549b4c32e9d157d08a482b2581c7c4c0730eb882
- example escrow contract CA2SZBTHFJNAQ7PNFKLZIA52T2XGYM7LAYLPKOBB53VQG4XRA5QPAYF5
- OK: settling the escrow before the question has even been asked: refused (settle: HostError: Error(Contract, #3))
- OK: settling the escrow while the checkers are still out: refused (settle: HostError: Error(Contract, #5))
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker C (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code RSKZ4Z: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code YNLNQX: present)
- OK: the seller received 25.00 tUSDC from the escrow, released by Landed's YES (got 25.00 tUSDC)
- OK: the escrow records that it paid the seller
- OK: settling the same escrow twice: refused (settle: HostError: Error(Contract, #4))

| Step | Transaction |
|---|---|
| example escrow contract deployed | [`CA2SZBTHFJNAQ7PN…`](https://stellar.expert/explorer/testnet/contract/CA2SZBTHFJNAQ7PNFKLZIA52T2XGYM7LAYLPKOBB53VQG4XRA5QPAYF5) |
| escrow.open: the buyer locks 25.00 tUSDC for the seller against this check | [`410028ee34728eab…`](https://stellar.expert/explorer/testnet/tx/410028ee34728eab07e866633729cf5dc32db541dbb39a03ede351e0604125e0) |
| create_check (the buyer asks Landed) | [`36dc0fbe6dd9d886…`](https://stellar.expert/explorer/testnet/tx/36dc0fbe6dd9d886481e28c28a221dd2547dbc8ca17cc1be9c137e1077fb44b5) |
| escrow.settle: the escrow reads Landed's answer and pays the seller | [`7b9574f7fa5e6032…`](https://stellar.expert/explorer/testnet/tx/7b9574f7fa5e6032ba4a0bd12918d0af4ef13d2ee941da3dbc6251d553477954) |
| Checker B (simulated) was picked, with its stake at risk. | [`36dc0fbe6dd9d886…`](https://stellar.expert/explorer/testnet/tx/36dc0fbe6dd9d886481e28c28a221dd2547dbc8ca17cc1be9c137e1077fb44b5) |
| Checker C (simulated) was picked, with its stake at risk. | [`36dc0fbe6dd9d886…`](https://stellar.expert/explorer/testnet/tx/36dc0fbe6dd9d886481e28c28a221dd2547dbc8ca17cc1be9c137e1077fb44b5) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`0e1c2b964eaf155c…`](https://stellar.expert/explorer/testnet/tx/0e1c2b964eaf155cd3483ef4c160ac574d5f4d88634e66b4c712969640e37762) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`d72a6f05fd078eb4…`](https://stellar.expert/explorer/testnet/tx/d72a6f05fd078eb49ecb9389488db023def00ee4b50f7ac0bfc6e75cb89130b2) |
| Both answers are sealed. The checkers can now open them. | [`d72a6f05fd078eb4…`](https://stellar.expert/explorer/testnet/tx/d72a6f05fd078eb49ecb9389488db023def00ee4b50f7ac0bfc6e75cb89130b2) |
| Checker B (simulated) answered YES. | [`c8d7a4071f47a8c9…`](https://stellar.expert/explorer/testnet/tx/c8d7a4071f47a8c9d1ec198047607a3924812fcb0f6e2c62a94e29531a657721) |
| Checker C (simulated) answered YES. | [`e542e36ba9de71a3…`](https://stellar.expert/explorer/testnet/tx/e542e36ba9de71a34cc9a3e88c64995910dabdbe282478aa4d0cad1a97c775e8) |
| The answer is YES. It is saved on Stellar. | [`e542e36ba9de71a3…`](https://stellar.expert/explorer/testnet/tx/e542e36ba9de71a34cc9a3e88c64995910dabdbe282478aa4d0cad1a97c775e8) |
| Checker B (simulated) was paid 0.90 tUSDC. | [`e542e36ba9de71a3…`](https://stellar.expert/explorer/testnet/tx/e542e36ba9de71a34cc9a3e88c64995910dabdbe282478aa4d0cad1a97c775e8) |
| Checker C (simulated) was paid 0.90 tUSDC. | [`e542e36ba9de71a3…`](https://stellar.expert/explorer/testnet/tx/e542e36ba9de71a34cc9a3e88c64995910dabdbe282478aa4d0cad1a97c775e8) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4866.00 | 4839.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 94.00 | 94.00 |
| checkerBWallet | 922.50 | 923.40 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 873.10 | 874.00 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 896.10 | 896.10 |
| checkerDDeposit | 80.00 | 80.00 |
| protocolFees | 1.40 | 1.60 |
| insurance | 35.00 | 35.00 |
| contractHolds | 484.40 | 484.60 |

## ownership: passed

Check `9da736cd2a44ee91ecd518eb0c480f10c4bf31a6279f806901745dee4a509254`, final state **Final**, 106s, started 2026-12-25T12:28:20.935Z.

- check 9da736cd2a44ee91ecd518eb0c480f10c4bf31a6279f806901745dee4a509254
- OK: the contract's owner is the admin account
- OK: paused() is true
- OK: a new check while paused: refused (draft failed after 4 tries: POST /v1/actions/tx -> 409 New checks are paused right now.)
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker D (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code TVA52J: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code TVGHHK: present)
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 57M8C8: present)
- OK: the contract was still paused when that check finished
- OK: pause by a non-owner: refused (pause: HostError: Error(Contract, #48))
- OK: renounce_ownership: refused (renounce_ownership: HostError: Error(Contract, #47))
- OK: the owner does not change until the offer is accepted
- OK: the new owner is in place after accepting
- OK: pause by the OLD owner: refused (pause: HostError: Error(Contract, #48))
- OK: ownership is back with the admin account
- contract version 1

| Step | Transaction |
|---|---|
| create_check (requester) | [`8219c7f06c492a91…`](https://stellar.expert/explorer/testnet/tx/8219c7f06c492a9163dbcca425f8e0ce09c6ed8d16102188d9987280ae72bcc4) |
| pause (owner) | [`5acbd12b3dceb450…`](https://stellar.expert/explorer/testnet/tx/5acbd12b3dceb450c6c1dcfaa67f3f701506537cf51986d6e5bc30e9020912ab) |
| unpause (owner) | [`680a8b199919ea58…`](https://stellar.expert/explorer/testnet/tx/680a8b199919ea584df81f5cc3db017778f1ee486da189e3f273b2a4a8466363) |
| transfer_ownership (offer; nothing changes yet) | [`d13ce7e6366f68c3…`](https://stellar.expert/explorer/testnet/tx/d13ce7e6366f68c30d42aadcba2d66248146801091052e35bae2fa9d79e1387e) |
| accept_ownership (new owner) | [`5e312aebf20194e4…`](https://stellar.expert/explorer/testnet/tx/5e312aebf20194e43ff2bb543758879e82ba07cbd14a13470fc699299dea4641) |
| transfer_ownership back (new owner offers) | [`a0ffcd7926214827…`](https://stellar.expert/explorer/testnet/tx/a0ffcd7926214827db3244d96b98b38b23322ef91b94461ca219fba7b56b4fc6) |
| accept_ownership (original owner) | [`2f02566bd4709e22…`](https://stellar.expert/explorer/testnet/tx/2f02566bd4709e222e6ab00a5ea201ca2e90469885231ab6e51998536abb8185) |
| Checker A (simulated) was picked, with its stake at risk. | [`8219c7f06c492a91…`](https://stellar.expert/explorer/testnet/tx/8219c7f06c492a9163dbcca425f8e0ce09c6ed8d16102188d9987280ae72bcc4) |
| Checker B (simulated) was picked, with its stake at risk. | [`8219c7f06c492a91…`](https://stellar.expert/explorer/testnet/tx/8219c7f06c492a9163dbcca425f8e0ce09c6ed8d16102188d9987280ae72bcc4) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`9726013ed23d5bc6…`](https://stellar.expert/explorer/testnet/tx/9726013ed23d5bc695ec544e2191be1dd805546690f92982716ebbdeeea0e3a3) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`4f8ea39ffa7f26fe…`](https://stellar.expert/explorer/testnet/tx/4f8ea39ffa7f26fe1fc7cfee79e675362ff691c732c7be217771848eaab5682f) |
| Both answers are sealed. The checkers can now open them. | [`4f8ea39ffa7f26fe…`](https://stellar.expert/explorer/testnet/tx/4f8ea39ffa7f26fe1fc7cfee79e675362ff691c732c7be217771848eaab5682f) |
| Checker A (simulated) answered NO. | [`2fbc696f5e14ac3e…`](https://stellar.expert/explorer/testnet/tx/2fbc696f5e14ac3e16e7e59d985a405a0c844fca836c81b0e771483d55aba4d6) |
| Checker B (simulated) answered YES. | [`2bc101060f4cdf1f…`](https://stellar.expert/explorer/testnet/tx/2bc101060f4cdf1f1454f026abcc64031ab1a2db205aee642804d64e7e5321bb) |
| Checker D (simulated) was picked to give one more answer, in the open. | [`2bc101060f4cdf1f…`](https://stellar.expert/explorer/testnet/tx/2bc101060f4cdf1f1454f026abcc64031ab1a2db205aee642804d64e7e5321bb) |
| Checker D (simulated) answered YES in the open. | [`4e6581cc2b14e515…`](https://stellar.expert/explorer/testnet/tx/4e6581cc2b14e5154db52d9e49861863a8f45996beb6cf8f25faf4b1b212bed2) |
| Checker A (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`4e6581cc2b14e515…`](https://stellar.expert/explorer/testnet/tx/4e6581cc2b14e5154db52d9e49861863a8f45996beb6cf8f25faf4b1b212bed2) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`4e6581cc2b14e515…`](https://stellar.expert/explorer/testnet/tx/4e6581cc2b14e5154db52d9e49861863a8f45996beb6cf8f25faf4b1b212bed2) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`4e6581cc2b14e515…`](https://stellar.expert/explorer/testnet/tx/4e6581cc2b14e5154db52d9e49861863a8f45996beb6cf8f25faf4b1b212bed2) |
| Checker D (simulated) was paid 3.40 tUSDC. | [`4e6581cc2b14e515…`](https://stellar.expert/explorer/testnet/tx/4e6581cc2b14e5154db52d9e49861863a8f45996beb6cf8f25faf4b1b212bed2) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4839.00 | 4837.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 94.00 | 89.00 |
| checkerBWallet | 923.40 | 926.80 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 874.00 | 874.00 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 896.10 | 899.50 |
| checkerDDeposit | 80.00 | 80.00 |
| protocolFees | 1.60 | 1.80 |
| insurance | 35.00 | 35.00 |
| contractHolds | 484.60 | 479.80 |

## multisig: passed

No check of its own, 56s, started 2026-12-25T12:30:10.773Z.

- multisig account CD2KSAFZYG2WFVDHI2OI3IJ7BGE3B6BLGTXQS7Z6DU5G6P7Q7H45TQSN: 2 of 3 ed25519 keys; it now owns the contract
- OK: pause with ONE of the three keys: refused (pause: HostError: Error(Auth, InvalidAction))
- OK: pause by the old admin key: refused (pause: HostError: Error(Contract, #48))
- OK: pause signed twice by the SAME key: refused (pause: HostError: Error(Auth, InvalidAction))
- OK: the multisig paused the contract
- OK: and unpaused it
- OK: ownership is back with the admin account

| Step | Transaction |
|---|---|
| transfer_ownership: the admin offers ownership to the multisig account | [`eed8ae6907a8d59a…`](https://stellar.expert/explorer/testnet/tx/eed8ae6907a8d59a11def8863b1f3cf84f90da6bcdc3d77e07921229530580f3) |
| accept_ownership: signed by 2 of 3 keys | [`d1658645d4e352a4…`](https://stellar.expert/explorer/testnet/tx/d1658645d4e352a406d2439e894df1abbd4b63042f5bf1957749e5d0478831d1) |
| pause: signed by keys 1 and 3 | [`72cd3757b58e5236…`](https://stellar.expert/explorer/testnet/tx/72cd3757b58e5236fa808a4c0b1d1cb24feae1a07198012484e3dc7a6ea15e30) |
| unpause: signed by keys 2 and 3 | [`4d67064be2e731ae…`](https://stellar.expert/explorer/testnet/tx/4d67064be2e731ae27793180e7f1e620a39cf849921bda2f5d8e3cb4e47c2af1) |
| transfer_ownership back: signed by 2 of 3 keys | [`6a4d1fe9847e295f…`](https://stellar.expert/explorer/testnet/tx/6a4d1fe9847e295fc899c8ac1364f9cad0aa7eb134a7ce422c31a8c7ca041f2b) |
| accept_ownership: the admin takes it back | [`ed2a09281cea923d…`](https://stellar.expert/explorer/testnet/tx/ed2a09281cea923db6c3ca6a4d6fa5f333fbe6507c0c59e5e235962229fd035a) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4837.00 | 4837.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 89.00 | 89.00 |
| checkerBWallet | 926.80 | 926.80 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 874.00 | 874.00 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 899.50 | 899.50 |
| checkerDDeposit | 80.00 | 80.00 |
| protocolFees | 1.80 | 1.80 |
| insurance | 35.00 | 35.00 |
| contractHolds | 479.80 | 479.80 |

## upgrade: passed

Check `7cf72ae460724580cf1dfcce9d39af5a1930dbd41c95547bd9aee4720890fcdb`, final state **Final**, 239s, started 2026-12-25T12:54:48.050Z.

- check 7cf72ae460724580cf1dfcce9d39af5a1930dbd41c95547bd9aee4720890fcdb
- upgrade delay 60s, contract version 1, code 7499b4a59033597552c836362d5ada26f4c2df2a03ba66eb069b96a343ecb3ea
- OK: no upgrade is announced to begin with
- OK: an upgrade announced by an account that is not the owner: refused (it failed on chain, transaction 54f9ba62e94230f1f0809e6255999f01035066ba40f6badb4e68baea7ab9c928)
- OK: anyone can read what is coming and when: not before 2026-12-25T12:56:04.000Z
- OK: running the upgrade before the delay is over: refused (execute_upgrade: HostError: Error(Contract, #43))
- OK: announcing a second upgrade while one is pending: refused (propose_upgrade: HostError: Error(Contract, #44))
- OK: the owner can withdraw an announced upgrade
- OK: running an upgrade that was cancelled: refused (execute_upgrade: HostError: Error(Contract, #42))
- waiting out the 60s delay
- OK: running the upgrade by an account that is not the owner: refused (it failed on chain, transaction 82f13c11a6110ac7a086ec17d4e49cda92f993d662d65b472edbe054a2dea712)
- OK: nothing is pending after it ran
- OK: the contract still answers, with its rules and its 514.00 tUSDC of deposits in place
- OK: the check is final (status Final)
- OK: the answer on chain is NO, the made-up truth for this place (got no)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker C (simulated), Checker D (simulated))
- OK: they shared 1.80 tUSDC: 0.90 tUSDC and 0.90 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code FGLTUH: present)
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code WDJ5MS: present)

| Step | Transaction |
|---|---|
| propose_upgrade (owner): the code hash and the earliest time are now public | [`58c3f17447af4b77…`](https://stellar.expert/explorer/testnet/tx/58c3f17447af4b771b0de13938896ee9bdb584dc1acf463975c56277b010fa1a) |
| cancel_upgrade (owner) | [`ff98fd6fbb6d719d…`](https://stellar.expert/explorer/testnet/tx/ff98fd6fbb6d719d999a73fa4a77ab9c79a2cf41ca8af06dd8332d0623ec15b7) |
| propose_upgrade (owner), again | [`92f6afd794d26cfd…`](https://stellar.expert/explorer/testnet/tx/92f6afd794d26cfd7bdd9c57110eb36061ccae7ad2a4ab503c039f6bc19d1712) |
| execute_upgrade (owner), after the delay | [`bc821605c6cd4b15…`](https://stellar.expert/explorer/testnet/tx/bc821605c6cd4b15f55af56995add212a8a67a830f7460c354eb8ed3554b3099) |
| create_check (requester), after the upgrade | [`87e806b484548a5f…`](https://stellar.expert/explorer/testnet/tx/87e806b484548a5fbd12f97f2f818a0a421297a9cdc9001e31bae0c34af71d9f) |
| Checker C (simulated) was picked, with its stake at risk. | [`87e806b484548a5f…`](https://stellar.expert/explorer/testnet/tx/87e806b484548a5fbd12f97f2f818a0a421297a9cdc9001e31bae0c34af71d9f) |
| Checker D (simulated) was picked, with its stake at risk. | [`87e806b484548a5f…`](https://stellar.expert/explorer/testnet/tx/87e806b484548a5fbd12f97f2f818a0a421297a9cdc9001e31bae0c34af71d9f) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`0739b0568e86e26b…`](https://stellar.expert/explorer/testnet/tx/0739b0568e86e26b61e4ae072bae5193425274bee5f0c0d93ae39e944613b416) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`4a3badbbd29a8efa…`](https://stellar.expert/explorer/testnet/tx/4a3badbbd29a8efa4348cc0102c66bb455033c36ce9ae6b38abbc5e94533c3a2) |
| Both answers are sealed. The checkers can now open them. | [`4a3badbbd29a8efa…`](https://stellar.expert/explorer/testnet/tx/4a3badbbd29a8efa4348cc0102c66bb455033c36ce9ae6b38abbc5e94533c3a2) |
| Checker D (simulated) answered NO. | [`d73cef67e4122b36…`](https://stellar.expert/explorer/testnet/tx/d73cef67e4122b365c03b1e5da39197b0ba40d71ae26414e71b2a0babae4c913) |
| Checker C (simulated) answered NO. | [`f4f8aa014fa98b3b…`](https://stellar.expert/explorer/testnet/tx/f4f8aa014fa98b3b7e5b45633c361c4d346d0becd969d8636101e1792cb44901) |
| The answer is NO. It is saved on Stellar. | [`f4f8aa014fa98b3b…`](https://stellar.expert/explorer/testnet/tx/f4f8aa014fa98b3b7e5b45633c361c4d346d0becd969d8636101e1792cb44901) |
| Checker C (simulated) was paid 0.90 tUSDC. | [`f4f8aa014fa98b3b…`](https://stellar.expert/explorer/testnet/tx/f4f8aa014fa98b3b7e5b45633c361c4d346d0becd969d8636101e1792cb44901) |
| Checker D (simulated) was paid 0.90 tUSDC. | [`f4f8aa014fa98b3b…`](https://stellar.expert/explorer/testnet/tx/f4f8aa014fa98b3b7e5b45633c361c4d346d0becd969d8636101e1792cb44901) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4821.00 | 4819.00 |
| checkerAWallet | 847.10 | 847.10 |
| checkerADeposit | 85.00 | 85.00 |
| checkerBWallet | 927.60 | 927.60 |
| checkerBDeposit | 100.00 | 100.00 |
| checkerCWallet | 870.10 | 871.00 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 881.50 | 882.40 |
| checkerDDeposit | 100.00 | 100.00 |
| protocolFees | 4.00 | 4.20 |
| insurance | 55.00 | 55.00 |
| contractHolds | 573.00 | 573.20 |

## liar-repeat-1: passed

Check `499cb8cdf568ad319b9449ca1d33212e8fd63aae4167bb2f53bf3fc34aa8c31c`, final state **Final**, 75s, started 2026-12-25T12:33:53.024Z.

- check 499cb8cdf568ad319b9449ca1d33212e8fd63aae4167bb2f53bf3fc34aa8c31c
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker D (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 25P554: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 8AF48C: present)
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code VLKTWF: present)
- OK: the checker who lied (Checker A (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`d0025aa74d5efc42…`](https://stellar.expert/explorer/testnet/tx/d0025aa74d5efc4294f3536aeb63064dac63b00217a2c147f29e18dba5d183c7) |
| Checker A (simulated) was picked, with its stake at risk. | [`d0025aa74d5efc42…`](https://stellar.expert/explorer/testnet/tx/d0025aa74d5efc4294f3536aeb63064dac63b00217a2c147f29e18dba5d183c7) |
| Checker B (simulated) was picked, with its stake at risk. | [`d0025aa74d5efc42…`](https://stellar.expert/explorer/testnet/tx/d0025aa74d5efc4294f3536aeb63064dac63b00217a2c147f29e18dba5d183c7) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`7c688bbe40fa848b…`](https://stellar.expert/explorer/testnet/tx/7c688bbe40fa848b567001c17b79a5679297be467c06da6b7cd20fb88e30984b) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`887452c73ec7acef…`](https://stellar.expert/explorer/testnet/tx/887452c73ec7acefb4d617ca04714a650717ae9ea5d526f62e23ef79767a7a00) |
| Both answers are sealed. The checkers can now open them. | [`887452c73ec7acef…`](https://stellar.expert/explorer/testnet/tx/887452c73ec7acefb4d617ca04714a650717ae9ea5d526f62e23ef79767a7a00) |
| Checker A (simulated) answered NO. | [`50ac0cba6afeaea5…`](https://stellar.expert/explorer/testnet/tx/50ac0cba6afeaea57af66bbb6c05579efbce267df342c84fabf377b78a1350c8) |
| Checker B (simulated) answered YES. | [`35657b149bebdf14…`](https://stellar.expert/explorer/testnet/tx/35657b149bebdf1419851250e387dbc034b535ca2ccfab4a5cbde07a6b4851fb) |
| Checker D (simulated) was picked to give one more answer, in the open. | [`35657b149bebdf14…`](https://stellar.expert/explorer/testnet/tx/35657b149bebdf1419851250e387dbc034b535ca2ccfab4a5cbde07a6b4851fb) |
| Checker D (simulated) answered YES in the open. | [`f2bf4564750ff35e…`](https://stellar.expert/explorer/testnet/tx/f2bf4564750ff35eef3b9f8bf5dbe5321b57823a038dbb019f53e764cf0d0368) |
| Checker A (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`f2bf4564750ff35e…`](https://stellar.expert/explorer/testnet/tx/f2bf4564750ff35eef3b9f8bf5dbe5321b57823a038dbb019f53e764cf0d0368) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`f2bf4564750ff35e…`](https://stellar.expert/explorer/testnet/tx/f2bf4564750ff35eef3b9f8bf5dbe5321b57823a038dbb019f53e764cf0d0368) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`f2bf4564750ff35e…`](https://stellar.expert/explorer/testnet/tx/f2bf4564750ff35eef3b9f8bf5dbe5321b57823a038dbb019f53e764cf0d0368) |
| Checker D (simulated) was paid 3.40 tUSDC. | [`f2bf4564750ff35e…`](https://stellar.expert/explorer/testnet/tx/f2bf4564750ff35eef3b9f8bf5dbe5321b57823a038dbb019f53e764cf0d0368) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4835.00 | 4833.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 89.00 | 84.00 |
| checkerBWallet | 927.70 | 931.10 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 874.00 | 874.00 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 900.40 | 903.80 |
| checkerDDeposit | 80.00 | 80.00 |
| protocolFees | 2.00 | 2.20 |
| insurance | 35.00 | 35.00 |
| contractHolds | 480.00 | 475.20 |

## liar-repeat-2: passed

Check `75646ea5ffb3640a048fe5e372c05677a2d26509cc23cef0dd09631d91b5c9c1`, final state **Final**, 121s, started 2026-12-25T12:35:11.039Z.

- check 75646ea5ffb3640a048fe5e372c05677a2d26509cc23cef0dd09631d91b5c9c1
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker D (simulated), Checker C (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code S7AWE7: present)
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code F25S7F: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code SUWZV9: present)
- OK: the checker who lied (Checker A (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`1e372d929a2be147…`](https://stellar.expert/explorer/testnet/tx/1e372d929a2be14719cd7f8f60e8785b94e87a10eb6e6f2cf23e945ca89bc039) |
| Checker A (simulated) was picked, with its stake at risk. | [`1e372d929a2be147…`](https://stellar.expert/explorer/testnet/tx/1e372d929a2be14719cd7f8f60e8785b94e87a10eb6e6f2cf23e945ca89bc039) |
| Checker D (simulated) was picked, with its stake at risk. | [`1e372d929a2be147…`](https://stellar.expert/explorer/testnet/tx/1e372d929a2be14719cd7f8f60e8785b94e87a10eb6e6f2cf23e945ca89bc039) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`b1a7ba2b1441cba9…`](https://stellar.expert/explorer/testnet/tx/b1a7ba2b1441cba939391e50c9b731711854dfb42ed16dc0128994a03843ed84) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`27c4c523d52769d5…`](https://stellar.expert/explorer/testnet/tx/27c4c523d52769d5e279662ff555c3a08b6b359ef3543f6d6f26f0ea778f445b) |
| Both answers are sealed. The checkers can now open them. | [`27c4c523d52769d5…`](https://stellar.expert/explorer/testnet/tx/27c4c523d52769d5e279662ff555c3a08b6b359ef3543f6d6f26f0ea778f445b) |
| Checker A (simulated) answered NO. | [`9de81452eb743fb7…`](https://stellar.expert/explorer/testnet/tx/9de81452eb743fb7382c7ead8963a32a70ee26f3753136cc22e9f5d41d92a382) |
| Checker D (simulated) answered YES. | [`d727d8efbcc5cef4…`](https://stellar.expert/explorer/testnet/tx/d727d8efbcc5cef49a62d0c37c0222fb16f473b731e800cb538743e15e3aaf2f) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`d727d8efbcc5cef4…`](https://stellar.expert/explorer/testnet/tx/d727d8efbcc5cef49a62d0c37c0222fb16f473b731e800cb538743e15e3aaf2f) |
| Checker C (simulated) answered YES in the open. | [`d366661de10f2b0d…`](https://stellar.expert/explorer/testnet/tx/d366661de10f2b0d9911bd75aa543bde4f013287350baafd4925c1a2d7a99295) |
| Checker A (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`d366661de10f2b0d…`](https://stellar.expert/explorer/testnet/tx/d366661de10f2b0d9911bd75aa543bde4f013287350baafd4925c1a2d7a99295) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`d366661de10f2b0d…`](https://stellar.expert/explorer/testnet/tx/d366661de10f2b0d9911bd75aa543bde4f013287350baafd4925c1a2d7a99295) |
| Checker D (simulated) was paid 3.40 tUSDC. | [`d366661de10f2b0d…`](https://stellar.expert/explorer/testnet/tx/d366661de10f2b0d9911bd75aa543bde4f013287350baafd4925c1a2d7a99295) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`d366661de10f2b0d…`](https://stellar.expert/explorer/testnet/tx/d366661de10f2b0d9911bd75aa543bde4f013287350baafd4925c1a2d7a99295) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4833.00 | 4831.00 |
| checkerAWallet | 858.10 | 858.10 |
| checkerADeposit | 84.00 | 79.00 |
| checkerBWallet | 931.10 | 931.10 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 874.00 | 877.40 |
| checkerCDeposit | 90.00 | 90.00 |
| checkerDWallet | 903.80 | 907.20 |
| checkerDDeposit | 80.00 | 80.00 |
| protocolFees | 2.20 | 2.40 |
| insurance | 35.00 | 35.00 |
| contractHolds | 475.20 | 470.40 |

## liar-repeat-3: passed

Check `a03524e04ff6ce3a5b41a2991696c9ec781200e7f635d21f3d468a341f2b20a0`, final state **Final**, 71s, started 2026-12-25T12:37:14.918Z.

- check a03524e04ff6ce3a5b41a2991696c9ec781200e7f635d21f3d468a341f2b20a0
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker A (simulated), Checker B (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 3QNKYV: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code SUCXP4: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code LWJJHM: present)
- OK: the checker who lied (Checker C (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`90f241c84951ede1…`](https://stellar.expert/explorer/testnet/tx/90f241c84951ede107d4e2c8d3a39e92bc0c0fb906361f48cd4bca1b2b3916bb) |
| Checker C (simulated) was picked, with its stake at risk. | [`90f241c84951ede1…`](https://stellar.expert/explorer/testnet/tx/90f241c84951ede107d4e2c8d3a39e92bc0c0fb906361f48cd4bca1b2b3916bb) |
| Checker A (simulated) was picked, with its stake at risk. | [`90f241c84951ede1…`](https://stellar.expert/explorer/testnet/tx/90f241c84951ede107d4e2c8d3a39e92bc0c0fb906361f48cd4bca1b2b3916bb) |
| Checker C (simulated) sent a sealed answer. Nobody can read it yet. | [`30e12f38755631f3…`](https://stellar.expert/explorer/testnet/tx/30e12f38755631f3ce2ec5a35654aa14fbbefc27847244d4ad1a8f97d0a84e27) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`ccfcd05280d92ff0…`](https://stellar.expert/explorer/testnet/tx/ccfcd05280d92ff0a387154aa5f4a3aa92ed33d5ab2c087ce7000fde853dd0bd) |
| Both answers are sealed. The checkers can now open them. | [`ccfcd05280d92ff0…`](https://stellar.expert/explorer/testnet/tx/ccfcd05280d92ff0a387154aa5f4a3aa92ed33d5ab2c087ce7000fde853dd0bd) |
| Checker A (simulated) answered YES. | [`6f5b12d34206d3eb…`](https://stellar.expert/explorer/testnet/tx/6f5b12d34206d3eb25afb30fe2db19642245dd6cbabb8056108a87b0cbd8c5ea) |
| Checker C (simulated) answered NO. | [`61106aa18220333a…`](https://stellar.expert/explorer/testnet/tx/61106aa18220333adf739bd669c8ac5e601bf56552697be91c19353f7fcc4364) |
| Checker B (simulated) was picked to give one more answer, in the open. | [`61106aa18220333a…`](https://stellar.expert/explorer/testnet/tx/61106aa18220333adf739bd669c8ac5e601bf56552697be91c19353f7fcc4364) |
| Checker B (simulated) answered YES in the open. | [`7be4765fd279c582…`](https://stellar.expert/explorer/testnet/tx/7be4765fd279c58222a109a69f49d06d830fcf972eff78549fc18ba6d9402c16) |
| Checker C (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`7be4765fd279c582…`](https://stellar.expert/explorer/testnet/tx/7be4765fd279c58222a109a69f49d06d830fcf972eff78549fc18ba6d9402c16) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`7be4765fd279c582…`](https://stellar.expert/explorer/testnet/tx/7be4765fd279c58222a109a69f49d06d830fcf972eff78549fc18ba6d9402c16) |
| Checker A (simulated) was paid 3.40 tUSDC. | [`7be4765fd279c582…`](https://stellar.expert/explorer/testnet/tx/7be4765fd279c58222a109a69f49d06d830fcf972eff78549fc18ba6d9402c16) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`7be4765fd279c582…`](https://stellar.expert/explorer/testnet/tx/7be4765fd279c58222a109a69f49d06d830fcf972eff78549fc18ba6d9402c16) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4831.00 | 4829.00 |
| checkerAWallet | 858.10 | 861.50 |
| checkerADeposit | 79.00 | 79.00 |
| checkerBWallet | 931.10 | 934.50 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 877.40 | 877.40 |
| checkerCDeposit | 90.00 | 85.00 |
| checkerDWallet | 907.20 | 907.20 |
| checkerDDeposit | 80.00 | 80.00 |
| protocolFees | 2.40 | 2.60 |
| insurance | 35.00 | 35.00 |
| contractHolds | 470.40 | 465.60 |

## liar-repeat-4: passed

Check `f10955dd00b2426e69f8457ce19c48c160f0c11f99daf4edf21a999b5d52763a`, final state **Final**, 79s, started 2026-12-25T12:38:29.076Z.

- check f10955dd00b2426e69f8457ce19c48c160f0c11f99daf4edf21a999b5d52763a
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker B (simulated), Checker C (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code CBVNVD: present)
- OK: Checker B (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 75NMHS: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code P2LGRR: present)
- OK: the checker who lied (Checker D (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`c246a555d1ba396a…`](https://stellar.expert/explorer/testnet/tx/c246a555d1ba396a3ff0532b52f28de9d999c6fc60b302c64ba17c7c2c00eaba) |
| Checker D (simulated) was picked, with its stake at risk. | [`c246a555d1ba396a…`](https://stellar.expert/explorer/testnet/tx/c246a555d1ba396a3ff0532b52f28de9d999c6fc60b302c64ba17c7c2c00eaba) |
| Checker B (simulated) was picked, with its stake at risk. | [`c246a555d1ba396a…`](https://stellar.expert/explorer/testnet/tx/c246a555d1ba396a3ff0532b52f28de9d999c6fc60b302c64ba17c7c2c00eaba) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`cfcf5035050efc44…`](https://stellar.expert/explorer/testnet/tx/cfcf5035050efc44407b68dc324b9eae3eb56cebb673755834edaa81bea34ad1) |
| Checker B (simulated) sent a sealed answer. Nobody can read it yet. | [`6b2b8d1c2c2aa9c4…`](https://stellar.expert/explorer/testnet/tx/6b2b8d1c2c2aa9c46cc88007d7f07bd750ecb6f01625e91192e53f796d5361f2) |
| Both answers are sealed. The checkers can now open them. | [`6b2b8d1c2c2aa9c4…`](https://stellar.expert/explorer/testnet/tx/6b2b8d1c2c2aa9c46cc88007d7f07bd750ecb6f01625e91192e53f796d5361f2) |
| Checker B (simulated) answered YES. | [`8fc4de73cf729d76…`](https://stellar.expert/explorer/testnet/tx/8fc4de73cf729d76b956167bbbf48f3eca7a815d94362ec5f3a2e31e5bbbdbc1) |
| Checker D (simulated) answered NO. | [`cfd14222a7563dfb…`](https://stellar.expert/explorer/testnet/tx/cfd14222a7563dfb173d957a36b15b3fd756e9b6fdeb31a3f44b5864ace7692b) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`cfd14222a7563dfb…`](https://stellar.expert/explorer/testnet/tx/cfd14222a7563dfb173d957a36b15b3fd756e9b6fdeb31a3f44b5864ace7692b) |
| Checker C (simulated) answered YES in the open. | [`dc88ad0d26a89850…`](https://stellar.expert/explorer/testnet/tx/dc88ad0d26a89850ee015058eca9ed55c40850ae4df4c63375b22622ac339832) |
| Checker D (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`dc88ad0d26a89850…`](https://stellar.expert/explorer/testnet/tx/dc88ad0d26a89850ee015058eca9ed55c40850ae4df4c63375b22622ac339832) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`dc88ad0d26a89850…`](https://stellar.expert/explorer/testnet/tx/dc88ad0d26a89850ee015058eca9ed55c40850ae4df4c63375b22622ac339832) |
| Checker B (simulated) was paid 3.40 tUSDC. | [`dc88ad0d26a89850…`](https://stellar.expert/explorer/testnet/tx/dc88ad0d26a89850ee015058eca9ed55c40850ae4df4c63375b22622ac339832) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`dc88ad0d26a89850…`](https://stellar.expert/explorer/testnet/tx/dc88ad0d26a89850ee015058eca9ed55c40850ae4df4c63375b22622ac339832) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4829.00 | 4827.00 |
| checkerAWallet | 861.50 | 861.50 |
| checkerADeposit | 79.00 | 79.00 |
| checkerBWallet | 934.50 | 937.90 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 877.40 | 880.80 |
| checkerCDeposit | 85.00 | 85.00 |
| checkerDWallet | 907.20 | 907.20 |
| checkerDDeposit | 80.00 | 75.00 |
| protocolFees | 2.60 | 2.80 |
| insurance | 35.00 | 35.00 |
| contractHolds | 465.60 | 460.80 |

## liar-repeat-5: passed

Check `b2beaffb766b4a94edfe66805370be25323f7e7ba245bf181153bc9bb8abe758`, final state **Final**, 104s, started 2026-12-25T12:39:53.100Z.

- check b2beaffb766b4a94edfe66805370be25323f7e7ba245bf181153bc9bb8abe758
- OK: the check is final (status Final)
- OK: the answer on chain is YES, the made-up truth for this place (got yes)
- OK: another contract reading is_yes() gets the same answer
- OK: exactly two checkers match the result (Checker A (simulated), Checker C (simulated))
- OK: they shared 6.80 tUSDC: 3.40 tUSDC and 3.40 tUSDC
- OK: GET /v1/results gives the app the same answer with the transaction that settled it
- OK: Checker D (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code 3CMYS5: present)
- OK: Checker A (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code T6Q8R2: present)
- OK: Checker C (simulated)'s picture is stored and its SHA-256 is the hash it revealed on chain (a simulated picture showing code PKJSP9: present)
- OK: the checker who lied (Checker D (simulated)) lost 5.00 tUSDC and was paid nothing
- OK: a third checker was picked and answered in the open

| Step | Transaction |
|---|---|
| create_check (requester) | [`49ae388b9525331d…`](https://stellar.expert/explorer/testnet/tx/49ae388b9525331dcfdf8ec4de633f3bd7d72c6eb1d89eb8356fc62e1186b771) |
| Checker D (simulated) was picked, with its stake at risk. | [`49ae388b9525331d…`](https://stellar.expert/explorer/testnet/tx/49ae388b9525331dcfdf8ec4de633f3bd7d72c6eb1d89eb8356fc62e1186b771) |
| Checker A (simulated) was picked, with its stake at risk. | [`49ae388b9525331d…`](https://stellar.expert/explorer/testnet/tx/49ae388b9525331dcfdf8ec4de633f3bd7d72c6eb1d89eb8356fc62e1186b771) |
| Checker D (simulated) sent a sealed answer. Nobody can read it yet. | [`5732156719afc85b…`](https://stellar.expert/explorer/testnet/tx/5732156719afc85b2fca96d4ad68f29d8c3c0c32be6023789381f11d9657ba16) |
| Checker A (simulated) sent a sealed answer. Nobody can read it yet. | [`2effb2ffbce1e5d6…`](https://stellar.expert/explorer/testnet/tx/2effb2ffbce1e5d6e09d0db22d96ed769d02da2e53904f3695961dbc32517b6e) |
| Both answers are sealed. The checkers can now open them. | [`2effb2ffbce1e5d6…`](https://stellar.expert/explorer/testnet/tx/2effb2ffbce1e5d6e09d0db22d96ed769d02da2e53904f3695961dbc32517b6e) |
| Checker D (simulated) answered NO. | [`73559030142c4bd0…`](https://stellar.expert/explorer/testnet/tx/73559030142c4bd0966714d3084a60554c94752ae33af4d1e1b17e9bc72f65a4) |
| Checker A (simulated) answered YES. | [`b9bbd2cd07f3b2d3…`](https://stellar.expert/explorer/testnet/tx/b9bbd2cd07f3b2d36960bdeeaa3c371569c495e2b8775f1a80f6d07f06133233) |
| Checker C (simulated) was picked to give one more answer, in the open. | [`b9bbd2cd07f3b2d3…`](https://stellar.expert/explorer/testnet/tx/b9bbd2cd07f3b2d36960bdeeaa3c371569c495e2b8775f1a80f6d07f06133233) |
| Checker C (simulated) answered YES in the open. | [`bce20c741955b266…`](https://stellar.expert/explorer/testnet/tx/bce20c741955b2668b187ae76a7ea295f77ce3dc7868bd056cec9556061ab5d7) |
| Checker D (simulated)'s answer lost. It was charged 5.00 tUSDC. | [`bce20c741955b266…`](https://stellar.expert/explorer/testnet/tx/bce20c741955b2668b187ae76a7ea295f77ce3dc7868bd056cec9556061ab5d7) |
| The answer is YES. It is saved on Stellar, and the two who were right shared 5.00 tUSDC lost by others. | [`bce20c741955b266…`](https://stellar.expert/explorer/testnet/tx/bce20c741955b2668b187ae76a7ea295f77ce3dc7868bd056cec9556061ab5d7) |
| Checker A (simulated) was paid 3.40 tUSDC. | [`bce20c741955b266…`](https://stellar.expert/explorer/testnet/tx/bce20c741955b2668b187ae76a7ea295f77ce3dc7868bd056cec9556061ab5d7) |
| Checker C (simulated) was paid 3.40 tUSDC. | [`bce20c741955b266…`](https://stellar.expert/explorer/testnet/tx/bce20c741955b2668b187ae76a7ea295f77ce3dc7868bd056cec9556061ab5d7) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| requester | 4827.00 | 4825.00 |
| checkerAWallet | 861.50 | 864.90 |
| checkerADeposit | 79.00 | 79.00 |
| checkerBWallet | 937.90 | 937.90 |
| checkerBDeposit | 84.00 | 84.00 |
| checkerCWallet | 880.80 | 884.20 |
| checkerCDeposit | 85.00 | 85.00 |
| checkerDWallet | 907.20 | 907.20 |
| checkerDDeposit | 75.00 | 70.00 |
| protocolFees | 2.80 | 3.00 |
| insurance | 35.00 | 35.00 |
| contractHolds | 460.80 | 456.00 |
