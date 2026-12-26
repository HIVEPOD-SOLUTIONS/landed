import { useCallback, useEffect, useState } from "react";
import { bytesToHex } from "@landed/shared-browser";
import { ApiFailure, api, type AccountStatus, type Info } from "./api";
import { credentialKeyId } from "./passkey";
import { RecoveryCodeCard } from "./RecoveryCodeCard";
import { addBackupPasskey, cancelRecovery, createBackupPasskey, makeRecoveryCode, removePasskey, type BackupPasskey, type PasskeySession } from "./recovery";
import { Badge, Busy, Notice, Row, mmss } from "./ui";
import { span } from "./WhoRunsWhat";

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

/** A time a person can read: just the time if it is soon, with the date if it is not. */
export function whenText(unixSeconds: number, nowMs = Date.now()): string {
  const d = new Date(unixSeconds * 1000);
  return Math.abs(unixSeconds * 1000 - nowMs) < 20 * 3600_000 ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

/** How long is left, as a person would say it: minutes and seconds when short, days or hours when not. */
export const leftText = (s: number): string => (s <= 0 ? "now" : s < 3600 ? mmss(s) : span(s));

/**
 * What can be done about losing this account's passkeys: the passkeys it holds, a recovery code, and any recovery that has been started.
 * Only for an account made with recovery (version 2); an older one is told plainly that it has none. See docs/RECOVERY.md.
 */
export function RecoveryCard({ info, session }: { info: Info | null; session: PasskeySession }) {
  const feature = info?.features?.recovery;
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [myKeyId, setMyKeyId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [doing, setDoing] = useState<"backup" | "add" | "code" | "remove" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backup, setBackup] = useState<BackupPasskey | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let live = true;
    credentialKeyId(session.credentialId).then(
      (b) => live && setMyKeyId(bytesToHex(b)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [session.credentialId]);

  const load = useCallback(async () => {
    try {
      setStatus(await api.account(session.account));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [session.account]);
  const waiting = status?.pending != null;
  useEffect(() => {
    if (!feature || session.version !== 2) return;
    void load();
    const t = setInterval(() => void load(), waiting ? 4000 : 15_000);
    return () => clearInterval(t);
  }, [feature, session.version, load, waiting]);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  if (!feature) return null; // a server that predates recovery
  if (session.version !== 2) {
    return (
      <section className="panel stack-16" aria-labelledby="rec-h" data-testid="recovery-card">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h2 id="rec-h" className="section-heading">Recovery</h2>
          <Badge tone="warn">None</Badge>
        </div>
        <Notice kind="warn">
          This account was made before recovery existed. It has one passkey and no recovery code, so if that passkey is deleted or lost, the account and whatever it holds are gone for good. A deployed account cannot be changed: sign out and create a new account to get recovery.
        </Notice>
      </section>
    );
  }

  async function run(kind: NonNullable<typeof doing>, fn: () => Promise<void>) {
    setError(null);
    setDoing(kind);
    setBusy("Preparing…");
    try {
      await fn();
      await load();
    } catch (e) {
      setError(fail(e, "That did not work."));
    } finally {
      setBusy(null);
      setDoing(null);
    }
  }
  const label = (kind: NonNullable<typeof doing>, idle: string) => (doing === kind && busy ? <Busy label={busy} /> : idle);

  const offset = status ? status.server_time - Date.now() / 1000 : 0;
  const left = status?.pending ? Math.ceil(status.pending.ready_at - (now / 1000 + offset)) : 0;
  const count = status?.passkeys.length ?? 0;
  const max = status?.max_passkeys ?? feature.max_passkeys;
  const hasCode = status?.recovery.enabled === true;
  const covered = hasCode || count >= 2;
  const delay = status?.recovery.delay_seconds ?? feature.delay_seconds;

  return (
    <section className="panel stack-16" aria-labelledby="rec-h" data-testid="recovery-card">
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="rec-h" className="section-heading">Recovery</h2>
        {status ? covered ? <Badge tone="ok" icon={null}>Covered</Badge> : <Badge tone="warn">At risk</Badge> : null}
      </div>
      <p className="small">
        Landed never holds your key, so it cannot reset your account. What protects it is up to you: a backup passkey on another device, and a recovery code you keep offline. With the code you can get this same account back, with everything it holds, on a new device.
      </p>

      {status?.pending && (
        <Notice kind="warn">
          <div className="stack-8" data-testid="recovery-pending">
            <span>
              <strong>A recovery is waiting.</strong> Someone used your recovery code. At {whenText(status.pending.ready_at, now)} ({leftText(left)} left) one new passkey will replace every passkey on this account. If that was you, do nothing. If it was not, cancel it now.
            </span>
            <div>
              <button className="btn btn-secondary btn-compact" disabled={doing !== null} onClick={() => run("cancel", () => cancelRecovery(session, setBusy))} data-testid="recovery-cancel">
                {label("cancel", "Cancel the recovery")}
              </button>
            </div>
          </div>
        </Notice>
      )}

      {!status && !loadFailed && <p className="caption">Reading your account from Stellar…</p>}
      {!status && loadFailed && <p className="caption">Could not read the account just now. It will try again.</p>}

      {status && (
        <>
          <dl className="rows">
            <Row label="Passkeys" plain>
              <span data-testid="passkey-count">{count} of {max}</span>
            </Row>
            <Row label="Recovery code" plain>
              <span data-testid="recovery-status">{hasCode ? `Set. A recovery waits ${span(delay)} before it takes effect.` : "Not set"}</span>
            </Row>
          </dl>

          <ul className="stack-8" data-testid="passkey-list">
            {status.passkeys.map((p, i) => {
              const mine = p.id !== null && p.id === myKeyId;
              return (
                <li key={p.id ?? i} className="actions" style={{ alignItems: "center" }}>
                  <span className="small">
                    {mine ? "This passkey (in use now)" : `Passkey ${i + 1}`} <span className="mono caption">{p.id ? `${p.id.slice(0, 8)}…` : ""}</span>
                  </span>
                  {!mine && count > 1 && p.id && (
                    <button className="btn btn-ghost btn-compact" disabled={doing !== null} onClick={() => confirm("Remove this passkey from the account? The device that holds it can no longer sign in.") && run("remove", () => removePasskey(session, p.id!, setBusy))}>
                      {label("remove", "Remove")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          {backup ? (
            <Notice kind="info">
              <div className="stack-8" data-testid="backup-ready">
                <span>The backup passkey is made. Confirm with the passkey you are using now to add it to the account.</span>
                <div className="actions">
                  <button className="btn btn-primary btn-compact" disabled={doing !== null} onClick={() => run("add", async () => { await addBackupPasskey(session, backup, setBusy); setBackup(null); })} data-testid="backup-add">
                    {label("add", "Add it to my account")}
                  </button>
                  <button className="btn btn-ghost btn-compact" disabled={doing !== null} onClick={() => setBackup(null)}>Not now</button>
                </div>
              </div>
            </Notice>
          ) : (
            <div className="actions">
              <button className="btn btn-secondary" disabled={doing !== null || count >= max} onClick={() => run("backup", async () => setBackup(await createBackupPasskey(session)))} data-testid="backup-start">
                {label("backup", "Add a backup passkey")}
              </button>
              <button className="btn btn-secondary" disabled={doing !== null} onClick={() => run("code", async () => setNewCode(await makeRecoveryCode(session, setBusy)))} data-testid="recovery-new">
                {label("code", hasCode ? "Make a new recovery code" : "Make a recovery code")}
              </button>
            </div>
          )}
          {count >= max && <p className="caption">An account holds {max} passkeys. Remove one to add another.</p>}
          {!backup && count < max && <p className="caption">A backup only helps if it lives somewhere else. When your browser asks where to save it, choose your phone or a security key, not this device.</p>}
          {!covered && <Notice kind="warn">This account has one passkey and no recovery code. If that passkey is lost, so is the account. Add a backup passkey or make a recovery code.</Notice>}
        </>
      )}

      {newCode && (
        <RecoveryCodeCard
          code={newCode}
          account={session.account}
          delaySeconds={delay}
          continueLabel="Done"
          onSaved={() => {
            setNewCode(null);
            void load();
          }}
        />
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}
