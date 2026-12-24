import { useEffect, useState, type ReactNode } from "react";
import { api, type DemoInfo } from "./api";
import { Payout } from "./Payout";
import { Providers } from "./Providers";
import { Send } from "./Send";
import { Notice } from "./ui";
import { ExternalIcon, LandedMark, NavIcon } from "./icons";
import { Auth } from "./Auth";
import { Landing } from "./Landing";
import { signOut, useSession } from "./session";
import "./landing.css";

type Route = { name: "home" } | { name: "signin" } | { name: "send" } | { name: "providers" } | { name: "payout"; id: string };

function parse(hash: string): Route {
  const m = /^#\/payout\/([0-9a-f]{64})$/.exec(hash);
  if (m) return { name: "payout", id: m[1]! };
  if (hash === "#/providers") return { name: "providers" };
  if (hash === "#/send") return { name: "send" };
  if (hash === "#/signin") return { name: "signin" };
  return { name: "home" };
}

const RAIL_KEY = "landed.sidebar.collapsed";

/** App frame from the Glassbox design system: sidebar (rail on desktop, drawer on phones), top bar, rounded content frame. */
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
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [drawer, setDrawer] = useState(false);
  const session = useSession();

  useEffect(() => {
    const on = () => {
      setRoute(parse(location.hash));
      setDrawer(false);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    api.info().then(setInfo, () => setInfoError(true));
  }, []);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [drawer]);

  function toggleRail() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(RAIL_KEY, next ? "1" : "0");
    } catch {
      /* storage unavailable: the rail just does not persist */
    }
  }

  const sent = (id: string) => {
    try {
      localStorage.setItem("landed.lastPayout", id);
    } catch {
      /* storage unavailable: fine */
    }
    setLastPayout(id);
    location.hash = `#/payout/${id}`;
  };

  // A direct link to a payout should show its entry even in a fresh browser.
  const livePayout = route.name === "payout" ? route.id : lastPayout;
  const link = (name: Route["name"], label: string, hash: string, icon: () => ReactNode) => (
    <a href={hash} className="side-link" aria-current={route.name === name ? "page" : undefined} title={label}>
      <span className="side-icon">{icon()}</span>
      <span className="side-text">{label}</span>
    </a>
  );
  const brand = (
    <a href="#/" className="brand">
      <span className="brand-mark" aria-hidden="true">
        <LandedMark size={16} />
      </span>
      Landed
    </a>
  );

  if (route.name === "home") return <Landing info={info} signedIn={session !== null} />;

  const wide = route.name === "providers" || route.name === "signin" || (route.name === "send" && !session);
  const page = (
    <main className={wide ? "col-wide" : "col"} key={route.name === "payout" ? route.id : route.name}>
      <div className="stack-24">
        {route.name === "send" && session && (
          <header className="stack-8">
            <h1 className="page-heading">Send money to a bank account</h1>
            <p className="support">The provider failed. The payment didn't. A backup provider takes over automatically if the first one misses its deadline.</p>
          </header>
        )}
        {(route.name === "signin" || (route.name === "send" && !session)) && (
          <header className="stack-8">
            <h1 className="page-heading">Sign in to Landed</h1>
            <p className="support">{route.name === "send" ? "Sign in with a passkey to send a payout." : "Landed uses passkeys instead of passwords."}</p>
          </header>
        )}
        {infoError && (
          <Notice kind="error">
            The Landed API is not reachable right now. Start it with <code>./landed start</code>.
          </Notice>
        )}
        {route.name === "signin" && (session ? <Notice kind="ok">You are signed in. <a href="#/send">Send a payout</a>.</Notice> : <Auth onDone={() => (location.hash = "#/send")} />)}
        {route.name === "send" && (session ? <Send info={info} session={session} onSent={sent} /> : <Auth />)}
        {route.name === "providers" && <Providers info={info} />}
        {route.name === "payout" && <Payout id={route.id} info={info} />}

        <footer className="footer caption">
          Landed is a hackathon demo on Stellar testnet. The bank and exchange rate are simulated, and the attestor and arbiter are trusted in this version.
          {info && (
            <>
              {" "}
              <a href={info.contract_url} target="_blank" rel="noreferrer">
                View the contract <ExternalIcon size={12} />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </>
          )}
        </footer>
      </div>
    </main>
  );

  // Signed out: no app sidebar. The same top bar as the landing page, and the page underneath.
  if (!session) {
    const onAuth = route.name === "signin" || route.name === "send";
    return (
      <div className="lp public">
        <header className="lp-nav scrolled">
          <div className="lp-wrap lp-nav-in">
            {brand}
            <nav aria-label="Main" className="lp-nav-links">
              <a href="#/">Home</a>
              <a href="#/providers" aria-current={route.name === "providers" ? "page" : undefined}>Providers</a>
            </nav>
            <div className="lp-nav-cta">
              <span className="env-pill banner public-pill" role="note" title="Stellar testnet. The bank and the exchange rate are simulated. No real money.">
                Testnet · simulated bank
              </span>
              {!onAuth && <a href="#/signin" className="btn btn-primary btn-compact">Sign in</a>}
            </div>
          </div>
        </header>
        {page}
      </div>
    );
  }

  return (
    <div className={`shell${collapsed ? " collapsed" : ""}${drawer ? " drawer-open" : ""}`}>
      <aside className="sidebar" id="sidebar" aria-label="Sidebar">
        <div className="drawer-head">
          {brand}
          <button type="button" className="icon-btn" onClick={() => setDrawer(false)} aria-label="Close menu">
            {NavIcon.close()}
          </button>
        </div>
        <div className="side-inner">
          <a href="#/" className="org" title="Landed">
            <span className="org-mark" aria-hidden="true">
              <LandedMark size={18} />
            </span>
            <span className="side-text org-text">
              <span className="org-name">Landed</span>
              <span className="org-id">{info?.network ?? "Payout network"}</span>
            </span>
          </a>
          <nav className="side-nav" aria-label="Main">
            {link("home", "Home", "#/", NavIcon.home)}
            {link("send", "Send", "#/send", NavIcon.send)}
            {livePayout ? link("payout", "Live payout", `#/payout/${livePayout}`, NavIcon.live) : null}
            {link("providers", "Providers", "#/providers", NavIcon.providers)}
          </nav>
          <div className="side-foot">
            {info && (
              <a href={info.contract_url} target="_blank" rel="noreferrer" className="side-link" title="Contract on Stellar Expert">
                <span className="side-icon">{NavIcon.contract()}</span>
                <span className="side-text">Contract</span>
              </a>
            )}
            {session && (
              <div className="account" title={session.account}>
                <span className="avatar" aria-hidden="true">{session.kind === "passkey" ? NavIcon.signin() : "D"}</span>
                <span className="side-text account-text">
                  <span className="account-name">{session.kind === "passkey" ? session.name : "Demo key"}</span>
                  <span className="account-role mono">{session.account.slice(0, 5)}…{session.account.slice(-4)}</span>
                </span>
                <button type="button" className="icon-btn account-out" onClick={() => { signOut(); location.hash = "#/"; }} aria-label="Sign out" title="Sign out">
                  {NavIcon.signout()}
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} aria-hidden="true" />}

      <div className="main-area">
        <header className="topbar">
          <button type="button" className="icon-btn rail-toggle" onClick={toggleRail} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-controls="sidebar" aria-expanded={!collapsed}>
            {NavIcon.panel()}
          </button>
          <button type="button" className="icon-btn drawer-toggle" onClick={() => setDrawer(true)} aria-label="Open menu" aria-controls="sidebar" aria-expanded={drawer}>
            {NavIcon.menu()}
          </button>
          <span className="topbar-brand">{brand}</span>
          <div className="topbar-right">
            <span className="env-pill banner" role="note" title="Stellar testnet. The bank and the exchange rate are simulated. No real money.">
              Testnet · simulated bank
            </span>
          </div>
        </header>

        <div className="frame">
          {page}
        </div>
      </div>
    </div>
  );
}
