import { useEffect, useState } from "react";
import { api, ApiFailure, type DemoInfo, type ProviderRow } from "./api";
import { Badge, Notice, Row, Skeleton, naira, short, usd } from "./ui";
import { BlockIcon, CheckIcon, ClockIcon, ExternalIcon } from "./icons";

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
  if (!rows) return <div className="panel"><Skeleton lines={4} /></div>;
  if (rows.length === 0) return <div className="panel"><p className="empty">No providers are registered yet.</p></div>;

  return (
    <>
      <header className="stack-8">
        <h1 className="page-heading">Providers</h1>
        <p className="support">Read from the chain every few seconds.</p>
      </header>
      <section className="panel stack-16" aria-labelledby="pv-h">
        <h2 id="pv-h" className="section-heading">Deposits and reliability</h2>
        <p className="small">
          Each provider keeps a deposit in the contract. It is reserved while a payout is live and is what pays the penalty if the provider misses its deadline. Read from the chain. The reliability score is computed from the contract's own counters (delivered, missed, disputes lost), starts at 50 and is shown as "New" until a provider has 5 jobs. It sets the sender fee and, for a Poor provider, raises the deposit it must reserve per payout to 120% (everyone else reserves 100%).
        </p>
        <div className="table-wrap">
          <table className="table">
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
                    <div className="row-title">{p.name}</div>
                    <div className="mono" style={{ color: "var(--tx-1)" }}>{short(p.address)}</div>
                    <div className="caption" style={{ whiteSpace: "nowrap" }}>{naira(p.rate_kobo_per_usdc)} per 1 {code} (mock)</div>
                  </td>
                  <td>{p.online ? <Badge tone="ok" icon={<CheckIcon size={14} />}>Running</Badge> : <Badge tone="bad" icon={<BlockIcon size={14} />}>{p.agent_state}</Badge>}</td>
                  <td className="num">{p.onchain ? usd(p.onchain.deposit, code) : "–"}</td>
                  <td className="num">{p.onchain ? usd(p.onchain.reserved, code) : "–"}</td>
                  <td className="num">{p.onchain && p.onchain.tbillDeposit && p.onchain.tbillDeposit !== "0" ? `${usd(p.onchain.tbillDeposit, "mTBILL")} (reserved ${usd(p.onchain.tbillReserved, "mTBILL")})` : "–"}</td>
                  <td className="num" data-testid={`reserve-${p.id}`}>
                    {p.reserve_bps ? <>{p.reserve_bps / 100}%{p.reserve_bps > 10_000 && <div className="caption" style={{ color: "var(--amber)" }}>raised: rated Poor</div>}</> : "–"}
                  </td>
                  <td className="num" data-testid={`reliability-${p.id}`}>
                    {p.reliability ? (
                      <>
                        <strong>{p.reliability.score}</strong>/100{" "}
                        <Badge tone={p.reliability.label === "Poor" ? "bad" : p.reliability.label === "New" ? "quiet" : p.reliability.label === "Fair" ? "warn" : "ok"} icon={p.reliability.label === "Poor" ? <BlockIcon size={14} /> : p.reliability.label === "New" ? <ClockIcon size={14} /> : <CheckIcon size={14} />}>
                          {p.reliability.label}
                        </Badge>
                        <div className="caption">{p.reliability.jobs} job{p.reliability.jobs === 1 ? "" : "s"}</div>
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
        <section className="panel stack-16" aria-labelledby="ct-h">
          <h2 id="ct-h" className="section-heading">Inside the contract</h2>
          <dl className="rows">
            <Row label="Provider deposits">{usd(totals.deposits, code)}</Row>
            <Row label="Held for live payouts">{usd(totals.activeFunds, code)}</Row>
            <Row label="Penalties held for a backup">{usd(totals.heldPenalties, code)}</Row>
            <Row label="Protocol fees">{usd(totals.protocolFees, code)}</Row>
            <Row label="Insurance pool (not withdrawable in v1)">{usd(totals.insurance, code)}</Row>
            {totals.bonds && totals.bonds !== "0" && <Row label="Dispute bonds held">{usd(totals.bonds, code)}</Row>}
            {totals.tbillDeposits && totals.tbillDeposits !== "0" && <Row label="T-bill collateral">{usd(totals.tbillDeposits, "mTBILL")}</Row>}
            {totals.tbillInsurance && totals.tbillInsurance !== "0" && <Row label="Insurance pool in T-bills">{usd(totals.tbillInsurance, "mTBILL")}</Row>}
          </dl>
          {info?.attestors && <p className="small">Delivery receipts need <strong>{info.attestors.threshold} of {info.attestors.count}</strong> independent attestors to sign.</p>}
          {info?.tbill && <p className="small">Collateral can be a mock tokenized T-bill ({info.tbill.code}), counted at {info.tbill.haircutBps / 100}% of its oracle price. The price feed is a mock.</p>}
          {info && (
            <a className="text-action" href={info.contract_url} target="_blank" rel="noreferrer">
              Contract on Stellar Expert <ExternalIcon size={14} />
            </a>
          )}
        </section>
      )}
    </>
  );
}
