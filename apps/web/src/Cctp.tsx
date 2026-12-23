import { useEffect, useState } from "react";
import { api } from "./api";

/** How to fund this wallet from another chain with Circle CCTP. Shown only on the Circle-USDC instance. */
export function CctpCard({ address }: { address: string }) {
  const [plan, setPlan] = useState<Awaited<ReturnType<typeof api.cctpPlan>> | null>(null);
  useEffect(() => {
    api.cctpPlan(address).then(setPlan, () => setPlan(null));
  }, [address]);
  if (!plan?.applies) return null;
  return (
    <details style={{ marginTop: 12 }} data-testid="cctp-card">
      <summary>Fund this wallet from another chain (Circle CCTP)</summary>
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
  );
}
