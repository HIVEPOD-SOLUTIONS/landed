import { useEffect, useState, type ReactNode } from "react";
import { api, type Info } from "./api";
import { loadUntilItWorks } from "./retry";
import { Agent } from "./Agent";
import { Ask } from "./Ask";
import { Check } from "./Check";
import { Checker } from "./Checker";
import { Network } from "./Network";
import { Bell } from "./Bell";
import { useInbox } from "./inbox";
import { NotificationsPage } from "./NotificationsPage";
import PhoneCheck from "./PhoneCheck";
import { Notice } from "./ui";
import { ExternalIcon, LandedMark, NavIcon } from "./icons";
import { Auth } from "./Auth";
import { HelpFriend } from "./HelpFriend";
import { Landing } from "./Landing";
import { signOut, useSession } from "./session";
import "./landing.css";

type Route = { name: "home" } | { name: "signin" } | { name: "ask" } | { name: "checker" } | { name: "network" } | { name: "phone-check" } | { name: "agent" } | { name: "notifications" } | { name: "help"; request: string } | { name: "check"; id: string };

function parse(hash: string): Route {
  const m = /^#\/check\/([0-9a-f]{64})$/.exec(hash);
  if (m) return { name: "check", id: m[1]! };
  if (hash === "#/network") return { name: "network" };
  if (hash === "#/ask") return { name: "ask" };
  if (hash === "#/checker") return { name: "checker" };
  if (hash === "#/signin") return { name: "signin" };
  if (hash === "#/phone-check") return { name: "phone-check" };
  if (hash === "#/agent") return { name: "agent" };
  if (hash === "#/notifications") return { name: "notifications" };
  // A guardian's page. The help request a friend sent may ride along in the address: #/help/<the request, encoded>.
  const help = /^#\/help(?:\/(.*))?$/.exec(hash);
  if (help) {
    let request = "";
    try {
      request = decodeURIComponent(help[1] ?? "");
    } catch {
      request = help[1] ?? "";
    }
    return { name: "help", request };
  }
  return { name: "home" };
}

const RAIL_KEY = "landed.sidebar.collapsed";

