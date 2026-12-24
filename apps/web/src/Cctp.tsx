import { useEffect, useRef, useState } from "react";
import { api, ApiFailure } from "./api";
import { burnOnArc, evmProvider, mintOnStellar, waitForAttestation, type Step } from "./cctp";
import { getWallet } from "./wallet";
import { Notice } from "./ui";

type Key = "prepare" | Step;
const STEPS: { key: Key; label: string }[] = [
  { key: "prepare", label: "Get your Stellar wallet ready (XLM and a USDC trustline)" },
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
      const wallet = getWallet();
      const prep = await api.walletPrepare(address);
      if (prep.needs_trustline && prep.xdr && prep.network_passphrase) await api.submit(wallet.sign(prep.xdr, prep.network_passphrase));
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

  return (
    <details open style={{ marginTop: 12 }} data-testid="cctp-card">
      <summary>Fund this wallet from another chain (Circle CCTP, from Arc Testnet)</summary>
      <p className="hint">
        Your own EVM wallet signs two transactions on Arc Testnet. Circle then attests the burn and the USDC is minted straight into this wallet ({address.slice(0, 6)}…{address.slice(-4)}). You need Arc Testnet USDC from{" "}
        <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">faucet.circle.com</a>. No private key is entered anywhere here.
      </p>
      <div className="actions" style={{ alignItems: "center" }}>
        <label htmlFor="cctp-amount">USDC to bring</label>
        <input id="cctp-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" style={{ width: 90 }} disabled={busy} />
        <button className="btn primary" type="button" onClick={start} disabled={busy} data-testid="cctp-start">
          {busy ? "Working…" : "Bridge from Arc"}
        </button>
      </div>
      {!provider && <Notice kind="warn">No EVM wallet found in this browser. Install MetaMask (or another EIP-1193 wallet) to use this, or use the command-line steps below.</Notice>}
      <ol className="hint" data-testid="cctp-steps" style={{ listStyle: "none", paddingLeft: 0 }}>
        {STEPS.map((s) => (
          <li key={s.key} data-step={s.key} data-state={done.includes(s.key) ? "done" : current === s.key && !error ? "running" : "waiting"}>
            {done.includes(s.key) ? "✓" : current === s.key && !error ? "…" : "·"} {s.label}
            {s.key === "approve" && links.approve && <> <a href={links.approve} target="_blank" rel="noreferrer">tx</a></>}
            {s.key === "burn" && links.burn && <> <a href={links.burn} target="_blank" rel="noreferrer">tx</a></>}
            {s.key === "attest" && current === "attest" && !done.includes("attest") && <> ({Math.round(waited / 1000)} s; standard transfers can take several minutes)</>}
            {s.key === "mint" && links.mint && <> <a href={links.mint} target="_blank" rel="noreferrer">tx</a></>}
          </li>
        ))}
      </ol>
      {finished && <Notice kind="ok">Done. The USDC is in your Stellar wallet.</Notice>}
      {error && (
        <Notice kind="error">
          <span data-testid="cctp-error">{error}</span>
          {pending && <> <button className="btn" type="button" onClick={resume} data-testid="cctp-resume">Resume from the burn</button></>}
        </Notice>
      )}
      {pending && !busy && !error && !finished && (
        <p className="hint">
          An earlier burn ({pending.burnHash.slice(0, 10)}…) has not been minted yet. <button className="btn" type="button" onClick={resume}>Finish it</button>
        </p>
      )}
      <details>
        <summary>Prefer the command line?</summary>
        <ol className="hint">
          {plan.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="hint">
          Hook data for your wallet: <code className="mono" style={{ wordBreak: "break-all" }}>{plan.hook_data}</code>
        </p>
        <ul className="hint">
          {plan.caveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>
    </details>
  );
}
