import { useState } from "react";
import { downloadText, recoveryFileText } from "./recovery";
import { Notice } from "./ui";
import { span } from "./WhoRunsWhat";

/**
 * A recovery code, shown so a person can keep it: copy it, or download it as a file to print or put in a password manager. The code
 * exists only in this browser until they save it (Landed keeps only its public half, on the account), so the way on is closed until
 * they say they have.
 */
export function RecoveryCodeCard({ code, account, delaySeconds, onSaved, continueLabel = "Continue" }: { code: string; account: string; delaySeconds: number; onSaved: () => void; continueLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const wait = span(delaySeconds);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* the code is shown and selectable: the person can copy it by hand */
    }
  }

  return (
    <section className="panel stack-16" aria-labelledby="rc-h" data-testid="recovery-code-card">
      <div className="stack-8">
        <h2 id="rc-h" className="section-heading">Save your recovery code</h2>
        <p className="small">
          If you ever lose every passkey on this account, this code is the only way back in. Landed cannot reset it or find it again for you, because it never holds it. Keep it private: print it, or put it in a password manager.
        </p>
      </div>
      <div className="code-box">
        <code className="mono" data-testid="recovery-code" style={{ wordBreak: "break-all", userSelect: "all", fontSize: 13, lineHeight: 1.6 }}>{code}</code>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-secondary" onClick={() => void copy()} data-testid="recovery-copy">{copied ? "Copied" : "Copy the code"}</button>
        <button type="button" className="btn btn-secondary" onClick={() => downloadText(`landed-recovery-${account.slice(0, 6).toLowerCase()}.txt`, recoveryFileText(code, account, wait, new Date()))} data-testid="recovery-download">
          Download as a file
        </button>
      </div>
      <Notice kind="warn">
        Anyone who has this code can start taking over the account. While their recovery waits ({wait}), a passkey of the account can cancel it. Once the wait is over, nothing can.
      </Notice>
      <label className="check-row" htmlFor="rc-saved">
        <input id="rc-saved" type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} data-testid="recovery-saved" />
        <span className="small">I have saved this code somewhere safe.</span>
      </label>
      <button type="button" className="btn btn-primary btn-block" disabled={!saved} onClick={onSaved} data-testid="recovery-continue">
        {continueLabel}
      </button>
    </section>
  );
}