/** App frame from the Glassbox design system: sidebar (rail on desktop, drawer on phones), top bar, rounded content frame. */
export function App() {
  const [route, setRoute] = useState<Route>(() => parse(location.hash));
  const [info, setInfo] = useState<Info | null>(null);
  const [infoError, setInfoError] = useState(false);
  const [lastCheck, setLastCheck] = useState<string | null>(() => {
    try {
      return localStorage.getItem("landed.lastCheck");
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
  const inbox = useInbox(session?.account ?? null);

  useEffect(() => {
    const on = () => {
      setRoute(parse(location.hash));
      setDrawer(false);
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  // Most pages need /v1/info. If it fails (the API is starting, or its own call to Stellar failed for a moment), keep
  // trying by itself, and try at once when the tab comes back or the network does.
  useEffect(() => {
    const loader = loadUntilItWorks({
      load: () => api.info(),
      onValue: (i) => {
        setInfo(i);
        setInfoError(false);
      },
      onFail: () => setInfoError(true),
    });
    const again = () => {
      if (document.visibilityState === "visible") loader.retryNow();
    };
    addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      loader.stop();
      removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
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

  const asked = (id: string) => {
    try {
      localStorage.setItem("landed.lastCheck", id);
    } catch {
      /* storage unavailable: fine */
    }
    setLastCheck(id);
    location.hash = `#/check/${id}`;
  };

  // A direct link to a check should show its entry even in a fresh browser.
  const liveCheck = route.name === "check" ? route.id : lastCheck;
  const link = (name: Route["name"], label: string, hash: string, icon: () => ReactNode, count = 0) => (
    <a href={hash} className="side-link" aria-current={route.name === name ? "page" : undefined} title={label}>
      <span className="side-icon">{icon()}</span>
      <span className="side-text">{label}</span>
      {count > 0 && (
        <span className="side-count" aria-label={`${count} unread`}>
          {count > 9 ? "9+" : count}
        </span>
      )}
    </a>
  );
  const brand = (
    <a href="#/" className="brand">
      <span className="brand-mark" aria-hidden="true">
        <LandedMark size={16} />
      </span>
      <span className="brand-word">Landed</span>
    </a>
  );

  if (route.name === "home") return <Landing info={info} signedIn={session !== null} />;

  const needsAccount = route.name === "ask" || route.name === "checker" || route.name === "notifications" || route.name === "help";
  const wide = route.name === "network" || route.name === "signin" || (needsAccount && !session);
  const page = (
    <main className={wide ? "col-wide" : "col"} key={route.name === "check" ? route.id : route.name}>
      <div className="stack-24">
        {route.name === "ask" && session && (
          <header className="stack-8">
            <h1 className="page-heading">Ask about a place</h1>
            <p className="support">Two independent checkers with money at stake go and look. The answer is saved on Stellar.</p>
          </header>
        )}
        {route.name === "checker" && session && (
          <header className="stack-8">
            <h1 className="page-heading">Be a checker</h1>
            <p className="support">Go to a place, take a live photo, answer one yes/no question, get paid.</p>
          </header>
        )}
        {route.name === "agent" && (
          <header className="stack-8">
            <h1 className="page-heading">Buy a check as an agent</h1>
            <p className="support">An AI agent buys a check with one web request and pays with x402. No passkey and no account on Landed. Watch each step.</p>
          </header>
        )}
        {route.name === "notifications" && session && (
          <header className="stack-8">
            <h1 className="page-heading">Notifications</h1>
            <p className="support">What happened on your checks. Turn on alerts below to hear about it when this page is closed.</p>
          </header>
        )}
        {route.name === "help" && session && (
          <header className="stack-8">
            <h1 className="page-heading">Help a friend recover</h1>
            <p className="support">You are one of their guardians. Approve only what they told you, themselves, is theirs.</p>
          </header>
        )}
        {(route.name === "signin" || (needsAccount && !session)) && (
          <header className="stack-8">
            <h1 className="page-heading">Sign in to Landed</h1>
            <p className="support">{route.name === "ask" ? "Sign in with a passkey to ask a question." : route.name === "checker" ? "Sign in with a passkey to be a checker." : route.name === "notifications" ? "Sign in with a passkey to see your notifications." : route.name === "help" ? "Sign in with your passkey to help a friend recover their account." : "Landed uses passkeys instead of passwords."}</p>
          </header>
        )}
        {infoError && (
          <Notice kind="error">
            The Landed API is not reachable right now. This page keeps trying by itself. If you run Landed yourself, start it with <code>./landed start</code>.
          </Notice>
        )}
        {route.name === "signin" && (session ? <Notice kind="ok">You are signed in. <a href="#/ask">Ask a question</a> or <a href="#/checker">be a checker</a>.</Notice> : <Auth onDone={() => (location.hash = "#/ask")} />)}
        {route.name === "ask" && (session ? <Ask info={info} session={session} onAsked={asked} /> : <Auth />)}
        {route.name === "checker" && (session ? <Checker info={info} session={session} /> : <Auth />)}
        {route.name === "notifications" && (session ? <NotificationsPage info={info} session={session} /> : <Auth />)}
        {route.name === "help" && (session ? <HelpFriend session={session} initial={route.request} /> : <Auth />)}
        {route.name === "network" && <Network info={info} />}
        {route.name === "phone-check" && <PhoneCheck />}
        {route.name === "agent" && <Agent info={info} onBought={asked} />}
        {route.name === "check" && <Check id={route.id} info={info} />}

        <footer className="footer caption">
          Landed runs on Stellar testnet with a test token. Its checkers here are automated programs, not people, and the examiner is trusted in this version. <a href="#/network">Who runs what</a>.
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
    const onAuth = route.name === "signin" || needsAccount;
    return (
      <div className="lp public">
        <header className="lp-nav scrolled">
          <div className="lp-wrap lp-nav-in">
            {brand}
            <nav aria-label="Main" className="lp-nav-links">
              <a href="#/">Home</a>
              <a href="#/network" aria-current={route.name === "network" ? "page" : undefined}>Network</a>
              <a href="#/agent" aria-current={route.name === "agent" ? "page" : undefined}>For agents</a>
            </nav>
            <div className="lp-nav-cta">
              <span className="env-pill banner public-pill" role="note" title="Stellar testnet. The checkers here are automated programs. No real money.">
                Testnet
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
              <span className="org-id">{info?.network ?? "Check network"}</span>
            </span>
          </a>
          <nav className="side-nav" aria-label="Main">
            {link("home", "Home", "#/", NavIcon.home)}
            {link("ask", "Ask", "#/ask", NavIcon.ask)}
            {liveCheck ? link("check", "Live check", `#/check/${liveCheck}`, NavIcon.live) : null}
            {link("checker", "Be a checker", "#/checker", NavIcon.checker)}
            {link("notifications", "Notifications", "#/notifications", NavIcon.bell, inbox.unread)}
            {link("network", "Network", "#/network", NavIcon.network)}
            {link("agent", "For agents", "#/agent", NavIcon.agent)}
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
                  <span className="account-name">{session.kind === "passkey" ? session.name : "Browser key"}</span>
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
            {session && <Bell account={session.account} />}
            <span className="env-pill banner" role="note" title="Stellar testnet. The checkers here are automated programs. No real money.">
              Testnet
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
