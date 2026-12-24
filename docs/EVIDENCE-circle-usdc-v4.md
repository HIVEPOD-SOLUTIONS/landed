# Testnet evidence: the Circle-USDC instance on contract version 4

The Circle-USDC contract (`CC5OW4J2…JM2CH`) was upgraded in place from version 3 to 4 and then ran these four scenarios with 5 USDC payouts on Circle's own testnet USDC: a normal payout, a failover, OpenZeppelin pause and two-step ownership, and a 2-of-3 multisig owning the contract. The full 22-scenario run is on the self-issued token (`docs/EVIDENCE.md`).

Generated 2026-12-24T08:28:14.296Z by `npm run evidence`. Stellar **testnet** only. The bank and exchange rate are simulated.

- Landed contract: [`CC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JM2CH`](https://stellar.expert/explorer/testnet/contract/CC5OW4J2BUKMZCEZUIG7QWQVDYZXCRLSOX3NTTXWMRJRZQOKPG7JM2CH)
- Token (circle): `USDC` contract [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA), issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
- Deploy transaction: [`73d9f5fb30b3d8d3630a1e27a5faef20c38ad87b69f7d9ddbc4337b87b77d019`](https://stellar.expert/explorer/testnet/tx/73d9f5fb30b3d8d3630a1e27a5faef20c38ad87b69f7d9ddbc4337b87b77d019)
- Contract WASM hash: `dfc8218ab64322cb3e5086b1af3906911c0859b8bad245fe8e1bd6c5244318e0`

## normal: passed

Payout `a819d8dde4943e2f207857847a643e16df2618b04a787aa2da8da12f65c5feb0`, final state **Settled**, 59s.

- payout a819d8dde4943e2f207857847a643e16df2618b04a787aa2da8da12f65c5feb0
- reserve taken: primary 120% (rated Poor), backup 100% (rated New)

| Step | Transaction |
|---|---|
| create_payout (sender) | [`5a0e9b22f88cc9ab…`](https://stellar.expert/explorer/testnet/tx/5a0e9b22f88cc9ab729fc26543651571c725542a1a416a595fefeb339713b744) |
| confirm_received (sender) | [`d77357bcc99c21ae…`](https://stellar.expert/explorer/testnet/tx/d77357bcc99c21ae3456a9daa2d9b3e5a82c6f1a10e7d69ee0dc43142dc59c89) |
| proof | [`b36815e7ba85d4dd…`](https://stellar.expert/explorer/testnet/tx/b36815e7ba85d4ddfe579820c4b6bd86426eefad7c8d4e6b3f113e051a4a71ad) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 24.575 | 19.50 |
| providerAWallet | 54.315 | 59.38 |
| providerADeposit | 15.00 | 15.00 |
| providerBWallet | 30.04 | 30.04 |
| providerBDeposit | 15.00 | 15.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.07 | 0.08 |
| insurance | 1.00 | 1.00 |
| contractHolds | 31.07 | 31.08 |

## ownership: passed

Payout `a866f6e92fdb5b8191a9869156cb873c8e1a76a95531711a07a8618914049536`, final state **Settled**, 118s.

- payout a866f6e92fdb5b8191a9869156cb873c8e1a76a95531711a07a8618914049536
- reserve taken: primary 120% (rated Poor), backup 100% (rated New)
- a new payout while paused: refused as expected (quote failed after 4 tries: POST /v1/payouts -> 502 HostError: Error(Contract, #1))
- pause by a non-owner: refused as expected (pause: HostError: Error(Contract, #48))
- renounce_ownership: refused as expected (renounce_ownership: HostError: Error(Contract, #47))
- pause by the OLD owner: refused as expected (pause: HostError: Error(Contract, #48))
- contract version 4, owner GA4YJ35PRDJ2NIVHMTLHNAXYNZFIL2YASIPKTKBQAPAH5NVGNGW4SO77

| Step | Transaction |
|---|---|
| create_payout (sender) | [`a5236ed7e510fce6…`](https://stellar.expert/explorer/testnet/tx/a5236ed7e510fce6ba891625693157983071e60f33ed495eef13a17aea596f9c) |
| pause (owner) | [`c4c957f2211f8976…`](https://stellar.expert/explorer/testnet/tx/c4c957f2211f89769e74f71724e2bf7b8bfafaaaea6c774cea9ca772f6c98784) |
| confirm_received while PAUSED (settlement is never blocked) | [`39dc9d89ad03ca07…`](https://stellar.expert/explorer/testnet/tx/39dc9d89ad03ca079d18bcee31c9b63076cb40d9448c404ffcc22174ff6e1d58) |
| unpause (owner) | [`d67adfd0532be1e1…`](https://stellar.expert/explorer/testnet/tx/d67adfd0532be1e1db7635b86208ce0772c4cb312de9a31d9a22daab57ff2f68) |
| transfer_ownership (offer; nothing changes yet) | [`b25086bec0b49257…`](https://stellar.expert/explorer/testnet/tx/b25086bec0b49257d6d648e84f087faab4cd0303323770aaf0616f62c5e0f872) |
| accept_ownership (new owner) | [`624013b085ffe029…`](https://stellar.expert/explorer/testnet/tx/624013b085ffe029e2084ac9c09313a4ce69c7efc8f7c889ca1745edbfafba13) |
| transfer_ownership back (new owner offers) | [`111115ffdcc5c2bc…`](https://stellar.expert/explorer/testnet/tx/111115ffdcc5c2bc6b45f083339bba2c67ab01876d66c7b05f9fd1c815226424) |
| accept_ownership (original owner) | [`c891d5dd4956f9b9…`](https://stellar.expert/explorer/testnet/tx/c891d5dd4956f9b90fa561a53ba9b4d188e1d6565924e5555f0603b4886903de) |
| proof | [`d7e79399996af35c…`](https://stellar.expert/explorer/testnet/tx/d7e79399996af35c959ffefbe7fdfe4209f7d28204b31eef11d2f3ef15ae37ce) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 19.50 | 34.425 |
| providerAWallet | 59.38 | 64.445 |
| providerADeposit | 15.00 | 15.00 |
| providerBWallet | 30.04 | 30.04 |
| providerBDeposit | 15.00 | 15.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.08 | 0.09 |
| insurance | 1.00 | 1.00 |
| contractHolds | 31.08 | 31.09 |

## multisig: passed

Payout `46ad3e468fb2e68caf968fbfeafd037135dc57d426f9b8b1ac1b295fe2b91257`, final state **Settled**, 112s.

- payout 46ad3e468fb2e68caf968fbfeafd037135dc57d426f9b8b1ac1b295fe2b91257
- reserve taken: primary 120% (rated Poor), backup 100% (rated New)
- multisig account CCTMIQLOSSYYJD5GC5UJZM3AEN3Z7O23TVMEM7N45RVHQPRPCOZ2TLZW: 2 of 3 ed25519 keys; it now owns the contract
- pause with ONE of the three keys: refused as expected (pause: HostError: Error(Auth, InvalidAction))
- pause by the old admin key: refused as expected (pause: HostError: Error(Contract, #48))
- pause signed twice by the SAME key: refused as expected (pause: HostError: Error(Auth, InvalidAction))
- ownership is back with GA4YJ35PRDJ2NIVHMTLHNAXYNZFIL2YASIPKTKBQAPAH5NVGNGW4SO77

| Step | Transaction |
|---|---|
| create_payout (sender) | [`9abe4d82167109be…`](https://stellar.expert/explorer/testnet/tx/9abe4d82167109be38729d8230916d95a3085f20851fda08132717a4f399e6bc) |
| confirm_received (sender) | [`d5ca13c72685b9e2…`](https://stellar.expert/explorer/testnet/tx/d5ca13c72685b9e26a4cf64c3e23c58db0dd410a4574157a7e240f5a037d136f) |
| transfer_ownership: the admin offers ownership to the multisig account | [`d39037b6bdab91dc…`](https://stellar.expert/explorer/testnet/tx/d39037b6bdab91dc5153adc179937fe511fe3b4f0d5bc2d45950766f643386df) |
| accept_ownership: signed by 2 of 3 keys | [`5b7f0643ea159ecb…`](https://stellar.expert/explorer/testnet/tx/5b7f0643ea159ecbd6dc703c0dfe2c8dedbeb3e263cca3fe6d7642cab484c459) |
| pause: signed by keys 1 and 3 | [`77859209c4cb3271…`](https://stellar.expert/explorer/testnet/tx/77859209c4cb3271318e28ccadbae2908091b266f01b657c8c5ef212726c0f21) |
| unpause: signed by keys 2 and 3 | [`19bc522f5b045c0c…`](https://stellar.expert/explorer/testnet/tx/19bc522f5b045c0cf063ec438700ead58359647246789ea765f2a16bfcc4ef4d) |
| transfer_ownership back: signed by 2 of 3 keys | [`45e0449648d17189…`](https://stellar.expert/explorer/testnet/tx/45e0449648d17189fa01f6d29922eed76b983eda169958501aba411c1951e04d) |
| accept_ownership: the admin takes it back | [`5abdbf4e91f49c25…`](https://stellar.expert/explorer/testnet/tx/5abdbf4e91f49c2580cbead26c2b17262c7fd3125b3cc3ba77b02fdc9f57cf6e) |
| proof | [`0e352a4d6a546860…`](https://stellar.expert/explorer/testnet/tx/0e352a4d6a546860e2a38bdaf96b3725a23a4d2f86309647ddc3396634f35c3f) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 34.425 | 29.35 |
| providerAWallet | 64.445 | 69.51 |
| providerADeposit | 15.00 | 15.00 |
| providerBWallet | 30.04 | 30.04 |
| providerBDeposit | 15.00 | 15.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.09 | 0.10 |
| insurance | 1.00 | 1.00 |
| contractHolds | 31.09 | 31.10 |

## failover: passed

Payout `c9e252632a85181503f950964d081ae2a6b5d481018b01b5510e3fc41338eced`, final state **Settled**, 124s.

- payout c9e252632a85181503f950964d081ae2a6b5d481018b01b5510e3fc41338eced
- reserve taken: primary 100% (rated Fair), backup 100% (rated New)
- killed provider A right after the payout was created

| Step | Transaction |
|---|---|
| create_payout (sender) | [`c47bf7172c1223c2…`](https://stellar.expert/explorer/testnet/tx/c47bf7172c1223c2c1f915b9094dba64cb5d2fd29da29ef62d8829b78f5c07f8) |
| confirm_received (sender) | [`f8dbe96f82f1fcd3…`](https://stellar.expert/explorer/testnet/tx/f8dbe96f82f1fcd384ee5ba09ce75d1538a7c624047d25cf9f94da61bc2b9fdc) |
| penalized | [`2210f451fc20e2dc…`](https://stellar.expert/explorer/testnet/tx/2210f451fc20e2dca47afe3ffea11f5b11ca8f866ee8963a58aa099977be5f0d) |
| proof | [`e56acb461a97a960…`](https://stellar.expert/explorer/testnet/tx/e56acb461a97a960471305dcee1ee9ba6723e927a2912244cb02df73c3f425e3) |

| Balance (tUSDC) | Before | After |
|---|---:|---:|
| sender | 29.35 | 24.30 |
| providerAWallet | 69.51 | 69.51 |
| providerADeposit | 15.00 | 14.90 |
| providerBWallet | 30.04 | 35.18 |
| providerBDeposit | 15.00 | 15.00 |
| bondsHeld | 0.00 | 0.00 |
| protocolFees | 0.10 | 0.11 |
| insurance | 1.00 | 1.00 |
| contractHolds | 31.10 | 31.01 |
