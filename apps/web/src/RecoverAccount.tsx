import { useEffect, useRef, useState } from "react";
import { parseRecoveryCode } from "@landed/shared-browser";
import { StrKey } from "@stellar/stellar-sdk";
import { ApiFailure, api, type AccountStatus, type DeskRecoveryCheck, type Info } from "./api";
import { deskView, idProblem } from "./identity";
import { checkIdForRecovery, checkRecoveryCode, guardianProgress, makeHelpRequest, recoveryProgress, startDeskRecovery, startRecovery, type HelpRequestMade, type RecoveryProgress } from "./recovery";
import { leftText, whenText } from "./RecoveryCard";
import { Selfie, useSelfie } from "./Selfie";
import { signIn } from "./session";
import { Badge, Busy, Notice, short } from "./ui";
import { span } from "./WhoRunsWhat";

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

type Started = { account: string; keyId: string; credentialId: string };

/**
 * Once a recovery is started, look at the account until the new passkey is the only one. `status` is the last thing seen, so a screen can
 * show more than the countdown (the guardians' approvals, for one). The server finishes a recovery by itself when its time comes; asking
 * as well costs nothing and covers a server that was restarted.
 */
function useRecoveryWatch(started: { account: string; keyId: string } | null) {
  const [progress, setProgress] = useState<RecoveryProgress>({ state: "none" });
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  const finishAsked = useRef(false);
  useEffect(() => {
    if (!started) return;
    let live = true;
    finishAsked.current = false;
    const look = async () => {
      try {
        const s = await api.account(started.account);
        if (!live) return;
        offset.current = s.server_time - Date.now() / 1000;
        setStatus(s);
        const p = recoveryProgress(s, started.keyId, offset.current);
        setProgress(p);
        if (p.state === "ready" && !finishAsked.current) {
          finishAsked.current = true;
          api.finishRecovery(started.account).catch(() => {
            finishAsked.current = false; // not ready by the ledger's clock yet: ask again next time round
          });
        }
      } catch {
        /* the next look tries again */
      }
    };
    void look();
    const t = setInterval(() => void look(), 3000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      live = false;
      clearInterval(t);
      clearInterval(tick);
    };
  }, [started?.account, started?.keyId]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = progress.state === "waiting" ? Math.max(0, Math.ceil(progress.readyAt - (now / 1000 + offset.current))) : 0;
  return { progress, status, now, left };
}

/** What a started recovery shows: counting down, finishing, or done with a button to sign in. Shared by all three ways back. */
function RecoveryProgressView({ progress, now, left, started, extra, idle = "Waiting for Stellar to show it…", onDone }: { progress: RecoveryProgress; now: number; left: number; started: Started; extra?: React.ReactNode; idle?: string; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function enter() {
    setError(null);
    setBusy(true);
    try {
      // With the passkey this recovery made: a device that tried twice also holds the one from the try that was cancelled.
      await signIn(started.credentialId);
      onDone?.();
    } catch (e) {
      setError(fail(e, "Could not sign in."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack-12" data-testid="recovery-progress" data-state={progress.state}>
      {(progress.state === "waiting" || progress.state === "none") && (
        <Notice kind="info">
          <div className="stack-8">
            <span>
              <strong>{progress.state === "waiting" ? "The recovery has started." : "The recovery has not started yet."}</strong>{" "}
              {progress.state === "waiting" ? `It takes effect at ${whenText(progress.readyAt, now)}, in ${leftText(left)}.` : idle}
              {progress.state === "waiting" ? " You can close this page: it finishes by itself. Come back after that and press Sign in with a passkey." : ""}
            </span>
            {extra}
          </div>
        </Notice>
      )}
      {progress.state === "ready" && (
        <Notice kind="info">
          <Busy label="The waiting time is over. Finishing the recovery…" />
        </Notice>
      )}
      {progress.state === "done" && (
        <>
          <Notice kind="ok">
            <strong>The account is yours again.</strong> The new passkey on this device is now its only passkey, and the old ones were removed. If you used your recovery code, it is used up: after you sign in, make a new one in Your account.
          </Notice>
          <button className="btn btn-primary btn-block" disabled={busy} onClick={() => void enter()} data-testid="recovery-signin">
            {busy ? <Busy label="Waiting for your passkey…" /> : "Sign in with the new passkey"}
          </button>
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}

type Method = "code" | "friends" | "id";

const HELP_KEY = "landed.helpRequest";
const savedHelp = (): HelpRequestMade & { account: string } | null => {
  try {
    const v = JSON.parse(localStorage.getItem(HELP_KEY) ?? "null") as (HelpRequestMade & { account?: unknown }) | null;
    return v && typeof v.account === "string" && typeof v.keyId === "string" && typeof v.request === "string" && typeof v.credentialId === "string" ? (v as HelpRequestMade & { account: string }) : null;
  } catch {
    return null;
  }
};

/**
 * "Lost your passkey?" Three ways back, each only if it was set up while a passkey still worked: the recovery code, the account's guardians,
 * or (where the server offers it) an ID check. All three make a new passkey on this device and start a recovery of the SAME account, which
 * takes effect after the account's waiting time. That wait is the owner's chance to cancel a recovery they did not start. docs/RECOVERY.md.
 */
export function RecoverAccount({ onDone, onBack }: { onDone?: () => void; onBack: () => void }) {
  const [method, setMethod] = useState<Method | null>(() => (savedHelp() ? "friends" : null));
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    api.info().then(setInfo, () => undefined);
  }, []);
  const idOffered = info?.features?.recovery?.desk?.offered === true;

  if (method === "code") return <RecoverWithCode onDone={onDone} onBack={() => setMethod(null)} />;
  if (method === "friends") return <RecoverWithGuardians onDone={onDone} onBack={() => setMethod(null)} />;
  if (method === "id") return <RecoverWithId info={info} onDone={onDone} onBack={() => setMethod(null)} />;

  return (
    <section className="panel stack-16" aria-labelledby="recover-h" data-testid="recover-chooser">
      <div className="stack-8">
        <h2 id="recover-h" className="section-heading">Lost your passkey?</h2>
        <p className="small">
          You can get the same account back, with everything it holds, on this device, in a way you set up before. Landed never holds your key: if you set up nothing, nothing can bring it back. Choose what you have.
        </p>
      </div>
      <div className="stack-12">
        <button className="btn btn-secondary btn-block" onClick={() => setMethod("code")} data-testid="recover-method-code">I have my recovery code</button>
        <button className="btn btn-secondary btn-block" onClick={() => setMethod("friends")} data-testid="recover-method-friends">Ask my guardians</button>
        {idOffered && (
          <button className="btn btn-secondary btn-block" onClick={() => setMethod("id")} data-testid="recover-method-id">Use my ID check</button>
        )}
      </div>
      <p className="caption">
        A recovery code is the line you saved when you made the account. Guardians are people you named in Your account. The ID check is the same one you passed to become a checker{idOffered ? "" : " (this server does not offer it)"}.
      </p>
      <div>
        <button type="button" className="text-action" onClick={onBack}>Back to sign in</button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- the recovery code

type Checked = { account: string; seed: Uint8Array; status: AccountStatus };

function RecoverWithCode({ onDone, onBack }: { onDone?: () => void; onBack: () => void }) {
  const [text, setText] = useState("");
  const [device, setDevice] = useState("");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [started, setStarted] = useState<Started | null>(null);
  const [busy, setBusy] = useState<"check" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const watch = useRecoveryWatch(started);

  async function check() {
    setError(null);
    setBusy("check");
    try {
      const r = await checkRecoveryCode(text, parseRecoveryCode);
      if (!r.ok) setError(r.reason);
      else setChecked({ account: r.account, seed: r.seed, status: r.status });
    } catch (e) {
      setError(fail(e, "Could not check the code."));
    } finally {
      setBusy(null);
    }
  }

  async function begin() {
    if (!checked) return;
    setError(null);
    setBusy("start");
    try {
      const r = await startRecovery({ account: checked.account, seed: checked.seed }, device);
      setStarted({ account: checked.account, keyId: r.keyId, credentialId: r.credentialId });
    } catch (e) {
      setError(fail(e, "Could not start the recovery."));
    } finally {
      setBusy(null);
    }
  }

  const delay = checked?.status.recovery.delay_seconds ?? null;

  return (
    <section className="panel stack-16" aria-labelledby="recover-h" data-testid="recover-account">
      <div className="stack-8">
        <h2 id="recover-h" className="section-heading">Recover with your recovery code</h2>
        <p className="small">
          If you kept the recovery code from when you made the account, you can get the same account back, with everything it holds, on this device. If you did not keep it, nothing can: Landed never holds your key.
        </p>
      </div>

      {!started && (
        <>
          <label className="field" htmlFor="recovery-text">
            <span className="label">Your recovery code</span>
            <textarea
              id="recovery-text"
              className="input"
              rows={3}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setChecked(null);
              }}
              placeholder="LANDED-RECOVERY-1:C…"
              autoComplete="off"
              spellCheck={false}
              data-testid="recovery-input"
              style={{ fontFamily: "var(--mono, monospace)", fontSize: 13 }}
            />
            <span className="caption">Paste the whole line, or the whole file you saved. Capitals, spaces and line breaks do not matter.</span>
          </label>
          {!checked && (
            <button className="btn btn-secondary btn-block" disabled={busy !== null || text.trim().length < 20} onClick={() => void check()} data-testid="recovery-check">
              {busy === "check" ? <Busy label="Checking the code…" /> : "Check my code"}
            </button>
          )}
          {checked && (
            <div className="stack-12" data-testid="recovery-checked">
              <Notice kind="ok">
                This code is for the account <span className="mono" title={checked.account}>{short(checked.account)}</span>, which holds {checked.status.passkeys.length} passkey{checked.status.passkeys.length === 1 ? "" : "s"}.
                {checked.status.pending ? ` A recovery is already waiting on it, due at ${whenText(checked.status.pending.ready_at)}.` : ""}
              </Notice>
              <label className="field" htmlFor="recovery-device">
                <span className="label">Name for the new passkey (optional)</span>
                <input id="recovery-device" className="input" value={device} onChange={(e) => setDevice(e.target.value)} maxLength={40} placeholder="For example, my new phone" autoComplete="off" />
              </label>
              <p className="small">
                This device will make a new passkey. After <strong>{delay ? span(delay) : "a wait"}</strong> it replaces every passkey on the account. That wait is the real owner's chance to cancel, so if you still have a passkey, it can stop this.
              </p>
              <button className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => void begin()} data-testid="recovery-start">
                {busy === "start" ? <Busy label="Starting the recovery…" /> : "Make a passkey here and start the recovery"}
              </button>
            </div>
          )}
        </>
      )}

      {started && <RecoveryProgressView progress={watch.progress} now={watch.now} left={watch.left} started={started} onDone={onDone} />}

      {error && <Notice kind="error">{error}</Notice>}
      <div>
        <button type="button" className="text-action" onClick={onBack} disabled={busy !== null}>Back</button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- guardians

function RecoverWithGuardians({ onDone, onBack }: { onDone?: () => void; onBack: () => void }) {
  const [saved, setSaved] = useState(savedHelp);
  const [address, setAddress] = useState("");
  const [device, setDevice] = useState("");
  const [account, setAccount] = useState<AccountStatus | null>(null);
  const [busy, setBusy] = useState<"check" | "make" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"request" | "link" | null>(null);
  const started = saved ? { account: saved.account, keyId: saved.keyId, credentialId: saved.credentialId } : null;
  const watch = useRecoveryWatch(started);
  const approvals = saved && watch.status ? guardianProgress(watch.status, saved.keyId) : null;

  // Once the account has its new passkey and nothing is waiting, the saved request is finished with.
  useEffect(() => {
    if (saved && watch.progress.state === "done") {
      try {
        localStorage.removeItem(HELP_KEY);
      } catch {
        /* nothing to clear */
      }
    }
  }, [saved, watch.progress.state]);

  async function check() {
    setError(null);
    setBusy("check");
    try {
      const a = address.trim();
      if (!StrKey.isValidContract(a)) throw new Error("An account address starts with C and is 56 characters long. It is in the file you saved, or a guardian can find it in a message you sent them.");
      const s = await api.account(a);
      if (s.version !== 2 || s.extended === false || !s.guardians) throw new Error("That account has no guardians, so they cannot help. If you have a recovery code, use that instead.");
      setAccount(s);
    } catch (e) {
      setAccount(null);
      setError(e instanceof ApiFailure && e.status === 404 ? "That account was not found. Check the address, and that you are on the same Landed site you made the account on." : fail(e, "Could not check that account."));
    } finally {
      setBusy(null);
    }
  }

  async function make() {
    if (!account) return;
    setError(null);
    setBusy("make");
    try {
      const made = await makeHelpRequest(account.account, device);
      const record = { ...made, account: account.account };
      try {
        localStorage.setItem(HELP_KEY, JSON.stringify(record));
      } catch {
        /* the request is on screen: it only cannot be resumed after a reload */
      }
      setSaved(record);
    } catch (e) {
      setError(fail(e, "Could not make the passkey."));
    } finally {
      setBusy(null);
    }
  }

  function forget() {
    try {
      localStorage.removeItem(HELP_KEY);
    } catch {
      /* nothing to clear */
    }
    setSaved(null);
    setAccount(null);
  }

  async function copy(what: "request" | "link") {
    if (!saved) return;
    const text = what === "request" ? saved.request : `${location.origin}/#/help/${encodeURIComponent(saved.request)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      /* the text is on screen and can be selected */
    }
  }

  const g = account?.guardians ?? null;

  return (
    <section className="panel stack-16" aria-labelledby="recover-g-h" data-testid="recover-guardians">
      <div className="stack-8">
        <h2 id="recover-g-h" className="section-heading">Ask my guardians</h2>
        <p className="small">
          If you named guardians in Your account, enough of them can approve a new passkey for it. This device makes the passkey; they approve it from their own accounts, after speaking to you. Then the account waits a while, so a recovery you did not ask for can be stopped, and the new passkey takes over.
        </p>
      </div>

      {!saved && (
        <>
          <label className="field" htmlFor="recover-address">
            <span className="label">Your account address</span>
            <input id="recover-address" className="input" value={address} onChange={(e) => { setAddress(e.target.value); setAccount(null); }} placeholder="C…" autoComplete="off" spellCheck={false} data-testid="recover-address" style={{ fontFamily: "var(--mono, monospace)", fontSize: 13 }} />
            <span className="caption">It is in the guardian file you saved, or in anything you ever sent a guardian.</span>
          </label>
          {!account && (
            <button className="btn btn-secondary btn-block" disabled={busy !== null || address.trim().length < 20} onClick={() => void check()} data-testid="recover-address-check">
              {busy === "check" ? <Busy label="Looking for the account…" /> : "Find my account"}
            </button>
          )}
          {account && g && (
            <div className="stack-12" data-testid="recover-guardians-found">
              <Notice kind="ok">
                This account has <strong>{g.addresses.length}</strong> guardian{g.addresses.length === 1 ? "" : "s"}, and <strong>{g.threshold}</strong> must approve. Once they do, the recovery waits <strong>{span(g.delay_seconds)}</strong>.
              </Notice>
              <label className="field" htmlFor="recover-g-device">
                <span className="label">Name for the new passkey (optional)</span>
                <input id="recover-g-device" className="input" value={device} onChange={(e) => setDevice(e.target.value)} maxLength={40} placeholder="For example, my new phone" autoComplete="off" />
              </label>
              <button className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => void make()} data-testid="recover-make-request">
                {busy === "make" ? <Busy label="Waiting for your device…" /> : "Make a passkey here and ask my guardians"}
              </button>
            </div>
          )}
        </>
      )}

      {saved && (
        <div className="stack-12" data-testid="recover-request">
          <Notice kind="info">
            <div className="stack-8">
              <span>
                <strong>Send this to your guardians.</strong> Any chat will do; nothing in it is secret. Tell each one by phone, or in person, that it is you: they should approve only after they have heard that from you.
              </span>
            </div>
          </Notice>
          <code className="mono" data-testid="help-request" style={{ wordBreak: "break-all", userSelect: "all", fontSize: 12 }}>{saved.request}</code>
          <div className="actions">
            <button className="btn btn-secondary btn-compact" onClick={() => void copy("request")} data-testid="copy-request">{copied === "request" ? "Copied" : "Copy the request"}</button>
            <button className="btn btn-ghost btn-compact" onClick={() => void copy("link")}>{copied === "link" ? "Copied" : "Copy a link instead"}</button>
          </div>
          <p className="caption">Each guardian opens Landed, signs in, opens <strong>Help a friend recover</strong> and pastes it (or opens the link).</p>
          {approvals && watch.progress.state === "none" && (
            <Notice kind="info" >
              <span data-testid="guardian-approvals"><strong>{approvals.approved} of {approvals.needed}</strong> guardians have approved so far.</span>
            </Notice>
          )}
          <RecoveryProgressView progress={watch.progress} now={watch.now} left={watch.left} started={started!} idle="It starts when enough of your guardians have approved." onDone={onDone} />
          <div>
            <button type="button" className="text-action" onClick={forget}>Start over</button>
          </div>
        </div>
      )}

      {error && <Notice kind="error">{error}</Notice>}
      <div>
        <button type="button" className="text-action" onClick={onBack} disabled={busy !== null}>Back</button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- the ID check

function RecoverWithId({ info, onDone, onBack }: { info: Info | null; onDone?: () => void; onBack: () => void }) {
  const desk = deskView(info);
  const [doc, setDoc] = useState("");
  const [device, setDevice] = useState("");
  const [check, setCheck] = useState<DeskRecoveryCheck | null>(null);
  const [started, setStarted] = useState<Started | null>(null);
  const [busy, setBusy] = useState<"check" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pic = useSelfie();
  const watch = useRecoveryWatch(started);

  async function verify() {
    setError(null);
    const problem = idProblem(desk, doc, pic.selfie);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy("check");
    try {
      setCheck(await checkIdForRecovery(doc, pic.selfie!));
    } catch (e) {
      setCheck(null);
      setError(fail(e, "Could not check your ID."));
    } finally {
      // The server has had the picture, or refused it: it is not kept for the next try.
      pic.drop();
      setBusy(null);
    }
  }

  async function begin() {
    if (!check) return;
    setError(null);
    setBusy("start");
    try {
      setStarted(await startDeskRecovery(check, device));
    } catch (e) {
      setError(fail(e, "Could not start the recovery."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="recover-i-h" data-testid="recover-id">
      <div className="stack-8">
        <h2 id="recover-i-h" className="section-heading">Recover with your ID check</h2>
        <p className="small">
          Pass the same ID check you used to become a checker. It finds your account, this device makes a new passkey for it, and after a waiting time the new passkey takes over. This works only if you turned it on in Your account, and it trusts the ID desk.
        </p>
      </div>

      {!started && !check && (
        <>
          <label className="field" htmlFor="recover-id-number">
            <span className="label">Your {desk.idName} <Badge tone={desk.simulated ? "gold" : "ok"}>{desk.label}</Badge></span>
            <input id="recover-id-number" className="input" autoComplete="off" inputMode="numeric" value={doc} onChange={(e) => setDoc(e.target.value)} placeholder={`Your ${desk.idName}`} data-testid="recover-id-number" />
            <span className="caption">{desk.checks} It is sent for this one check and is not kept here.</span>
          </label>
          <div className="field" data-testid="recover-selfie">
            <span className="label">Your selfie</span>
            <Selfie key={pic.round} onSelfie={pic.setSelfie} />
            <span className="caption">Face the camera in good light. The picture is sent for this one check and dropped as soon as it is done.</span>
          </div>
          <button className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => void verify()} data-testid="recover-id-check">
            {busy === "check" ? <Busy label="Checking your ID…" /> : "Check my ID"}
          </button>
        </>
      )}

      {!started && check && (
        <div className="stack-12" data-testid="recover-id-found">
          <Notice kind="ok">
            Your ID is tied to the account <span className="mono" title={check.account}>{short(check.account)}</span>.
            {check.simulated ? ` (${check.label}: a test check on made-up data, so nobody was really verified.)` : ""}
          </Notice>
          <label className="field" htmlFor="recover-i-device">
            <span className="label">Name for the new passkey (optional)</span>
            <input id="recover-i-device" className="input" value={device} onChange={(e) => setDevice(e.target.value)} maxLength={40} placeholder="For example, my new phone" autoComplete="off" />
          </label>
          <p className="small">
            This device will make a new passkey. After <strong>{span(check.delay_seconds)}</strong> it replaces every passkey on the account. That wait is the real owner's chance to cancel, so if you still have a passkey, it can stop this.
          </p>
          <button className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => void begin()} data-testid="recover-id-start">
            {busy === "start" ? <Busy label="Starting the recovery…" /> : "Make a passkey here and start the recovery"}
          </button>
        </div>
      )}

      {started && <RecoveryProgressView progress={watch.progress} now={watch.now} left={watch.left} started={started} onDone={onDone} />}

      {error && <Notice kind="error">{error}</Notice>}
      <div>
        <button type="button" className="text-action" onClick={onBack} disabled={busy !== null}>Back</button>
      </div>
    </section>
  );
}
