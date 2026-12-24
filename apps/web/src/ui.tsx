import { useEffect, useState, type ReactNode } from "react";
import { formatUnits } from "@landed/shared-browser";
import { AlertIcon, BlockIcon, CheckIcon, ClockIcon, InfoIcon, RefreshIcon, UndoIcon } from "./icons";

/** Ticks once a second so countdowns stay live. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export const usd = (v: string | bigint | undefined, code = "tUSDC"): string => (v === undefined ? "–" : `${formatUnits(BigInt(v))} ${code}`);

/** kobo -> "₦160,000.00" */
export function naira(kobo: string | bigint | undefined): string {
  if (kobo === undefined) return "–";
  const k = BigInt(kobo);
  const whole = (k / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `₦${whole}.${(k % 100n).toString().padStart(2, "0")}`;
}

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

/** Payout status as a badge. Sage done, amber needs attention, red stopped, blue in progress. */
export function StatusPill({ status }: { status: string }) {
  const map: Record<string, [Tone, ReactNode, string]> = {
    Quoted: ["blue", <ClockIcon size={14} />, "Quote ready"],
    ActivePrimary: ["blue", <RefreshIcon size={14} />, "In progress"],
    ActiveBackup: ["warn", <RefreshIcon size={14} />, "Backup in progress"],
    ProofSubmitted: ["blue", <CheckIcon size={14} />, "Delivered, awaiting confirmation"],
    Disputed: ["warn", <AlertIcon size={14} />, "Disputed"],
    Settled: ["ok", <CheckIcon size={14} />, "Done"],
    Refunded: ["bad", <UndoIcon size={14} />, "Refunded"],
    AwaitingFunds: ["blue", <ClockIcon size={14} />, "Waiting for your deposit"],
    Cancelled: ["warn", <BlockIcon size={14} />, "Cancelled, nothing was locked"],
  };
  const [tone, icon, label] = map[status] ?? ["quiet", <InfoIcon size={14} />, status];
  return (
    <Badge tone={tone} icon={icon}>
      {label}
    </Badge>
  );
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
