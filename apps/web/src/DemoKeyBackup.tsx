import { useState } from "react";
import { restoreDemoKey } from "./session";
import { exportDemoKey } from "./wallet";
import { Notice } from "./ui";

/**
 * Back up and restore the demo key. A demo key is a throwaway TESTNET secret kept in this browser, so clearing the browser's data
 * loses it. Saving it lets the same demo account be opened again, here or in another browser. It is not a passkey and holds nothing of value.
 */
export function DemoKeyBackup() {
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function copy(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* the key is shown: it can be copied by hand */
    }
  }

  function restore() {
    setError(null);
    try {
      restoreDemoKey(text);
      setText("");
      setRestoring(false);
      setShown(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not use that key.");
    }
  }

  return (
    <div className="stack-8" data-testid="demo-key-backup">
      <div className="actions">
        <button className="btn btn-ghost btn-compact" onClick={() => setShown(shown ? null : exportDemoKey())} data-testid="demo-key-show">
          {shown ? "Hide the key" : "Back up this key"}
        </button>
        <button className="btn btn-ghost btn-compact" onClick={() => setRestoring(!restoring)} data-testid="demo-key-restore-open">
          Restore a saved key
        </button>
      </div>
      {shown && (
        <Notice kind="warn">
          <div className="stack-8">
            <span>This is the secret of your browser-key account. Save it somewhere to open the same account again. It is a throwaway TESTNET key: never use it for anything real, and anyone who sees it can use this account.</span>
            <code className="mono" data-testid="demo-key-secret" style={{ wordBreak: "break-all", userSelect: "all", fontSize: 12 }}>{shown}</code>
            <div>
              <button className="btn btn-secondary btn-compact" onClick={() => void copy(shown)}>{copied ? "Copied" : "Copy it"}</button>
            </div>
          </div>
        </Notice>
      )}
      {restoring && (
        <div className="stack-8">
          <label className="field" htmlFor="demo-key-text">
            <span className="label">A saved browser key (starts with S)</span>
            <input id="demo-key-text" className="input" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} data-testid="demo-key-text" />
          </label>
          <div>
            <button className="btn btn-secondary btn-compact" disabled={text.trim().length < 20} onClick={restore} data-testid="demo-key-restore">Use this key</button>
          </div>
          <p className="caption">This replaces the key kept in this browser. The one it replaces is lost unless you saved it.</p>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}
