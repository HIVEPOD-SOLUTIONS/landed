import { useEffect, useState } from "react";
import { api, ApiFailure, type DemoInfo, type ProviderRow } from "./api";
import { Notice, Skeleton, naira, short, usd } from "./ui";

export function Providers({ info }: { info: DemoInfo | null }) {
  const [rows, setRows] = useState<ProviderRow[] | null>(null);
  const [totals, setTotals] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const code = info?.token.code ?? "tUSDC";

  useEffect(() => {
    let closed = false;
    const load = () =>
      api.providers().then(
        (r) => {
          if (closed) return;
          setRows(r.providers);
          setTotals(r.totals);
          setError(null);
        },
        (e) => !closed && setError(e instanceof ApiFailure ? e.message : "Cannot load providers."),
      );
    load();
    const t = setInterval(load, 4000);
    return () => {
      closed = true;
      clearInterval(t);
    };
  }, []);

  if (error && !rows) return <Notice kind="error">{error}</Notice>;
  if (!rows) return <div className="card"><Skeleton lines={4} /></div>;
  if (rows.length === 0) return <div className="card empty">No providers are registered yet.</div>;

  return (
    <>
      <section className="card" aria-labelledby="pv-h">
        <h2 id="pv-h">Providers</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Each provider keeps a deposit in the contract. It is reserved while a payout is live and is what pays the penalty if the provider misses its deadline. Read from the chain. The reliability score is computed from the contract's own counters (delivered, missed, disputes lost), starts at 50 and is shown as "New" until a provider has 5 jobs. It sets the sender fee and, for a Poor provider, raises the deposit it must reserve per payout to 120% (everyone else reserves 100%).
        </p>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Provider</th>
                <th>Agent</th>
                <th className="num">Deposit</th>
                <th className="num">Reserved</th>
                <th className="num">T-bill collateral</th>
                <th className="num">Reserve per payout</th>
                <th className="num">Reliability</th>
                <th className="num">Delivered</th>
                <th className="num">Missed</th>
                <th className="num">Disputes lost</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <div className="hint mono">{short(p.address)}</div>
                    <div className="hint">{naira(p.rate_kobo_per_usdc)} per 1 {code} (mock)</div>
                  </td>
                  <td>{p.online ? <span className="pill ok">✓ Running</span> : <span className="pill bad">✗ {p.agent_state}</span>}</td>
                  <td className="num">{p.onchain ? usd(p.onchain.deposit, code) : "–"}</td>
                  <td className="num">{p.onchain ? usd(p.onchain.reserved, code) : "–"}</td>
                  <td className="num">{p.onchain && p.onchain.tbillDeposit && p.onchain.tbillDeposit !== "0" ? `${usd(p.onchain.tbillDeposit, "mTBILL")} (reserved ${usd(p.onchain.tbillReserved, "mTBILL")})` : "–"}</td>
                  <td className="num" data-testid={`reserve-${p.id}`}>
                    {p.reserve_bps ? <>{p.reserve_bps / 100}%{p.reserve_bps > 10_000 && <div className="hint">raised: rated Poor</div>}</> : "–"}
                  </td>
                  <td className="num" data-testid={`reliability-${p.id}`}>
                    {p.reliability ? (
                      <>
                        <strong>{p.reliability.score}</strong>/100 <span className={`pill ${p.reliability.label === "Poor" ? "bad" : p.reliability.label === "New" ? "" : "ok"}`}>{p.reliability.label}</span>
                        <div className="hint">{p.reliability.jobs} job{p.reliability.jobs === 1 ? "" : "s"}</div>
                      </>
                    ) : "–"}
                  </td>
                  <td className="num">{p.onchain?.delivered ?? "–"}</td>
                  <td className="num">{p.onchain?.missed ?? "–"}</td>
                  <td className="num">{p.onchain?.disputesLost ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {totals && (
        <section className="card" aria-labelledby="ct-h">
          <h2 id="ct-h">Inside the contract</h2>
          <dl className="kv">
            <dt>Provider deposits</dt><dd>{usd(totals.deposits, code)}</dd>
            <dt>Held for live payouts</dt><dd>{usd(totals.activeFunds, code)}</dd>
            <dt>Penalties held for a backup</dt><dd>{usd(totals.heldPenalties, code)}</dd>
            <dt>Protocol fees</dt><dd>{usd(totals.protocolFees, code)}</dd>
            <dt>Insurance pool (not withdrawable in v1)</dt><dd>{usd(totals.insurance, code)}</dd>
            {totals.bonds && totals.bonds !== "0" && (<><dt>Dispute bonds held</dt><dd>{usd(totals.bonds, code)}</dd></>)}
            {totals.tbillDeposits && totals.tbillDeposits !== "0" && (<><dt>T-bill collateral</dt><dd>{usd(totals.tbillDeposits, "mTBILL")}</dd></>)}
            {totals.tbillInsurance && totals.tbillInsurance !== "0" && (<><dt>Insurance pool in T-bills</dt><dd>{usd(totals.tbillInsurance, "mTBILL")}</dd></>)}
          </dl>
          {info?.attestors && <p className="hint">Delivery receipts need <strong>{info.attestors.threshold} of {info.attestors.count}</strong> independent attestors to sign.</p>}
          {info?.tbill && <p className="hint">Collateral can be a mock tokenized T-bill ({info.tbill.code}), counted at {info.tbill.haircutBps / 100}% of its oracle price. The price feed is a mock.</p>}
          {info && (
            <p className="hint">
              <a href={info.contract_url} target="_blank" rel="noreferrer">Contract on Stellar Expert</a>
            </p>
          )}
        </section>
      )}
    </>
  );
}
