import { useState } from "react";
import { EXPLORER_TX } from "@landed/shared-browser";
import { ApiFailure } from "./api";
import { amountUnits, transferProblem } from "./send";
import { sendTokens, type Session } from "./session";
import { Busy, Notice } from "./ui";

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

/**
 * Send and receive. To receive, a person copies their wallet address and gives it to whoever is sending. To send, they type another wallet
 * address and an amount and sign it. The token here is a test token with no cash value; this is how it moves, and how anything real would.
 */
export function SendTokens({ session, code, balance, onSent }: { session: Session; code: string; balance: string | null; onSent: () => void }) {
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState<{ hash: string; amount: string; to: string } | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(session.account);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* the address is shown and selectable: it can be copied by hand */
    }
  }

  async function send() {
    setError(null);
    setDone(null);
    const problem = transferProblem({ from: session.account, to, amount, balance, code });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy("Preparing…");
    try {
      const units = amountUnits(amount)!;
      const r = await sendTokens(session, to.trim(), units.toString(), setBusy);
      setDone({ hash: r.hash, amount, to: to.trim() });
      setTo("");
      setAmount("");
      onSent();
    } catch (e) {
      setError(fail(e, "Could not send."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="send-h" data-testid="send-panel">
      <h2 id="send-h" className="section-heading">Send and receive</h2>
      <div className="stack-8">
        <span className="label">Your wallet address</span>
        <code className="mono" data-testid="wallet-address" style={{ wordBreak: "break-all", userSelect: "all", fontSize: 13 }}>{session.account}</code>
        <div>
          <button type="button" className="btn btn-secondary btn-compact" onClick={() => void copy()} data-testid="copy-address">{copied ? "Copied" : "Copy my address"}</button>
        </div>
        <p className="caption">To receive {code}, copy this address and give it to the person sending.</p>
      </div>
      <form className="stack-12" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label className="field" htmlFor="send-to">
          <span className="label">Send to a wallet address</span>
          <input id="send-to" className="input" value={to} onChange={(e) => setTo(e.target.value)} placeholder="G… or C…" autoComplete="off" spellCheck={false} data-testid="send-to" style={{ fontFamily: "var(--mono, monospace)", fontSize: 13 }} />
        </label>
        <label className="field" htmlFor="send-amount">
          <span className="label">Amount ({code})</span>
          <input id="send-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoComplete="off" data-testid="send-amount" />
        </label>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy !== null} aria-busy={busy !== null} data-testid="send-button">
          {busy ? <Busy label={busy} /> : `Send ${code}`}
        </button>
      </form>
      {done && (
        <Notice kind="ok">
          <span data-testid="send-done">Sent {done.amount} {code}. <a href={`${EXPLORER_TX}${done.hash}`} target="_blank" rel="noreferrer">See the transaction</a></span>
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <p className="caption">{code} here is a test token on the Stellar test network and has no cash value. Moving it works as it would for real money: it goes to the wallet address you type, and you receive by sharing yours.</p>
    </section>
  );
}
