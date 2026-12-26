import { useEffect, useMemo, useState } from "react";
import { parseHelpRequest } from "@landed/shared-browser";
import { ApiFailure, api, type AccountStatus } from "./api";
import { credentialKeyId } from "./passkey";
import { approveRecovery, guardianProgress } from "./recovery";
import type { Session } from "./session";
import { Busy, Notice, short } from "./ui";

const fail = (e: unknown, fallback: string): string =>
  e instanceof ApiFailure ? e.message : e instanceof DOMException ? "The passkey request was cancelled or timed out. Try again." : e instanceof Error ? e.message : fallback;

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/**
 * A guardian helps a friend who lost their passkeys: paste the help request the friend sent, check it, approve it with your own passkey.
 * It is the friend's NEW passkey that is approved: approving puts it, with the other guardians' approvals, in control of their account.
 * So the page says plainly to approve only after hearing from the friend yourself, by a route a thief could not fake (a call, in person).
 */
export function HelpFriend({ session, initial }: { session: Session; initial: string }) {
  const [text, setText] = useState(initial);
  const parsed = useMemo(() => (text.trim() === "" ? null : parseHelpRequest(text)), [text]);
  const request = parsed?.ok ? parsed : null;
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [lookup, setLookup] = useState<"loading" | "missing" | "ok" | null>(null);
  const [keyId, setKeyId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const account = request?.account ?? null;
  const credentialId = request?.credentialId ?? null;
  useEffect(() => {
    setStatus(null);
    setDone(false);
    setError(null);
    if (!account || !credentialId) {
      setLookup(null);
      setKeyId(null);
      return;
    }
    let live = true;
    setLookup("loading");
    credentialKeyId(credentialId).then((b) => live && setKeyId(hex(b)), () => undefined);
    api.account(account).then(
      (s) => {
        if (!live) return;
        setStatus(s);
        setLookup("ok");
      },
      () => live && setLookup("missing"),
    );
    return () => {
      live = false;
    };
  }, [account, credentialId]);

  if (session.kind !== "passkey") {
    return (
      <section className="panel stack-16" data-testid="help-friend">
        <h2 className="section-heading">Help a friend recover</h2>
        <Notice kind="warn">A guardian is a Landed account with a passkey. Sign out and sign in with the passkey account your friend named as their guardian.</Notice>
      </section>
    );
  }

  const g = status?.guardians ?? null;
  const mine = g?.addresses.includes(session.account) ?? false;
  const onAccount = keyId !== null && (status?.passkeys.some((p) => p.id === keyId) ?? false);
  const approvedByMe = keyId !== null && (status?.approvals ?? []).some((a) => a.guardian === session.account && a.signer === keyId);
  const progress = status && keyId ? guardianProgress(status, keyId) : null;
  const problem =
    lookup === "missing" ? "That account was not found. Check that you are on the same Landed site as your friend." :
    status && (status.version !== 2 || status.extended === false || !g) ? "That account has no guardians." :
    status && !mine ? "Your account is not one of that account's guardians." :
    onAccount ? "That passkey is already on the account: there is nothing to approve." :
    approvedByMe ? "You have already approved this one." :
    null;

  async function approve() {
    if (!request || session.kind !== "passkey") return;
    setError(null);
    setBusy("Preparing…");
    try {
      await approveRecovery(session, { account: request.account, credentialId: request.credentialId, publicKey: request.publicKey }, setBusy);
      setDone(true);
      setStatus(await api.account(request.account));
    } catch (e) {
      setError(fail(e, "Could not approve."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="help-h" data-testid="help-friend">
      <div className="stack-8">
        <h2 id="help-h" className="section-heading">Help a friend recover</h2>
        <p className="small">A friend who lost their passkeys sent you a help request. Paste it here. If enough of their guardians approve it, a new passkey will take control of their account.</p>
      </div>
      <label className="field" htmlFor="help-text">
        <span className="label">The help request</span>
        <textarea id="help-text" className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="LANDED-HELP-1:C…" autoComplete="off" spellCheck={false} data-testid="help-input" style={{ fontFamily: "var(--mono, monospace)", fontSize: 12 }} />
      </label>
      {parsed && !parsed.ok && <Notice kind="error">{parsed.reason}</Notice>}
      {request && (
        <div className="stack-12" data-testid="help-parsed">
          <p className="small">
            Recover the account <span className="mono" title={request.account}>{short(request.account)}</span> to a new passkey{keyId ? <> (<span className="mono">{keyId.slice(0, 8)}</span>)</> : null}.
            {progress ? ` ${progress.approved} of ${progress.needed} guardians have approved so far.` : ""}
          </p>
          <Notice kind="warn">
            <strong>Approve only if your friend told you, themselves, that this is them.</strong> Call them or see them: do not rely on a message, because anyone could send you one. If someone else made this request, approving helps them take over your friend's account.
          </Notice>
          {problem && <Notice kind="error">{problem}</Notice>}
          {done ? (
            <Notice kind="ok">
              <span data-testid="help-done">Approved.{progress ? ` ${progress.approved} of ${progress.needed} guardians have approved.` : ""}{status?.pending && keyId && status.pending.signer === keyId ? " That was enough: the recovery has started and waits its time, and your friend's old passkeys can still cancel it." : ""}</span>
            </Notice>
          ) : (
            <button className="btn btn-primary btn-block" disabled={busy !== null || lookup !== "ok" || problem !== null} onClick={() => void approve()} aria-busy={busy !== null} data-testid="help-approve">
              {busy ? <Busy label={busy} /> : "Approve this recovery"}
            </button>
          )}
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}
