import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { api, type Info } from "./api";
import { tok } from "./ui";
import { ArrowRightIcon, BlockIcon, CheckIcon, ClockIcon, ExternalIcon, EyeIcon, KeyIcon, LandedMark, LockIcon } from "./icons";
import "./landing.css";

const REPO = "https://github.com/HIVEPOD-SOLUTIONS/landed";

const STEPS = [
  { tag: "create_check", who: "your passkey", title: "You ask and lock a 2.00 fee", text: "The contract picks two checkers in the zone at random. Each has 10.00 of its own money at stake.", state: "done" },
  { tag: "seal_answer x 2", who: "each checker", title: "Two sealed answers", text: "Each checker goes, takes a live photo with a one-time code, and sends only a hash. Neither can see or copy the other.", state: "lock" },
  { tag: "reveal_answer", who: "the salt each one kept", title: "One says yes. One says no.", text: "Both open their answers. They differ, so the contract picks a third checker.", state: "warn" },
  { tag: "decide", who: "the third checker", title: "A third checker goes and looks", text: "It answers in the open. Two matching answers settle it.", state: "run" },
  { tag: "final", who: "the contract", title: "The answer lands. The liar pays.", text: "The answer is saved on Stellar. The checker who was wrong loses 5.00, shared by the two who were right.", state: "done" },
] as const;

const HOW = [
  { n: "01", title: "Ask a yes/no question", text: "Name a place and ask one thing: is the roof on, did the delivery arrive, is the borehole working. Lock a small fee." },
  { n: "02", title: "Two strangers go and look", text: "The contract picks two checkers at random. Each takes a live photo showing a one-time code and sends a sealed answer." },
  { n: "03", title: "The answer lands on chain", text: "If they match, that is the answer and both are paid at once. If they differ, a third checker decides and the wrong one pays." },
] as const;

const PROMISES = [
  { title: "A checker cannot copy the other", text: "Answers are sealed first: only a hash goes on chain, bound to the checker and its photo. They are opened once both are in." },
  { title: "Lying costs more than it pays", text: "A checker stakes five times the fee. A wrong answer loses half of that, paid to the two checkers who were right." },
  { title: "Agreeing on a lie is not safe either", text: "Some checks are hidden tests with a known answer, and look like any other. Two checkers who match on a wrong answer lose their whole stake." },
  { title: "If nobody answers, you are made whole", text: "You get the fee back plus every penalty. No one has to approve it: it is a time-based call anyone can make." },
  { title: "Nobody can pick the checkers in advance", text: "In a private draw the contract picks nobody. Each checker works out from a key only it holds whether it has a winning ticket, goes, then takes a seat and seals in one step." },
  { title: "A photo has to be taken at the place", text: "A check can require a location. It is sealed with the answer, and a faraway or missing one cannot even be opened. (A phone's location can be faked: it raises the cost of lying.)" },
  { title: "A wrong answer can be appealed", text: "The requester can appeal for a bond. Three fresh checkers decide; if they overturn it the wrong side pays them and the bond comes back." },
  { title: "One person, one account", text: "The contract refuses a second account for the same identity, and an ID desk can withdraw one for good. The ID desk on this network checks nothing yet: a real identity check plugs in behind the same signature." },
] as const;

