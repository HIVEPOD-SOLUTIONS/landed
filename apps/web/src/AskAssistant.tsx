import { useState } from "react";
import { ApiFailure, api, type AssistResult } from "./api";
import { Busy, Notice } from "./ui";

/** Whose AI it is, for the notice that says where the person's words go. */
const MAKERS = { claude: { model: "Claude", company: "Anthropic" }, qwen: { model: "Qwen", company: "Alibaba Cloud" } } as const;

/**
 * Help with the question: warnings about what a checker could not verify, a clearer wording and a fee. It only advises. The person
 * presses "Use this question" or "Use this fee" to take a suggestion, and nothing is sent to the chain until they sign. It is never
 * given the checkers, so it cannot recommend any. When an AI is on, the place and question go to the company that runs it (Anthropic for
 * Claude, Alibaba Cloud for Qwen), and the page says so.
 */
export function AskAssistant({ ai, provider, fake, place, question, fee, onUseQuestion, onUseFee }: { ai: string | null; provider: "claude" | "qwen" | null; fake: boolean; place: string; question: string; fee: string; onUseQuestion: (q: string) => void; onUseFee: (amount: number) => void }) {
  // A server that predates Qwen names no provider, and its AI is Claude.
  const who = MAKERS[provider ?? "claude"];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The answer is for the text it was asked about: once the person edits either, it is old, and is not shown.
  const [got, setGot] = useState<{ asked: string; result: AssistResult } | null>(null);
  const asking = `${place}\n${question}`;
  const result = got && got.asked === asking ? got.result : null;
  const typedFee = /^\d{1,6}$/.test(fee.trim()) ? Number(fee.trim()) : undefined;

  async function check() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.assist({ place, question, ...(typedFee ? { fee: typedFee } : {}) });
      setGot({ asked: asking, result: r });
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : "Could not check the question just now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-12" data-testid="assistant">
      <div className="actions">
        <button type="button" className="btn btn-secondary btn-compact" onClick={() => void check()} disabled={busy || question.trim() === ""} aria-busy={busy} data-testid="assist-button">
          {busy ? <Busy label="Checking…" /> : ai ? "Check and improve with AI" : "Check my question"}
        </button>
      </div>
      {ai && !fake && <p className="caption">Uses {who.model}, an AI model from {who.company}. The place and question you typed are sent to {who.company}: leave out names, phone numbers and other personal details. It does not know the checkers and cannot choose them.</p>}
      {ai && fake && <p className="caption">A test: this server is wired to a stand-in for the AI, on its own computer, not to a real AI. Nothing leaves this computer.</p>}
      {error && <Notice kind="error">{error}</Notice>}
      {result && (
        <div className="stack-12" data-testid="assist-result">
          {result.note && <Notice kind="info">{result.note}</Notice>}
          {result.warnings.length > 0 ? (
            <Notice kind="warn">
              <ul style={{ margin: 0, paddingLeft: 18 }} data-testid="assist-warnings">
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Notice>
          ) : (
            <Notice kind="ok">Nothing a checker would trip on.</Notice>
          )}
          {result.question && (
            <div className="stack-8">
              <span className="label">A clearer question</span>
              <p data-testid="assist-question" style={{ margin: 0 }}>{result.question}</p>
              <div>
                <button type="button" className="btn btn-secondary btn-compact" onClick={() => onUseQuestion(result.question!)} data-testid="assist-use-question">Use this question</button>
              </div>
            </div>
          )}
          {result.fee && (
            <div className="stack-8">
              <span className="label">Suggested fee</span>
              <p data-testid="assist-fee" style={{ margin: 0 }}>
                <strong>{result.fee.amount}</strong>{result.fee.why ? `: ${result.fee.why}` : ""}
              </p>
              {typedFee !== result.fee.amount && (
                <div>
                  <button type="button" className="btn btn-secondary btn-compact" onClick={() => onUseFee(result.fee!.amount)} data-testid="assist-use-fee">Use this fee</button>
                </div>
              )}
            </div>
          )}
          <p className="caption">
            {result.mode === "ai"
              ? fake
                ? "Made up by a stand-in server for testing. It is not an AI and its suggestions mean nothing."
                : `Suggested by ${who.model}, an AI model. It can be wrong: read it before you use it. You decide.`
              : "Checked by the built-in rules only. They are rough: a question can pass them and still be a poor one."}
          </p>
        </div>
      )}
    </div>
  );
}
