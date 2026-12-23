import { useEffect, useState } from "react";
import { api, type DemoInfo } from "./api";
import { Payout } from "./Payout";
import { Providers } from "./Providers";
import { Send } from "./Send";
import { Notice } from "./ui";

type Route = { name: "send" } | { name: "providers" } | { name: "payout"; id: string };

function parse(hash: string): Route {
  const m = /^#\/payout\/([0-9a-f]{64})$/.exec(hash);
  if (m) return { name: "payout", id: m[1]! };
  if (hash === "#/providers") return { name: "providers" };
  return { name: "send" };
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parse(location.hash));
  const [info, setInfo] = useState<DemoInfo | null>(null);
  const [infoError, setInfoError] = useState(false);
  const [lastPayout, setLastPayout] = useState<string | null>(() => {
    try {
      return localStorage.getItem("landed.lastPayout");
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    api.info().then(setInfo, () => setInfoError(true));
  }, []);

  const go = (hash: string) => {
    location.hash = hash;
  };
  const sent = (id: string) => {
    try {
      localStorage.setItem("landed.lastPayout", id);
    } catch {
      /* storage unavailable: fine */
    }
    setLastPayout(id);
    go(`#/payout/${id}`);
  };

  const current = route.name === "payout" ? "payout" : route.name;
  // A direct link to a payout should show its tab even in a fresh browser.
  const livePayout = route.name === "payout" ? route.id : lastPayout;
  const tab = (name: string, label: string, hash: string) => (
    <button aria-current={current === name ? "page" : undefined} onClick={() => go(hash)}>
      {label}
    </button>
  );

  return (
    <>
      <div className="banner" role="note">Testnet. Simulated bank. No real money.</div>
      <div className="shell">
        <header className="top">
          <div className="brand">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="8" fill="#0b5fff" />
              <path d="M9 22h14M16 8v10m0 0-4-4m4 4 4-4" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Fallback Pay
          </div>
          {info && <span className="pill">{info.network}</span>}
        </header>
        <p className="tagline">The provider failed. The payment didn't.</p>

        <nav className="tabs" aria-label="Sections">
          {tab("send", "Send", "#/send")}
          {livePayout ? tab("payout", "Live payout", `#/payout/${livePayout}`) : null}
          {tab("providers", "Providers", "#/providers")}
        </nav>

        <main>
          {infoError && <Notice kind="error">Cannot reach the Fallback Pay API. Start the demo with <code>npm run demo</code>.</Notice>}
          {route.name === "send" && <Send info={info} onSent={sent} />}
          {route.name === "providers" && <Providers info={info} />}
          {route.name === "payout" && <Payout id={route.id} info={info} />}
        </main>

        <footer className="foot">
          Fallback Pay is a hackathon demo on Stellar testnet. The bank and exchange rate are simulated, and the attestor and arbiter are trusted in this version.
          {info && (
            <>
              {" "}<a href={info.contract_url} target="_blank" rel="noreferrer">View the contract</a>.
            </>
          )}
        </footer>
      </div>
    </>
  );
}
