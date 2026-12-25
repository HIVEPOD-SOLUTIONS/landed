import { useEffect, useRef, useState } from "react";
import { api, ApiFailure, type Info, type SnapSlot, type Snapshot } from "./api";
import { Badge, Busy, Notice, Row, Skeleton, SlotStatus, StatusPill, mmss, short, tok, useNow } from "./ui";
import { BlockIcon, CheckIcon, ChevronDownIcon, ClockIcon, ExternalIcon, EyeIcon } from "./icons";

/** Live view of one check. Everything shown comes from the chain through the API, never from local guesses. */
export function Check({ id, info }: { id: string; info: Info | null }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const offset = useRef(0); // server clock minus local clock, seconds
  const now = useNow();
  const code = info?.token.code ?? "tUSDC";

  useEffect(() => {
    let closed = false;
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    const apply = (s: Snapshot) => {
      if (closed) return;
      offset.current = s.server_time - Date.now() / 1000;
      setSnap(s);
      setError(null);
    };
    const startPolling = () => {
      if (poll) return;
      setLive(false);
      const tick = () => api.check(id).then(apply, (e) => !closed && setError(e instanceof ApiFailure ? e.message : "This check could not be loaded."));
      tick();
      poll = setInterval(tick, 2000);
    };
    try {
      es = new EventSource(`/v1/checks/${id}/events`);
      es.addEventListener("update", (ev) => {
        const body = JSON.parse((ev as MessageEvent).data);
        if (body.error) setError("This check was not found.");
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
  const running = snap.status === "Sealing" || snap.status === "Revealing" || snap.status === "Deciding";
  const left = running && snap.deadline ? Number(snap.deadline) - serverNow : null;
  const late = left !== null && left < 0;
  const pct = left !== null && snap.window_seconds ? Math.max(0, Math.min(100, (left / Number(snap.window_seconds)) * 100)) : 0;
  const refunded = snap.timeline.find((t) => t.name === "refunded");

  return (
    <>
      <section className="panel stack-16" aria-live="polite">
        <div className="panel-head" style={{ marginBottom: 0, alignItems: "center", flexWrap: "wrap" }}>
          <StatusPill status={snap.status} answer={snap.answer} />
          <span className="caption">{live ? "Live from the Stellar test network" : "Updating every 2 seconds"}</span>
        </div>
        <h1 className="page-heading" data-testid="headline">{snap.headline}</h1>
        {left !== null && (
          <div className="stack-8">
            <span className="label">{snap.deadline_label}</span>
            <div className={`countdown ${late ? "late" : ""}`} aria-label={`${Math.max(0, Math.floor(left))} seconds left`}>
              {left >= 0 ? mmss(left) : "0:00"}
            </div>
            <div className={`bar ${late ? "late" : ""}`} aria-hidden="true">
              <span style={{ width: `${pct}%` }} />
            </div>
            {late && <p className="caption">Time is up. Anyone can now call the contract to move this check on; the keeper does it within a few seconds.</p>}
          </div>
        )}
        {snap.status === "Final" && (
          <div className="hero">
            <span className="label">The answer, saved on Stellar</span>
            <div className={`answer ${snap.answer === "yes" ? "answer-yes" : "answer-no"}`} data-testid="answer">{snap.answer === "yes" ? "Yes" : "No"}</div>
          </div>
        )}
        {snap.status === "Refunded" && refunded && <p className="support">{refunded.text}</p>}
        {snap.status === "Draft" && <Notice kind="info">The requester has not locked the fee yet, so no checker has been picked.</Notice>}
      </section>

      {snap.test && (
        <section className={`panel stack-12 ${snap.test.failed > 0 ? "panel-bad" : ""}`} aria-labelledby="test-h" data-testid="hidden-test">
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <h2 id="test-h" className="section-heading">This was a hidden test</h2>
            <Badge tone={snap.test.failed > 0 ? "bad" : "ok"} icon={snap.test.failed > 0 ? <BlockIcon size={14} /> : <CheckIcon size={14} />}>
              {snap.test.failed > 0 ? `${snap.test.failed} failed` : "All passed"}
            </Badge>
          </div>
          <p className="support">
            The examiner knew the answer was <strong>{snap.test.known}</strong> before asking, and sealed it into the check. Nothing on chain marked this check as a test until the examiner opened that seal.
            {snap.test.failed > 0 && snap.answer !== snap.test.known ? ` The checkers agreed on ${snap.answer}, so they were paid, and then lost their stakes.` : ""}
          </p>
          {BigInt(snap.test.to_insurance) > 0n && <p className="caption">{tok(snap.test.to_insurance, code)} went to the insurance pool.</p>}
        </section>
      )}

      <section className="panel stack-16" aria-labelledby="q-h">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h2 id="q-h" className="section-heading">The question</h2>
          {snap.simulated_place && <Badge tone="gold">Made-up place</Badge>}
        </div>
        {snap.question ? (
          <dl className="rows">
            <Row label="Where" plain>{snap.question.place}</Row>
            <Row label="Question" plain>{snap.question.question}</Row>
            <Row label="Zone" plain>{snap.zone_name}</Row>
            <Row label="Fee locked">{tok(snap.fee, code)}</Row>
            {snap.stake && <Row label="Each checker's stake">{tok(snap.stake, code)}</Row>}
            <Row label="Asked by"><span className="mono" title={snap.requester}>{short(snap.requester)}</span></Row>
          </dl>
        ) : (
          <Notice kind="warn">This check is on chain, but its question text is not held here (or does not match the hash on chain), so it is not shown.</Notice>
        )}
      </section>

      {snap.slots.length > 0 && (
        <section className="panel stack-16" aria-labelledby="who-h">
          <h2 id="who-h" className="section-heading">Who went to look</h2>
          <ul className="slots">
            {snap.slots.map((s) => (
              <SlotCard key={s.checker} slot={s} snap={snap} code={code} />
            ))}
          </ul>
          <p className="caption">
            Each checker's photo must show its own one-time code. The contract stores only the photo's hash; people compare the photos.
            {snap.slots.some((s) => s.simulated) ? " Simulated checkers attach a drawing marked as simulated, not a photo." : ""}
          </p>
        </section>
      )}

      {snap.timeline.length > 0 && (
        <section className="panel stack-16" aria-labelledby="tl-h">
          <h2 id="tl-h" className="section-heading">What happened</h2>
          <ol className="timeline">
            {snap.timeline.map((t, i) => (
              <li key={`${t.txHash}-${i}`} className={t.tone === "ok" ? "" : t.tone}>
                <span className="tl-dot" aria-hidden="true">{t.tone === "ok" ? <CheckIcon size={13} /> : <BlockIcon size={13} />}</span>
                <div>
                  <p className="tl-text">{t.text}</p>
                  <span className="caption">
                    <span className="num">{new Date(t.at).toLocaleTimeString()}</span> ·{" "}
                    <a href={t.explorerUrl} target="_blank" rel="noreferrer">view transaction <ExternalIcon size={11} /><span className="sr-only">(opens in a new tab)</span></a>
                  </span>
                </div>
              </li>
            ))}
            {running && (
              <li className="wait">
                <span className="tl-dot" aria-hidden="true"><ClockIcon size={13} /></span>
                <p className="tl-text" style={{ color: "var(--tx-1)" }}>{nextStep(snap)}</p>
              </li>
            )}
          </ol>
        </section>
      )}

      {(snap.status === "Final" || snap.status === "Refunded") && <ForApps id={id} snap={snap} />}

      {info?.demo_mode && running && snap.slots.some((s) => s.simulated) && <DemoControls snap={snap} />}
    </>
  );
}

function nextStep(s: Snapshot): string {
  switch (s.status) {
    case "Sealing":
      return "Waiting for both checkers to send a sealed answer. One who does not is charged, taken off duty and replaced.";
    case "Revealing":
      return "Waiting for both checkers to open their sealed answers. If they match, that is the answer.";
    case "Deciding":
      return "Waiting for one more checker. Two matching answers settle it.";
    default:
      return "Waiting for the next step.";
  }
}

function SlotCard({ slot, snap, code }: { slot: SnapSlot; snap: Snapshot; code: string }) {
  const won = snap.status === "Final" && slot.state === "Revealed" && slot.answer === snap.answer;
  const lost = BigInt(slot.lost);
  const paid = BigInt(slot.paid);
  return (
    <li className={`slot ${won ? "slot-won" : lost > 0n ? "slot-lost" : ""}`} data-testid="slot">
      <div className="slot-main stack-8">
        <div className="panel-head" style={{ marginBottom: 0, alignItems: "center", flexWrap: "wrap" }}>
          <span className="prov-name">{slot.name}</span>
          <span className="label" style={{ display: "inline" }}>{slot.sealed_round ? "Sealed answer" : "Answered in the open"}</span>
        </div>
        <SlotStatus state={slot.state} answer={slot.answer} sealedRound={slot.sealed_round} hid={slot.hid} outcome={snap.status === "Final" && slot.state === "Revealed" ? (won ? "matched" : "lost") : null} />
        <div className="caption">
          Code <span className="mono">{slot.code}</span>
          {paid > 0n && <> · paid <strong>{tok(paid, code)}</strong></>}
          {lost > 0n && <> · lost <strong className="text-bad">{tok(lost, code)}</strong></>}
          {slot.off_duty && <> · taken off duty</>}
        </div>
      </div>
      {slot.evidence_url ? (
        <a className="slot-photo" href={slot.evidence_url} target="_blank" rel="noreferrer" title="Open the picture">
          <img src={slot.evidence_url} alt={`${slot.name}'s picture. It should show the code ${slot.code}.`} loading="lazy" />
        </a>
      ) : (
        <div className="slot-photo slot-photo-empty" aria-hidden="true">
          <EyeIcon size={20} />
        </div>
      )}
    </li>
  );
}

/** How an app or another contract reads this result. */
function ForApps({ id, snap }: { id: string; snap: Snapshot }) {
  const [json, setJson] = useState<string | null>(null);
  return (
    <section className="panel stack-12" aria-labelledby="apps-h">
      <h2 id="apps-h" className="section-heading">Read this result from your own software</h2>
      <p className="small">
        An app asks the API. Another contract asks the Landed contract directly: <code>is_yes(check_id)</code> returns {snap.status === "Final" ? <strong>{String(snap.answer === "yes")}</strong> : "nothing, because no answer was reached"}.
      </p>
      <details onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && json === null && api.result(id).then((r) => setJson(JSON.stringify(r, null, 2)), () => setJson("The API is not reachable right now."))}>
        <summary><span className="chev"><ChevronDownIcon size={14} /></span>GET /v1/results/{id.slice(0, 10)}…</summary>
        <pre className="code" style={{ marginTop: 4 }}>{json ?? "…"}</pre>
      </details>
      <a className="text-action" href={snap.contract_url} target="_blank" rel="noreferrer">
        The Landed contract on Stellar Expert <ExternalIcon size={14} />
      </a>
    </section>
  );
}

/** Marked "Demo": tells a simulated checker how to behave on THIS check. It cannot touch the contract. */
function DemoControls({ snap }: { snap: Snapshot }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  async function plan(slot: SnapSlot, behave: "lie" | "absent" | "hide" | "honest", label: string) {
    setBusy(`${slot.checker}:${behave}`);
    setMsg(null);
    try {
      await api.plan(snap.id, slot.checker, behave);
      setMsg(`${slot.name}: ${label}.`);
    } catch (e) {
      setMsg(e instanceof ApiFailure ? e.message : "That did not work.");
    } finally {
      setBusy(null);
    }
  }
  // Only a simulated checker that still has a step ahead of it can be told anything.
  const open = snap.slots.filter((s) => s.simulated && (s.state === "Assigned" || s.state === "Sealed"));
  return (
    <section className="panel panel-demo stack-16" aria-labelledby="demo-h">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="demo-h" className="section-heading">Demo controls</h2>
        <Badge tone="gold">Demo</Badge>
      </div>
      <p className="small">These tell a simulated checker how to behave on this check. They never touch the contract, a stake or a fee. A simulated checker takes about 10 seconds to "travel", so there is time to press one.</p>
      {open.length === 0 ? (
        <p className="caption">No simulated checker has a step left on this check right now.</p>
      ) : (
        <ul className="stack-12">
          {open.map((s) => (
            <li key={s.checker} className="stack-8">
              <span className="row-title">{s.name}</span>
              <div className="actions">
                {s.state === "Assigned" && (
                  <>
                    <button className="btn btn-demo btn-compact" disabled={busy !== null} onClick={() => plan(s, "lie", "it will give the wrong answer")}>
                      {busy === `${s.checker}:lie` ? <Busy label="Telling it…" /> : "Make it lie"}
                    </button>
                    <button className="btn btn-demo btn-compact" disabled={busy !== null} onClick={() => plan(s, "absent", "it will stay away")}>Make it stay away</button>
                  </>
                )}
                {s.sealed_round && <button className="btn btn-demo btn-compact" disabled={busy !== null} onClick={() => plan(s, "hide", "it will seal and then hide its answer")}>Make it hide its answer</button>}
                <button className="btn btn-ghost btn-compact" disabled={busy !== null} onClick={() => plan(s, "honest", "it will go and look")}>Honest</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="caption" role="status" data-testid="demo-msg">{msg}</p>}
    </section>
  );
}
