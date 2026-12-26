import { useEffect, useState, type ReactNode } from "react";
import { EXPLORER_ACCOUNT, EXPLORER_CONTRACT } from "@landed/shared-browser";
import { api, type Roles } from "./api";
import { deskCannot, deskCardBadge } from "./identity";
import { Badge, Notice, Skeleton, short } from "./ui";

/** A length of time in the unit a person would say it in. */
export function span(s: number): string {
  const unit = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (s < 120) return unit(s, "second");
  if (s < 2 * 3600) return unit(Math.round(s / 60), "minute");
  if (s < 2 * 86_400) return unit(Math.round(s / 3600), "hour");
  return unit(Math.round(s / 86_400), "day");
}

/** An address as a link to the explorer (a contract account has its own path there). */
function Addr({ a }: { a: string }) {
  return (
    <a className="mono" href={`${a.startsWith("C") ? EXPLORER_CONTRACT : EXPLORER_ACCOUNT}${a}`} target="_blank" rel="noreferrer" title={a}>
      {short(a)}
    </a>
  );
}

interface Card {
  id: string;
  name: string;
  /** Who holds it, or where to use it. */
  who: ReactNode;
  does: string;
  cannot: string;
}

/**
 * Every role in Landed on one page: who holds it in this demo, what it can do and what it cannot. Read-only. The copy is
 * the same as docs/TRUST.md; the addresses come from the contract and this server (GET /v1/roles).
 */
