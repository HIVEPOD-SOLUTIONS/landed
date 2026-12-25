import { useEffect, useState, type ReactNode } from "react";
import { formatUnits } from "@landed/shared-browser";
import { AlertIcon, BlockIcon, CheckIcon, ClockIcon, InfoIcon, LockIcon, RefreshIcon, UndoIcon } from "./icons";

/** Ticks once a second so countdowns stay live. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** Base units -> "2.00 tUSDC". */
export const tok = (v: string | bigint | undefined | null, code = "tUSDC"): string => (v === undefined || v === null ? "–" : `${formatUnits(BigInt(v))} ${code}`);

export const mmss = (s: number): string => {
  const n = Math.max(0, Math.floor(s));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
};

/** Hero amount: the figure large, the decimals as the smaller grey fraction (design system: hero only). */
export function HeroAmount({ value, label, testId }: { value: string; label?: string; testId?: string }) {
  const m = /^(.*?)(\.\d+)(.*)$/.exec(value);
  return (
    <div className="hero">
      {label && <span className="label">{label}</span>}
      <div className="hero-amount" data-testid={testId}>
        {m ? (
          <>
            {m[1]}
            <span className="fraction">{m[2]}{m[3]}</span>
          </>
        ) : (
          value
        )}
      </div>
    </div>
  );
}

const NOTICE_ICON = { info: InfoIcon, ok: CheckIcon, warn: AlertIcon, error: BlockIcon } as const;

export function Notice({ kind, children }: { kind: "error" | "info" | "ok" | "warn"; children: ReactNode }) {
  const Icon = NOTICE_ICON[kind];
  return (
    <div className={`notice${kind === "info" ? "" : ` notice-${kind}`}`} role={kind === "error" ? "alert" : "status"}>
      <Icon size={16} />
      <div className="notice-body">{children}</div>
    </div>
  );
}

type Tone = "ok" | "warn" | "bad" | "blue" | "gold" | "quiet";

/** Badge: always a word and an icon; colour only reinforces it. */
export function Badge({ tone = "quiet", icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={`badge${tone === "quiet" ? "" : ` badge-${tone}`}`}>
      {icon}
      {children}
    </span>
  );
}

/** A check's status as a badge. Sage done, amber needs attention, blue in progress. */
export function StatusPill({ status, answer }: { status: string; answer?: "yes" | "no" | null }) {
  const map: Record<string, [Tone, ReactNode, string]> = {
    Draft: ["quiet", <ClockIcon size={14} />, "Not signed yet"],
    Sealing: ["blue", <RefreshIcon size={14} />, "Checkers on their way"],
    Revealing: ["blue", <RefreshIcon size={14} />, "Opening the answers"],
    Deciding: ["warn", <AlertIcon size={14} />, "One more checker deciding"],
    Final: ["ok", <CheckIcon size={14} />, answer ? `Answer: ${answer}` : "Answered"],
    Refunded: ["warn", <UndoIcon size={14} />, "No answer, refunded"],
  };
  const [tone, icon, label] = map[status] ?? ["quiet", <InfoIcon size={14} />, status];
  return (
    <Badge tone={tone} icon={icon}>
      {label}
    </Badge>
  );
}

/**
 * What one checker has done on a check, as a status line (an icon and words). Once the check has an
 * answer, `outcome` says whether this checker's answer matched it.
 */
export function SlotStatus({ state, answer, sealedRound, hid, outcome }: { state: string; answer: "yes" | "no" | null; sealedRound: boolean; hid?: boolean; outcome?: "matched" | "lost" | null }) {
  if (state === "Revealed") {
    const words = `Answered ${answer === "yes" ? "yes" : "no"}${sealedRound ? "" : " in the open"}`;
    if (outcome === "lost") return <span className="status status-error"><BlockIcon size={14} />{words}, which lost</span>;
    return <span className={`status ${outcome === "matched" ? "status-ok" : "status-quiet"}`}><CheckIcon size={14} />{words}</span>;
  }
  if (state === "Sealed") return <span className="status status-quiet"><LockIcon size={14} />Answer sealed</span>;
  if (state === "NoShow") return <span className="status status-warn"><BlockIcon size={14} />{hid ? "Sealed, then hid its answer" : "Did not show up"}</span>;
  return <span className="status status-quiet"><ClockIcon size={14} />On the way</span>;
}

/** One labelled value: label on the left, the value (mono by default) on the right. */
export function Row({ label, children, plain, testId }: { label: ReactNode; children: ReactNode; plain?: boolean; testId?: string }) {
  return (
    <div className="row">
      <dt className="row-label">{label}</dt>
      <dd className={`row-value${plain ? " plain" : ""}`} data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/** Button label while busy: a 13px spinner before the words. */
export function Busy({ label }: { label: string }) {
  return (
    <>
      <span className="spinner" aria-hidden="true" />
      {label}
    </>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="stack-12">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

export const short = (a: string): string => `${a.slice(0, 5)}…${a.slice(-4)}`;
