import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { api, type DemoInfo } from "./api";
import { usd } from "./ui";
import { ArrowRightIcon, CheckIcon, ClockIcon, ExternalIcon, KeyIcon, LandedMark, UndoIcon } from "./icons";
import "./landing.css";

const REPO = "https://github.com/HIVEPOD-SOLUTIONS/landed";

const STEPS = [
  { tag: "create_payout", who: "your passkey", title: "You lock the payout", text: "Your passkey signs. The money waits in the contract, not with a provider.", state: "done" },
  { tag: "provider A · 0:45", who: "the deadline", title: "Provider A has 45 seconds", text: "The best quote pays first. Its deposit is reserved while it works.", state: "run" },
  { tag: "fail_over", who: "anyone, after the deadline", title: "A misses it and pays a penalty", text: "Anyone can trigger the handover once the deadline passes. A's penalty is held for B.", state: "warn" },
  { tag: "submit_proof", who: "2 of 3 attestors", title: "Provider B delivers", text: "Independent attestors check the bank and sign the proof of delivery.", state: "done" },
  { tag: "confirm_received", who: "your passkey", title: "You confirm. It settles.", text: "B is paid, including A's penalty. If both had failed, you would get everything back plus both penalties.", state: "done" },
] as const;

const HOW = [
  { n: "01", title: "Sign in with a passkey", text: "No password and no seed phrase. Your passkey controls a smart account on Stellar, and a sponsor pays the network fees." },
  { n: "02", title: "Two providers, one deadline each", text: "The best quote pays first and the next best stands by. Both have money at stake in the contract." },
  { n: "03", title: "The money still lands", text: "If the first provider misses its deadline, the backup takes over automatically and the late one pays for it." },
] as const;

const PROMISES = [
  { title: "Only your passkey moves your money", text: "Locking, confirming and disputing are signed by your passkey and checked on chain. The Landed server builds transactions but cannot sign them for you." },
  { title: "A late provider pays the one that finishes", text: "Missing the deadline costs a penalty from the provider's own deposit, paid to the backup that completes the payout." },
  { title: "If both fail, you are made whole", text: "You get your money and fee back, plus both penalties. No one has to approve the refund: it is a time-based call anyone can make." },
  { title: "Disputes have a cost", text: "Disputing needs a bond that comes back if you are right. Repeat claimants are flagged on chain." },
] as const;

