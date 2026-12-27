import { useCallback, useEffect, useRef, useState } from "react";
import { NO_READING, holdsTicket, locationVerdict, parseUnits, readingOk, sealHash, toE6, type GeoView, type Reading } from "@landed/shared-browser";
import { api, ApiFailure, type Claimable, type CheckerRow, type Geo, type Info, type Job, type Question } from "./api";
import { AccountPanel } from "./Ask";
import { Camera } from "./Camera";
import { Selfie, useSelfie } from "./Selfie";
import { deskBadge, deskView, idProblem } from "./identity";
import { Badge, Busy, Notice, Row, Skeleton, StatusPill, mmss, tok, useNow } from "./ui";
import { BlockIcon, CheckIcon, ClockIcon, LockIcon } from "./icons";
import { authorize, type Session } from "./session";
import { decryptSealed, matchesCommitment, parseSavedCopy, savedCopyText } from "./backup";
import { readPrf } from "./passkey";
import { downloadText } from "./recovery";
import { dataUrlBytes, dropSealed, fromHex, loadSealed, saveSealed, sha256, toHex, wasBackedUp, type SealedAnswer } from "./sealed";
import { drawChainEnd, hasDrawRoot, nextLink } from "./draw-keys";
import { currentReading, describeReading, whyNoReading } from "./location";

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
  const [open, setOpen] = useState<Claimable[]>([]);
  const [serverOffset, setServerOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const mine = await api.checker(account);
      setMe(mine);
      const [j, c] = await Promise.all([api.jobs(account), mine.hasChain ? api.claimable(account) : Promise.resolve({ checks: [] as Claimable[] })]);
      setJobs(j.jobs);
      setOpen(c.checks);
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
          <PrivateChecks me={me} open={open} session={session} code={code} serverOffset={serverOffset} onChange={load} />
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
  const [doc, setDoc] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const idRequired = info?.features?.identity ?? false;
  const desk = deskView(info);
  const pic = useSelfie();
  async function join() {
    setError(null);
    setBusy("Preparing…");
    try {
      let proof;
      if (idRequired) {
        const problem = idProblem(desk, doc, pic.selfie);
        if (problem) throw new Error(problem);
        setBusy(desk.needsSelfie ? "Checking your ID…" : "Asking the ID desk…");
        try {
          const p = await api.attest(session.account, doc, desk.needsSelfie ? (pic.selfie ?? undefined) : undefined);
          proof = { identity: p.identity, expires_at: p.expires_at, attestation: p.attestation };
        } finally {
          // The desk has had the picture, or refused it: it is not kept for the next try.
          if (desk.needsSelfie) pic.drop();
        }
      }
      // The end of a hash chain only this device can walk: it is what lets this account be picked privately.
      const chainEnd = toHex(drawChainEnd(session.account));
      await authorize(session, { action: "register_checker", zone, ...(proof ? { proof } : {}), chain_end: chainEnd }, setBusy);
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
      {idRequired && (
        <label className="field" htmlFor="id-number">
          <span className="label">Your {desk.idName} <Badge tone={desk.simulated ? "gold" : "ok"}>{desk.label}</Badge></span>
          <input
            id="id-number"
            className="input"
            autoComplete="off"
            inputMode={desk.needsSelfie ? "numeric" : undefined}
            value={doc}
            onChange={(e) => setDoc(e.target.value)}
            placeholder={desk.needsSelfie ? `Your ${desk.idName}` : "Make one up, for example NG-1234-5678"}
            data-testid="id-number"
          />
          {desk.needsSelfie ? (
            <span className="caption">This network lets one person hold one checker account, so nobody can fill the draw with copies of themselves. {desk.checks} Your {desk.idName} and selfie are sent for this one check and are not kept here: this server keeps only a salted hash, and the desk signs that the hash is yours.</span>
          ) : (
            <span className="caption">This network lets one person hold one checker account, so nobody can fill the draw with copies of themselves. The ID desk on this network <strong>checks nothing</strong>: it accepts any number you type, once. It keeps only a salted hash, never the number, and signs that the hash is yours. A real network would put a real identity check behind the same signature.</span>
          )}
        </label>
      )}
      {idRequired && desk.needsSelfie && (
        <div className="field" data-testid="selfie-field">
          <span className="label">Your selfie</span>
          <Selfie key={pic.round} onSelfie={pic.setSelfie} />
          <span className="caption">Face the camera in good light. The picture is sent for this one check, is not kept here, and is dropped as soon as the check is done.</span>
        </div>
      )}
      <button className="btn btn-primary btn-block" onClick={join} disabled={busy !== null} aria-busy={busy !== null} data-testid="join">
        {busy ? <Busy label={busy} /> : "Become a checker"}
      </button>
      {error && <Notice kind="error">{error}</Notice>}
      <p className="caption">Testnet only. Your account also sets up a private-draw key on this device, so you can be picked without anyone knowing in advance.</p>
    </section>
  );
}

function Profile({ me, info, session, code, onChange }: { me: Me; info: Info | null; session: Session; code: string; onChange: () => void }) {
  const rules = info?.rules;
  const desk = deskView(info);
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
        {info?.features?.identity && (
          <Row label="ID desk" plain>
            {me.identity ? (
              <span data-testid="identity">
                {desk.simulated ? "Recorded until" : "Verified until"} {new Date(Number(me.identityExpires) * 1000).toLocaleDateString()} <Badge tone={desk.simulated ? "gold" : "ok"}>{deskBadge(desk)}</Badge>
                <span className="row-note mono">{me.identity.slice(0, 10)}…</span>
              </span>
            ) : (
              <span data-testid="identity">Not verified yet</span>
            )}
          </Row>
        )}
        <Row label="Private draw" plain>
          <span data-testid="draw-chain">{me.hasChain ? (hasDrawRoot(session.account) ? "Ready: this device holds your key" : "Set up, but the key is not on this device") : "Not set up"}</span>
        </Row>
      </dl>
      {info?.features?.identity && <Renewal me={me} session={session} info={info} onChange={onChange} />}
      {me.hasChain && !hasDrawRoot(session.account) && (
        <Notice kind="warn">
          <div className="stack-8">
            <span>Your private-draw key was made on another device or has been cleared from this browser. You can still be picked in an ordinary draw. To be picked privately from this device, make a new key.</span>
            <div><button className="btn btn-secondary btn-compact" disabled={doing !== null} onClick={() => run("duty", () => authorize(session, { action: "set_chain", chain_end: toHex(drawChainEnd(session.account, true)) }, setBusy))}>Make a new key</button></div>
          </div>
        </Notice>
      )}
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

/**
 * The ID desk's statement runs out (a month in this demo), and an account made before a desk was set
 * has none. Either way, the person types their ID number again (and, at a desk that checks one, takes a new
 * selfie) and the desk signs it again.
 */
function Renewal({ me, session, info, onChange }: { me: Me; session: Session; info: Info | null; onChange: () => void }) {
  const desk = deskView(info);
  const pic = useSelfie();
  const [doc, setDoc] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = Number(me.identityExpires) - Date.now() / 1000;
  if (me.identity && left > 3 * 86_400) return null;
  async function renew() {
    setError(null);
    setBusy(desk.needsSelfie ? "Checking your ID…" : "Asking the ID desk…");
    try {
      const problem = idProblem(desk, doc, pic.selfie);
      if (problem) throw new Error(problem);
      let p;
      try {
        p = await api.attest(session.account, doc, desk.needsSelfie ? (pic.selfie ?? undefined) : undefined);
      } finally {
        // The desk has had the picture, or refused it: it is not kept for the next try.
        if (desk.needsSelfie) pic.drop();
      }
      await authorize(session, { action: "verify_identity", proof: { identity: p.identity, expires_at: p.expires_at, attestation: p.attestation } }, setBusy);
      setDoc("");
      onChange();
    } catch (e) {
      setError(fail(e, "Could not renew."));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Notice kind={left <= 0 || !me.identity ? "warn" : "info"}>
      <div className="stack-8">
        <span>
          {!me.identity ? "This account has no ID desk statement, so it cannot be picked." : left <= 0 ? "Your ID desk statement has run out, so you are not picked until you renew it." : "Your ID desk statement runs out soon."}{" "}
          {desk.needsSelfie ? `Type your ${desk.idName} again and take a new selfie.` : "Type the same ID number again (this ID desk accepts it only for this account)."}
        </span>
        <input className="input" aria-label={desk.idName} autoComplete="off" inputMode={desk.needsSelfie ? "numeric" : undefined} value={doc} onChange={(e) => setDoc(e.target.value)} data-testid="renew-id-number" />
        {desk.needsSelfie && <Selfie key={pic.round} onSelfie={pic.setSelfie} />}
        <div><button className="btn btn-secondary btn-compact" disabled={busy !== null || idProblem(desk, doc, pic.selfie) !== null} onClick={renew} data-testid="renew-id">{busy ? <Busy label={busy} /> : "Renew"}</button></div>
        {error && <span className="text-bad">{error}</span>}
      </div>
    </Notice>
  );
}

/** DEMO: one person can try being a checker without a second person to ask the question. */
function Practice({ me, info, onStarted }: { me: Me; info: Info; onStarted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!info.simulated_checkers.some((c) => c.zone === me.zone)) return null;
  async function start(isPrivate: boolean) {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const r = await api.practice(me.address, isPrivate);
      setMsg(
        r.private
          ? `A made-up question was asked in your zone, as a private draw: "${r.question}" Nobody was picked. You and ${r.partner} were the only checkers on duty, so you both hold a winning ticket. Your check appears under "Private checks" below in a few seconds. The place is made up, so there is nothing real to photograph: ${r.partner} will answer "${r.hint}".`
          : `A made-up question was asked in your zone: "${r.question}" You and ${r.partner} were the only checkers on duty, so you were both picked. It appears below in a few seconds. The place is made up, so there is nothing real to photograph: ${r.partner} will answer "${r.hint}". Answer the same to see a match, or the opposite to see a third checker decide.`,
      );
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
        <Badge tone="gold">Practice</Badge>
      </div>
      <p className="small">You cannot be picked for a question you ask yourself. This asks a made-up one for you from this network's own account, with the automated checkers off duty except one, so you are sure to be picked.</p>
      <div className="actions">
        <button className="btn btn-demo" disabled={busy} onClick={() => start(false)} data-testid="practice">{busy ? <Busy label="Asking a question in your zone…" /> : "Ask a practice question"}</button>
        {me.hasChain && <button className="btn btn-demo" disabled={busy} onClick={() => start(true)} data-testid="practice-private">Ask one as a private draw</button>}
      </div>
      {msg && <Notice kind="info">{msg}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}

/**
 * Private checks with a seat open. Nobody was picked for them: every checker in the zone looks, works
 * out from its own key whether it holds a winning ticket, and only then goes. Only those it holds one
 * for are shown. Nobody else can tell which they are until it takes the seat.
 */
function PrivateChecks({ me, open, session, code, serverOffset, onChange }: { me: Me; open: Claimable[]; session: Session; code: string; serverOffset: number; onChange: () => void }) {
  const link = me.hasChain ? nextLink(session.account, me.chainEnd) : null;
  if (!me.hasChain || open.length === 0) return null;
  const mine = link ? open.filter((c) => holdsTicket({ id: c.check_id, seed: c.seed, epoch: c.epoch, pool: c.pool, round: c.round }, link)) : [];
  return (
    <section className="panel stack-16" aria-labelledby="private-h" data-testid="private-checks">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="private-h" className="section-heading">Private checks</h2>
        <Badge tone="gold">{open.length} open in your zone</Badge>
      </div>
      <p className="support">
        Nobody is picked for a private check. Each checker works out for itself, from a key only it holds, whether it has a winning ticket. If you do, go to the place, then take a seat and seal your answer in one step. Until then nobody, the person who asked included, can know who will answer.
      </p>
      {!link && <Notice kind="warn">This device does not hold your private-draw key, so it cannot tell whether you hold a ticket. Make a new key above.</Notice>}
      {link && mine.length === 0 && <p className="empty" data-testid="no-ticket">You hold no winning ticket for the {open.length === 1 ? "private check" : `${open.length} private checks`} open now. Nobody can see that, not even the network.</p>}
      <ul className="stack-16">
        {mine.map((c) => (
          <li key={c.check_id}>
            <ClaimCard claim={c} link={toHex(link!)} session={session} code={code} serverOffset={serverOffset} onChange={onChange} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ClaimCard({ claim, link, session, code, serverOffset, onChange }: { claim: Claimable; link: string; session: Session; code: string; serverOffset: number; onChange: () => void }) {
  const now = useNow() + serverOffset;
  const left = Number(claim.deadline) - now;
  const [others, setOthers] = useState<Job["others"]>([]);
  useEffect(() => {
    // The extra checker answers in the open, so it may look at what the others said and showed.
    if (claim.status !== "Deciding") return;
    void api.check(claim.check_id).then((c) =>
      setOthers(c.slots.filter((x) => x.state === "Revealed").map((x) => ({ name: x.name, answer: x.answer, code: x.code, evidence_url: x.evidence_url }))),
    );
  }, [claim.check_id, claim.status]);
  return (
    <article className="inset stack-12" data-testid="claim">
      <div className="panel-head" style={{ marginBottom: 0, alignItems: "center", flexWrap: "wrap" }}>
        <Badge tone="ok" icon={<LockIcon size={14} />}>You hold a winning ticket</Badge>
        <span className={`mono ${left < 20 ? "text-bad" : ""}`}>{mmss(left)} left</span>
      </div>
      <div>
        <div className="row-title">{claim.question?.question ?? "A question whose text is not held here"}</div>
        <div className="caption">{claim.question?.place} · {claim.zone_name} · fee {tok(claim.fee, code)} · your stake {tok(claim.stake, code)}{claim.appeal_of ? " · an appeal panel" : ""}</div>
      </div>
      <AnswerForm
        job={{ check_id: claim.check_id, code: claim.code, question: claim.question, geo: claim.geo, others }}
        session={session}
        sealed={claim.status === "Sealing"}
        claim={{ link }}
        onChange={onChange}
      />
    </article>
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

      {!job.todo && job.my.state === "Sealed" && <SealedNote job={job} session={session} />}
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

type Answerable = { check_id: string; code: string; question: Question | null; geo?: Geo | null; others: Job["others"] };

const geoView = (g: Geo | null | undefined): GeoView | null => (g ? { latE6: toE6(g.lat), lonE6: toE6(g.lon), radiusM: g.radius_m } : null);

/**
 * The checker's answer. `sealed` is the normal case: the answer is hashed with a secret salt, the
 * photo's hash and where the checker was, and only the hash goes on chain. The answer, the salt, the
 * photo and the reading stay on this device until both checkers have sealed. When `sealed` is false
 * this checker is the extra one, who answers in the open and may see what the others said. With
 * `claim` the checker was not picked: it holds a winning ticket and takes its seat in the same call.
 */
function AnswerForm({ job, session, sealed, claim, onChange }: { job: Answerable; session: Session; sealed: boolean; claim?: { link: string }; onChange: () => void }) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [yes, setYes] = useState<boolean | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [locating, setLocating] = useState(false);
  const [whereError, setWhereError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const geo = geoView(job.geo);
  const verdict = reading ? locationVerdict(geo, reading) : null;
  // A check that asks for a place cannot be answered from anywhere else: the contract would refuse to open it.
  const placeOk = !geo || (reading !== null && readingOk(geo, reading));

  async function locate() {
    setWhereError(null);
    setLocating(true);
    try {
      setReading(await currentReading());
    } catch (e) {
      setReading(null);
      setWhereError(whyNoReading(e));
    } finally {
      setLocating(false);
    }
  }

  async function send() {
    if (!photo || yes === null || !placeOk) return;
    setError(null);
    setBusy("Preparing…");
    const r = reading ?? NO_READING;
    const where = { lat_e6: r.latE6, lon_e6: r.lonE6, accuracy_m: r.accuracyM };
    try {
      const evidence = await sha256(dataUrlBytes(photo));
      if (sealed) {
        const salt = crypto.getRandomValues(new Uint8Array(32));
        const commitment = sealHash(fromHex(job.check_id), session.account, yes, salt, evidence, r);
        // Keep what is needed to open the answer BEFORE anything goes on chain.
        const record: SealedAnswer = { yes, salt: toHex(salt), evidenceHash: toHex(evidence), photo, reading: r };
        if (!saveSealed(session.account, job.check_id, record)) {
          throw new Error("This browser cannot keep your sealed answer, so it could not be opened later. Leave private browsing and try again.");
        }
        try {
          // A passkey that can make a secret also gets an encrypted copy kept with the seal (backup.ts): the answer survives losing this device.
          const backup = { backup: { checkId: job.check_id, record } };
          if (claim) await authorize(session, { action: "claim_seal", check_id: job.check_id, secret: claim.link, commitment: toHex(commitment) }, setBusy, backup);
          else await authorize(session, { action: "seal", check_id: job.check_id, commitment: toHex(commitment) }, setBusy, backup);
        } catch (e) {
          // Nothing was sealed: do not keep an answer for a seat that was never taken.
          if (claim) dropSealed(session.account, job.check_id);
          throw e;
        }
      } else {
        if (claim) await authorize(session, { action: "claim_decide", check_id: job.check_id, secret: claim.link, yes, evidence_hash: toHex(evidence), ...where }, setBusy);
        else await authorize(session, { action: "decide", check_id: job.check_id, yes, evidence_hash: toHex(evidence), ...where }, setBusy);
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
      <div className="stack-8" data-testid="where">
        <span className="label">Where you are {geo ? "(this check requires it)" : "(optional)"}</span>
        <div>
          <button type="button" className="btn btn-secondary btn-compact" onClick={locate} disabled={locating} data-testid="share-location">
            {locating ? <Busy label="Finding you…" /> : reading ? "Read my location again" : "Share my location"}
          </button>
        </div>
        {reading && verdict && (
          <p className={`status ${verdict === "near" ? "status-ok" : "status-error"}`} data-testid="location-verdict" data-verdict={verdict}>
            {verdict === "near" ? <CheckIcon size={14} /> : <BlockIcon size={14} />}
            {describeReading(geo, reading, verdict)}
          </p>
        )}
        {whereError && <Notice kind="warn">{whereError}</Notice>}
        {geo && !placeOk && (
          <Notice kind="warn">
            The contract will not open an answer from {reading ? "there" : "nowhere"}: a check that asks for a place needs a reading close to it, good to {200} m or better, and an answer opened without one counts as hidden, which costs the same as a wrong answer. {reading ? "Move closer and read your location again." : "Share your location first."}
          </Notice>
        )}
        <span className="caption" style={{ display: "block" }}>Your location is sealed with your answer and shown, once you open it, next to your photo. Anyone with a rooted phone or a browser add-on can fake a location, so it is evidence, not proof.</span>
      </div>
      <fieldset className="choice">
        <legend className="label">{job.question?.question ?? "Your answer"}</legend>
        <div className="grid-2">
          <button type="button" className={`btn ${yes === true ? "btn-primary" : "btn-secondary"}`} aria-pressed={yes === true} onClick={() => setYes(true)} data-testid="answer-yes">Yes</button>
          <button type="button" className={`btn ${yes === false ? "btn-primary" : "btn-secondary"}`} aria-pressed={yes === false} onClick={() => setYes(false)} data-testid="answer-no">No</button>
        </div>
      </fieldset>
      <button className="btn btn-primary btn-block" disabled={busy !== null || !photo || yes === null || !placeOk} aria-busy={busy !== null} onClick={send} data-testid="send-answer">
        {busy ? <Busy label={busy} /> : sealed ? (claim ? "Take the seat and seal my answer" : "Seal my answer") : claim ? "Take the seat and send my answer" : "Send my answer"}
      </button>
      {sealed && <p className="caption">Only a hash goes on chain now. Your answer, photo and location stay on this device until both checkers have sealed, then this page opens yours. Keep the page open.</p>}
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
      const r = kept.reading ?? NO_READING;
      await api.reveal(job.check_id, { checker: session.account, yes: kept.yes, salt: kept.salt, evidence_hash: kept.evidenceHash, data: base64(kept.photo), lat_e6: r.latE6, lon_e6: r.lonE6, accuracy_m: r.accuracyM });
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
    return <RestoreSealed job={job} session={session} onRestored={() => { tried.current = false; void open(); }} />;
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

/** Your answer is sealed: what keeps it safe if this device is lost, and a way to keep a copy yourself. */
function SealedNote({ job, session }: { job: Job; session: Session }) {
  const kept = loadSealed(session.account, job.check_id);
  const backed = wasBackedUp(session.account, job.check_id);
  function save() {
    if (kept) downloadText(`landed-sealed-${job.check_id.slice(0, 8)}.txt`, savedCopyText(session.account, job.check_id, kept, new Date()));
  }
  return (
    <div className="stack-8" data-testid="sealed-note">
      <p className="status status-quiet"><LockIcon size={14} />Your answer is sealed. Waiting for the other checker.</p>
      {kept && (
        <>
          <p className="caption" data-testid="backup-status" data-backed-up={backed ? "yes" : "no"}>
            {backed
              ? "An encrypted copy is kept for you. If you lose this device before your answer is opened, your passkey can bring it back."
              : "No encrypted copy could be kept (this passkey cannot make the secret for one). If you lose this device before your answer is opened, it counts as hidden. You can save a copy yourself."}
          </p>
          <div>
            <button className="btn btn-ghost btn-compact" onClick={save} data-testid="save-copy">Save a copy of my answer</button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * This device does not hold the answer it sealed (a new phone, cleared data). Two ways back: the encrypted copy, opened by the passkey that
 * sealed it, or a copy the person saved. Either is checked against what was sealed on chain before it is kept, so a wrong file cannot cost a stake.
 */
function RestoreSealed({ job, session, onRestored }: { job: Job; session: Session; onRestored: () => void }) {
  const [busy, setBusy] = useState<"passkey" | "copy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [showCopy, setShowCopy] = useState(false);

  /** Keep `record` here if it is the answer sealed on chain. */
  async function keep(record: SealedAnswer, commitment: string | null): Promise<boolean> {
    if (!commitment) {
      setError("Could not read what was sealed on chain just now, so the answer was not checked. Try again.");
      return false;
    }
    const r = record.reading ?? NO_READING;
    const matches = matchesCommitment(record, commitment, (rec, salt) => toHex(sealHash(fromHex(job.check_id), session.account, rec.yes, salt, fromHex(rec.evidenceHash), r)));
    if (!matches) {
      setError("That is not the answer sealed for this check: its hash does not match what is on chain. Nothing was changed.");
      return false;
    }
    if (!saveSealed(session.account, job.check_id, record)) {
      setError("This browser cannot keep your answer. Leave private browsing and try again.");
      return false;
    }
    return true;
  }

  async function fromPasskey() {
    if (session.kind !== "passkey") return;
    setError(null);
    setBusy("passkey");
    try {
      const got = await api.sealedBackup(job.check_id, session.account);
      if (!got.has_backup || !got.blob) throw new Error("No encrypted copy was kept for this answer. If you saved a copy yourself, use that.");
      const secret = await readPrf(session.credentialId);
      if (!secret) throw new Error("This passkey cannot make the secret that opens the copy on this device. Use a saved copy instead.");
      const record = await decryptSealed(secret, session.account, job.check_id, got.blob);
      if (!record) throw new Error("This passkey could not open the copy: it was made with a different passkey. Use the passkey you sealed with, or a saved copy.");
      if (await keep(record, got.commitment)) onRestored();
    } catch (e) {
      setError(fail(e, "Could not restore the answer."));
    } finally {
      setBusy(null);
    }
  }

  async function fromCopy() {
    setError(null);
    setBusy("copy");
    try {
      const p = parseSavedCopy(text);
      if (!p.ok) throw new Error(p.reason);
      if (p.checkId !== job.check_id || p.account !== session.account) throw new Error("That copy is for a different check or account.");
      const got = await api.sealedBackup(job.check_id, session.account);
      if (await keep(p.record, got.commitment)) onRestored();
    } catch (e) {
      setError(fail(e, "Could not restore the answer."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack-12" data-testid="restore-sealed">
      <Notice kind="error">
        This device does not hold the sealed answer for this check. It was sealed on another device, or this browser's data was cleared. Unless you bring it back before the time is up, the contract treats it as hidden.
      </Notice>
      {session.kind === "passkey" && (
        <div>
          <button className="btn btn-primary" onClick={() => void fromPasskey()} disabled={busy !== null} aria-busy={busy !== null} data-testid="restore-passkey">
            {busy === "passkey" ? <Busy label="Waiting for your passkey…" /> : "Restore my answer with my passkey"}
          </button>
        </div>
      )}
      {!showCopy ? (
        <div>
          <button className="btn btn-ghost btn-compact" onClick={() => setShowCopy(true)} data-testid="restore-copy-open">Restore from a saved copy</button>
        </div>
      ) : (
        <div className="stack-8">
          <label className="field" htmlFor="sealed-copy">
            <span className="label">Your saved copy</span>
            <textarea id="sealed-copy" className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="LANDED-SEALED-1:…" spellCheck={false} autoComplete="off" data-testid="restore-copy-input" style={{ fontFamily: "var(--mono, monospace)", fontSize: 12 }} />
          </label>
          <div>
            <button className="btn btn-secondary btn-compact" onClick={() => void fromCopy()} disabled={busy !== null || text.trim().length < 20} data-testid="restore-copy-go">{busy === "copy" ? <Busy label="Checking…" /> : "Restore it"}</button>
          </div>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}
