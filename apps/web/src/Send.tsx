import { useCallback, useEffect, useState } from "react";
import { parseUnits } from "@landed/shared-browser";
import { api, ApiFailure, type DemoInfo, type QuoteResponse } from "./api";
import { Badge, Busy, HeroAmount, Notice, Row, Skeleton, mmss, naira, short, usd } from "./ui";
import { ChevronDownIcon, KeyIcon } from "./icons";
import { createOzWallet, loadOzWallet, type StoredOzWallet } from "./ozwallet";
import { createPasskey, loadPasskey, passkeySupported, savePasskey, type StoredPasskey } from "./passkey";
import { getWallet } from "./wallet";
import { authorize, newDemoKey, signOut, type Session } from "./session";
import { CctpCard } from "./Cctp";

const PRESETS = [
  { id: "normal", label: "Normal transfer", account: "0000000001", note: "Succeeds a few seconds after the provider sends it." },
  { id: "invalid", label: "Invalid account", account: "0000000000", note: "The bank rejects the account. The sender is refunded and nobody is penalised." },
  { id: "stuck", label: "Stuck as pending", account: "0000000009", note: "The bank leaves it pending for 10 minutes. The attestor refuses to sign, so the deadline passes." },
] as const;

export function Send({ info, session, onSent }: { info: DemoInfo | null; session: Session; onSent: (id: string) => void }) {
  const me = session.account;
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
    api.balance(me).then((b) => setBalance(b.balance), () => setBalance(null));
  }, [me]);
  useEffect(refreshBalance, [refreshBalance]);

  const code = info?.token.code ?? "tUSDC";

  async function getTestTokens() {
    setWalletBusy("Preparing your account…");
    setWalletMsg(null);
    try {
      // A passkey account (C...) needs no trustline; a classic demo key does.
      if (session.kind === "demo-key") {
        const wallet = getWallet();
        const prep = await api.walletPrepare(wallet.public);
        if (prep.needs_trustline && prep.xdr && prep.network_passphrase) {
          setWalletBusy("Adding the test token to your wallet…");
          await api.submit(wallet.sign(prep.xdr, prep.network_passphrase));
        }
      }
      setWalletBusy("Receiving test tokens…");
      const f = await api.walletFund(me);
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
      const created = await createPasskey("recipient");
      const acct = await api.passkeyAccount(created.publicKeyHex, created.credentialId);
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
      setQuote(await api.quote({ amount: units.toString(), currency: "NGN", sender: me, ...(payMode === "deposit" ? { mode: "deposit" as const } : {}), ...(usePasskey && passkey ? { confirmer: passkey.account } : useOz && oz ? { confirmer: oz.account } : {}), recipient: { name, bank_code: bank, account_number: account } }));
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "Could not get a quote.");
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    if (!quote) return;
    setError(null);
    setBusy("Preparing…");
    try {
      await authorize(session, { action: "create_payout", quote_id: quote.quote_id, caller: me }, setBusy);
      onSent(quote.quote_id);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : "Could not send the payout.");
      setBusy(null);
    }
  }

  const enough = balance !== null && quote ? BigInt(balance) >= BigInt(quote.total_to_lock) : true;
  const activePreset = PRESETS.find((p) => p.id === preset);

  const segment = (pressed: boolean) => ({ className: "segment", "aria-pressed": pressed, type: "button" as const });

  return (
    <>
      <section className="panel stack-16" aria-labelledby="wallet-h">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h2 id="wallet-h" className="section-heading">Your account</h2>
          {session.kind === "passkey" ? (
            <Badge tone="ok" icon={<KeyIcon size={14} />}>Passkey</Badge>
          ) : (
            <Badge tone="gold">Demo key</Badge>
          )}
        </div>
        <p className="small">
          {session.kind === "passkey"
            ? "A smart account on the Stellar test network that only your passkey controls. Every payout you send is signed with your passkey; a sponsor pays the network fee."
            : "A throwaway key kept in this browser, not protected by a passkey. It only works on the Stellar test network. Sign out and create a passkey account to protect it."}
        </p>
        <dl className="rows">
          <Row label="Account">
            <span className="mono" title={me} data-testid="account-address">{short(me)}</span>
          </Row>
          <Row label="Balance">{balance === null ? "…" : usd(balance, code)}</Row>
        </dl>
        <div className="actions">
          {!(info?.token.mode === "circle" && session.kind === "passkey") && (
            <button className="btn btn-primary" onClick={getTestTokens} disabled={walletBusy !== null} aria-busy={walletBusy !== null}>
              {walletBusy ? <Busy label={walletBusy} /> : "Get test tokens"}
            </button>
          )}
          {session.kind === "demo-key" && (
            <button
              className="btn btn-ghost"
              onClick={() => {
                if (confirm("Replace this demo key with a new one? Any test tokens in it will be lost.")) newDemoKey();
              }}
            >
              New demo key
            </button>
          )}
          <button className="btn btn-ghost" onClick={signOut}>Sign out</button>
        </div>
        {walletMsg && <Notice kind="info">{walletMsg}</Notice>}
        {info?.token.mode === "circle" && <CctpCard address={me} onDone={refreshBalance} />}
      </section>

      <form className="panel stack-16" onSubmit={getQuote} aria-labelledby="send-h">
        <div className="stack-8">
          <h2 id="send-h" className="section-heading">Payout details</h2>
          <p className="small">Fictional recipient. The bank is simulated.</p>
        </div>

        <label className="field" htmlFor="amount">
          <span className="label">Amount to send ({code})</span>
          <input id="amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-describedby="amount-hint" />
          <span id="amount-hint" className="caption field-hint" style={{ display: "block" }}>Between 1 and 100 {code}.</span>
        </label>

        <label className="field" htmlFor="rname">
          <span className="label">Recipient name</span>
          <input id="rname" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="off" />
        </label>

        <div className="field-row">
          <label className="field" htmlFor="bank">
            <span className="label">Bank code</span>
            <input id="bank" className="input" inputMode="numeric" pattern="\d{3}" maxLength={3} value={bank} onChange={(e) => setBank(e.target.value)} required autoComplete="off" />
          </label>
          <label className="field" htmlFor="acct">
            <span className="label">Account number</span>
            <input id="acct" className="input" inputMode="numeric" pattern="\d{10}" maxLength={10} value={account} onChange={(e) => { setAccount(e.target.value); setPreset(""); }} required autoComplete="off" />
          </label>
        </div>

        <fieldset className="choice" aria-label="Demo account scenarios">
          <legend className="label">Simulated bank scenario</legend>
          <div className="segments">
            {PRESETS.map((p) => (
              <button key={p.id} {...segment(preset === p.id)} onClick={() => { setPreset(p.id); setAccount(p.account); }}>
                {p.label}
              </button>
            ))}
          </div>
          {activePreset && <p className="caption" style={{ marginTop: 8 }}>{activePreset.note}</p>}
        </fieldset>

        <fieldset className="choice">
          <legend className="label">How will you pay?</legend>
          <div className="segments" role="radiogroup" aria-label="Payment method">
            <button {...segment(payMode === "wallet")} role="radio" aria-checked={payMode === "wallet"} onClick={() => { setPayMode("wallet"); setQuote(null); }}>
              From my account
            </button>
            <button {...segment(payMode === "deposit")} role="radio" aria-checked={payMode === "deposit"} onClick={() => { setPayMode("deposit"); setQuote(null); }}>
              From any wallet (deposit address)
            </button>
          </div>
          {payMode === "deposit" && <p className="caption" style={{ marginTop: 8 }}>You get a one-time deposit address. Nothing is locked until your deposit of the exact amount arrives.</p>}
        </fieldset>

        {passkeySupported() && (
          <fieldset className="choice">
            <legend className="label">Who confirms receipt?</legend>
            <div className="segments">
              <button {...segment(!usePasskey && !useOz)} onClick={() => { setUsePasskey(false); setUseOz(false); setQuote(null); }}>I confirm{session.kind === "passkey" ? " (with my passkey)" : ""}</button>
              <button {...segment(usePasskey)} disabled={passkeyBusy} onClick={() => { if (passkey) { setUsePasskey(true); setUseOz(false); setQuote(null); } else void makePasskey(); }}>
                {passkeyBusy ? "Creating a passkey…" : passkey ? "The recipient, with a passkey" : "Create a recipient passkey"}
              </button>
              {info?.smart_account && (
                <button {...segment(useOz)} disabled={ozBusy} onClick={() => { if (oz) { setUseOz(true); setUsePasskey(false); setQuote(null); } else void makeOz(); }}>
                  {ozBusy ? "Creating an OpenZeppelin wallet…" : oz ? "The recipient, with an OpenZeppelin wallet" : "Create an OpenZeppelin wallet (Smart Account Kit)"}
                </button>
              )}
            </div>
            <p className="caption" style={{ marginTop: 8 }}>
              The recipient confirms with a fingerprint or face scan and needs no XLM: a sponsor pays the network fee. <strong>Experimental: tested with a virtual authenticator, not yet with a physical sensor.</strong> The OpenZeppelin option uses the Smart Account Kit and a public relayer run by others; it is not audited.
            </p>
          </fieldset>
        )}

        <button className="btn btn-primary btn-block" type="submit" disabled={busy !== null} aria-busy={busy !== null && !quote}>
          {busy && !quote ? <Busy label={busy} /> : "Get quote"}
        </button>
        {error && !quote && <Notice kind="error">{error}</Notice>}
      </form>

      {busy && !quote && <div className="panel"><Skeleton /></div>}

      {quote && (
        <section className="panel stack-16 fade-in" aria-labelledby="quote-h">
          <h2 id="quote-h" className="section-heading">Your quote</h2>
          <div>
            <HeroAmount value={naira(quote.fiat_minor)} label="Arrives in the recipient's bank account" />
          </div>
          <dl className="rows">
            <Row label="You send">{usd(quote.amount, code)}</Row>
            <Row label="Fee">
              {usd(quote.fee, code)}
              <span className="row-note">
                {(quote.fee_bps / 100).toFixed(2).replace(/\.?0+$/, "")}%, {quote.fee_reason.provider} is rated {quote.fee_reason.label} at {quote.fee_reason.score}/100
              </span>
            </Row>
            <Row label="Locked in the contract">{usd(quote.total_to_lock, code)}</Row>
            <Row label="Main provider" plain>{quote.primary.name}</Row>
            <Row label="Backup provider" plain>{quote.backup.name}</Row>
            <Row label="Main provider's deadline">
              {mmss(Number(quote.primary_window_seconds))}
              <span className="row-note">demo timing</span>
            </Row>
          </dl>
          <p className="small"><strong>Why two providers?</strong> {quote.on_failure}</p>
          <details>
            <summary><span className="chev"><ChevronDownIcon size={14} /></span>How the providers were compared</summary>
            <div className="stack-8" style={{ marginTop: 4 }}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Provider</th><th className="num">Offered</th><th>Role</th></tr></thead>
                  <tbody>
                    <tr><td>{quote.primary.name}</td><td className="num">{naira(quote.primary.offered_fiat_minor)}</td><td>Main (best offer)</td></tr>
                    <tr><td>{quote.backup.name}</td><td className="num">{naira(quote.backup.offered_fiat_minor)}</td><td>Backup (next best)</td></tr>
                  </tbody>
                </table>
              </div>
              <p className="caption">Both quotes pay the recipient the same naira amount: the lower offer. Rates are mock values.</p>
              {quote.excluded.length > 0 && <p className="caption">Not available: {quote.excluded.map((x) => `${x.name} (${x.reason})`).join(", ")}.</p>}
            </div>
          </details>
          {quote.mode === "deposit" && <Notice kind="info">After you create it, you will get a deposit address. Send exactly {usd(quote.total_to_lock, code)} to it within {mmss(Number(quote.funding_window_seconds ?? 0))}.</Notice>}
          {!enough && quote.mode !== "deposit" && <Notice kind="warn">Your account needs at least {usd(quote.total_to_lock, code)}. Use "Get test tokens" above.</Notice>}
          <button className="btn btn-primary btn-block" onClick={send} disabled={busy !== null || !enough} aria-busy={busy !== null}>
            {busy ? <Busy label={busy} /> : quote.mode === "deposit" ? "Create deposit address" : "Send payout"}
          </button>
          {error && <Notice kind="error">{error}</Notice>}
        </section>
      )}
    </>
  );
}