const STACK = [
  "Soroban smart contract",
  "Passkey smart accounts (secp256r1)",
  "Sponsored fees",
  "Contract deposit addresses (W…)",
  "Circle CCTP from Arc",
  "Smart Account Kit",
  "OpenZeppelin Stellar Contracts",
] as const;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(q.matches);
    const on = () => setReduced(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Fades content in the first time it scrolls into view. Content already on screen at load stays put. */
function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"" | "hidden" | "shown">("");
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight * 0.9 && r.bottom > 0) return;
    setState("hidden");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("shown");
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.08 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${state} ${className}`.trim()} style={state === "shown" && delay ? { transitionDelay: `${delay}ms` } : undefined}>
      {children}
    </div>
  );
}

/** The hero picture: one example payout where the first provider fails. Cycles until touched; click a step to read it. */
function FailoverStage() {
  const reduced = usePrefersReducedMotion();
  const [sel, setSel] = useState(0);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched || reduced) return;
    const t = setInterval(() => !document.hidden && setSel((s) => (s + 1) % STEPS.length), 3200);
    return () => clearInterval(t);
  }, [touched, reduced]);
  const step = STEPS[sel]!;
  const icon = (st: string) => (st === "warn" ? <UndoIcon size={14} /> : st === "run" ? <ClockIcon size={14} /> : <CheckIcon size={14} />);
  return (
    <div className="lp-stage" onPointerDown={() => setTouched(true)} onFocusCapture={() => setTouched(true)}>
      <div className="lp-stage-bar">
        <span className="lp-dot" aria-hidden="true" />
        <span className="lp-tag">Example payout · ₦159,000.00</span>
      </div>
      <ol className="lp-chain" aria-label="One payout where the first provider fails">
        {STEPS.map((s, i) => (
          <li key={s.tag} className="lp-chain-item lp-rise" style={{ "--d": 420 + i * 150 } as CSSProperties}>
            <button type="button" className={`lp-block lp-${s.state}${sel === i ? " on" : ""}`} aria-pressed={sel === i} onClick={() => { setTouched(true); setSel(i); }}>
              <span className="lp-block-ico" aria-hidden="true">{icon(s.state)}</span>
              <span className="lp-block-main">
                <span className="lp-block-type">{s.tag}</span>
                <span className="lp-block-title">{s.title}</span>
              </span>
            </button>
            {i < STEPS.length - 1 && <span className="lp-link" aria-hidden="true" style={{ "--d": 540 + i * 150 } as CSSProperties} />}
          </li>
        ))}
      </ol>
      <div className="lp-inspect" aria-live="polite">
        <p className="lp-inspect-k">
          {step.tag} <span>signed by {step.who}</span>
        </p>
        <p className="lp-inspect-v">{step.text}</p>
      </div>
    </div>
  );
}

export function Landing({ info, signedIn }: { info: DemoInfo | null; signedIn: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [totals, setTotals] = useState<{ deposits: string; providers: number; running: number } | null | "down">(null);
  const code = info?.token.code ?? "tUSDC";

  useEffect(() => {
    const on = () => setScrolled(scrollY > 8);
    on();
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    api.providers().then(
      (r) => setTotals({ deposits: r.totals?.deposits ?? "0", providers: r.providers.length, running: r.providers.filter((p) => p.online).length }),
      () => setTotals("down"),
    );
  }, []);

  const primaryCta = signedIn ? (
    <a href="#/send" className="btn btn-primary">Send a payout <ArrowRightIcon size={16} /></a>
  ) : (
    <a href="#/signin" className="btn btn-primary"><KeyIcon size={16} /> Get started with a passkey</a>
  );

  return (
    <div className="lp">
      <header className={`lp-nav${scrolled ? " scrolled" : ""}`}>
        <div className="lp-wrap lp-nav-in">
          <a href="#/" className="brand">
            <span className="brand-mark" aria-hidden="true"><LandedMark size={16} /></span>
            Landed
          </a>
          <nav aria-label="Sections" className="lp-nav-links">
            <a href="#how" onClick={(e) => { e.preventDefault(); document.getElementById("how")?.scrollIntoView(); }}>How it works</a>
            <a href="#promises" onClick={(e) => { e.preventDefault(); document.getElementById("promises")?.scrollIntoView(); }}>Why it holds</a>
            <a href="#stack" onClick={(e) => { e.preventDefault(); document.getElementById("stack")?.scrollIntoView(); }}>Built on Stellar</a>
          </nav>
          <div className="lp-nav-cta">
            {signedIn ? (
              <a href="#/send" className="btn btn-primary btn-compact">Open the app</a>
            ) : (
              <>
                <a href="#/signin" className="lp-nav-signin">Sign in</a>
                <a href="#/signin" className="btn btn-primary btn-compact">Create account</a>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="lp-main">
        <section className="lp-hero lp-wrap" aria-labelledby="hero-title">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow lp-rise" style={{ "--d": 0 } as CSSProperties}>Payouts with a backup, on Stellar</p>
            <h1 id="hero-title" className="lp-h1 lp-rise" style={{ "--d": 80 } as CSSProperties}>
              The provider failed. The payment <span className="lp-mark">didn't.</span>
            </h1>
            <p className="lp-lead lp-rise" style={{ "--d": 180 } as CSSProperties}>
              Landed sends money to a bank account through two payout providers. If the first misses its deadline, the backup takes over automatically and the late one pays a penalty. You sign in and sign every payout with a passkey.
            </p>
            <div className="lp-cta lp-rise" style={{ "--d": 280 } as CSSProperties}>
              {primaryCta}
              <a href="#/providers" className="btn btn-secondary">See the providers</a>
              <a href={REPO} target="_blank" rel="noreferrer" className="text-action">Read the code <ExternalIcon size={14} /></a>
            </div>
            <p className="caption lp-rise lp-honest" style={{ "--d": 360 } as CSSProperties}>
              Testnet demo. The bank and the exchange rate are simulated. No real money moves.
            </p>
          </div>
          <div className="lp-hero-art lp-rise" style={{ "--d": 200 } as CSSProperties}>
            <FailoverStage />
          </div>
        </section>

        <section id="how" className="lp-sec lp-wrap" aria-labelledby="how-title">
          <Reveal>
            <p className="lp-eyebrow">How it works</p>
            <h2 id="how-title" className="lp-h2">Two providers, so one failure is not your problem</h2>
          </Reveal>
          <ul className="lp-cards">
            {HOW.map((h, i) => (
              <li key={h.n}>
                <Reveal delay={i * 90} className="lp-card-wrap">
                  <article className="lp-card">
                    <span className="lp-card-n">{h.n}</span>
                    <h3 className="lp-card-t">{h.title}</h3>
                    <p className="lp-card-p">{h.text}</p>
                  </article>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>

        <section id="promises" className="lp-sec lp-wrap" aria-labelledby="promises-title">
          <Reveal>
            <p className="lp-eyebrow">Why it holds</p>
            <h2 id="promises-title" className="lp-h2">The rules are in the contract, not in a support ticket</h2>
          </Reveal>
          <Reveal delay={60}>
            <ul className="lp-promises">
              {PROMISES.map((p) => (
                <li key={p.title} className="lp-promise">
                  <span className="lp-promise-ico" aria-hidden="true"><CheckIcon size={14} /></span>
                  <div>
                    <h3 className="lp-promise-t">{p.title}</h3>
                    <p className="lp-promise-p">{p.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        <section id="proof" className="lp-sec lp-wrap" aria-labelledby="proof-title">
          <Reveal>
            <p className="lp-eyebrow">Live from testnet</p>
            <h2 id="proof-title" className="lp-h2">Read from the contract, not from us</h2>
          </Reveal>
          <Reveal delay={60}>
            <div className="lp-stats">
              <div className="lp-stat">
                <span className="lp-stat-k">Provider deposits at stake</span>
                <span className="lp-stat-v num">{totals && totals !== "down" ? usd(totals.deposits, code) : "—"}</span>
              </div>
              <div className="lp-stat">
                <span className="lp-stat-k">Providers running</span>
                <span className="lp-stat-v num">{totals && totals !== "down" ? `${totals.running} of ${totals.providers}` : "—"}</span>
              </div>
            </div>
            {totals === "down" && <p className="small lp-note">The Landed API is not reachable right now.</p>}
            {info && (
              <p className="lp-note">
                <a className="text-action" href={info.contract_url} target="_blank" rel="noreferrer">The contract on Stellar Expert <ExternalIcon size={14} /></a>
              </p>
            )}
          </Reveal>
        </section>

        <section id="stack" className="lp-sec lp-wrap" aria-labelledby="stack-title">
          <Reveal>
            <p className="lp-eyebrow">Built on Stellar</p>
            <h2 id="stack-title" className="lp-h2">What 2026 shipped, doing real work</h2>
            <p className="lp-sub">Every piece below runs in this demo. What is mocked is said plainly: the bank, the exchange rate and the T-bill price feed.</p>
          </Reveal>
          <Reveal delay={60}>
            <ul className="lp-chips">
              {STACK.map((t) => (
                <li key={t} className="lp-chip">{t}</li>
              ))}
            </ul>
          </Reveal>
        </section>

        <section className="lp-final lp-wrap" aria-labelledby="final-title">
          <Reveal>
            <h2 id="final-title" className="lp-h2">Kill a provider. Watch the money land anyway.</h2>
            <div className="lp-cta lp-cta-center">
              {primaryCta}
              <a href="#/providers" className="btn btn-secondary">See the providers</a>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="lp-foot lp-wrap">
        <p className="caption">Landed is open source under Apache-2.0. A hackathon project on Stellar testnet; not audited.</p>
        <nav aria-label="Footer" className="lp-foot-links">
          <a href="#/send">Send</a>
          <a href="#/providers">Providers</a>
          {info && <a href={info.contract_url} target="_blank" rel="noreferrer">Contract</a>}
          <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
        </nav>
      </footer>
    </div>
  );
}
