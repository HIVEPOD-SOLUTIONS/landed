import { useEffect, useRef, useState } from "react";
import { parseRecoveryCode } from "@landed/shared-browser";
import { ApiFailure, api, type AccountStatus } from "./api";
import { checkRecoveryCode, recoveryProgress, startRecovery, type RecoveryProgress } from "./recovery";
import { leftText, whenText } from "./RecoveryCard";
import { signIn } from "./session";
import { Busy, Notice, short } from "./ui";
import { span } from "./WhoRunsWhat";

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

type Checked = { account: string; seed: Uint8Array; status: AccountStatus };
type Started = { account: string; keyId: string; credentialId: string };

/**
 * "Lost your passkey?" For a person who has lost every passkey of an account and kept its recovery code. They paste the code, this
 * device makes a new passkey, and the code (signing here, in the browser) starts a recovery. It takes effect after the account's waiting
 * time, which is the owner's chance to cancel a recovery they did not start. Then the new passkey is the account's only passkey.
 * docs/RECOVERY.md.
 */
export function RecoverAccount({ onDone, onBack }: { onDone?: () => void; onBack: () => void }) {
  const [text, setText] = useState("");
  const [device, setDevice] = useState("");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [started, setStarted] = useState<Started | null>(null);
  const [progress, setProgress] = useState<RecoveryProgress>({ state: "none" });
  const [busy, setBusy] = useState<"check" | "start" | "signin" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  const finishAsked = useRef(false);

  // Once a recovery is started, look at the account until the new passkey is the only one.
  useEffect(() => {
    if (!started) return;
    let live = true;
    const look = async () => {
      try {
        const s = await api.account(started.account);
        if (!live) return;
        offset.current = s.server_time - Date.now() / 1000;
        const p = recoveryProgress(s, started.keyId, offset.current);
        setProgress(p);
        // The server finishes it by itself; asking as well costs nothing and covers a server that was restarted.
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
  }, [started]);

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

  async function enter() {
    setError(null);
    setBusy("signin");
    try {
      // With the passkey this recovery made: a device that tried twice also holds the one from the try that was cancelled.
      await signIn(started?.credentialId);
      onDone?.();
    } catch (e) {
      setError(fail(e, "Could not sign in."));
    } finally {
      setBusy(null);
    }
  }

  const delay = checked?.status.recovery.delay_seconds ?? null;
  const left = progress.state === "waiting" ? Math.max(0, Math.ceil(progress.readyAt - (now / 1000 + offset.current))) : 0;

  return (
    <section className="panel stack-16" aria-labelledby="recover-h" data-testid="recover-account">
      <div className="stack-8">
        <h2 id="recover-h" className="section-heading">Lost your passkey?</h2>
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

      {started && (
        <div className="stack-12" data-testid="recovery-progress" data-state={progress.state}>
          {(progress.state === "waiting" || progress.state === "none") && (
            <Notice kind="info">
              <div className="stack-8">
                <span>
                  <strong>The recovery has started.</strong>{" "}
                  {progress.state === "waiting" ? `It takes effect at ${whenText(progress.readyAt, now)}, in ${leftText(left)}.` : "Waiting for Stellar to show it…"} You can close this page: it finishes by itself. Come back after that and press Sign in with a passkey.
                </span>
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
                <strong>The account is yours again.</strong> The new passkey on this device is now its only passkey, and the old ones were removed. The recovery code you used is used up: after you sign in, make a new one in Your account.
              </Notice>
              <button className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => void enter()} data-testid="recovery-signin">
                {busy === "signin" ? <Busy label="Waiting for your passkey…" /> : "Sign in with the new passkey"}
              </button>
            </>
          )}
        </div>
      )}

      {error && <Notice kind="error">{error}</Notice>}
      <div>
        <button type="button" className="text-action" onClick={onBack} disabled={busy !== null}>Back to sign in</button>
      </div>
    </section>
  );
}
