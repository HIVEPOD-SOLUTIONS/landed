import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, type DemoInfo, type PayoutSnapshot } from "./api";
import { Badge, Busy, HeroAmount, Notice, Row, Skeleton, StatusPill, mmss, naira, short, usd, useNow } from "./ui";
import { BlockIcon, CheckIcon, ClockIcon, CopyIcon, DotIcon, ExternalIcon } from "./icons";
import { loadPasskey, signPayload } from "./passkey";
import { confirmWithOzWallet, loadOzWallet } from "./ozwallet";
import { authorize, useSession } from "./session";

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
  if (!snap) return <div className="panel"><Skeleton lines={4} /></div>;

  const serverNow = now + offset.current;
  const left = snap.deadline && snap.deadline !== "0" ? Number(snap.deadline) - serverNow : null;
  const graceLeft = left !== null && snap.proof_grace ? left + Number(snap.proof_grace) : null;
  const active = snap.status === "ActivePrimary" || snap.status === "ActiveBackup";
  const done = snap.status === "Settled" || snap.status === "Refunded" || snap.status === "Cancelled";
  const awaiting = snap.status === "AwaitingFunds";
  const pct = active && left !== null ? Math.max(0, Math.min(100, (left / (snap.status === "ActivePrimary" ? 45 : 60)) * 100)) : 0;

  const late = left !== null && left < 0;

  return (
    <>
      <section className="panel stack-16" aria-live="polite">
        <div className="panel-head" style={{ marginBottom: 0, alignItems: "center", flexWrap: "wrap" }}>
          <StatusPill status={snap.status} />
          <span className="caption">{live ? "Live from the Stellar test network" : "Updating every 2 seconds"}</span>
        </div>
        <h1 className="page-heading">{snap.headline}</h1>
        {(active || awaiting || snap.status === "ProofSubmitted" || snap.status === "Disputed") && left !== null && (
          <div className="stack-8">
            <span className="label">{snap.deadline_label}</span>
            <div className={`countdown ${late ? "late" : ""}`} aria-label={`${Math.max(0, Math.floor(left))} seconds left`}>
              {left >= 0 ? mmss(left) : "0:00"}
            </div>
            {active && (
              <div className={`bar ${late ? "late" : ""}`} aria-hidden="true">
                <span style={{ width: `${pct}%` }} />
              </div>
            )}
            {active && late && graceLeft !== null && graceLeft > 0 && (
              <p className="caption">Deadline reached. A short grace period ({mmss(graceLeft)}) lets a proof of delivery reach the chain before the backup takes over.</p>
            )}
            {active && late && graceLeft !== null && graceLeft <= 0 && <p className="caption">Waiting for the next ledger so anyone can trigger the handover.</p>}
          </div>
        )}
        {done && <HeroAmount value={snap.status === "Settled" ? naira(snap.fiat_minor) : usd(snap.amount, code)} label={snap.status === "Settled" ? "Paid to the recipient" : "Returned to the sender"} />}
      </section>

      {awaiting && snap.deposit && <DepositPanel snap={snap} code={code} />}

      <section className="panel stack-16" aria-labelledby="prov-h">
        <h2 id="prov-h" className="section-heading">Who is paying</h2>
        <div className="grid-2">
          {[{ ...snap.primary, role: "Main provider" }, { ...snap.backup, role: "Backup provider" }].map((p) => {
            const isActive = snap.active_provider?.address === p.address && !done;
            return (
              <div key={p.address} className={`prov stack-8 ${isActive ? "active" : ""}`}>
                <span className="label">{p.role}</span>
                <div className="prov-name">{p.name}</div>
                {isActive ? (
                  <Badge tone="blue" icon={<DotIcon size={14} />}>Active now</Badge>
                ) : (
                  <Badge icon={<ClockIcon size={14} />}>Standing by</Badge>
                )}
              </div>
            );
          })}
        </div>
        <dl className="rows">
          <Row label="Recipient gets">{naira(snap.fiat_minor)}</Row>
          <Row label="Locked in the contract">{usd((BigInt(snap.amount) + BigInt(snap.fee)).toString(), code)}</Row>
          {snap.collateral && snap.status !== "AwaitingFunds" && (
            <Row label="Collateral posted">
              {snap.primary.name}: {snap.collateral.primary}
              <span className="row-note">{snap.backup.name}: {snap.collateral.backup}</span>
            </Row>
          )}
          {snap.reserve_bps && (
            <Row label="Deposit reserved">
              {snap.primary.name}: {snap.reserve_bps.primary / 100}%{snap.reserve_bps.primary > 10_000 ? " (raised: rated Poor)" : ""}
              <span className="row-note">
                {snap.backup.name}: {snap.reserve_bps.backup / 100}%{snap.reserve_bps.backup > 10_000 ? " (raised: rated Poor)" : ""}
              </span>
            </Row>
          )}
          {snap.dispute?.record && (
            <Row label="Dispute opened by" testId="dispute-claimant">
              <span className="mono">{short(snap.dispute.by)}</span>
              <span className="row-note">
                {snap.dispute.record.opened} opened, {snap.dispute.record.rejected} rejected, {snap.dispute.record.upheld} upheld
              </span>
              {snap.dispute.record.flagged && <Badge tone="bad" icon={<BlockIcon size={14} />}>Repeat claimant</Badge>}
            </Row>
          )}
          {snap.bond_held && snap.bond_held !== "0" && <Row label="Dispute bond held">{usd(snap.bond_held, code)}</Row>}
          {snap.held_penalty && snap.held_penalty !== "0" && <Row label="Penalty held for the backup">{usd(snap.held_penalty, code)}</Row>}
          {snap.held_penalty_tbill && snap.held_penalty_tbill !== "0" && <Row label="Penalty held for the backup">{usd(snap.held_penalty_tbill, "mTBILL")}</Row>}
        </dl>
      </section>

      <Confirm snap={snap} />
      <PasskeyConfirm snap={snap} />
      <OzConfirm snap={snap} info={info} />

      <section className="panel stack-16" aria-labelledby="tl-h">
        <h2 id="tl-h" className="section-heading">What happened</h2>
        <ol className="timeline">
          {snap.timeline.map((t, i) => (
            <li key={`${t.txHash}-${i}`}>
              <span className="tl-dot" aria-hidden="true"><CheckIcon size={13} /></span>
              <div>
                <p className="tl-text">{t.text}</p>
                <span className="caption">
                  <span className="num">{new Date(t.at).toLocaleTimeString()}</span> ·{" "}
                  <a href={t.explorerUrl} target="_blank" rel="noreferrer">view transaction <ExternalIcon size={11} /><span className="sr-only">(opens in a new tab)</span></a>
                </span>
              </div>
            </li>
          ))}
          {!done && (
            <li className="wait">
              <span className="tl-dot" aria-hidden="true"><ClockIcon size={13} /></span>
              <p className="tl-text" style={{ color: "var(--tx-1)" }}>{nextStep(snap)}</p>
            </li>
          )}
        </ol>
        {snap.contract_url && (
          <a className="text-action" href={snap.contract_url} target="_blank" rel="noreferrer">
            Landed contract on Stellar Expert <ExternalIcon size={14} />
          </a>
        )}
      </section>

      <section className="panel stack-12" aria-labelledby="bank-h">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h2 id="bank-h" className="section-heading">Simulated bank</h2>
          <Badge tone="gold">Mock</Badge>
        </div>
        <p className="small">These transfers are mock. No real naira moves.</p>
        {snap.transfers.length === 0 ? (
          <p className="empty">No transfer yet. The active provider is preparing it. A provider only sends naira while it is the active provider.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Provider</th><th>Status</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {snap.transfers.map((t) => (
                  <tr key={t.reference}>
                    <td>{t.provider === snap.primary.address ? snap.primary.name : snap.backup.name}</td>
                    <td><TransferStatus status={t.status} /></td>
                    <td className="num">{naira(t.amountMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <DemoControls active={!done} />
    </>
  );
}

function TransferStatus({ status }: { status: "pending" | "success" | "failed" | "invalid_account" }) {
  if (status === "success") return <span className="status status-ok"><CheckIcon size={14} />Delivered</span>;
  if (status === "pending") return <span className="status status-warn"><ClockIcon size={14} />Pending</span>;
  return <span className="status status-error"><BlockIcon size={14} />{status === "failed" ? "Failed" : "Invalid account"}</span>;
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
  const session = useSession();
  if (snap.status !== "ProofSubmitted") return null;
  const mine = session !== null && snap.sender === session.account;

  async function act(action: "confirm" | "dispute") {
    if (!session) return;
    const prefix = action === "confirm" ? "Confirming: " : "Opening a dispute: ";
    setBusy(prefix + "preparing…");
    setError(null);
    try {
      await authorize(session, { action, payout_id: snap.id, caller: session.account }, (step) => setBusy(prefix + step.charAt(0).toLowerCase() + step.slice(1)));
      setSent(action === "confirm" ? "Confirmation sent. Waiting for Stellar…" : "Dispute sent. Waiting for Stellar…");
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out." : "Could not send that.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="conf-h">
      <h2 id="conf-h" className="section-heading">Did the recipient get the money?</h2>
      <p className="support">The provider says it paid {naira(snap.fiat_minor)} and the attestors checked the bank. Confirm to release the funds to the provider, or dispute if it did not arrive.</p>
      {snap.dispute_bond && snap.dispute_bond !== "0" && (
        <p className="caption">Disputing needs a bond of <strong>{usd(snap.dispute_bond)}</strong>. You get it back if the dispute is upheld or the arbiter does not answer. If the arbiter rejects it, the provider keeps it.</p>
      )}
      {!mine && <Notice kind="info">{session ? "Only the sender (or a named confirmer) can answer. You are signed in with a different account." : "Sign in as the sender to answer."}</Notice>}
      <div className="actions">
        <button className="btn btn-primary" disabled={!mine || busy !== null} onClick={() => act("confirm")}>{busy?.startsWith("Confirming") ? <Busy label={busy} /> : "Yes, I got it"}</button>
        <button className="btn btn-danger" disabled={!mine || busy !== null} onClick={() => act("dispute")}>{busy?.startsWith("Opening") ? <Busy label={busy} /> : "I did not get it"}</button>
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
    <section className="panel panel-demo stack-16" aria-labelledby="demo-h">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="demo-h" className="section-heading">Demo controls</h2>
        <Badge tone="gold">Demo</Badge>
      </div>
      <p className="small">These simulate a provider outage by stopping its agent. They never touch the contract or anyone's funds.</p>
      <div className="actions">
        <button className="btn btn-demo" disabled={busy !== null || !active} onClick={() => run("Kill provider A", () => api.kill("A"))}>Kill provider A</button>
        <button className="btn btn-ghost" disabled={busy !== null} onClick={() => run("Revive provider A", () => api.revive("A"))}>Revive A</button>
        <button className="btn btn-demo" disabled={busy !== null || !active} onClick={() => run("Kill provider B", () => api.kill("B"))}>Kill provider B</button>
        <button className="btn btn-ghost" disabled={busy !== null} onClick={() => run("Reset", () => api.reset())}>Reset (revive both)</button>
      </div>
      {!active && <p className="caption">This payout is finished, so killing a provider will not change it. Start a new one.</p>}
      {msg && <p className="caption" role="status">{msg}</p>}
    </section>
  );
}

/** Pay-from-any-wallet: shows the `W...` address and lets the demo wallet simulate a payment. */
function DepositPanel({ snap, code }: { snap: PayoutSnapshot; code: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const session = useSession();
  const dep = snap.deposit!;

  async function pay(label: string, amount?: string) {
    if (!session) return;
    setBusy(label);
    setError(null);
    setMsg(null);
    try {
      await authorize(session, { action: "pay_deposit", payout_id: snap.id, caller: session.account, ...(amount ? { amount } : {}) }, (step) => setBusy(step));
      setMsg("Payment sent. Landed accepts it after Stellar confirms the transfer.");
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "Could not send that payment.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="dep-h">
      <h2 id="dep-h" className="section-heading">Pay from any wallet</h2>
      <p className="support">
        Send exactly <strong>{usd(dep.total, code)}</strong> to this one-time deposit address. Any wallet that supports Stellar's contract deposit addresses (they start with <code>W</code>) can pay it.
      </p>
      <div className="stack-8">
        <span className="label">Deposit address</span>
        <p className="code" data-testid="deposit-address">{dep.address}</p>
        <button className="btn btn-secondary btn-compact" onClick={() => navigator.clipboard?.writeText(dep.address).then(() => setMsg("Address copied."), () => setMsg("Copy it by hand."))}>
          <CopyIcon size={14} />
          Copy address
        </button>
      </div>
      <p className="caption">A different amount is sent back to you. A deposit that arrives late or twice is also sent back. Nothing is locked, and no provider is reserved, until the exact amount arrives.</p>
      <div className="inset inset-demo stack-12">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <span className="row-title">Simulate a wallet payment</span>
          <Badge tone="gold">Demo</Badge>
        </div>
        <p className="caption">Pays the address above from your own account{session?.kind === "passkey" ? ", signed with your passkey" : ""}. A real sender could use any Stellar wallet instead.</p>
        <div className="actions">
          <button className="btn btn-demo" disabled={busy !== null || !session} onClick={() => pay("Paying…")}>{busy ? <Busy label={busy} /> : "Pay the exact amount"}</button>
          <button className="btn btn-ghost" disabled={busy !== null || !session} onClick={() => pay("Paying…", (BigInt(dep.total) / 2n).toString())}>Pay half (to see a refund)</button>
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
    <section className="panel stack-16" aria-labelledby="pk-h">
      <h2 id="pk-h" className="section-heading">Confirm with your passkey</h2>
      <p className="support">You are the named recipient confirmer. Use your fingerprint or face to confirm the money arrived. You do not need any XLM: a sponsor pays the network fee.</p>
      <div className="actions">
        <button className="btn btn-primary" disabled={busy !== null} onClick={confirm}>{busy ? <Busy label={busy} /> : "Confirm with passkey"}</button>
      </div>
      <p className="caption">Experimental: tested with a virtual authenticator in Chrome, not yet with a physical sensor.</p>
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
    <section className="panel stack-16" aria-labelledby="oz-h">
      <h2 id="oz-h" className="section-heading">Confirm with your OpenZeppelin wallet</h2>
      <p className="support">You are the named recipient confirmer. Use your passkey to confirm the money arrived. You do not need any XLM: a relayer pays the network fee.</p>
      <div className="actions">
        <button className="btn btn-primary" disabled={busy !== null} onClick={confirm}>{busy ? <Busy label={busy} /> : "Confirm with passkey"}</button>
      </div>
      <p className="caption">Built with Smart Account Kit. Fees are paid by {info.fee_payer ?? "a relayer"}. Not audited; testnet only.</p>
      {done && <Notice kind="ok">{done}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}