const STACK = [
  "Soroban smart contract",
  "Random draw on chain",
  "Sealed answers (commit and reveal)",
  "Private draw (hash-chain tickets)",
  "Appeals and location proof",
  "x402 for agents",
  "Passkey smart accounts (secp256r1)",
  "Sponsored fees",
  "OpenZeppelin Stellar Contracts",
  "Timelocked upgrade",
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

/** The hero picture: one example check where a checker lies. Cycles until touched; click a step to read it. */
function CheckStage() {
  const reduced = usePrefersReducedMotion();
  const [sel, setSel] = useState(0);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched || reduced) return;
    const t = setInterval(() => !document.hidden && setSel((x) => (x + 1) % STEPS.length), 3400);
    return () => clearInterval(t);
  }, [touched, reduced]);
  const step = STEPS[sel]!;
  const icon = (st: string) => (st === "warn" ? <BlockIcon size={14} /> : st === "run" ? <ClockIcon size={14} /> : st === "lock" ? <LockIcon size={14} /> : <CheckIcon size={14} />);
  return (
    <div className="lp-stage" onPointerDown={() => setTouched(true)} onFocusCapture={() => setTouched(true)}>
      <div className="lp-stage-bar">
        <span className="lp-dot" aria-hidden="true" />
        <span className="lp-tag">Example check · "Is the roof on at plot 14?"</span>
      </div>
      <ol className="lp-chain" aria-label="One check where a checker lies">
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

export function Landing({ info, signedIn }: { info: Info | null; signedIn: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [net, setNet] = useState<{ deposits: string; checkers: number; onDuty: number } | null | "down">(null);
  const code = info?.token.code ?? "tUSDC";
  const origin = typeof location === "undefined" ? "" : location.origin;

  useEffect(() => {
    const on = () => setScrolled(scrollY > 8);
    on();
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    api.checkers().then(
      (r) => setNet({ deposits: r.totals?.deposits ?? "0", checkers: r.checkers.length, onDuty: r.checkers.filter((c) => c.available && !c.suspended).length }),
      () => setNet("down"),
    );
  }, []);

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView();
  };
  const primaryCta = (
    <a href="#/ask" className="btn btn-primary">
      {signedIn ? <ArrowRightIcon size={16} /> : <KeyIcon size={16} />} Ask a question
    </a>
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
            <a href="#how" onClick={go("how")}>How it works</a>
            <a href="#promises" onClick={go("promises")}>Why it holds</a>
            <a href="#apps" onClick={go("apps")}>For apps</a>
            <a href="#/network">Network</a>
          </nav>
          <div className="lp-nav-cta">
            {signedIn ? (
              <a href="#/ask" className="btn btn-primary btn-compact">Open the app</a>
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
            <p className="lp-eyebrow lp-rise" style={{ "--d": 0 } as CSSProperties}>A network of people who go and look</p>
            <h1 id="hero-title" className="lp-h1 lp-rise" style={{ "--d": 80 } as CSSProperties}>
              Did the cement <span className="lp-mark">land?</span>
            </h1>
            <p className="lp-lead lp-rise" style={{ "--d": 180 } as CSSProperties}>
              Ask a yes/no question about a place. Two independent checkers, each with money at stake, go and look. Their answer is saved on Stellar, where any app or contract can read it.
            </p>
            <div className="lp-cta lp-rise" style={{ "--d": 280 } as CSSProperties}>
              {primaryCta}
              <a href="#/checker" className="btn btn-secondary"><EyeIcon size={16} /> Be a checker</a>
              <a href={REPO} target="_blank" rel="noreferrer" className="text-action">Read the code <ExternalIcon size={14} /></a>
            </div>
            <p className="caption lp-rise lp-honest" style={{ "--d": 360 } as CSSProperties}>
              Runs on Stellar testnet with a test token. No real money moves.
            </p>
          </div>
          <div className="lp-hero-art lp-rise" style={{ "--d": 200 } as CSSProperties}>
            <CheckStage />
          </div>
        </section>

        <section id="how" className="lp-sec lp-wrap" aria-labelledby="how-title">
          <Reveal>
            <p className="lp-eyebrow">How it works</p>
            <h2 id="how-title" className="lp-h2">A price feed says what gold costs. This says whether the roof is on.</h2>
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
            <h2 id="promises-title" className="lp-h2">One photo proves little. Two strangers with money at risk prove more.</h2>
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
            <p className="caption lp-note">
              These make lying costly, not impossible. Photos and locations can be faked, and the ID desk on this network checks nothing. The limits are written down in the repository's TRUST file.
            </p>
          </Reveal>
        </section>

        <section id="apps" className="lp-sec lp-wrap" aria-labelledby="apps-title">
          <Reveal>
            <p className="lp-eyebrow">For apps and contracts</p>
            <h2 id="apps-title" className="lp-h2">One answer, readable by anything</h2>
            <p className="lp-sub">An escrow can release a payment when the roof is on. A lender can check the shop exists. An aid group can confirm the borehole works. An AI agent can find out what it cannot see, and pay for it in the same web request.</p>
          </Reveal>
          <Reveal delay={60}>
            <div className="lp-two">
              <div className="lp-code-card">
                <span className="lp-tag">An app asks over HTTP</span>
                <pre className="code">{`POST ${origin}/v1/checks
{ "requester": "G… or C…", "zone": 1,
  "place": "Plot 14, Admiralty Way",
  "question": "Is the roof on the building?",
  "fee": "20000000", "consent": true }

GET ${origin}/v1/results/<check_id>
{ "status": "final", "answer": "yes",
  "proof": { "tx": "…" } }`}</pre>
              </div>
              <div className="lp-code-card">
                <span className="lp-tag">A contract reads it on chain</span>
                <pre className="code">{`// Soroban, in your own contract
let landed = LandedClient::new(&env, &landed_id);

match landed.is_yes(&check_id) {
    Some(true)  => release_payment(&env),
    Some(false) => refund_buyer(&env),
    None        => {} // no answer yet
}`}</pre>
              </div>
            </div>
          </Reveal>
          <Reveal delay={90}>
            <div className="lp-code-card" style={{ marginTop: 16 }}>
              <span className="lp-tag">An AI agent pays with x402, in one request</span>
              <pre className="code">{`POST ${origin}/v1/agent/checks  { "question": "…", "place": "…", "zone": 1, "consent": true }
  <- 402  PAYMENT-REQUIRED: the price, as the stock x402 "exact" scheme on stellar:testnet

POST ${origin}/v1/agent/checks  + PAYMENT-SIGNATURE: a signed token transfer
  <- 200  { "check_id": "…", … }  PAYMENT-RESPONSE: the receipt

// Landed's gateway fronted the fee and named the agent as beneficiary,
// so a refund goes straight back to the agent on chain.`}</pre>
              <p className="small" style={{ marginTop: 12 }}><a className="text-action" href="#/agent">Try it as an agent, in your browser</a></p>
            </div>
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
                <span className="lp-stat-k">Checkers' deposits at stake</span>
                <span className="lp-stat-v num">{net && net !== "down" ? tok(net.deposits, code) : "—"}</span>
              </div>
              <div className="lp-stat">
                <span className="lp-stat-k">Checkers on duty</span>
                <span className="lp-stat-v num">{net && net !== "down" ? `${net.onDuty} of ${net.checkers}` : "—"}</span>
              </div>
            </div>
            {net === "down" && <p className="small lp-note">The Landed API is not reachable right now.</p>}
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
            <h2 id="stack-title" className="lp-h2">What runs here</h2>
            <p className="lp-sub">The contract, every transaction and every balance are real, on testnet. What is not real is said plainly: the seven automated checkers, the places they "visit" and the ID desk. A real person can be a checker from a phone.</p>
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
            <h2 id="final-title" className="lp-h2">Make a checker lie. Watch the truth land anyway.</h2>
            <div className="lp-cta lp-cta-center">
              {primaryCta}
              <a href="#/network" className="btn btn-secondary">See the network</a>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="lp-foot lp-wrap">
        <p className="caption">Landed is open source under Apache-2.0. A hackathon project on Stellar testnet; not audited.</p>
        <nav aria-label="Footer" className="lp-foot-links">
          <a href="#/ask">Ask</a>
          <a href="#/checker">Be a checker</a>
          <a href="#/network">Network</a>
          {info && <a href={info.contract_url} target="_blank" rel="noreferrer">Contract</a>}
          <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
        </nav>
      </footer>
    </div>
  );
}
