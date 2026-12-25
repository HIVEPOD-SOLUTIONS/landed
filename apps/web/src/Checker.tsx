import { useCallback, useEffect, useRef, useState } from "react";
import { parseUnits, sealHash } from "@landed/shared-browser";
import { api, ApiFailure, type CheckerRow, type Info, type Job } from "./api";
import { AccountPanel } from "./Ask";
import { Camera } from "./Camera";
import { Badge, Busy, Notice, Row, Skeleton, StatusPill, mmss, tok, useNow } from "./ui";
import { BlockIcon, CheckIcon, ClockIcon, LockIcon } from "./icons";
import { authorize, type Session } from "./session";
import { dataUrlBytes, dropSealed, fromHex, loadSealed, saveSealed, sha256, toHex } from "./sealed";

type Me = CheckerRow & { balance: string; claimable: string };

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

const base64 = (dataUrl: string): string => dataUrl.slice(dataUrl.indexOf(",") + 1);

/** The checker's own page, built for a phone: join, keep a deposit, and answer the checks you are picked for. */
export function Checker({ info, session }: { info: Info | null; session: Session }) {
  const account = session.account;
  const code = info?.token.code ?? "tUSDC";
  const [me, setMe] = useState<Me | "none" | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [serverOffset, setServerOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMe(await api.checker(account));
      const j = await api.jobs(account);
      setJobs(j.jobs);
      setServerOffset(j.server_time - Date.now() / 1000);
      setError(null);
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 404) setMe("none");
      else setError(fail(e, "Your checker account could not be loaded."));
    }
  }, [account]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 3500);
    return () => clearInterval(t);
  }, [load]);

  return (
    <>
      <AccountPanel info={info} session={session} />
      {error && <Notice kind="error">{error}</Notice>}
      {me === null && !error && <div className="panel"><Skeleton lines={4} /></div>}
      {me === "none" && <Join info={info} session={session} onDone={load} />}
      {me !== null && me !== "none" && (
        <>
          <Profile me={me} info={info} session={session} code={code} onChange={load} />
          {info?.demo_mode && <Practice me={me} info={info} onStarted={load} />}
          <section className="panel stack-16" aria-labelledby="jobs-h">
            <h2 id="jobs-h" className="section-heading">Your checks</h2>
            {jobs.length === 0 ? (
              <p className="empty">You have not been picked for a check yet. The contract picks two checkers at random each time someone asks a question in your zone.</p>
            ) : (
              <ul className="stack-16">
                {jobs.map((j) => (
                  <li key={j.check_id}>
                    <JobCard job={j} session={session} code={code} serverOffset={serverOffset} onChange={load} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}

function Join({ info, session, onDone }: { info: Info | null; session: Session; onDone: () => void }) {
  const [zone, setZone] = useState<number>(info?.zones[0]?.id ?? 1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function join() {
    setError(null);
    setBusy("Preparing…");
    try {
      await authorize(session, { action: "register_checker", zone }, setBusy);
      onDone();
    } catch (e) {
      setError(fail(e, "Could not register."));
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="panel stack-16" aria-labelledby="join-h">
      <h2 id="join-h" className="section-heading">Become a checker</h2>
      <p className="support">
        A checker goes to a place, takes a live photo and answers one yes/no question. You keep a deposit in the contract. A stake is reserved from it for each check you are picked for. Answer honestly and you are paid at once. Lie, stay away, or fail a hidden test, and you lose part of it. Miss a check and you are also taken off duty until you choose to come back.
      </p>
      <fieldset className="choice">
        <legend className="label">Your zone</legend>
        <div className="segments">
          {(info?.zones ?? []).map((z) => (
            <button key={z.id} type="button" className="segment" aria-pressed={zone === z.id} onClick={() => setZone(z.id)}>{z.name}</button>
          ))}
        </div>
        <p className="caption" style={{ marginTop: 8 }}>{info?.zones.find((z) => z.id === zone)?.note} You are only picked for checks in your zone. It cannot be changed later in this version.</p>
      </fieldset>
      <button className="btn btn-primary btn-block" onClick={join} disabled={busy !== null} aria-busy={busy !== null}>
        {busy ? <Busy label={busy} /> : "Become a checker"}
      </button>
      {error && <Notice kind="error">{error}</Notice>}
      <p className="caption">Testnet only. Anyone can register here. A real network would check who you are first, so one person cannot hold many seats.</p>
    </section>
  );
}

function Profile({ me, info, session, code, onChange }: { me: Me; info: Info | null; session: Session; code: string; onChange: () => void }) {
  const rules = info?.rules;
  // Enough for two checks at the demo fee.
  const suggested = rules ? (BigInt(rules.minFee) * 2n * BigInt(rules.stakeMultiple) * 2n).toString() : "200000000";
  const [amount, setAmount] = useState("20");
  const [busy, setBusy] = useState<string | null>(null);
  const [doing, setDoing] = useState<"deposit" | "withdraw" | "duty" | "claim" | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setAmount(tok(suggested, "").trim()), [suggested]);

  async function run(kind: NonNullable<typeof doing>, fn: () => Promise<unknown>) {
    setError(null);
    setDoing(kind);
    setBusy("Preparing…");
    try {
      await fn();
      onChange();
    } catch (e) {
      setError(fail(e, "That did not work."));
    } finally {
      setBusy(null);
      setDoing(null);
    }
  }
  const label = (kind: NonNullable<typeof doing>, idle: string) => (doing === kind && busy ? <Busy label={busy} /> : idle);
  const units = (): string => parseUnits(amount).toString();
  const free = BigInt(me.free);
  const oneStake = rules ? BigInt(rules.minFee) * 2n * BigInt(rules.stakeMultiple) : 0n;
  const tone = me.reliability.label === "Poor" ? "bad" : me.reliability.label === "Fair" ? "warn" : me.reliability.label === "Good" ? "ok" : "quiet";

  return (
    <section className="panel stack-16" aria-labelledby="me-h">
      <div className="panel-head" style={{ marginBottom: 0, alignItems: "center" }} data-testid="duty" data-duty={me.suspended ? "suspended" : me.available ? "on" : "off"}>
        <h2 id="me-h" className="section-heading">Your checker account</h2>
        {me.suspended ? (
          <Badge tone="bad" icon={<BlockIcon size={14} />}>Suspended</Badge>
        ) : me.available ? (
          <Badge tone="ok" icon={<CheckIcon size={14} />}>On duty</Badge>
        ) : (
          <Badge icon={<ClockIcon size={14} />}>Off duty</Badge>
        )}
      </div>
      <dl className="rows">
        <Row label="Zone" plain>{me.zone_name}</Row>
        <Row label="Deposit" testId="deposit">{tok(me.deposit, code)}</Row>
        <Row label="Reserved for live checks">{tok(me.reserved, code)}</Row>
        <Row label="Free">{tok(me.free, code)}</Row>
        <Row label="Reliability">
          {me.reliability.score}/100 <Badge tone={tone}>{me.reliability.label}</Badge>
          <span className="row-note">{me.right} right · {me.wrong} wrong · {me.noShows} missed · {me.testsFailed} failed tests</span>
        </Row>
      </dl>
      {me.suspended && <Notice kind="error">This account failed {rules?.maxFailedTests ?? "too many"} hidden tests and is suspended: it is off duty and cannot go back on. Only the contract's owner can lift that. Your free deposit is still yours to withdraw.</Notice>}
      {!me.suspended && !me.available && me.off_duty_after_missing && (
        <Notice kind="warn">
          You did not answer <a href={`#/check/${me.off_duty_after_missing}`}>a check</a> in time, so the contract took you off duty. You are not picked while you are off duty. Go back on duty when you can answer again.
        </Notice>
      )}
      {!me.suspended && oneStake > 0n && free < oneStake && (
        <Notice kind="warn">To be picked you need at least {tok(oneStake, code)} of free deposit: the stake for one check at a {tok(oneStake / BigInt(rules!.stakeMultiple), code)} fee.</Notice>
      )}
      <label className="field" htmlFor="dep-amount">
        <span className="label">Amount ({code})</span>
        <input id="dep-amount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <div className="actions">
        <button className="btn btn-primary" disabled={doing !== null} onClick={() => run("deposit", () => authorize(session, { action: "deposit", amount: units() }, setBusy))} data-testid="deposit-btn">
          {label("deposit", "Deposit")}
        </button>
        <button className="btn btn-ghost" disabled={doing !== null || free === 0n} onClick={() => run("withdraw", () => authorize(session, { action: "withdraw", amount: units() }, setBusy))}>{label("withdraw", "Withdraw")}</button>
        <button className="btn btn-ghost" disabled={doing !== null || me.suspended} onClick={() => run("duty", () => authorize(session, { action: "set_available", available: !me.available }, setBusy))}>
          {label("duty", me.available ? "Go off duty" : "Go on duty")}
        </button>
      </div>
      {BigInt(me.claimable) > 0n && (
        <Notice kind="info">
          <div className="stack-8">
            <span>{tok(me.claimable, code)} could not be delivered to you earlier and is waiting in the contract.</span>
            <div><button className="btn btn-secondary btn-compact" disabled={doing !== null} onClick={() => run("claim", () => authorize(session, { action: "claim" }, setBusy))}>{label("claim", "Claim it")}</button></div>
          </div>
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <p className="caption">Only the free part of your deposit can be withdrawn. A stake stays reserved until a short while after the check ends. If you cannot answer for a while, go off duty first: missing a check costs part of your stake and takes you off duty.</p>
    </section>
  );
}

/** DEMO: one person can try being a checker without a second person to ask the question. */
function Practice({ me, info, onStarted }: { me: Me; info: Info; onStarted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!info.simulated_checkers.some((c) => c.zone === me.zone)) return null;
  async function start() {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const r = await api.practice(me.address);
      setMsg(`A made-up question was asked in your zone: "${r.question}" You and ${r.partner} were the only checkers on duty, so you were both picked. It appears below in a few seconds. The place is made up, so there is nothing real to photograph: ${r.partner} will answer "${r.hint}". Answer the same to see a match, or the opposite to see a third checker decide.`);
      onStarted();
    } catch (e) {
      setError(fail(e, "Could not start a practice check."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel panel-demo stack-12" aria-labelledby="practice-h">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="practice-h" className="section-heading">Try a practice check</h2>
        <Badge tone="gold">Demo</Badge>
      </div>
      <p className="small">You cannot be picked for a question you ask yourself. This asks a made-up one for you from the demo's own account, with the simulated checkers off duty except one, so you are sure to be picked.</p>
      <button className="btn btn-demo" disabled={busy} onClick={start} data-testid="practice">{busy ? <Busy label="Asking a question in your zone…" /> : "Ask a practice question"}</button>
      {msg && <Notice kind="info">{msg}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}

function JobCard({ job, session, code, serverOffset, onChange }: { job: Job; session: Session; code: string; serverOffset: number; onChange: () => void }) {
  const now = useNow() + serverOffset;
  const left = job.deadline ? Number(job.deadline) - now : null;
  const paid = BigInt(job.my.paid);
  const lost = BigInt(job.my.lost);
  return (
    <article className="inset stack-12" data-testid="job">
      <div className="panel-head" style={{ marginBottom: 0, alignItems: "center", flexWrap: "wrap" }}>
        <StatusPill status={job.status} answer={job.answer} />
        {left !== null && job.todo && <span className={`mono ${left < 20 ? "text-bad" : ""}`}>{mmss(left)} left</span>}
      </div>
      <div>
        <div className="row-title">{job.question?.question ?? "A question whose text is not held here"}</div>
        <div className="caption">{job.question?.place} · {job.zone_name} · fee {tok(job.fee, code)} · your stake {tok(job.stake, code)}</div>
      </div>

      {job.todo === "seal" && <AnswerForm job={job} session={session} sealed onChange={onChange} />}
      {job.todo === "decide" && <AnswerForm job={job} session={session} sealed={false} onChange={onChange} />}
      {job.todo === "reveal" && <Reveal job={job} session={session} onChange={onChange} />}

      {!job.todo && job.my.state === "Sealed" && <p className="status status-quiet"><LockIcon size={14} />Your answer is sealed. Waiting for the other checker.</p>}
      {!job.todo && job.my.state === "Assigned" && <p className="status status-quiet"><ClockIcon size={14} />Waiting for the earlier answers.</p>}
      {job.my.state === "Revealed" && (
        <p className={`status ${job.status === "Final" ? (job.answer === job.my.answer ? "status-ok" : "status-error") : "status-quiet"}`}>
          {job.status === "Final" && job.answer !== job.my.answer ? <BlockIcon size={14} /> : <CheckIcon size={14} />}
          You answered {job.my.answer}.
          {job.status === "Final" ? (job.answer === job.my.answer ? ` That is the result. You were paid ${tok(paid, code)}.` : ` The result was ${job.answer}. You lost ${tok(lost, code)}.`) : " Waiting for the result."}
        </p>
      )}
      {job.my.state === "NoShow" && <p className="status status-warn"><BlockIcon size={14} />You did not answer in time. You were charged {tok(lost, code)}{job.my.off_duty ? " and taken off duty" : ""}.</p>}
      {job.status === "Refunded" && job.my.state !== "NoShow" && <p className="caption">No answer was reached, so the requester was repaid. Your stake was released and you lost nothing.</p>}
      <a className="text-action" href={`#/check/${job.check_id}`}>Open this check</a>
    </article>
  );
}

/**
 * The checker's answer. `sealed` is the normal case: the answer is hashed with a secret salt and the
 * photo's hash, and only the hash goes on chain. The answer, the salt and the photo stay on this
 * device until both checkers have sealed. When `sealed` is false this checker is the extra one, who
 * answers in the open and may see what the others said.
 */
function AnswerForm({ job, session, sealed, onChange }: { job: Job; session: Session; sealed: boolean; onChange: () => void }) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [yes, setYes] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!photo || yes === null) return;
    setError(null);
    setBusy("Preparing…");
    try {
      const evidence = await sha256(dataUrlBytes(photo));
      if (sealed) {
        const salt = crypto.getRandomValues(new Uint8Array(32));
        const commitment = sealHash(fromHex(job.check_id), session.account, yes, salt, evidence);
        // Keep what is needed to open the answer BEFORE anything goes on chain.
        if (!saveSealed(session.account, job.check_id, { yes, salt: toHex(salt), evidenceHash: toHex(evidence), photo })) {
          throw new Error("This browser cannot keep your sealed answer, so it could not be opened later. Leave private browsing and try again.");
        }
        await authorize(session, { action: "seal", check_id: job.check_id, commitment: toHex(commitment) }, setBusy);
      } else {
        await authorize(session, { action: "decide", check_id: job.check_id, yes, evidence_hash: toHex(evidence) }, setBusy);
        setBusy("Storing your photo…");
        // The answer is on chain; now the photo it committed to can be stored.
        await api.evidence({ check_id: job.check_id, checker: session.account, data: base64(photo) }).catch(() => undefined);
      }
      onChange();
    } catch (e) {
      setError(fail(e, "Could not send your answer."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack-12">
      {!sealed && job.others.length > 0 && (
        <div className="stack-8">
          <span className="label">What the others said</span>
          <ul className="slots">
            {job.others.map((o) => (
              <li key={o.name} className="slot">
                <div className="slot-main stack-8">
                  <span className="prov-name">{o.name}</span>
                  <span className="status status-quiet">Answered {o.answer}</span>
                  <span className="caption">Code <span className="mono">{o.code}</span></span>
                </div>
                {o.evidence_url && (
                  <a className="slot-photo" href={o.evidence_url} target="_blank" rel="noreferrer"><img src={o.evidence_url} alt={`${o.name}'s picture`} loading="lazy" /></a>
                )}
              </li>
            ))}
          </ul>
          <p className="caption">The earlier answers differ or one is missing, so you were picked to settle it. Go and look for yourself: you are paid only if your answer matches the result.</p>
        </div>
      )}
      <div className="code-box">
        <span className="label">Your one-time code</span>
        <span className="code-big" data-testid="job-code">{job.code}</span>
        <span className="caption">Write it on paper and have it in the photo. It is also stamped on the photo.</span>
      </div>
      <Camera code={job.code} onPhoto={setPhoto} />
      <fieldset className="choice">
        <legend className="label">{job.question?.question ?? "Your answer"}</legend>
        <div className="grid-2">
          <button type="button" className={`btn ${yes === true ? "btn-primary" : "btn-secondary"}`} aria-pressed={yes === true} onClick={() => setYes(true)} data-testid="answer-yes">Yes</button>
          <button type="button" className={`btn ${yes === false ? "btn-primary" : "btn-secondary"}`} aria-pressed={yes === false} onClick={() => setYes(false)} data-testid="answer-no">No</button>
        </div>
      </fieldset>
      <button className="btn btn-primary btn-block" disabled={busy !== null || !photo || yes === null} aria-busy={busy !== null} onClick={send} data-testid="send-answer">
        {busy ? <Busy label={busy} /> : sealed ? "Seal my answer" : "Send my answer"}
      </button>
      {sealed && <p className="caption">Only a hash goes on chain now. Your answer and photo stay on this device until both checkers have sealed, then this page opens yours. Keep the page open.</p>}
      <p className="caption">Do not photograph people's faces. Only the place and the code.</p>
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}

/** Both answers are sealed: open this checker's one. It needs no passkey: the salt kept on this device is the proof. */
function Reveal({ job, session, onChange }: { job: Job; session: Session; onChange: () => void }) {
  const [state, setState] = useState<"opening" | "missing" | "failed">("opening");
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);

  const open = useCallback(async () => {
    const kept = loadSealed(session.account, job.check_id);
    if (!kept) {
      setState("missing");
      return;
    }
    setState("opening");
    try {
      await api.reveal(job.check_id, { checker: session.account, yes: kept.yes, salt: kept.salt, evidence_hash: kept.evidenceHash, data: base64(kept.photo) });
      dropSealed(session.account, job.check_id);
      onChange();
    } catch (e) {
      setError(fail(e, "Could not open your answer."));
      setState("failed");
    }
  }, [job.check_id, session.account, onChange]);

  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    void open();
  }, [open]);

  if (state === "missing") {
    return <Notice kind="error">This device does not hold the sealed answer for this check. It was sealed on another device, or this browser's data was cleared. It cannot be opened from here, and the contract will treat it as hidden.</Notice>;
  }
  if (state === "failed") {
    return (
      <Notice kind="error">
        <div className="stack-8">
          <span>{error}</span>
          <div><button className="btn btn-secondary btn-compact" onClick={() => void open()}>Try again</button></div>
        </div>
      </Notice>
    );
  }
  return <p className="status status-quiet" role="status"><span className="spinner" aria-hidden="true" />Both answers are sealed. Opening yours…</p>;
}
