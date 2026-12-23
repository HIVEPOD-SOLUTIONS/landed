import { useEffect, useState, type ReactNode } from "react";
import { formatUnits } from "@fallbackpay/shared-browser";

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

export function Notice({ kind, children }: { kind: "error" | "info" | "ok" | "warn"; children: ReactNode }) {
  return (
    <div className={`notice ${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

/** Status is always icon + words, never colour alone. */
export function StatusPill({ status }: { status: string }) {
  const map: Record<string, [string, string, string]> = {
    Quoted: ["info", "…", "Quote ready"],
    ActivePrimary: ["info", "↻", "In progress"],
    ActiveBackup: ["warn", "↻", "Backup in progress"],
    ProofSubmitted: ["info", "✓", "Delivered, awaiting confirmation"],
    Disputed: ["warn", "!", "Disputed"],
    Settled: ["ok", "✓", "Done"],
    Refunded: ["bad", "↩", "Refunded"],
    AwaitingFunds: ["info", "…", "Waiting for your deposit"],
    Cancelled: ["warn", "✗", "Cancelled, nothing was locked"],
  };
  const [kind, icon, label] = map[status] ?? ["info", "?", status];
  return (
    <span className={`pill ${kind}`}>
      <span aria-hidden="true">{icon}</span>
      {label}
    </span>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" style={{ margin: "10px 0", width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

export const short = (a: string): string => `${a.slice(0, 5)}…${a.slice(-4)}`;
