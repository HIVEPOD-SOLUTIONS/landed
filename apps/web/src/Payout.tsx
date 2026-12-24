import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, type DemoInfo, type PayoutSnapshot } from "./api";
import { Notice, Skeleton, StatusPill, mmss, naira, short, usd, useNow } from "./ui";
import { loadPasskey, signPayload } from "./passkey";
import { confirmWithOzWallet, loadOzWallet } from "./ozwallet";
import { getWallet } from "./wallet";

/** Live view of one payout. State comes from the chain via the API, never from local guesses. */
export function Payout({ id, info }: { id: string; info: DemoInfo | null }) {
  const [snap, setSnap] = useState<PayoutSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const offset = useRef(0); // server clock minus local clock, seconds
  const now = useNow();
  const code = info?.token.code ?? "tUSDC";

  useEffect(() => {
    let closed = false;
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    const apply = (s: PayoutSnapshot) => {
      if (closed) return;
      offset.current = s.server_time - Date.now() / 1000;
      setSnap(s);
      setError(null);
    };
    const startPolling = () => {
      if (poll) return;
      setLive(false);
      const tick = () => api.payout(id).then(apply, (e) => !closed && setError(e instanceof ApiFailure ? e.message : "Cannot load this payout."));
      tick();
      poll = setInterval(tick, 2000);
    };
    try {
      es = new EventSource(`/v1/payouts/${id}/events`);
      es.addEventListener("update", (ev) => {
        const body = JSON.parse((ev as MessageEvent).data);
        if (body.error) setError("Payout not found.");
        else apply(body);
        setLive(true);
      });
      es.onerror = () => {
        es?.close();
        startPolling(); // fall back to polling if the stream drops
      };
    } catch {
      startPolling();
    }
    return () => {
      closed = true;
      es?.close();
      if (poll) clearInterval(poll);
    };
  }, [id]);

  if (error && !snap) return <Notice kind="error">{error}</Notice>;
  if (!snap) return <div className="card"><Skeleton lines={4} /></div>;

  const serverNow = now + offset.current;
  const left = snap.deadline && snap.deadline !== "0" ? Number(snap.deadline) - serverNow : null;
  const graceLeft = left !== null && snap.proof_grace ? left + Number(snap.proof_grace) : null;
  const active = snap.status === "ActivePrimary" || snap.status === "ActiveBackup";
  const done = snap.status === "Settled" || snap.status === "Refunded" || snap.status === "Cancelled";
  const awaiting = snap.status === "AwaitingFunds";
  const pct = active && left !== null ? Math.max(0, Math.min(100, (left / (snap.status === "ActivePrimary" ? 45 : 60)) * 100)) : 0;

  return (
    <>
      <section className="card hero" aria-live="polite">
        <StatusPill status={snap.status} />
        <div className="headline">{snap.headline}</div>
        {(active || awaiting || snap.status === "ProofSubmitted" || snap.status === "Disputed") && left !== null && (
          <>
            <div className={`countdown ${left < 0 ? "late" : ""}`} aria-label={`${Math.max(0, Math.floor(left))} seconds left`}>
              {left >= 0 ? mmss(left) : "0:00"}
            </div>
            <div className="hint">{snap.deadline_label}</div>
            {active && (
              <div className="bar" aria-hidden="true">
                <span style={{ width: `${pct}%` }} />
              </div>
            )}
            {active && left < 0 && graceLeft !== null && graceLeft > 0 && (
              <p className="hint">Deadline reached. A short grace period ({mmss(graceLeft)}) lets a proof of delivery reach the chain before the backup takes over.</p>
            )}
            {active && left < 0 && graceLeft !== null && graceLeft <= 0 && <p className="hint">Waiting for the next ledger so anyone can trigger the handover.</p>}
          </>
        )}
        {done && <div className="big">{snap.status === "Settled" ? naira(snap.fiat_minor) : usd(snap.amount, code)}</div>}
        <p className="hint" style={{ marginTop: 8 }}>
          {live ? "Live from the Stellar test network" : "Updating every 2 seconds"}
        </p>
      </section>

      {awaiting && snap.deposit && <DepositPanel snap={snap} code={code} />}

      <section className="card" aria-labelledby="prov-h">
        <h2 id="prov-h">Who is paying</h2>
        <div className="providers">
          {[{ ...snap.primary, role: "Main provider" }, { ...snap.backup, role: "Backup provider" }].map((p) => {
            const isActive = snap.active_provider?.address === p.address && !done;
            return (
              <div key={p.address} className={`prov ${isActive ? "active" : ""}`}>
                <h3>{p.name}</h3>
                <div className="role">{p.role}</div>
                {isActive ? <span className="pill info">● Active now</span> : <span className="pill">Standing by</span>}
              </div>
            );
          })}
        </div>
        <dl className="kv" style={{ marginTop: 12 }}>
          <dt>Recipient gets</dt>
          <dd>{naira(snap.fiat_minor)}</dd>
          <dt>Locked in the contract</dt>
          <dd>{usd((BigInt(snap.amount) + BigInt(snap.fee)).toString(), code)}</dd>
          {snap.collateral && snap.status !== "AwaitingFunds" && (
            <>
              <dt>Collateral posted</dt>
              <dd>{snap.primary.name}: {snap.collateral.primary} · {snap.backup.name}: {snap.collateral.backup}</dd>
            </>
          )}
          {snap.reserve_bps && (
            <>
              <dt>Deposit reserved</dt>
              <dd>
                {snap.primary.name}: {snap.reserve_bps.primary / 100}%{snap.reserve_bps.primary > 10_000 ? " (raised: rated Poor)" : ""} · {snap.backup.name}: {snap.reserve_bps.backup / 100}%{snap.reserve_bps.backup > 10_000 ? " (raised: rated Poor)" : ""}
              </dd>
            </>
          )}
          {snap.dispute?.record && (
            <>
              <dt>Dispute opened by</dt>
              <dd data-testid="dispute-claimant">
                {short(snap.dispute.by)}: {snap.dispute.record.opened} opened, {snap.dispute.record.rejected} rejected, {snap.dispute.record.upheld} upheld{" "}
                {snap.dispute.record.flagged && <span className="pill bad">Repeat claimant</span>}
              </dd>
            </>
          )}
          {snap.bond_held && snap.bond_held !== "0" && (
            <>
              <dt>Dispute bond held</dt>
              <dd>{usd(snap.bond_held, code)}</dd>
            </>
          )}
          {snap.held_penalty && snap.held_penalty !== "0" && (
            <>
              <dt>Penalty held for the backup</dt>
              <dd>{usd(snap.held_penalty, code)}</dd>
            </>
          )}
          {snap.held_penalty_tbill && snap.held_penalty_tbill !== "0" && (
            <>
              <dt>Penalty held for the backup</dt>
              <dd>{usd(snap.held_penalty_tbill, "mTBILL")}</dd>
            </>
          )}
        </dl>
      </section>

      <Confirm snap={snap} />
      <PasskeyConfirm snap={snap} />
      <OzConfirm snap={snap} info={info} />

      <section className="card" aria-labelledby="tl-h">
        <h2 id="tl-h">What happened</h2>
        <ol className="timeline">
          {snap.timeline.map((t, i) => (
            <li key={`${t.txHash}-${i}`}>
              <span className="dot" aria-hidden="true">✓</span>
              <p className="txt">{t.text}</p>
              <span className="when">
                {new Date(t.at).toLocaleTimeString()} ·{" "}
                <a href={t.explorerUrl} target="_blank" rel="noreferrer">view transaction <span className="sr">(opens in a new tab)</span></a>
              </span>
            </li>
          ))}
          {!done && (
            <li className="wait">
              <span className="dot" aria-hidden="true">…</span>
              <p className="txt">{nextStep(snap)}</p>
            </li>
          )}
        </ol>
        {snap.contract_url && (
          <p className="hint">
            <a href={snap.contract_url} target="_blank" rel="noreferrer">Landed contract on Stellar Expert</a>
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="bank-h">
        <h2 id="bank-h">Simulated bank</h2>
        <p className="hint" style={{ marginTop: 0 }}>These transfers are mock. No real naira moves.</p>
        {snap.transfers.length === 0 ? (
          <div className="empty">No transfer yet. The active provider is preparing it. A provider only sends naira while it is the active provider.</div>
        ) : (
          <table>
            <thead><tr><th>Provider</th><th>Status</th><th className="num">Amount</th></tr></thead>
            <tbody>
              {snap.transfers.map((t) => (
                <tr key={t.reference}>
                  <td>{t.provider === snap.primary.address ? snap.primary.name : snap.backup.name}</td>
                  <td>{{ pending: "… Pending", success: "✓ Delivered", failed: "✗ Failed", invalid_account: "✗ Invalid account" }[t.status]}</td>
                  <td className="num">{naira(t.amountMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <DemoControls active={!done} />
    </>
  );
}

function nextStep(s: PayoutSnapshot): string {
  switch (s.status) {
    case "AwaitingFunds":
      return "Waiting for a deposit of the exact amount. Once it arrives the first provider's deadline starts.";
    case "ActivePrimary":
      return `Waiting for ${s.active_provider?.name ?? "the provider"} to deliver the naira. If it misses the deadline, ${s.backup.name} takes over automatically.`;
    case "ActiveBackup":
      return `Waiting for ${s.active_provider?.name ?? "the backup"} to deliver the naira. If it also misses its deadline, you are refunded.`;
    case "ProofSubmitted":
      return "Confirm below, or the funds are released automatically when the dispute window ends.";
    case "Disputed":
      return "Waiting for the arbiter to decide.";
    default:
      return "Waiting for the next step.";
  }
}

function Confirm({ snap }: { snap: PayoutSnapshot }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const wallet = getWallet();
  if (snap.status !== "ProofSubmitted") return null;
  const mine = snap.sender === wallet.public;

  async function act(action: "confirm" | "dispute") {
    setBusy(action === "confirm" ? "Confirming…" : "Opening a dispute…");
    setError(null);
    try {
      const a = await api.action(snap.id, action, wallet.public);
      await api.submit(wallet.sign(a.xdr, a.network_passphrase));
      setSent(action === "confirm" ? "Confirmation sent. Waiting for Stellar…" : "Dispute sent. Waiting for Stellar…");
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "Could not send that.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" aria-labelledby="conf-h">
      <h2 id="conf-h">Did the recipient get the money?</h2>
      <p>The provider says it paid {naira(snap.fiat_minor)} and the attestors checked the bank. Confirm to release the funds to the provider, or dispute if it did not arrive.</p>
      {snap.dispute_bond && snap.dispute_bond !== "0" && (
        <p className="hint">Disputing needs a bond of <strong>{usd(snap.dispute_bond)}</strong>. You get it back if the dispute is upheld or the arbiter does not answer. If the arbiter rejects it, the provider keeps it.</p>
      )}
      {!mine && <Notice kind="info">Only the sender (or a named confirmer) can answer. This wallet did not create the payout.</Notice>}
      <div className="actions">
        <button className="btn primary" disabled={!mine || busy !== null} onClick={() => act("confirm")}>{busy?.startsWith("Confirm") ? busy : "Yes, I got it"}</button>
        <button className="btn danger" disabled={!mine || busy !== null} onClick={() => act("dispute")}>{busy?.startsWith("Opening") ? busy : "I did not get it"}</button>
      </div>
      {sent && <Notice kind="ok">{sent}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}

/** Marked "Demo": it simulates an outage by stopping a provider agent. It cannot touch the contract. */
function DemoControls({ active }: { active: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setMsg(null);
    try {
      await fn();
      setMsg(`${label}: done.`);
    } catch (e) {
      setMsg(e instanceof ApiFailure ? e.message : "Failed.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="card demo" aria-labelledby="demo-h">
      <h2 id="demo-h"><span className="pill demo">Demo</span> Demo controls</h2>
      <p className="hint" style={{ marginTop: 0 }}>These simulate a provider outage by stopping its agent. They never touch the contract or anyone's funds.</p>
      <div className="actions">
        <button className="btn demo" disabled={busy !== null || !active} onClick={() => run("Kill provider A", () => api.kill("A"))}>Kill provider A</button>
        <button className="btn" disabled={busy !== null} onClick={() => run("Revive provider A", () => api.revive("A"))}>Revive A</button>
        <button className="btn demo" disabled={busy !== null || !active} onClick={() => run("Kill provider B", () => api.kill("B"))}>Kill provider B</button>
        <button className="btn" disabled={busy !== null} onClick={() => run("Reset", () => api.reset())}>Reset (revive both)</button>
      </div>
      {!active && <p className="hint">This payout is finished, so killing a provider will not change it. Start a new one.</p>}
      {msg && <div className="hint" role="status">{msg}</div>}
    </section>
  );
}

/** Pay-from-any-wallet: shows the `W...` address and lets the demo wallet simulate a payment. */
function DepositPanel({ snap, code }: { snap: PayoutSnapshot; code: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wallet = getWallet();
  const dep = snap.deposit!;

  async function pay(label: string, amount?: string) {
    setBusy(label);
    setError(null);
    setMsg(null);
    try {
      const t = await api.payDeposit(wallet.public, snap.id, amount);
      await api.submit(wallet.sign(t.xdr, t.network_passphrase));
      setMsg("Payment sent. Landed accepts it after Stellar confirms the transfer.");
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "Could not send that payment.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" aria-labelledby="dep-h">
      <h2 id="dep-h">Pay from any wallet</h2>
      <p>
        Send exactly <strong>{usd(dep.total, code)}</strong> to this one-time deposit address. Any wallet that supports Stellar's contract deposit addresses (they start with <code>W</code>) can pay it.
      </p>
      <p className="mono" style={{ wordBreak: "break-all", background: "var(--surface-2)", padding: 12, borderRadius: 10 }} data-testid="deposit-address">
        {dep.address}
      </p>
      <div className="actions">
        <button className="btn" onClick={() => navigator.clipboard?.writeText(dep.address).then(() => setMsg("Address copied."), () => setMsg("Copy it by hand."))}>
          Copy address
        </button>
      </div>
      <p className="hint">A different amount is sent back to you. A deposit that arrives late or twice is also sent back. Nothing is locked, and no provider is reserved, until the exact amount arrives.</p>
      <div className="card demo" style={{ marginTop: 12, marginBottom: 0 }}>
        <span className="pill demo">Demo</span> <strong>Simulate a wallet payment</strong>
        <p className="hint">Uses your demo wallet to pay the address above.</p>
        <div className="actions">
          <button className="btn demo" disabled={busy !== null} onClick={() => pay("Paying…")}>{busy ?? "Pay the exact amount"}</button>
          <button className="btn" disabled={busy !== null} onClick={() => pay("Paying…", (BigInt(dep.total) / 2n).toString())}>Pay half (to see a refund)</button>
        </div>
      </div>
      {msg && <Notice kind="info">{msg}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}

/** The recipient confirms with a passkey; a sponsor pays the network fee. */
function PasskeyConfirm({ snap }: { snap: PayoutSnapshot }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const stored = loadPasskey();
  if (snap.status !== "ProofSubmitted" || !snap.confirmer || !stored || stored.account !== snap.confirmer) return null;

  async function confirm() {
    setBusy("Waiting for your fingerprint…");
    setError(null);
    try {
      const prep = await api.sponsoredPrepare(snap.id, stored!.account);
      const signatures = [];
      for (const sg of prep.signers) signatures.push({ index: sg.index, signature_scval: await signPayload(stored!.credentialId, sg.payload) });
      setBusy("Sending (the fee is sponsored)…");
      await api.sponsoredSubmit(prep.xdr, prep.valid_until, signatures);
      setDone("Confirmed with your passkey. Waiting for Stellar…");
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : "Could not confirm.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" aria-labelledby="pk-h">
      <h2 id="pk-h">Confirm with your passkey</h2>
      <p>You are the named recipient confirmer. Use your fingerprint or face to confirm the money arrived. You do not need any XLM: a sponsor pays the network fee.</p>
      <div className="actions">
        <button className="btn primary" disabled={busy !== null} onClick={confirm}>{busy ?? "Confirm with passkey"}</button>
      </div>
      <p className="hint">Experimental: tested with a virtual authenticator in Chrome, not yet with a physical sensor.</p>
      {done && <Notice kind="ok">{done}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}

/** The recipient confirms with an OpenZeppelin smart account (Smart Account Kit); a relayer pays the fee. */
function OzConfirm({ snap, info }: { snap: PayoutSnapshot; info: DemoInfo | null }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const stored = loadOzWallet();
  if (snap.status !== "ProofSubmitted" || !snap.confirmer || !stored || stored.account !== snap.confirmer || !info) return null;

  async function confirm() {
    setBusy("Waiting for your fingerprint…");
    setError(null);
    try {
      await confirmWithOzWallet(info!, snap.id, stored!);
      setDone("Confirmed with your OpenZeppelin wallet. Waiting for Stellar…");
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : "Could not confirm.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" aria-labelledby="oz-h">
      <h2 id="oz-h">Confirm with your OpenZeppelin wallet</h2>
      <p>You are the named recipient confirmer. Use your passkey to confirm the money arrived. You do not need any XLM: a relayer pays the network fee.</p>
      <div className="actions">
        <button className="btn primary" disabled={busy !== null} onClick={confirm}>{busy ?? "Confirm with passkey"}</button>
      </div>
      <p className="hint">Built with Smart Account Kit. Fees are paid by {info.fee_payer ?? "a relayer"}. Not audited; testnet only.</p>
      {done && <Notice kind="ok">{done}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}
