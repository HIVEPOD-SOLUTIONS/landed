# A run from a fresh clone

Written by hand from one run on 25 December 2026. It answers one question: does a person who clones the repository and types one command get a working demo?

**What was done.** Commit `e8aa603` of `main` (the contract at version 3 with the private draw, locations, appeals, the ID desk and x402) was cloned into an empty folder, on a machine whose default `node` is version 14. Nothing was installed or set by hand. Two commands were run:

```bash
./landed start
./landed smoke
```

**What happened.**

| | |
|---|---|
| Node | The launcher found Node 22 by itself (the machine's own `node --version` said v14.18.1). |
| Time until the page answered | 6 minutes 33 seconds (393 seconds). That covers installing the dependencies, creating and funding 18 testnet accounts, issuing the test token, deploying the contract, registering seven simulated checkers (each with an ID desk statement and a draw chain) and building the web app. The parts were not timed one by one this time. |
| Contract | It deployed its own: [`CAPWJ75RFG7LMDSKFWVMTF5PJ25TSUP2QAX3L6I5BW7FSN7WJTVQLAE2`](https://stellar.expert/explorer/testnet/contract/CAPWJ75RFG7LMDSKFWVMTF5PJ25TSUP2QAX3L6I5BW7FSN7WJTVQLAE2), running the same code as the record in `EVIDENCE.md` (WASM hash `7881747122c2…`). |
| `./landed smoke` | Passed: the check was final 81 seconds after it was asked. One simulated checker lied (it answered No), a third checker answered in the open, and the answer on chain was the made-up truth (Yes). The liar lost 5.00 tUSDC and the two who were right were paid 3.40 tUSDC each. Check `0740d1098b09c79d15c6a45706f78fa4576783a0275849bf4e716237470949b9`, settled in [`6712a2db2457…`](https://stellar.expert/explorer/testnet/tx/6712a2db24575bb147d170c86498b86d476e7bcd3ced13e4489374f437ba611c). |

**The Docker image** (`Dockerfile`) was built from the same tree, and this time it was also started. The build took 76 seconds. Inside the image were the same contract code (WASM hash `7881747122c2…`), the built web app and Node 22. A container started with an empty data volume answered after 5 minutes 44 seconds: `/health` said ok, the web page came back with status 200, and `/v1/info` listed the private draw, location, appeals, identity and x402 features. It deployed its own contract ([`CC7SPORO3GLCIIYDOQCMOIIALAPVA36PREHCXBNFVG273Q6FUJ6YCWKD`](https://stellar.expert/explorer/testnet/contract/CC7SPORO3GLCIIYDOQCMOIIALAPVA36PREHCXBNFVG273Q6FUJ6YCWKD)) with seven checkers on duty. The same smoke scenario was run inside the container with `docker exec` and passed (final after 76 seconds), and Docker reported the container healthy. The container, its volume and the image were removed afterwards.

**What this does not show.** It was one run, on Linux, on the machine the project was built on (so Chrome and a fast network were there). It did not run the browser tour or the full scenario set from the clone. In Docker, the Caddy HTTPS front, a real domain, the GitHub Actions deploy and a VM were not tried: only the `landed` image on its own. Nothing here involves a phone.
