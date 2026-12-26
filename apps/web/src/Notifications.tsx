import { useCallback, useEffect, useState } from "react";
import { ApiFailure, type Info } from "./api";
import { PushError, disable, enable, readState, sendTest, setPrefs, type PushPrefs, type PushState, type Unsupported } from "./push";
import type { Session } from "./session";
import { Badge, Busy, Notice } from "./ui";

const WHY: Record<Unsupported, string> = {
  insecure: "Notifications need a secure (https) address, and this page does not have one.",
  server: "This server has notifications turned off.",
  "ios-install": "On an iPhone or iPad, notifications work only from the Home Screen. In Safari, tap Share, then Add to Home Screen, and open Landed from the new icon.",
  browser: "This browser cannot show notifications from a website. Chrome, Edge, Firefox and Safari can.",
};

const GROUPS: { key: keyof PushPrefs; label: string; note: string }[] = [
  { key: "asked", label: "The answer to a check I asked", note: "When it is final, refunded, or an appeal panel has decided." },
  { key: "work", label: "Checks I am picked for", note: "When I am picked or a private seat opens, when to open my answer, and when I am paid or charged." },
  { key: "reminders", label: "Reminders before a deadline", note: "A few minutes before a time to answer, or to appeal, runs out." },
];

const words = (e: unknown, fallback: string): string => (e instanceof PushError || e instanceof ApiFailure || e instanceof Error ? e.message : fallback);

/**
 * Turn push notifications on for this account in this browser. It starts only from a click, because a browser refuses to ask for
 * permission otherwise. What is sent is only what is already public on chain, and it is encrypted for this browser.
 */
export function Notifications({ info, session }: { info: Info | null; session: Session }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const account = session.account;

  const refresh = useCallback(() => {
    if (!info) return;
    readState(info, account).then(setState, () => setState({ kind: "off" }));
  }, [info, account]);
  useEffect(refresh, [refresh]);

  async function run(label: string, job: () => Promise<void>) {
    setMsg(null);
    setBusy(label);
    try {
      await job();
    } catch (e) {
      setMsg({ kind: "error", text: words(e, "That did not work.") });
    } finally {
      setBusy(null);
    }
  }

  const turnOn = () =>
    run("Turning on…", async () => {
      if (!info) return;
      const next = await enable(info, account);
      setState(next);
      if (next.kind === "on") setMsg({ kind: "ok", text: "Notifications are on. Send a test to see one." });
    });
  const turnOff = () =>
    run("Turning off…", async () => {
      await disable();
      setState({ kind: "off" });
    });
  const test = () =>
    run("Sending…", async () => {
      await sendTest();
      setMsg({ kind: "ok", text: "Sent. It can take a few seconds to arrive." });
    });
  async function toggle(key: keyof PushPrefs) {
    if (state?.kind !== "on") return;
    const before = state.prefs;
    const want = { ...before, [key]: !before[key] };
    setState({ kind: "on", prefs: want });
    setMsg(null);
    try {
      setState({ kind: "on", prefs: await setPrefs({ [key]: want[key] }) });
    } catch (e) {
      setState({ kind: "on", prefs: before });
      setMsg({ kind: "error", text: words(e, "Could not save that.") });
    }
  }

  const badge =
    state?.kind === "on" ? <Badge tone="ok">On</Badge> : state?.kind === "blocked" ? <Badge tone="warn">Blocked</Badge> : state?.kind === "unsupported" ? <Badge>Not available</Badge> : state ? <Badge>Off</Badge> : null;

  return (
    <section className="panel stack-16" aria-labelledby="notif-h" data-testid="notif-panel" data-state={state?.kind ?? "loading"}>
      <div className="panel-head" style={{ marginBottom: 0 }}>
        <h2 id="notif-h" className="section-heading">Notifications</h2>
        {badge}
      </div>

      {!state && <p className="small">Checking this browser…</p>}

      {state?.kind === "unsupported" && <p className="small" data-testid="notif-why">{WHY[state.reason]}</p>}

      {state?.kind === "blocked" && <Notice kind="warn">Notifications are blocked for this site. Allow them in your browser's site settings, then reload this page.</Notice>}

      {state?.kind === "off" && (
        <>
          <p className="small">Hear about your checks without keeping this page open: when you are picked, when an answer is ready, and before a deadline runs out. Only this browser is told, and the message is encrypted for it.</p>
          <div>
            <button className="btn btn-primary" onClick={turnOn} disabled={busy !== null} aria-busy={busy !== null} data-testid="notif-on">
              {busy ? <Busy label={busy} /> : "Turn on notifications"}
            </button>
          </div>
        </>
      )}

      {state?.kind === "on" && (
        <>
          <div className="stack-12">
            {GROUPS.map((g) => (
              <label key={g.key} className="check-row" htmlFor={`notif-${g.key}`}>
                <input id={`notif-${g.key}`} type="checkbox" checked={state.prefs[g.key]} onChange={() => toggle(g.key)} disabled={busy !== null} data-testid={`notif-pref-${g.key}`} />
                <span className="small">
                  <strong>{g.label}.</strong> {g.note}
                </span>
              </label>
            ))}
          </div>
          <div className="actions">
            <button className="btn btn-secondary" onClick={test} disabled={busy !== null} aria-busy={busy !== null} data-testid="notif-test">
              {busy === "Sending…" ? <Busy label={busy} /> : "Send a test"}
            </button>
            <button className="btn btn-ghost" onClick={turnOff} disabled={busy !== null} data-testid="notif-off">
              {busy === "Turning off…" ? <Busy label={busy} /> : "Turn off"}
            </button>
          </div>
        </>
      )}

      {msg && <Notice kind={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</Notice>}
    </section>
  );
}
