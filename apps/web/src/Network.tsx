import { useEffect, useState } from "react";
import { api, ApiFailure, type CheckerRow, type Info } from "./api";
import { Badge, Notice, Row, Skeleton, mmss, short, tok } from "./ui";
import { BlockIcon, CheckIcon, ClockIcon, ExternalIcon } from "./icons";
import { WhoRunsWhat } from "./WhoRunsWhat";

type Data = Awaited<ReturnType<typeof api.checkers>>;

const pct = (bps: number): string => `${bps / 100}%`;

/** Who the checkers are, how reliable they have been, what the contract holds, and the rules. All read from the chain. */
/** Seats for checkers on duty in one zone: `ZONE_CAP` in the contract. */
const ZONE_SEATS = 24;

export function Network({ info }: { info: Info | null }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const code = info?.token.code ?? "tUSDC";

  useEffect(() => {
    let closed = false;
    const load = () =>
      api.checkers().then(
        (r) => {
          if (closed) return;
          setData(r);
          setError(null);
        },
        (e) => !closed && setError(e instanceof ApiFailure ? e.message : "The checkers could not be loaded."),
      );
    load();
    const t = setInterval(load, 5000);
    return () => {
      closed = true;
      clearInterval(t);
    };
  }, []);

  if (error && !data) return <Notice kind="error">{error}</Notice>;
  if (!data) return <div className="panel"><Skeleton lines={4} /></div>;
  const { checkers, totals, rules } = data;

  return (
    <>
      <header className="stack-8">
        <h1 className="page-heading">The network</h1>
        <p className="support">Read from the contract every few seconds. Below the checkers: who runs the contract, the examiner, the ID desk, the keepers and the sponsor.</p>
      </header>

      {data.zones.map((z) => {
        const rows = checkers.filter((c) => c.zone === z.id);
        return (
          <section key={z.id} className="panel stack-16" aria-labelledby={`zone-${z.id}`}>
            <div className="stack-8">
              <h2 id={`zone-${z.id}`} className="section-heading">{z.name}</h2>
              <p className="small">{z.note}</p>
            </div>
            {rows.length === 0 ? (
              <p className="empty">Nobody is registered here yet. A check needs two checkers.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Checker</th>
                      <th>Duty</th>
                      <th className="num">Deposit</th>
                      <th className="num">Reserved</th>
                      <th className="num">Reliability</th>
                      <th className="num">Right</th>
                      <th className="num">Wrong</th>
                      <th className="num">Missed</th>
                      <th className="num">Tests failed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <CheckerLine key={c.address} c={c} code={code} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}

      <WhoRunsWhat />

      <section className="panel stack-16" aria-labelledby="rep-h">
        <h2 id="rep-h" className="section-heading">How reliability is worked out</h2>
        <p className="small">
          The contract keeps five counters for each checker: answers that matched the result, answers that lost, checks missed, and hidden tests passed and failed. The score is 100 x (right + 1) / (right + wrong + missed + 2 x failed tests + 2). It starts at 50 and shows as New until 5 checks. It moves no money: it is here so people can see a checker's record. Three failed hidden tests suspend a checker.
        </p>
      </section>

      {totals && (
        <section className="panel stack-16" aria-labelledby="ct-h">
          <h2 id="ct-h" className="section-heading">Inside the contract</h2>
          <dl className="rows">
            <Row label="Checkers' deposits">{tok(totals.deposits, code)}</Row>
            <Row label="Fees locked in live checks">{tok(totals.activeFees, code)}</Row>
            <Row label="Penalties held in live checks">{tok(totals.held, code)}</Row>
            <Row label="Protocol fees">{tok(totals.protocolFees, code)}</Row>
            <Row label="Insurance pool (from failed hidden tests; not withdrawable in v1)">{tok(totals.insurance, code)}</Row>
            {totals.claimable !== "0" && <Row label="Waiting to be claimed">{tok(totals.claimable, code)}</Row>}
          </dl>
          <p className="caption">Every token the contract holds is in exactly one of these lines.</p>
          <a className="text-action" href={data.contract_url} target="_blank" rel="noreferrer">
            Contract on Stellar Expert <ExternalIcon size={14} />
          </a>
        </section>
      )}

      <section className="panel stack-16" aria-labelledby="rules-h">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <h2 id="rules-h" className="section-heading">The money rules</h2>
          <Badge tone="gold">Test timing</Badge>
        </div>
        <dl className="rows">
          <Row label="Fee for one check">{tok(rules.minFee, "")}to {tok(rules.maxFee, code)}</Row>
          <Row label="Stake reserved from each checker">{rules.stakeMultiple} x the fee</Row>
          <Row label="Landed's cut, when an answer is reached">{pct(rules.protocolFeeBps)} of the fee</Row>
          <Row label="A wrong answer, or a sealed answer never opened">{pct(rules.wrongBps)} of the stake<span className="row-note">paid to the two checkers who were right</span></Row>
          <Row label="Not showing up">{pct(rules.noShowBps)} of the stake<span className="row-note">paid to the two checkers who were right</span></Row>
          <Row label="Failing a hidden test">{pct(rules.testFailBps)} of the stake<span className="row-note">to the insurance pool</span></Row>
          <Row label="Time to seal, to open, and for an extra answer">{mmss(Number(rules.sealWindow))} · {mmss(Number(rules.revealWindow))} · {mmss(Number(rules.decideWindow))}</Row>
          <Row label="Stakes held after the answer">{mmss(Number(rules.holdPeriod))}<span className="row-note">so a hidden test can still be opened</span></Row>
          <Row label="Most checkers on one check">{rules.maxCheckers}</Row>
        </dl>
        <p className="caption">If no answer can be reached, the requester gets the fee back plus every penalty. A rule change applies to new checks only.</p>
        <p className="caption">A checker who misses a check is also taken off duty, and comes back when it chooses to. The contract picks only among checkers on duty, and a zone has room for {ZONE_SEATS} of them.</p>
      </section>
    </>
  );
}

function CheckerLine({ c, code }: { c: CheckerRow; code: string }) {
  const r = c.reliability;
  const tone = r.label === "Poor" ? "bad" : r.label === "Fair" ? "warn" : r.label === "Good" ? "ok" : "quiet";
  return (
    <tr data-testid={`checker-${c.simulated_id ?? c.address}`}>
      <td>
        <div className="row-title">{c.simulated ? c.name.replace(/ \((?:simulated|automated)\)$/, "") : "A person"}</div>
        <div className="mono" style={{ color: "var(--tx-1)" }} title={c.address}>{short(c.address)}</div>
        {c.simulated ? <Badge tone="gold">Automated</Badge> : <Badge tone="blue">{c.address.startsWith("C") ? "Passkey account" : "Account"}</Badge>}
      </td>
      <td>
        {c.suspended ? (
          <Badge tone="bad" icon={<BlockIcon size={14} />}>Suspended</Badge>
        ) : c.simulated && c.online === false ? (
          <Badge tone="bad" icon={<BlockIcon size={14} />}>Not running</Badge>
        ) : c.available ? (
          <Badge tone="ok" icon={<CheckIcon size={14} />}>On duty</Badge>
        ) : (
          <Badge icon={<ClockIcon size={14} />}>Off duty</Badge>
        )}
        {c.off_duty_after_missing && <div className="caption" style={{ marginTop: 4 }}>missed <a href={`#/check/${c.off_duty_after_missing}`}>a check</a></div>}
      </td>
      <td className="num">{tok(c.deposit, code)}</td>
      <td className="num">{tok(c.reserved, code)}</td>
      <td className="num" data-testid={`reliability-${c.simulated_id ?? c.address}`}>
        <strong>{r.score}</strong>/100 <Badge tone={tone}>{r.label}</Badge>
      </td>
      <td className="num">{c.right}</td>
      <td className="num">{c.wrong}</td>
      <td className="num">{c.noShows}</td>
      <td className="num">{c.testsFailed}</td>
    </tr>
  );
}
