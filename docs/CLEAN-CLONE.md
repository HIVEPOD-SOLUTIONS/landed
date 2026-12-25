# A run from a fresh clone

Written by hand from one run on 25 December 2026. It answers one question: does a person who clones the repository and types one command get a working demo?

**What was done.** Commit `60ef361` of the `checks` branch was cloned into an empty folder, on a machine whose default `node` is version 14. Nothing was installed or set by hand. Two commands were run:

```bash
./landed start
./landed smoke
```

**What happened.**

| | |
|---|---|
| Node | The launcher found Node 22 by itself. |
| Time until the page answered | 6 minutes 28 seconds: 37 seconds installing dependencies, about 5 minutes 20 seconds creating and funding 13 testnet accounts, issuing the test token, deploying the contract and registering four simulated checkers, then 11 seconds building the web app. |
| Contract | It deployed its own: [`CCAFIQ4ND5QSBLDG54O665G46YR6T4UUPTACYHTKUHB4MBF2AXAUFJUV`](https://stellar.expert/explorer/testnet/contract/CCAFIQ4ND5QSBLDG54O665G46YR6T4UUPTACYHTKUHB4MBF2AXAUFJUV), running the same code as the record in `EVIDENCE.md` (WASM hash `7499b4a5…`). |
| `./landed smoke` | Passed in 66 seconds. One simulated checker lied, a third decided, the answer on chain was the made-up truth, the liar lost 5.00 tUSDC and the two who were right were paid 3.40 tUSDC each. Check `b066a763298c1dd673e13dee74c1ec3647854b19783746a822a6ddec99421f69`, settled in [`a51c7cf7a83d…`](https://stellar.expert/explorer/testnet/tx/a51c7cf7a83d26b3b8538b87576a8fb005c5ba3da9b45ce20a48ec1d96872dd5). |

**The Docker image** (`Dockerfile`) was built once from the same tree. Inside it were the same contract code (WASM hash `7499b4a5…`) and the built web app. The container was not started, so a first start inside Docker is not checked here.

**What this does not show.** It was one run, on Linux, on the machine the project was built on (so Chrome and a fast network were there). It did not run the browser tour or the full scenario set from the clone.
