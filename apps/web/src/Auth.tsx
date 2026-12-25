import { useState } from "react";
import { ApiFailure } from "./api";
import { createAccount, passkeySupported, signIn, startDemoKey } from "./session";
import { passkeyProblemText } from "./passkey";
import { Busy, Notice } from "./ui";

const message = (e: unknown, fallback: string) => {
  if (e instanceof ApiFailure) return e.message;
  if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) return "The passkey request was cancelled or timed out. Try again.";
  return e instanceof Error ? e.message : fallback;
};

/** Sign in or create an account. Both use a passkey: a fingerprint, face scan or device PIN. No password. */
export function Auth({ onDone }: { onDone?: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"create" | "signin" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supported = passkeySupported();

  async function run(kind: "create" | "signin") {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "create") await createAccount(name);
      else await signIn();
      onDone?.();
    } catch (e) {
      setError(message(e, kind === "create" ? "Could not create the account." : "Could not sign in."));
    } finally {
      setBusy(null);
    }
  }

  if (!supported) {
    return (
      <section className="panel stack-16" aria-labelledby="auth-h">
        <h2 id="auth-h" className="section-heading">Sign in</h2>
        <Notice kind="warn">{passkeyProblemText() ?? "This browser cannot use passkeys, so you cannot sign in here. Open Landed in a current Chrome, Safari, Edge or Firefox."}</Notice>
        <p className="small">To look around anyway, use a throwaway testnet key kept in this browser. It is not protected by a passkey.</p>
        <button className="btn btn-ghost" onClick={() => { startDemoKey(); onDone?.(); }}>Continue with a demo key</button>
      </section>
    );
  }

  return (
    <div className="grid-2 auth-grid">
      <section className="panel stack-16" aria-labelledby="signin-h">
        <div className="stack-8">
          <h2 id="signin-h" className="section-heading">Sign in</h2>
          <p className="small">Use the passkey you created for Landed. Your device asks for your fingerprint, face or PIN.</p>
        </div>
        <button className="btn btn-primary btn-block" onClick={() => run("signin")} disabled={busy !== null} aria-busy={busy === "signin"}>
          {busy === "signin" ? <Busy label="Waiting for your passkey…" /> : "Sign in with a passkey"}
        </button>
      </section>

      <form className="panel stack-16" aria-labelledby="create-h" onSubmit={(e) => { e.preventDefault(); void run("create"); }}>
        <div className="stack-8">
          <h2 id="create-h" className="section-heading">New to Landed?</h2>
          <p className="small">Create an account with a passkey, to ask questions or to be a checker. It becomes a smart account on Stellar that only your passkey controls. You need no XLM: a sponsor pays the network fees.</p>
        </div>
        <label className="field" htmlFor="acct-name">
          <span className="label">Name for this passkey (optional)</span>
          <input id="acct-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="For example, Ada's phone" autoComplete="off" />
        </label>
        <button className="btn btn-secondary btn-block" type="submit" disabled={busy !== null} aria-busy={busy === "create"}>
          {busy === "create" ? <Busy label="Creating your account…" /> : "Create account with a passkey"}
        </button>
      </form>

      {error && (
        <div style={{ gridColumn: "1 / -1" }}>
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <div className="caption" style={{ gridColumn: "1 / -1" }}>
        No passkey on this device?{" "}
        <button type="button" className="text-action" style={{ minHeight: 32, fontSize: 13 }} onClick={() => { startDemoKey(); onDone?.(); }} disabled={busy !== null}>
          Continue with a demo key
        </button>
        . It is a throwaway testnet key kept in this browser, not protected by a passkey.
      </div>
      <p className="caption" style={{ gridColumn: "1 / -1" }}>
        Testnet only. Passkey accounts are not audited and have one key with no recovery: if you delete the passkey, the account cannot be used again. Tested with Chrome's virtual authenticator, not yet with a physical sensor.
      </p>
    </div>
  );
}
