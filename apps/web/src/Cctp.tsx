import { useEffect, useRef, useState } from "react";
import { api, ApiFailure } from "./api";
import { burnOnArc, evmProvider, mintOnStellar, waitForAttestation, type Step } from "./cctp";
import { getWallet } from "./wallet";
import { Busy, Notice } from "./ui";
import { CheckIcon, ChevronDownIcon, DotIcon, ExternalIcon } from "./icons";

type Key = "prepare" | Step;
const STEPS: { key: Key; label: string }[] = [
  { key: "prepare", label: "Get your Stellar account ready" },
  { key: "wallet", label: "Connect your EVM wallet" },
  { key: "network", label: "Switch to Arc Testnet" },
  { key: "approve", label: "Approve USDC (confirm in your wallet)" },
  { key: "burn", label: "Burn USDC on Arc (confirm in your wallet)" },
  { key: "attest", label: "Wait for Circle to attest the burn" },
  { key: "mint", label: "Mint and forward on Stellar" },
];
const PENDING_KEY = "landed.cctp.pending.v1";

interface Pending {
  burnHash: string;
  recipient: string;
}
const loadPending = (): Pending | null => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null") as Pending | null;
  } catch {
    return null;
  }
};
const savePending = (p: Pending | null) => {
  try {
    if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* private window: the burn hash is still shown on screen */
  }
};

/**
 * Fund this wallet from Arc Testnet with Circle CCTP, from the browser. Shown only on the
 * Circle-USDC instance (the self-issued demo token cannot be minted by Circle).
 */