export function WhoRunsWhat() {
  const [roles, setRoles] = useState<Roles | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let closed = false;
    api.roles().then(
      (r) => !closed && setRoles(r),
      () => !closed && setFailed(true),
    );
    return () => {
      closed = true;
    };
  }, []);

  const here = <Badge tone="gold">Key on this server</Badge>;
  const unknown = <span className="small">Could not be read just now.</span>;

  const cards: Card[] = [
    {
      id: "requester",
      name: "Requester",
      who: (
        <span className="small">
          Anyone, from <a href="#/ask">Ask</a>. An AI agent is one too: <a href="#/agent">For agents</a>.
        </span>
      ),
      does: "Asks a yes/no question about a place and locks the fee. Signs with their own passkey, or an agent's own key.",
      cannot: "Choose the checkers, or be picked as a checker on their own check.",
    },
    {
      id: "checker",
      name: "Checker",
      who: (
        <span className="small">
          Anyone, from <a href="#/checker">Be a checker</a>.
        </span>
      ),
      does: "Goes to the place, takes a live photo, seals an answer and then opens it. Puts a stake at risk.",
      cannot: "See the other answer before opening their own, or answer a check they asked.",
    },
    {
      id: "owner",
      name: "Owner",
      who: !roles ? (
        failed ? unknown : null
      ) : roles.owner ? (
        <span className="actions">
          <Addr a={roles.owner.address} />
          {roles.owner.kind === "contract" ? <Badge tone="ok">Multisig account</Badge> : <Badge>Single key</Badge>}
          {roles.owner.held_here ? here : <Badge>Key held elsewhere</Badge>}
        </span>
      ) : (
        unknown
      ),
      does: `Pauses new checks, changes the rules for new checks, names the examiner, lifts a suspension, withdraws protocol fees and upgrades the code. ${
        roles?.upgrade.delay_seconds != null ? `An upgrade is announced first and waits ${span(roles.upgrade.delay_seconds)}${roles.upgrade.pending ? ". One is announced now" : ". None is announced now"}.` : "An upgrade is announced first and waits."
      }`,
      cannot: "Move a fee, a stake or a deposit. An upgrade can change any rule, which is why it must be announced on chain first.",
    },
    {
      id: "examiner",
      name: "Examiner",
      who: !roles ? (failed ? unknown : null) : roles.examiner ? (
        <span className="actions">
          <Addr a={roles.examiner.address} />
          {roles.examiner.held_here ? here : <Badge>Key held elsewhere</Badge>}
        </span>
      ) : (
        unknown
      ),
      does: "Asks hidden tests with a known answer, and opens the sealed answer after the check ends, which decides which checkers fail it. Try it from Ask, under Run a hidden test.",
      cannot: "Change a real check's result, or touch a deposit except through a test that was sealed before the check ran. One key is trusted in this version.",
    },
    {
      id: "desk",
      name: "ID desk",
      who: !roles ? (failed ? unknown : null) : (
        <span className="actions">
          <span className="mono" title={roles.desk.public_key}>{roles.desk.public_key.slice(0, 8)}…{roles.desk.public_key.slice(-6)}</span>
          <Badge tone={roles.desk.simulated ? "gold" : "ok"}>{deskCardBadge(roles.desk)}</Badge>
          {roles.desk.set_on_chain ? <Badge tone="ok">Set on the contract</Badge> : <Badge tone="warn">Not set on the contract</Badge>}
          {roles.desk.held_here ? here : <Badge>Key held elsewhere</Badge>}
        </span>
      ),
      does: "Signs that an identity belongs to one checker account until a date, and can withdraw an identity for good. Try it under Be a checker, in Become a checker.",
      cannot: deskCannot(roles?.desk),
    },
    {
      id: "guardian",
      name: "Guardian",
      who: (
        <span className="small">
          Anyone an account's owner names, in <a href="#/ask">Your account</a>. A guardian is itself a Landed passkey account, so a requester or a checker can be one.
        </span>
      ),
      does: "Approves a new passkey for a friend's account, from its own passkey, when the friend has lost every passkey and the recovery code. When enough of the friend's guardians have approved (the threshold the friend chose), a recovery starts and waits.",
      cannot: "Do anything else to the account or move its money. One guardian alone cannot start a recovery unless the friend set the threshold to one, and a passkey of the account can cancel what they start.",
    },
    {
      id: "keeper",
      name: "Keeper",
      who: !roles ? (failed ? unknown : null) : (
        <span className="actions">
          {roles.keepers.map((k) => (
            <Addr key={k} a={k} />
          ))}
          {here}
        </span>
      ),
      does: "Moves a check on once a deadline has passed, and releases the stakes when the hold period ends. Anyone can make those calls; the keeper makes them on time. Watch it on a live check after Make it stay away.",
      cannot: "Decide an answer, or move money in any way but the contract's own rules.",
    },
    {
      id: "sponsor",
      name: "Sponsor",
      who: !roles ? (failed ? unknown : null) : (
        <span className="actions">
          <Addr a={roles.sponsor} />
          {here}
        </span>
      ),
      does: "Pays the network fee for passkey accounts' transactions and for settling an x402 payment, so nobody needs XLM.",
      cannot: "Move anyone's money. It signs only calls the API built for the person's own action, and it can refuse to pay.",
    },
    {
      id: "gateway",
      name: "x402 gateway",
      who: !roles ? (failed ? unknown : null) : (
        <span className="actions">
          <Addr a={roles.gateway} />
          {here}
        </span>
      ),
      does: "Fronts the fee when an agent buys a check with x402, and names the agent as the beneficiary, so a refund goes straight back to the agent on chain.",
      cannot: "Take an agent's money except through the transfer the agent signed for exactly the price.",
    },
  ];

  return (
    <section className="panel stack-16" aria-labelledby="roles-h" data-testid="roles-panel">
      <div className="stack-8">
        <h2 id="roles-h" className="section-heading">Who runs what</h2>
        <p className="small">
          Every role in Landed: who holds it in this demo, what it can do, and what it cannot. Requesters and checkers are people. Guardians are accounts a person names for their own account. The owner, examiner and ID desk are named in the contract. The keepers, sponsor and gateway are accounts this server runs. Read from the contract and this server; nothing here changes anything.
        </p>
      </div>
      {failed && <Notice kind="warn">The addresses could not be loaded just now. The roles are described below.</Notice>}
      {!roles && !failed && <Skeleton lines={2} />}
      <div className="stack-16">
        {cards.map((c) => (
          <div key={c.id} className="stack-8" data-testid={`role-${c.id}`}>
            <div className="actions">
              <span className="row-title">{c.name}</span>
              {c.who}
            </div>
            <p className="small">{c.does}</p>
            <p className="caption">
              <strong>It cannot:</strong> {c.cannot.charAt(0).toLowerCase()}
              {c.cannot.slice(1)}
            </p>
          </div>
        ))}
      </div>
      <p className="caption">{roles && roles.desk.provider !== null ? "The simulated checkers, and an ID desk whose provider is a sandbox or a fake, are marked." : "The simulated parts of this demo (the checkers and the ID desk) are marked."} The keys marked "on this server" are throwaway testnet keys held by whoever runs this server; see docs/TRUST.md for what that means.</p>
    </section>
  );
}
