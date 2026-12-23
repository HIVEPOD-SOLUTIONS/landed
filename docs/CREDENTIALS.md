# Getting the credentials (all free, all test mode)

Nothing here needs a real-money account, and the project refuses live keys. Never commit a key: put them in your shell or an ignored `.env`, and never paste them into chat.

What works **without** any of this: everything in `npm run demo`, including the Smart Account Kit wallet (it uses a public testnet relayer run by others).

## 1. OpenZeppelin Channels (your own relayer key)

Optional. It makes the API submit confirmations through OpenZeppelin's managed relayer with your own key, instead of the shared public proxy.

1. Open https://channels.openzeppelin.com/testnet/gen in a browser. The testnet page needs no sign-in; it shows you a key once. Copy it.
2. Run the demo with it:
   ```bash
   CHANNELS_API_KEY=your_key npm run demo
   ```
3. Check: `curl localhost:4000/demo/info` shows `"fee_payer": "relayer (channels)"`. Then `npm run ui-tour -- --only oz`.

Limits: a fair-use fee cap per key that resets after 24 hours. Mainnet keys are separate and not for this project.

## 2. Paystack test mode (the "real provider" sandbox)

1. Sign up at https://paystack.com (a Nigerian business is not needed for test mode). Open the dashboard, switch the toggle to **Test mode**.
2. Settings, then API Keys & Webhooks: copy the **Test Secret Key**. It starts with `sk_test_`. If it starts with `sk_live_`, you are in the wrong mode: do not use it.
3. Settings, then Preferences (Transfers): turn **off** "Confirm transfers before sending" (otherwise each transfer waits for an OTP and Landed sees it as pending).
4. Run:
   ```bash
   LANDED_BANK=paystack PAYSTACK_SECRET_KEY=sk_test_your_key npm run demo
   ```
   In the web form use Paystack's test account (bank code `057`, account `0000000001`).
5. Check the Paystack dashboard's Transfers page in test mode, and run `npm run smoke`.

No account yet? `npm run fake-paystack` in one terminal, then in another: `LANDED_BANK=paystack PAYSTACK_SECRET_KEY=sk_test_fake PAYSTACK_URL=http://127.0.0.1:4590 npm run demo`. It is a stand-in, not Paystack.

If a real run fails, the likely causes are in `DECISIONS.md` ("Not run against Paystack itself"). Send me the error and I will fix the driver.

## 3. CCTP: USDC from Arc Testnet into a Stellar wallet

You need two throwaway wallets, each used only for testnet:
1. **An Arc Testnet wallet (EVM).** Create any new EVM wallet and copy its private key (`0x` and 64 hex characters). Add the Arc Testnet network (https://docs.arc.io/arc/references/connect-to-arc). Get test USDC at https://faucet.circle.com, choosing Arc Testnet. Arc uses USDC for gas, so one faucet drip covers both.
2. **A Stellar testnet account with a USDC trustline.** Use the demo sender from the Circle-USDC instance, or a new one from https://lab.stellar.org (fund it with friendbot, then add the trustline for Circle's testnet USDC, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`).
3. Run (keys only in your shell):
   ```bash
   EVM_PRIVATE_KEY=0x... STELLAR_SECRET_KEY=S... npm run cctp:in -- --amount 5 --to G_YOUR_WALLET
   ```
   It burns on Arc, waits for Circle's attestation (several minutes), then mints and forwards on Stellar. Check the printed explorer link, and that the wallet's USDC balance went up.
4. Use it with the Circle-USDC instance (`LANDED_STATE_DIR=$PWD/.landed-circle`).

Warning from Circle: a wrong `mintRecipient` or `destinationCaller` loses funds for good. The script fixes both to Circle's forwarder; do not edit them.

## What I cannot do for you

Create these accounts, hold the keys, or run the Paystack and CCTP steps with them. Once you have run them, send me any error text (never the keys) and I will fix what the real services show.
