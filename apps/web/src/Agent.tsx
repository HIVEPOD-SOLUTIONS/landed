import { useCallback, useEffect, useState } from "react";
import { parseUnits } from "@landed/shared-browser";
import { api, type Info } from "./api";
import { UnsettledError, buyCheck, friendly, loadAgentKey, newAgentKey, shortAddr, type AgentBody, type Bought, type Step } from "./agent";
import { Badge, Busy, Notice, Row, tok } from "./ui";

/** The most the agent will pay for one check. It is a spend control of the x402 client, not a contract rule. */
const CAP = parseUnits("10");

const STEP_LABEL = { info: "Step", ok: "Done", warn: "Note", error: "Problem" } as const;
const STEP_TONE = { info: "quiet", ok: "ok", warn: "warn", error: "bad" } as const;

/**
 * Buy a check the way an AI agent does: one web request, paid with x402. This page plays the agent, in the browser,
 * with a throwaway testnet key of its own, so each step of the 402 can be watched. It is not the person's passkey account.
 */
export function Agent({ info, onBought }: { info: Info | null; onBought: (checkId: string) => void }) {
  const [key, setKey] = useState(() => loadAgentKey());
  const me = key.publicKey();
  const [balance, setBalance] = useState<string | null>(null);
  const [zone, setZone] = useState(1);
  const [preset, setPreset] = useState("");
  const [place, setPlace] = useState("");
  const [question, setQuestion] = useState("");
  const [fee, setFee] = useState("2");
  const [isPrivate, setIsPrivate] = useState(false);
  const [consent, setConsent] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bought, setBought] = useState<Bought | null>(null);
  /** A check that exists although its payment was not confirmed. */
  const [unsettled, setUnsettled] = useState<string | null>(null);

  const code = info?.token.code ?? "tUSDC";
  const gateway = info?.features?.x402;
  const zones = info?.zones ?? [];
  const places = (info?.places ?? []).filter((p) => p.zone === zone);

  const refresh = useCallback(() => {
    api.balance(me).then(
      (b) => setBalance(b.balance),
      () => setBalance(null),
    );
  }, [me]);
  useEffect(() => {
    if (!info?.demo_mode) return;
    refresh();
    const t = setInterval(refresh, 6000);
    return () => clearInterval(t);
  }, [refresh, info?.demo_mode]);

  function pick(id: string) {
    const p = info?.places.find((x) => x.id === id);
    if (!p) return;
    setPreset(id);
    setZone(p.zone);
    setPlace(p.place);
    setQuestion(p.question);
  }
  // Start on the first made-up place, so a first visitor can buy with two clicks.
  useEffect(() => {
    const first = info?.places[0];
    if (first && !preset && !place && !question) pick(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  async function buy(ev: React.FormEvent) {
    ev.preventDefault();
    if (!info) return;
    setError(null);
    setBought(null);
    setUnsettled(null);
    setSteps([]);
    let units: bigint;
    try {
      units = parseUnits(fee);
    } catch {
      setError("Enter a fee like 2 or 2.5.");
      return;
    }
    if (units > CAP) {
      setError(`The agent will not pay more than ${tok(CAP, code)} for one check.`);
      return;
    }
    const body: AgentBody = { question, place, zone, consent: true, fee: units.toString(), ...(isPrivate ? { private: true as const } : {}), ...(preset ? { place_id: preset } : {}) };
    setBusy(true);
    try {
      setBought(await buyCheck({ origin: location.origin, info, keypair: key, body, cap: CAP, api, say: (s) => setSteps((all) => [...all, s]) }));
    } catch (e) {
      const message = friendly(e instanceof Error ? e.message : "The purchase failed.");
      setSteps((all) => [...all, { kind: "error", text: message }]);
      setError(message);
      if (e instanceof UnsettledError) setUnsettled(e.checkId);
    } finally {
      setBusy(false);
      refresh();
    }
  }

  const segment = (pressed: boolean) => ({ className: "segment", "aria-pressed": pressed, type: "button" as const });

  return (
    <>
      <Notice kind="warn">
        <strong>How it works.</strong> This page plays an AI agent, in your browser. The agent has a throwaway <strong>testnet</strong> key of its own, kept in this browser. It is not your passkey account (a passkey account cannot pay with x402).
        The token is a test token, and the checkers here are automated programs.
      </Notice>

      {info && !gateway && <Notice kind="error">This server has no x402 gateway, so there is nothing for an agent to buy from.</Notice>}

      <section className="panel stack-16" aria-labelledby="agent-acct-h">
        <div className="stack-8">
          <h2 id="agent-acct-h" className="section-heading">The agent</h2>
          <p className="small">A plain Stellar account. It needs no XLM: Landed's sponsor pays the network fee. On this network the page tops it up with test tokens the first time it has to pay.</p>
        </div>
        <dl className="rows">
          <Row label="Address"><span className="mono" title={me} data-testid="agent-address">{shortAddr(me)}</span></Row>
          <Row label="Holds"><span data-testid="agent-balance">{balance === null ? "–" : tok(balance, code)}</span></Row>
          <Row label="Most it pays for one check">{tok(CAP, code)}</Row>
        </dl>
        <div>
          <button
            type="button"
            className="btn btn-ghost btn-compact"
            disabled={busy}
            onClick={() => {
              if (!confirm("Make a new agent key? The test tokens in the old one stay with it.")) return;
              setKey(newAgentKey());
              setBalance(null);
              setBought(null);
              setSteps([]);
            }}
          >
            New agent key
          </button>
        </div>
      </section>

      <form className="panel stack-16" onSubmit={buy} aria-labelledby="agent-ask-h">
        <div className="stack-8">
          <h2 id="agent-ask-h" className="section-heading">What the agent buys</h2>
          <p className="small">One yes/no question about one place. The request goes to <code>{gateway?.route ?? "/v1/agent/checks"}</code>; the answer comes back as a <code>402</code> with a price, the agent signs, and the same request is sent again.</p>
        </div>

        <fieldset className="choice">
          <legend className="label">Zone</legend>
          <div className="segments">
            {zones.map((z) => (
              <button key={z.id} {...segment(zone === z.id)} onClick={() => { setZone(z.id); if (preset && info?.places.find((p) => p.id === preset)?.zone !== z.id) { setPreset(""); setPlace(""); setQuestion(""); } }}>
                {z.name}
              </button>
            ))}
          </div>
        </fieldset>

        {info?.demo_mode && places.length > 0 && (
          <fieldset className="choice" aria-label="Made-up places">
            <legend className="label">A made-up place, or your own</legend>
            <div className="segments">
              {places.map((p) => (
                <button key={p.id} {...segment(preset === p.id)} onClick={() => pick(p.id)}>{p.question}</button>
              ))}
              <button {...segment(preset === "")} onClick={() => { setPreset(""); setPlace(""); setQuestion(""); }}>My own question</button>
            </div>
          </fieldset>
        )}

        <label className="field" htmlFor="agent-place">
          <span className="label">Where</span>
          <input id="agent-place" className="input" value={place} onChange={(e) => { setPlace(e.target.value); setPreset(""); }} maxLength={140} required placeholder="An address or a clear description of the place" autoComplete="off" />
        </label>
        <label className="field" htmlFor="agent-question">
          <span className="label">Yes/no question</span>
          <input id="agent-question" className="input" value={question} onChange={(e) => { setQuestion(e.target.value); setPreset(""); }} maxLength={200} required placeholder="Is the roof on the building?" autoComplete="off" />
        </label>
        <label className="field" htmlFor="agent-fee">
          <span className="label">Fee ({code})</span>
          <input id="agent-fee" className="input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} required />
        </label>
        <label className="check-row" htmlFor="agent-private">
          <input id="agent-private" type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
          <span className="small"><strong>Hide who the checkers are until they answer</strong> (a private draw).</span>
        </label>
        <label className="check-row" htmlFor="agent-consent">
          <input id="agent-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span className="small">This place is my own property, a business, a delivery or a public project. It is not a private person's home, unless I have their signed consent.</span>
        </label>

        <button className="btn btn-primary btn-block" type="submit" disabled={busy || !consent || !gateway} aria-busy={busy} data-testid="agent-buy">
          {busy ? <Busy label="The agent is buying…" /> : "Buy the check with x402"}
        </button>
        {error && <Notice kind="error">{error}</Notice>}
        {unsettled && (
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => onBought(unsettled)} data-testid="agent-watch-unsettled">Watch the check anyway</button>
          </div>
        )}
      </form>

      {steps.length > 0 && (
        <section className="panel stack-16 fade-in" aria-labelledby="agent-steps-h">
          <h2 id="agent-steps-h" className="section-heading">What the agent did</h2>
          <ol className="stack-12" data-testid="agent-steps" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {steps.map((s, i) => (
              <li key={i} className="stack-8" data-kind={s.kind}>
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <span style={{ flexShrink: 0 }}><Badge tone={STEP_TONE[s.kind]}>{STEP_LABEL[s.kind]}</Badge></span>
                  <span className="small" style={{ flex: 1, minWidth: 0 }}>{s.text}</span>
                </div>
                {s.href && (
                  <a className="text-action caption" href={s.href} target="_blank" rel="noreferrer">{s.linkLabel ?? "Open"}</a>
                )}
                {s.detail && (
                  <details>
                    <summary className="caption">Show what the server sent</summary>
                    <pre className="code" style={{ overflowX: "auto" }}>{s.detail}</pre>
                  </details>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {bought && (
        <section className="panel stack-16 fade-in" aria-labelledby="agent-done-h" data-testid="agent-done">
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <h2 id="agent-done-h" className="section-heading">Bought</h2>
            <Badge tone="ok">Paid with x402</Badge>
          </div>
          <dl className="rows">
            <Row label="Check"><span className="mono" title={bought.checkId}>{bought.checkId.slice(0, 10)}…</span></Row>
            <Row label="Fee">{bought.out.fee_display ?? "–"}</Row>
            <Row label="Paid by"><span className="mono" title={bought.out.payer}>{bought.out.payer ? shortAddr(String(bought.out.payer)) : "–"}</span></Row>
            <Row label="Beneficiary"><span className="mono" title={bought.out.beneficiary}>{bought.out.beneficiary ? shortAddr(String(bought.out.beneficiary)) : "–"}</span><span className="row-note">a refund, or an appeal, goes to this account on chain</span></Row>
          </dl>
          <div>
            <button type="button" className="btn btn-primary" onClick={() => onBought(bought.checkId)} data-testid="agent-watch">Watch the check</button>
          </div>
        </section>
      )}

      <p className="caption">The same purchase from a terminal: <code>npm run agent -- --question "…" --place "…" --zone 1</code>. See docs/X402.md.</p>
    </>
  );
}
