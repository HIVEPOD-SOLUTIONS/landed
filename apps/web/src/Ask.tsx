import { useCallback, useEffect, useState } from "react";
import { parseUnits } from "@landed/shared-browser";
import { api, ApiFailure, type Draft, type Geo, type Info } from "./api";
import { currentReading, whyNoReading } from "./location";
import { Badge, Busy, HeroAmount, Notice, Row, Skeleton, StatusPill, mmss, short, tok } from "./ui";
import { KeyIcon } from "./icons";
import { Notifications } from "./Notifications";
import { DemoKeyBackup } from "./DemoKeyBackup";
import { RecoveryCard } from "./RecoveryCard";
import { RecoveryWays } from "./RecoveryWays";
import { AskAssistant } from "./AskAssistant";
import { SendTokens } from "./SendTokens";
import { authorize, getTestTokens, newDemoKey, signOut, type Session } from "./session";

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

/** The signed-in account: its balance, test tokens and sign-out. Shared by the Ask and Checker pages. */
export function AccountPanel({ info, session, onBalance }: { info: Info | null; session: Session; onBalance?: (b: string | null) => void }) {
  const [balance, setBalance] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const code = info?.token.code ?? "tUSDC";

  const refresh = useCallback(() => {
    api.balance(session.account).then(
      (b) => {
        setBalance(b.balance);
        onBalance?.(b.balance);
      },
      () => setBalance(null),
    );
  }, [session.account, onBalance]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 6000);
    return () => clearInterval(t);
  }, [refresh]);

  async function fund() {
    setMsg(null);
    try {
      const funded = await getTestTokens(session, setBusy);
      setMsg(funded ? "Added 1,000 test tokens." : "This account already has enough test tokens.");
      refresh();
    } catch (e) {
      setMsg(fail(e, "Could not get test tokens."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
    <section className="panel stack-16" aria-labelledby="acct-h">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="acct-h" className="section-heading">Your account</h2>
        {session.kind === "passkey" ? <Badge tone="ok" icon={<KeyIcon size={14} />}>Passkey</Badge> : <Badge tone="gold">Browser key</Badge>}
      </div>
      <p className="small">
        {session.kind === "passkey"
          ? "A smart account on the Stellar test network that only your passkey controls. Everything you do here is signed with your passkey; a sponsor pays the network fee."
          : "A throwaway key kept in this browser, not protected by a passkey. It only works on the Stellar test network."}
      </p>
      <dl className="rows">
        <Row label="Account">
          <span className="mono" title={session.account} data-testid="account-address">{short(session.account)}</span>
        </Row>
        <Row label="Balance" testId="account-balance">{balance === null ? "…" : tok(balance, code)}</Row>
      </dl>
      <div className="actions">
        <button className="btn btn-primary" onClick={fund} disabled={busy !== null} aria-busy={busy !== null}>
          {busy ? <Busy label={busy} /> : "Get test tokens"}
        </button>
        {session.kind === "demo-key" && (
          <button className="btn btn-ghost" onClick={() => confirm("Replace this browser key with a new one? Any test tokens in it will be lost.") && newDemoKey()}>
            New browser key
          </button>
        )}
        <button className="btn btn-ghost" onClick={signOut}>Sign out</button>
      </div>
      {session.kind === "demo-key" && <DemoKeyBackup />}
      {msg && <Notice kind="info">{msg}</Notice>}
    </section>
    <SendTokens session={session} code={code} balance={balance} onSent={refresh} />
    {session.kind === "passkey" && <RecoveryCard info={info} session={session} />}
    {session.kind === "passkey" && <RecoveryWays info={info} session={session} />}
    <Notifications info={info} session={session} />
    </>
  );
}

export function Ask({ info, session, onAsked }: { info: Info | null; session: Session; onAsked: (id: string) => void }) {
  const code = info?.token.code ?? "tUSDC";
  const [balance, setBalance] = useState<string | null>(null);
  const [zone, setZone] = useState<number>(1);
  const [preset, setPreset] = useState<string>("");
  const [place, setPlace] = useState("");
  const [question, setQuestion] = useState("");
  const [fee, setFee] = useState("2");
  const [scenario, setScenario] = useState("honest");
  const [consent, setConsent] = useState(false);
  // Options beyond the question: hide who the checkers are, and ask for the photo to be taken at the place.
  const [isPrivate, setIsPrivate] = useState(false);
  const [needPlace, setNeedPlace] = useState(false);
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [radius, setRadius] = useState(150);
  const [locating, setLocating] = useState(false);
  const [whereError, setWhereError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<Awaited<ReturnType<typeof api.recent>>["checks"]>([]);
  const [testBusy, setTestBusy] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  // Start on the first made-up place, so a first visitor can ask with two clicks.
  useEffect(() => {
    const first = info?.places[0];
    if (first && !preset && !place && !question) pick(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);
  useEffect(() => {
    api.recent(session.account).then((r) => setRecent(r.checks), () => setRecent([]));
  }, [session.account]);

  const zones = info?.zones ?? [];
  const zoneInfo = zones.find((z) => z.id === zone);
  const places = (info?.places ?? []).filter((p) => p.zone === zone);
  const hasSimulated = (info?.simulated_checkers ?? []).some((c) => c.zone === zone);
  const activeScenario = info?.scenarios.find((x) => x.id === scenario);
  const rules = info?.rules;
  const presetPlace = preset ? info?.places.find((p) => p.id === preset) : undefined;
  /** The place the photo has to be taken at: a made-up place's own coordinates, or what was typed. */
  const geo = (): Geo | null => {
    if (!needPlace) return null;
    const la = presetPlace ? presetPlace.lat : lat.trim() === "" ? NaN : Number(lat);
    const lo = presetPlace ? presetPlace.lon : lon.trim() === "" ? NaN : Number(lon);
    return Number.isFinite(la) && Number.isFinite(lo) ? { lat: la, lon: lo, radius_m: radius } : null;
  };

  async function useMyLocation() {
    setWhereError(null);
    setLocating(true);
    try {
      const r = await currentReading();
      setLat((r.latE6 / 1e6).toFixed(6));
      setLon((r.lonE6 / 1e6).toFixed(6));
      setDraft(null);
    } catch (e) {
      setWhereError(whyNoReading(e));
    } finally {
      setLocating(false);
    }
  }

  function pick(id: string) {
    const p = info?.places.find((x) => x.id === id);
    if (!p) return;
    setPreset(id);
    setZone(p.zone);
    setPlace(p.place);
    setQuestion(p.question);
    setDraft(null);
  }

  function ownQuestion() {
    setPreset("");
    setPlace("");
    setQuestion("");
    setDraft(null);
  }

  async function review(ev: React.FormEvent) {
    ev.preventDefault();
    setError(null);
    setDraft(null);
    let units: bigint;
    try {
      units = parseUnits(fee);
    } catch {
      setError("Enter a fee like 2 or 2.5.");
      return;
    }
    const where = geo();
    if (needPlace && !where) {
      setError("Give the place's latitude and longitude, or use your own location.");
      return;
    }
    setBusy("Checking the zone…");
    try {
      setDraft(await api.draft({ requester: session.account, zone, place, ...(preset ? { place_id: preset } : {}), question, fee: units.toString(), consent, ...(info?.demo_mode && hasSimulated ? { scenario } : {}), ...(isPrivate ? { private: true } : {}), ...(where ? { location: where } : {}) }));
    } catch (e) {
      setError(fail(e, "Could not prepare the question."));
    } finally {
      setBusy(null);
    }
  }

  async function ask() {
    if (!draft) return;
    setError(null);
    setBusy("Preparing…");
    try {
      await authorize(session, { action: "create_check", check_id: draft.check_id }, setBusy);
      onAsked(draft.check_id);
    } catch (e) {
      setError(fail(e, "Could not lock the fee."));
      setBusy(null);
    }
  }

  async function hiddenTest(sc: string) {
    setTestBusy(true);
    setTestError(null);
    try {
      onAsked((await api.hiddenTest({ scenario: sc })).check_id);
    } catch (e) {
      setTestError(fail(e, "Could not start a hidden test."));
    } finally {
      setTestBusy(false);
    }
  }

  const enough = balance !== null && draft ? BigInt(balance) >= BigInt(draft.fee) : true;
  const segment = (pressed: boolean) => ({ className: "segment", "aria-pressed": pressed, type: "button" as const });

  return (
    <>
      <AccountPanel info={info} session={session} onBalance={setBalance} />

      <form className="panel stack-16" onSubmit={review} aria-labelledby="ask-h">
        <div className="stack-8">
          <h2 id="ask-h" className="section-heading">Your question</h2>
          <p className="small">One yes/no question about one place. Two checkers picked at random go and look.</p>
        </div>

        <fieldset className="choice">
          <legend className="label">Zone</legend>
          <div className="segments">
            {zones.map((z) => (
              <button key={z.id} {...segment(zone === z.id)} onClick={() => { setZone(z.id); if (preset && info?.places.find((p) => p.id === preset)?.zone !== z.id) ownQuestion(); setDraft(null); }}>
                {z.name}
              </button>
            ))}
          </div>
          {zoneInfo && <p className="caption" style={{ marginTop: 8 }}>{zoneInfo.note} {zoneInfo.on_duty} of {zoneInfo.checkers} checker{zoneInfo.checkers === 1 ? "" : "s"} on duty.</p>}
        </fieldset>

        {info?.demo_mode && places.length > 0 && (
          <fieldset className="choice" aria-label="Made-up places">
            <legend className="label">A made-up place, or your own</legend>
            <div className="segments">
              {places.map((p) => (
                <button key={p.id} {...segment(preset === p.id)} onClick={() => pick(p.id)}>{p.question}</button>
              ))}
              <button {...segment(preset === "")} onClick={ownQuestion}>My own question</button>
            </div>
          </fieldset>
        )}

        <label className="field" htmlFor="place">
          <span className="label">Where</span>
          <input id="place" className="input" value={place} onChange={(e) => { setPlace(e.target.value); setPreset(""); setDraft(null); }} maxLength={140} required placeholder="An address or a clear description of the place" autoComplete="off" />
        </label>
        <label className="field" htmlFor="question">
          <span className="label">Yes/no question</span>
          <input id="question" className="input" value={question} onChange={(e) => { setQuestion(e.target.value); setPreset(""); setDraft(null); }} maxLength={200} required placeholder="Is the roof on the building?" autoComplete="off" />
        </label>
        {question.trim() !== "" && (
          <AskAssistant
            ai={info?.features?.assistant?.ai ?? null}
            provider={info?.features?.assistant?.provider ?? null}
            fake={info?.features?.assistant?.fake === true}
            place={place}
            question={question}
            fee={fee}
            onUseQuestion={(q) => { setQuestion(q); setPreset(""); setDraft(null); }}
            onUseFee={(n) => { setFee(String(n)); setDraft(null); }}
          />
        )}
        {info?.demo_mode && hasSimulated && preset === "" && (
          <Notice kind="warn">The checkers in this zone are automated programs, not people. They cannot visit a real place, so they answer yes to a question of your own. For a real answer, real people have to be checkers: see Be a checker.</Notice>
        )}

        <label className="field" htmlFor="fee">
          <span className="label">Fee ({code})</span>
          <input id="fee" className="input" inputMode="decimal" value={fee} onChange={(e) => { setFee(e.target.value); setDraft(null); }} required aria-describedby="fee-hint" />
          <span id="fee-hint" className="caption field-hint" style={{ display: "block" }}>
            {rules ? `Between ${tok(rules.minFee, "")}and ${tok(rules.maxFee, code)}. Each checker puts ${rules.stakeMultiple} times the fee at risk.` : "The two checkers who agree share it."}
          </span>
        </label>

        {info?.demo_mode && hasSimulated && (
          <fieldset className="choice inset inset-demo">
            <legend className="label" style={{ float: "left", width: "100%" }}>What should the automated checkers do?</legend>
            <div className="segments" style={{ clear: "both" }}>
              {info.scenarios.map((x) => (
                <button key={x.id} {...segment(scenario === x.id)} onClick={() => { setScenario(x.id); setDraft(null); }}>{x.label}</button>
              ))}
            </div>
            {activeScenario && <p className="caption" style={{ marginTop: 8 }}>{activeScenario.note}</p>}
          </fieldset>
        )}

        <fieldset className="choice inset" data-testid="ask-options">
          <legend className="label" style={{ float: "left", width: "100%" }}>Options</legend>
          <div className="stack-12" style={{ clear: "both" }}>
            <label className="check-row" htmlFor="private-draw">
              <input id="private-draw" type="checkbox" checked={isPrivate} onChange={(e) => { setIsPrivate(e.target.checked); setDraft(null); }} data-testid="private-draw" />
              <span className="small"><strong>Hide who the checkers are until they answer.</strong> Nobody is picked when you ask. Checkers who hold a winning ticket take a seat after they have been to the place, so nobody, you included, can know in advance who will answer, and nobody can be paid or pressed to say what you want.</span>
            </label>
            <label className="check-row" htmlFor="need-place">
              <input id="need-place" type="checkbox" checked={needPlace} onChange={(e) => { setNeedPlace(e.target.checked); setDraft(null); }} data-testid="need-place" />
              <span className="small"><strong>Require the photo to be taken at the place.</strong> A checker whose location is missing or too far cannot open its answer, and loses {rules ? `${rules.wrongBps / 100}%` : "part"} of its stake, the same as one who hid it. A phone's location can be faked, so this raises the cost of lying; it does not prove anything.</span>
            </label>
            {needPlace && (
              <div className="stack-8" data-testid="place-fields">
                {presetPlace ? (
                  <p className="caption">Using this made-up place's own coordinates: {presetPlace.lat}, {presetPlace.lon}.</p>
                ) : (
                  <div className="grid-2">
                    <label className="field" htmlFor="lat"><span className="label">Latitude</span><input id="lat" className="input" inputMode="decimal" value={lat} onChange={(e) => { setLat(e.target.value); setDraft(null); }} placeholder="6.4318" data-testid="lat" /></label>
                    <label className="field" htmlFor="lon"><span className="label">Longitude</span><input id="lon" className="input" inputMode="decimal" value={lon} onChange={(e) => { setLon(e.target.value); setDraft(null); }} placeholder="3.4618" data-testid="lon" /></label>
                  </div>
                )}
                {!presetPlace && (
                  <div><button type="button" className="btn btn-secondary btn-compact" onClick={useMyLocation} disabled={locating}>{locating ? <Busy label="Finding you…" /> : "Use my location"}</button></div>
                )}
                <label className="field" htmlFor="radius">
                  <span className="label">How close, in metres</span>
                  <select id="radius" className="input" value={radius} onChange={(e) => { setRadius(Number(e.target.value)); setDraft(null); }} data-testid="radius">
                    {[50, 100, 150, 300, 500, 1000].map((m) => <option key={m} value={m}>{m} m</option>)}
                  </select>
                  <span className="caption">The checker's reading has to be within this distance plus its own accuracy (never worse than 200 m).</span>
                </label>
                {whereError && <Notice kind="warn">{whereError}</Notice>}
              </div>
            )}
          </div>
        </fieldset>

        <label className="check-row" htmlFor="consent">
          <input id="consent" type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setDraft(null); }} />
          <span className="small">This place is my own property, a business, a delivery or a public project. It is not a private person's home, unless I have their signed consent.</span>
        </label>

        <button className="btn btn-primary btn-block" type="submit" disabled={busy !== null || !consent} aria-busy={busy !== null && !draft}>
          {busy && !draft ? <Busy label={busy} /> : "Review"}
        </button>
        {error && !draft && <Notice kind="error">{error}</Notice>}
      </form>

      {busy && !draft && <div className="panel"><Skeleton /></div>}

      {draft && (
        <section className="panel stack-16 fade-in" aria-labelledby="review-h">
          <h2 id="review-h" className="section-heading">Review</h2>
          <HeroAmount value={tok(draft.fee, code)} label="You lock this fee" />
          <dl className="rows">
            <Row label="Where" plain>{draft.question.place}</Row>
            <Row label="Question" plain>{draft.question.question}</Row>
            <Row label="Zone" plain>{draft.zone_name}<span className="row-note">{draft.eligible_checkers} checkers free for this check</span></Row>
            <Row label="Each checker puts at risk">{tok(draft.stake, code)}</Row>
            <Row label="If their answers match, each gets">{tok(draft.each_if_match, code)}<span className="row-note">Landed keeps {tok(draft.cut, code)}</span></Row>
            <Row label="A wrong answer costs a checker">{tok(draft.wrong_penalty, code)}<span className="row-note">paid to the two who were right</span></Row>
            <Row label="Time to answer">{mmss(Number(draft.seal_window_seconds))}<span className="row-note">test timing</span></Row>
            <Row label="Checkers" plain>{draft.private ? "Private draw: nobody is picked until they answer" : "Picked at random as soon as you ask"}</Row>
            {draft.geo && <Row label="Photo must be taken within" plain>{draft.geo.radius_m} m of {draft.geo.lat.toFixed(4)}, {draft.geo.lon.toFixed(4)}</Row>}
            <Row label="If you think the answer is wrong">You can appeal<span className="row-note">for {mmss(Number(draft.hold_period_seconds))} after it is final. It costs a bond of {tok(draft.appeal_bond, code)}, returned if the panel overturns the answer</span></Row>
          </dl>
          <p className="small"><strong>What happens.</strong> {draft.what_happens}</p>
          {!enough && <Notice kind="warn">Your account needs at least {tok(draft.fee, code)}. Use "Get test tokens" above.</Notice>}
          <button className="btn btn-primary btn-block" onClick={ask} disabled={busy !== null || !enough} aria-busy={busy !== null}>
            {busy ? <Busy label={busy} /> : "Lock the fee and ask"}
          </button>
          {error && <Notice kind="error">{error}</Notice>}
        </section>
      )}

      {info?.demo_mode && (
        <section className="panel panel-demo stack-16" aria-labelledby="test-h">
          <div className="panel-head" style={{ marginBottom: 0 }}>
            <h2 id="test-h" className="section-heading">Run a hidden test</h2>
            <Badge tone="gold">Try it</Badge>
          </div>
          <p className="small">
            The examiner asks a question whose answer it already knows. On chain it looks like any other check. When it ends, the examiner opens the sealed answer, and checkers who answered wrongly lose their stake, even if they agreed with each other.
          </p>
          <div className="actions">
            <button className="btn btn-demo" disabled={testBusy} onClick={() => hiddenTest("both_lie")}>{testBusy ? <Busy label="Asking…" /> : "Two checkers lie together"}</button>
            <button className="btn btn-demo" disabled={testBusy} onClick={() => hiddenTest("liar_wins")}>Two liars outvote an honest one</button>
            <button className="btn btn-ghost" disabled={testBusy} onClick={() => hiddenTest("honest")}>Everyone is honest</button>
          </div>
          {testError && <Notice kind="error">{testError}</Notice>}
        </section>
      )}

      {recent.length > 0 && (
        <section className="panel stack-12" aria-labelledby="recent-h">
          <h2 id="recent-h" className="section-heading">Your recent checks</h2>
          <ul className="rows">
            {recent.map((r) => (
              <li key={r.id} className="row">
                <div className="row-main">
                  <a className="row-title" href={`#/check/${r.id}`}>{r.question}</a>
                  <div className="caption">{r.place} · {r.zone_name}</div>
                </div>
                <StatusPill status={r.status} answer={r.answer} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
