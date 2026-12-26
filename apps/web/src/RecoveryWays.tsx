import { useCallback, useEffect, useState } from "react";
import { MAX_GUARDIANS } from "@landed/shared-browser";
import { ApiFailure, api, type AccountStatus, type Info } from "./api";
import { downloadText, guardianFileText, parseGuardianInput, removeGuardians, saveGuardians, setDeskRecovery, type PasskeySession } from "./recovery";
import { Badge, Busy, Notice, short } from "./ui";
import { span } from "./WhoRunsWhat";

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

/**
 * The two ways back for someone who has lost every passkey AND the recovery code: guardians (people the owner trusts) and an ID check.
 * Both are the owner's choice, made with a passkey while one still works, and both end in the same delayed recovery that a passkey
 * can cancel. contracts/passkey-account-v2, docs/RECOVERY.md.
 */
export function RecoveryWays({ info, session }: { info: Info | null; session: PasskeySession }) {
  const feature = info?.features?.recovery;
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const load = useCallback(async () => {
    try {
      setStatus(await api.account(session.account));
    } catch {
      /* the next look tries again */
    }
  }, [session.account]);
  useEffect(() => {
    if (!feature || session.version !== 2) return;
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [feature, session.version, load]);

  if (!feature || session.version !== 2 || !status || status.version !== 2) return null;
  return (
    <>
      <GuardiansCard status={status} session={session} onChanged={load} />
      {(status.desk_offered || status.desk?.enabled) && <DeskCard status={status} session={session} deskLabel={feature.desk?.label ?? "the ID desk"} sandbox={feature.desk?.simulated === true} onChanged={load} />}
    </>
  );
}

function GuardiansCard({ status, session, onChanged }: { status: AccountStatus; session: PasskeySession; onChanged: () => Promise<void> }) {
  const g = status.guardians ?? null;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [threshold, setThreshold] = useState(2);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const parsed = parseGuardianInput(text, session.account);
  const count = parsed.ok ? parsed.addresses.length : 0;
  const chosen = count === 0 ? threshold : Math.min(Math.max(1, threshold), count);
  const wait = g ? span(g.delay_seconds) : status.recovery.delay_seconds ? span(status.recovery.delay_seconds) : "a while";

  async function save() {
    if (!parsed.ok) {
      setError(parsed.reason);
      return;
    }
    setError(null);
    setSaved(null);
    setBusy("Preparing…");
    try {
      await saveGuardians(session, parsed.addresses, chosen, setBusy);
      setSaved(`Saved: ${chosen} of ${parsed.addresses.length} guardians must agree.`);
      setEditing(false);
      await onChanged();
    } catch (e) {
      setError(fail(e, "Could not save the guardians."));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setError(null);
    setSaved(null);
    setBusy("Preparing…");
    try {
      await removeGuardians(session, setBusy);
      setSaved("The guardians were removed.");
      await onChanged();
    } catch (e) {
      setError(fail(e, "Could not remove the guardians."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="guard-h" data-testid="guardians-card">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="guard-h" className="section-heading">Guardians</h2>
        {g ? <Badge tone="ok">{g.threshold} of {g.addresses.length}</Badge> : <Badge tone="quiet">Not set</Badge>}
      </div>

      {status.extended === false && (
        <Notice kind="warn">This account was made before guardians existed, so it cannot add them. Sign out and make a new account to get them.</Notice>
      )}

      {status.extended !== false && !g && !editing && (
        <>
          <p className="small">
            If you ever lose every passkey <strong>and</strong> your recovery code, people you trust can get you back in. Name up to {MAX_GUARDIANS} guardians and how many of them must agree. A guardian needs a Landed account: ask them to open Your account, press Copy my address and send it to you.
          </p>
          <div>
            <button className="btn btn-secondary" onClick={() => setEditing(true)} data-testid="guardians-add">Choose guardians</button>
          </div>
        </>
      )}

      {status.extended !== false && g && !editing && (
        <div className="stack-12" data-testid="guardians-set">
          <p className="small">
            <strong>{g.threshold} of {g.addresses.length}</strong> of your guardians must agree. A recovery they start waits <strong>{wait}</strong> before it takes effect, and any passkey of yours can cancel it.
          </p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {g.addresses.map((a) => (
              <li key={a}><span className="mono" title={a}>{short(a)}</span></li>
            ))}
          </ul>
          {(status.approvals?.length ?? 0) > 0 && <Notice kind="warn">{status.approvals!.length} guardian{status.approvals!.length === 1 ? " has" : "s have"} approved a new passkey for this account. If that was not you, press Cancel the recovery above.</Notice>}
          <div className="actions">
            <button className="btn btn-secondary btn-compact" onClick={() => { setText(g.addresses.join("\n")); setThreshold(g.threshold); setEditing(true); }} disabled={busy !== null}>Change</button>
            <button className="btn btn-ghost btn-compact" onClick={() => void remove()} disabled={busy !== null} aria-busy={busy !== null} data-testid="guardians-remove">{busy ? <Busy label={busy} /> : "Remove guardians"}</button>
            <button className="btn btn-ghost btn-compact" onClick={() => downloadText("landed-guardians.txt", guardianFileText(session.account, g.addresses, g.threshold, wait, new Date()))}>Save my recovery details</button>
          </div>
          <p className="caption">Keep the saved details somewhere you can reach without this device. You will need your account address to ask your guardians for help.</p>
        </div>
      )}

      {status.extended !== false && editing && (
        <div className="stack-12">
          <label className="field" htmlFor="guardian-text">
            <span className="label">Your guardians' addresses</span>
            <textarea id="guardian-text" className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={"One address on each line, each starting with C"} autoComplete="off" spellCheck={false} data-testid="guardians-input" style={{ fontFamily: "var(--mono, monospace)", fontSize: 13 }} />
            <span className="caption">A guardian copies their address from Your account (Copy my address). Up to {MAX_GUARDIANS}.</span>
          </label>
          <label className="field" htmlFor="guardian-threshold">
            <span className="label">How many must agree</span>
            <select id="guardian-threshold" className="input" value={chosen} onChange={(e) => setThreshold(Number(e.target.value))} data-testid="guardians-threshold">
              {Array.from({ length: Math.max(count, 1) }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>{n} of {Math.max(count, 1)}</option>
              ))}
            </select>
            <span className="caption">More is safer against a guardian who goes wrong; fewer is easier when one is out of reach.</span>
          </label>
          <p className="small">Guardians can do nothing else to your account. If enough of them approve a new passkey, a recovery starts and waits <strong>{wait}</strong>. You can cancel it with any passkey you still have.</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={() => void save()} disabled={busy !== null || !parsed.ok} aria-busy={busy !== null} data-testid="guardians-save">{busy ? <Busy label={busy} /> : "Save guardians"}</button>
            <button className="btn btn-ghost" onClick={() => { setEditing(false); setError(null); }} disabled={busy !== null}>Cancel</button>
          </div>
          {text.trim() !== "" && !parsed.ok && <p className="caption">{parsed.reason}</p>}
        </div>
      )}

      {saved && <Notice kind="ok">{saved}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <p className="caption">Someone asked you to be their guardian? <a href="#/help">Help a friend recover</a>.</p>
    </section>
  );
}

function DeskCard({ status, session, deskLabel, sandbox, onChanged }: { status: AccountStatus; session: PasskeySession; deskLabel: string; sandbox: boolean; onChanged: () => Promise<void> }) {
  const on = status.desk?.enabled === true;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(enabled: boolean) {
    setError(null);
    setBusy("Preparing…");
    try {
      await setDeskRecovery(session, enabled, setBusy);
      await onChanged();
    } catch (e) {
      setError(fail(e, "Could not change that."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="desk-h" data-testid="desk-recovery-card">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="desk-h" className="section-heading">Recover with an ID check</h2>
        {on ? <Badge tone="ok">On</Badge> : <Badge tone="quiet">Off</Badge>}
      </div>
      <p className="small">
        If you lose every passkey and your recovery code, you can get back in by passing the same ID check you used to become a checker: your ID number and a live selfie. It works only if this account became a checker through the ID desk.
      </p>
      <Notice kind="warn">
        <strong>This trusts the ID desk.</strong> Anyone who passes its check as you can start a recovery of this account. It waits {status.desk?.delay_seconds ? span(status.desk.delay_seconds) : "a while"} before it takes effect, and any passkey of yours can cancel it. Keep this off if you would rather not rely on it.
        {sandbox ? ` The check on this server (${deskLabel}) is a test that uses made-up data and verifies nobody, so for now it protects nothing.` : ""}
      </Notice>
      <div>
        <button className="btn btn-secondary" onClick={() => void toggle(!on)} disabled={busy !== null} aria-busy={busy !== null} data-testid="desk-recovery-toggle">
          {busy ? <Busy label={busy} /> : on ? "Turn off" : "Turn on"}
        </button>
      </div>
      {status.desk?.enabled && !status.desk.ours && <Notice kind="warn">This was turned on for a different ID desk than the one this server runs, so it cannot be used here.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}
