import { useCallback, useEffect, useState } from "react";
import { parseUnits } from "@landed/shared-browser";
import { api, ApiFailure, type DemoInfo, type QuoteResponse } from "./api";
import { Notice, Skeleton, mmss, naira, short, usd } from "./ui";
import { createOzWallet, loadOzWallet, type StoredOzWallet } from "./ozwallet";
import { createPasskey, loadPasskey, passkeySupported, savePasskey, type StoredPasskey } from "./passkey";
import { getWallet, resetWallet } from "./wallet";
import { CctpCard } from "./Cctp";

const PRESETS = [
  { id: "normal", label: "Normal transfer", account: "0000000001", note: "Succeeds a few seconds after the provider sends it." },
  { id: "invalid", label: "Invalid account", account: "0000000000", note: "The bank rejects the account. The sender is refunded and nobody is penalised." },
  { id: "stuck", label: "Stuck as pending", account: "0000000009", note: "The bank leaves it pending for 10 minutes. The attestor refuses to sign, so the deadline passes." },
] as const;

export function Send({ info, onSent }: { info: DemoInfo | null; onSent: (id: string) => void }) {
  const wallet = getWallet();
  const [balance, setBalance] = useState<string | null>(null);
  const [walletBusy, setWalletBusy] = useState<string | null>(null);
  const [walletMsg, setWalletMsg] = useState<string | null>(null);

  const [amount, setAmount] = useState("100");
  const [name, setName] = useState("Test Recipient");
  const [bank, setBank] = useState("000");
  const [account, setAccount] = useState("0000000001");
  const [preset, setPreset] = useState<string>("normal");
  const [payMode, setPayMode] = useState<"wallet" | "deposit">("wallet");
  const [passkey, setPasskey] = useState<StoredPasskey | null>(loadPasskey);
  const [usePasskey, setUsePasskey] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [oz, setOz] = useState<StoredOzWallet | null>(loadOzWallet);
  const [useOz, setUseOz] = useState(false);
  const [ozBusy, setOzBusy] = useState(false);

  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshBalance = useCallback(() => {
    api.balance(wallet.public).then((b) => setBalance(b.balance), () => setBalance(null));
  }, [wallet.public]);
  useEffect(refreshBalance, [refreshBalance]);

  const code = info?.token.code ?? "tUSDC";

  async function getTestTokens() {
    setWalletBusy("Preparing your demo wallet…");
    setWalletMsg(null);
    try {
      const prep = await api.walletPrepare(wallet.public);
      if (prep.needs_trustline && prep.xdr && prep.network_passphrase) {
        setWalletBusy("Adding the test token to your wallet…");
        await api.submit(wallet.sign(prep.xdr, prep.network_passphrase));
      }
      setWalletBusy("Receiving test tokens…");
      const f = await api.walletFund(wallet.public);
      setWalletMsg(f.funded ? "Added 1,000 test tokens." : "Your wallet already has enough test tokens.");
      refreshBalance();
    } catch (e) {
      setWalletMsg(e instanceof ApiFailure ? e.message : "Something went wrong.");
    } finally {
      setWalletBusy(null);
    }
  }

  async function makePasskey() {
    setError(null);
    setPasskeyBusy(true);
    try {
      const created = await createPasskey();
      const acct = await api.passkeyAccount(created.publicKeyHex);
      const stored = { credentialId: created.credentialId, account: acct.account };
      savePasskey(stored);
      setPasskey(stored);
      setUsePasskey(true);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : "Could not create a passkey.");
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function makeOz() {
    if (!info) return;
    setError(null);
    setOzBusy(true);
    try {
      const w = await createOzWallet(info);
      setOz(w);
      setUseOz(true);
      setUsePasskey(false);
      setQuote(null);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : "Could not create the wallet.");
    } finally {
      setOzBusy(false);
    }
  }

  async function getQuote(ev: React.FormEvent) {
    ev.preventDefault();
    setError(null);
    setQuote(null);
    let units: bigint;
    try {
      units = parseUnits(amount);
    } catch {
      setError("Enter an amount like 100 or 25.5 (up to 7 decimals).");
      return;
    }
    setBusy("Asking providers for signed quotes…");
    try {
      setQuote(await api.quote({ amount: units.toString(), currency: "NGN", sender: wallet.public, ...(payMode === "deposit" ? { mode: "deposit" as const } : {}), ...(usePasskey && passkey ? { confirmer: passkey.account } : useOz && oz ? { confirmer: oz.account } : {}), recipient: { name, bank_code: bank, account_number: account } }));
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "Could not get a quote.");
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!quote) return;
    setError(null);
    setBusy("Building the transaction…");
    try {
      const p = await api.createPayout(quote.quote_id);
      setBusy("Signing with your demo wallet…");
      const signed = wallet.sign(p.xdr, p.network_passphrase);
      setBusy("Waiting for Stellar to confirm…");
      await api.submit(signed);
      onSent(p.payout_id);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "Could not send the payout.");
      setBusy(null);
    }
  }

  const enough = balance !== null && quote ? BigInt(balance) >= BigInt(quote.total_to_lock) : true;
  const activePreset = PRESETS.find((p) => p.id === preset);

  return (
    <>
      <section className="card" aria-labelledby="wallet-h">
        <h2 id="wallet-h">Your demo wallet</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          A throwaway key kept in this browser. It only works on the Stellar test network.
        </p>
        <dl className="kv">
          <dt>Address</dt>
          <dd className="mono" title={wallet.public}>{short(wallet.public)}</dd>
          <dt>Balance</dt>
          <dd>{balance === null ? "…" : usd(balance, code)}</dd>
        </dl>
        <div className="actions">
          <button className="btn" onClick={getTestTokens} disabled={walletBusy !== null}>
            {walletBusy ?? "Get test tokens"}
          </button>
          <button
            className="btn"
            onClick={() => {
              if (confirm("Replace this demo wallet with a new one? Any test tokens in it will be lost.")) {
                resetWallet();
                location.reload();
              }
            }}
          >
            New wallet
          </button>
        </div>
        {walletMsg && <Notice kind="info">{walletMsg}</Notice>}
        {info?.token.mode === "circle" && <CctpCard address={wallet.public} onDone={refreshBalance} />}
      </section>

      <form className="card" onSubmit={getQuote} aria-labelledby="send-h">
        <h2 id="send-h">Send money to a bank account</h2>
        <p className="hint" style={{ marginTop: 0 }}>Fictional recipient. The bank is simulated.</p>

        <label htmlFor="amount">Amount to send ({code})</label>
        <input id="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-describedby="amount-hint" />
        <div id="amount-hint" className="hint">Between 1 and 100 {code}.</div>

        <label htmlFor="rname">Recipient name</label>
        <input id="rname" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="off" />

        <div className="row">
          <div>
            <label htmlFor="bank">Bank code</label>
            <input id="bank" inputMode="numeric" pattern="\d{3}" maxLength={3} value={bank} onChange={(e) => setBank(e.target.value)} required autoComplete="off" />
          </div>
          <div style={{ flex: 2 }}>
            <label htmlFor="acct">Account number</label>
            <input id="acct" inputMode="numeric" pattern="\d{10}" maxLength={10} value={account} onChange={(e) => { setAccount(e.target.value); setPreset(""); }} required autoComplete="off" />
          </div>
        </div>

        <div role="group" aria-label="Demo account scenarios">
          <div className="hint" style={{ marginTop: 10 }}>Pick a simulated bank scenario:</div>
          <div className="chips">
            {PRESETS.map((p) => (
              <button type="button" key={p.id} className="chip" aria-pressed={preset === p.id} onClick={() => { setPreset(p.id); setAccount(p.account); }}>
                {p.label}
              </button>
            ))}
          </div>
          {activePreset && <p className="hint">{activePreset.note}</p>}
        </div>

        <fieldset style={{ border: 0, padding: 0, margin: "14px 0 0" }}>
          <legend style={{ fontWeight: 600, fontSize: "0.9rem", padding: 0 }}>How will you pay?</legend>
          <div className="chips" role="radiogroup" aria-label="Payment method">
            <button type="button" role="radio" aria-checked={payMode === "wallet"} className="chip" aria-pressed={payMode === "wallet"} onClick={() => { setPayMode("wallet"); setQuote(null); }}>
              From this demo wallet
            </button>
            <button type="button" role="radio" aria-checked={payMode === "deposit"} className="chip" aria-pressed={payMode === "deposit"} onClick={() => { setPayMode("deposit"); setQuote(null); }}>
              From any wallet (deposit address)
            </button>
          </div>
          {payMode === "deposit" && <p className="hint">You get a one-time deposit address. Nothing is locked until your deposit of the exact amount arrives.</p>}
        </fieldset>

        {passkeySupported() && (
          <fieldset style={{ border: 0, padding: 0, margin: "14px 0 0" }}>
            <legend style={{ fontWeight: 600, fontSize: "0.9rem", padding: 0 }}>Who confirms receipt?</legend>
            <div className="chips">
              <button type="button" className="chip" aria-pressed={!usePasskey && !useOz} onClick={() => { setUsePasskey(false); setUseOz(false); setQuote(null); }}>I confirm</button>
              <button type="button" className="chip" aria-pressed={usePasskey} disabled={passkeyBusy} onClick={() => { if (passkey) { setUsePasskey(true); setUseOz(false); setQuote(null); } else void makePasskey(); }}>
                {passkeyBusy ? "Creating a passkey…" : passkey ? "The recipient, with a passkey" : "Create a recipient passkey"}
              </button>
              {info?.smart_account && (
                <button type="button" className="chip" aria-pressed={useOz} disabled={ozBusy} onClick={() => { if (oz) { setUseOz(true); setUsePasskey(false); setQuote(null); } else void makeOz(); }}>
                  {ozBusy ? "Creating an OpenZeppelin wallet…" : oz ? "The recipient, with an OpenZeppelin wallet" : "Create an OpenZeppelin wallet (Smart Account Kit)"}
                </button>
              )}
            </div>
            <p className="hint">The recipient confirms with a fingerprint or face scan and needs no XLM: a sponsor pays the network fee. <strong>Experimental: tested with a virtual authenticator, not yet with a physical sensor.</strong> The OpenZeppelin option uses the Smart Account Kit and a public relayer run by others; it is not audited.</p>
          </fieldset>
        )}

        <div className="actions">
          <button className="btn primary block" type="submit" disabled={busy !== null}>
            {busy && !quote ? busy : "Get quote"}
          </button>
        </div>
        {error && <Notice kind="error">{error}</Notice>}
      </form>

      {busy && !quote && <div className="card"><Skeleton /></div>}

      {quote && (
        <section className="card" aria-labelledby="quote-h">
          <h2 id="quote-h">Your quote</h2>
          <div className="big">{naira(quote.fiat_minor)}</div>
          <p className="hint">arrives in the recipient's bank account</p>
          <dl className="kv">
            <dt>You send</dt>
            <dd>{usd(quote.amount, code)}</dd>
            <dt>Fee</dt>
            <dd>
              {usd(quote.fee, code)} <span className="hint">({(quote.fee_bps / 100).toFixed(2).replace(/\.?0+$/, "")}%, {quote.fee_reason.provider} is rated {quote.fee_reason.label} at {quote.fee_reason.score}/100)</span>
            </dd>
            <dt>Locked in the contract</dt>
            <dd>{usd(quote.total_to_lock, code)}</dd>
            <dt>Main provider</dt>
            <dd>{quote.primary.name}</dd>
            <dt>Backup provider</dt>
            <dd>{quote.backup.name}</dd>
            <dt>Main provider's deadline</dt>
            <dd>{mmss(Number(quote.primary_window_seconds))} (demo timing)</dd>
          </dl>
          <p style={{ marginTop: 12 }}><strong>Why two providers?</strong> {quote.on_failure}</p>
          <details>
            <summary>How the providers were compared</summary>
            <table>
              <thead><tr><th>Provider</th><th className="num">Offered</th><th>Role</th></tr></thead>
              <tbody>
                <tr><td>{quote.primary.name}</td><td className="num">{naira(quote.primary.offered_fiat_minor)}</td><td>Main (best offer)</td></tr>
                <tr><td>{quote.backup.name}</td><td className="num">{naira(quote.backup.offered_fiat_minor)}</td><td>Backup (next best)</td></tr>
              </tbody>
            </table>
            <p className="hint">Both quotes pay the recipient the same naira amount: the lower offer. Rates are mock values.</p>
            {quote.excluded.length > 0 && <p className="hint">Not available: {quote.excluded.map((x) => `${x.name} (${x.reason})`).join(", ")}.</p>}
          </details>
          {quote.mode === "deposit" && <Notice kind="info">After you create it, you will get a deposit address. Send exactly {usd(quote.total_to_lock, code)} to it within {mmss(Number(quote.funding_window_seconds ?? 0))}.</Notice>}
          {!enough && quote.mode !== "deposit" && <Notice kind="warn">Your wallet needs at least {usd(quote.total_to_lock, code)}. Use "Get test tokens" above.</Notice>}
          <div className="actions">
            <button className="btn primary block" onClick={send} disabled={busy !== null || !enough}>
              {busy ?? (quote.mode === "deposit" ? "Create deposit address" : "Send payout")}
            </button>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
        </section>
      )}
    </>
  );
}