export function CctpCard({ address, onDone }: { address: string; onDone?: () => void }) {
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof api.cctpPlan>> | null>(null);
  const [amount, setAmount] = useState("5");
  const [current, setCurrent] = useState<Key | null>(null);
  const [done, setDone] = useState<Key[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<{ approve?: string; burn?: string; mint?: string }>({});
  const [waited, setWaited] = useState(0);
  const [finished, setFinished] = useState(false);
  const [pending, setPending] = useState<Pending | null>(loadPending);
  const busy = current !== null && !finished && !error;
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    api.cctpPlan(address).then(setPlan, () => setPlan(null));
  }, [address]);
  useEffect(() => () => abort.current?.abort(), []);

  if (!plan?.applies) return null;
  const provider = evmProvider();

  const mark = (k: Key) => setDone((d) => (d.includes(k) ? d : [...d, k]));
  const fail = (e: unknown) => setError(e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : "Something went wrong.");

  async function finishFrom(burnHash: string) {
    setCurrent("attest");
    abort.current = new AbortController();
    const att = await waitForAttestation(burnHash, { signal: abort.current.signal, onTick: setWaited });
    mark("attest");
    setCurrent("mint");
    const minted = await mintOnStellar(att.message, att.attestation);
    setLinks((l) => ({ ...l, mint: minted.explorer_url }));
    mark("mint");
    savePending(null);
    setPending(null);
    setFinished(true);
    onDone?.();
  }

  async function start() {
    setError(null);
    setDone([]);
    setLinks({});
    setFinished(false);
    setWaited(0);
    try {
      setCurrent("prepare");
      // A passkey account (C...) holds USDC without a trustline; a classic key needs one.
      if (address.startsWith("G")) {
        const wallet = getWallet();
        const prep = await api.walletPrepare(address);
        if (prep.needs_trustline && prep.xdr && prep.network_passphrase) await api.submit(wallet.sign(prep.xdr, prep.network_passphrase));
      }
      mark("prepare");
      if (!provider) throw new Error("No EVM wallet found in this browser. Install one (for example MetaMask), or use the command-line steps below.");
      const burn = await burnOnArc(provider, amount, address, (s) => {
        setCurrent(s);
        // each step starts when the previous one finished
        setDone((d) => [...new Set<Key>([...d, ...STEPS.map((x) => x.key).slice(0, STEPS.findIndex((x) => x.key === s))])]);
      });
      setLinks({ approve: burn.explorer(burn.approveHash), burn: burn.explorer(burn.burnHash) });
      mark("approve");
      mark("burn");
      const p = { burnHash: burn.burnHash, recipient: address };
      savePending(p);
      setPending(p);
      await finishFrom(burn.burnHash);
    } catch (e) {
      fail(e);
    }
  }

  async function resume() {
    if (!pending) return;
    setError(null);
    setFinished(false);
    setDone(["prepare", "wallet", "network", "approve", "burn"]);
    try {
      await finishFrom(pending.burnHash);
    } catch (e) {
      fail(e);
    }
  }

  const tx = (href?: string) =>
    href ? (
      <>
        {" "}
        <a href={href} target="_blank" rel="noreferrer">tx <ExternalIcon size={11} /></a>
      </>
    ) : null;

  return (
    <details open className="inset" data-testid="cctp-card">
      <summary><span className="chev"><ChevronDownIcon size={14} /></span>Fund this wallet from another chain (Circle CCTP, from Arc Testnet)</summary>
      <div className="stack-12" style={{ marginTop: 4 }}>
        <p className="caption">
          Your own EVM wallet signs two transactions on Arc Testnet. Circle then attests the burn and the USDC is minted straight into your account (<span className="mono">{address.slice(0, 6)}…{address.slice(-4)}</span>). You need Arc Testnet USDC from{" "}
          <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">faucet.circle.com</a>. No private key is entered anywhere here.
        </p>
        <div className="field-row" style={{ alignItems: "end" }}>
          <label className="field" htmlFor="cctp-amount">
            <span className="label">USDC to bring</span>
            <input id="cctp-amount" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" disabled={busy} />
          </label>
          <button className="btn btn-primary" type="button" onClick={start} disabled={busy} aria-busy={busy} data-testid="cctp-start" style={{ minHeight: 42 }}>
            {busy ? <Busy label="Working…" /> : "Bridge from Arc"}
          </button>
        </div>
        {!provider && <Notice kind="warn">No EVM wallet found in this browser. Install MetaMask (or another EIP-1193 wallet) to use this, or use the command-line steps below.</Notice>}
        <ol className="steps" data-testid="cctp-steps">
          {STEPS.map((s) => {
            const state = done.includes(s.key) ? "done" : current === s.key && !error ? "running" : "waiting";
            return (
              <li key={s.key} data-step={s.key} data-state={state}>
                <span className="step-mark" aria-hidden="true">
                  {state === "done" ? <CheckIcon size={14} /> : state === "running" ? <span className="spinner" /> : <DotIcon size={14} />}
                </span>
                <span>
                  <span className="sr-only">{state === "done" ? "Done: " : state === "running" ? "In progress: " : "Waiting: "}</span>
                  {s.label}
                  {s.key === "approve" && tx(links.approve)}
                  {s.key === "burn" && tx(links.burn)}
                  {s.key === "attest" && current === "attest" && !done.includes("attest") && <span className="caption"> ({Math.round(waited / 1000)} s; standard transfers can take several minutes)</span>}
                  {s.key === "mint" && tx(links.mint)}
                </span>
              </li>
            );
          })}
        </ol>
        {finished && <Notice kind="ok">Done. The USDC is in your Stellar wallet.</Notice>}
        {error && (
          <Notice kind="error">
            <div className="stack-8">
              <span data-testid="cctp-error">{error}</span>
              {pending && (
                <div>
                  <button className="btn btn-secondary btn-compact" type="button" onClick={resume} data-testid="cctp-resume">Resume from the burn</button>
                </div>
              )}
            </div>
          </Notice>
        )}
        {pending && !busy && !error && !finished && (
          <Notice kind="warn">
            <div className="stack-8">
              <span>An earlier burn (<span className="mono">{pending.burnHash.slice(0, 10)}…</span>) has not been minted yet.</span>
              <div>
                <button className="btn btn-secondary btn-compact" type="button" onClick={resume}>Finish it</button>
              </div>
            </div>
          </Notice>
        )}
        <details>
          <summary><span className="chev"><ChevronDownIcon size={14} /></span>Prefer the command line?</summary>
          <div className="stack-12" style={{ marginTop: 4 }}>
            <ol className="list-plain">
              {plan.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <div className="stack-8">
              <span className="label">Hook data for your wallet</span>
              <p className="code">{plan.hook_data}</p>
            </div>
            <ul className="list-plain">
              {plan.caveats.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        </details>
      </div>
    </details>
  );
}
