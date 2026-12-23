# Testnet evidence: in-place upgrade

Stellar testnet, 23 December 2026. One contract, upgraded from version 1 to version 2 without redeploying. The bank and rates are simulated.

Contract: [`CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4`](https://stellar.expert/explorer/testnet/contract/CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4)

1. Deployed as version 1 (code `ac5bcb513a94…`), then settled one payout (the `normal` scenario).
2. State recorded: `{"contract":"CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4","version":1,"delay":"60","protocolFees":"0.20","deposits":"300.00","contractHolds":"300.20","providerA":1,"providerB_deposit":"300.00","payout":"Settled"}`
3. Built version 2 and ran `npm run upgrade`:

```
> landed@0.1.0 upgrade
> tsx scripts/upgrade.ts

(Use `node --trace-warnings ...` to show where the warning was created)
[upgrade] uploading the new code (b129071c5d2c…)
[upgrade] announced; it can run after the timelock
[upgrade] timelock: 61s left
[upgrade] timelock: 51s left
[upgrade] timelock: 36s left
[upgrade] timelock: 21s left
[upgrade] timelock: 6s left
[upgrade] timelock: 1s left
[upgrade] upgraded: version 1 -> 2; stored data is readable

Upgraded CBHI4MBZ5VV2HDDUSC22ZJGOFIVWXOBKV4R3ZDJ3ME2YXV6LEJWG74Z4
  now running code b129071c5d2c49864c5744ebde6fd3050d6ba0e89deeeb1b733bc2d1c6080880 (version 2)
  previous code     ac5bcb513a94d16807ed1f2c41be1e77d637b11dffb099fd54bd6dafd5596fac
  announced in tx   2a4538c61fb525430d4297b026e869f93bbc96014d505d30946fe304f83a2dfd
  executed in tx    f33703d583efb84f93763b914bbdfb47d6d762a3a2557af848c3173aa597c2a2
```

4. State recorded again: the same contract, now `"version":2`; the old payout is still `Settled`, protocol fees `0.20`, deposits `300.00`, the contract's token balance `300.20` and provider A's `delivered` count are all unchanged.
5. New scenarios on the upgraded contract all passed: `normal`, `failover` (provider A's late penalty charged in mTBILL) and `dispute`. Their transactions are in [EVIDENCE-upgrade-scenarios.md](EVIDENCE-upgrade-scenarios.md).

The announce and execute transactions are `2a4538c61fb5…` and `f33703d583ef…` in the output above.
