// Typed client for the Landed API. Money is an integer string everywhere.

export interface DemoInfo {
  demo_mode: boolean;
  network: string;
  contract_id: string;
  contract_url: string;
  token: { id: string; code: string; issuer: string; mode: string };
  passphrase: string;
  rpc: string;
  fee_payer?: string;
  smart_account?: { account_wasm_hash: string; webauthn_verifier: string; relayer_url: string };
  providers: { id: "A" | "B"; name: string; address: string }[];
  labels: string[];
  tbill?: { code: string; haircutBps: number } | null;
  attestors?: { count: number; threshold: number };
}

export interface QuoteResponse {
  quote_id: string;
  expires_at: number;
  amount: string;
  fee: string;
  fee_bps: number;
  fee_reason: { provider: string; label: "New" | "Good" | "Fair" | "Poor"; score: number };
  total_to_lock: string;
  fiat_minor: string;
  currency: "NGN";
  primary: { id: string; name: string; address: string; offered_fiat_minor: string };
  backup: { id: string; name: string; address: string; offered_fiat_minor: string };
  excluded: { name: string; reason: string }[];
  primary_window_seconds: string;
  backup_window_seconds: string;
  late_penalty_bps: number;
  on_failure: string;
  mode: "wallet" | "deposit";
  confirmer?: string | null;
  deposit_id?: string;
  deposit_address?: string;
  funding_window_seconds?: string;
}

export type Status = "AwaitingFunds" | "Cancelled" | "Quoted" | "ActivePrimary" | "ActiveBackup" | "ProofSubmitted" | "Disputed" | "Settled" | "Refunded";

export interface TimelineItem {
  at: string;
  kind: string;
  text: string;
  txHash: string;
  explorerUrl: string;
}

export interface BankTransfer {
  reference: string;
  provider: string;
  amountMinor: string;
  status: "pending" | "success" | "failed" | "invalid_account";
  createdAt: number;
  finalAt: number | null;
}

export interface PayoutSnapshot {
  id: string;
  status: Status;
  headline: string;
  amount: string;
  fee: string;
  fiat_minor: string;
  sender?: string;
  confirmer?: string | null;
  primary: { address: string; name: string };
  backup: { address: string; name: string };
  active_provider?: { address: string; name: string };
  attempt?: number;
  reserve_bps?: { primary: number; backup: number } | null;
  /** Who opened a dispute and their record (informational: it moves no money). */
  dispute?: { by: string; record: { opened: number; rejected: number; upheld: number; flagged: boolean } | null } | null;
  held_penalty?: string;
  held_penalty_tbill?: string;
  dispute_bond?: string;
  bond_held?: string;
  collateral?: { primary: string; backup: string };
  deadline?: string;
  deadline_label?: string;
  proof_grace?: string;
  seconds_left?: number | null;
  timeline: TimelineItem[];
  transfers: BankTransfer[];
  contract_url?: string;
  deposit?: { id: string; address: string; total: string; funding_deadline: string } | null;
  server_time: number;
}

export interface ProviderRow {
  id: "A" | "B";
  name: string;
  address: string;
  rate_kobo_per_usdc: string;
  /** Reserve (basis points of a payout) this provider must hold for its next payout; 12000 for a Poor provider. */
  reserve_bps?: number | null;
  online: boolean;
  reliability: { score: number; jobs: number; label: "New" | "Good" | "Fair" | "Poor" } | null;
  agent_state: string;
  onchain: { active: boolean; deposit: string; reserved: string; delivered: number; missed: number; disputesLost: number; tbillDeposit?: string; tbillReserved?: string } | null;
}

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: any,
  ) {
    super(message);
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiFailure("Cannot reach the Landed API. Is the demo running?", 0, null);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiFailure(json?.message ?? json?.error ?? `Request failed (${res.status})`, res.status, json);
  return json as T;
}

export interface SponsoredPrep {
  xdr: string;
  valid_until: number;
  signers: { index: number; payload: string }[];
}

export type SponsoredAction =
  | { action: "create_payout"; quote_id: string; caller: string }
  | { action: "confirm" | "dispute"; payout_id: string; caller: string }
  | { action: "pay_deposit"; payout_id: string; caller: string; amount?: string };

export const api = {
  info: () => req<DemoInfo>("GET", "/demo/info"),
  providers: () => req<{ providers: ProviderRow[]; contract_id: string; contract_url: string; totals: Record<string, string> | null }>("GET", "/v1/providers"),
  quote: (b: { amount: string; currency: "NGN"; sender: string; mode?: "deposit"; confirmer?: string; recipient: { name: string; bank_code: string; account_number: string } }) => req<QuoteResponse>("POST", "/v1/quotes", b),
  createPayout: (quoteId: string) => req<{ payout_id: string; xdr: string; network_passphrase: string }>("POST", "/v1/payouts", { quote_id: quoteId }),
  action: (id: string, action: "confirm" | "dispute", caller: string) => req<{ xdr: string; network_passphrase: string }>("POST", `/v1/payouts/${id}/actions`, { action, caller }),
  submit: (xdr: string) => req<{ hash: string; explorer_url: string }>("POST", "/v1/transactions", { xdr }),
  payout: (id: string) => req<PayoutSnapshot>("GET", `/v1/payouts/${id}`),
  recent: (sender: string) => req<{ payouts: { id: string; amount: string; fiat_minor: string; created_at: number; status: string }[] }>("GET", `/v1/payouts?sender=${sender}`),
  kill: (id: string) => req<unknown>("POST", `/demo/providers/${id}/kill`),
  revive: (id: string) => req<unknown>("POST", `/demo/providers/${id}/revive`),
  reset: () => req<unknown>("POST", "/demo/reset"),
  walletPrepare: (pub: string) => req<{ needs_trustline: boolean; xdr?: string; network_passphrase?: string }>("POST", "/demo/wallet/prepare", { public: pub }),
  walletFund: (pub: string) => req<{ funded: boolean; balance: string }>("POST", "/demo/wallet/fund", { public: pub }),
  payDeposit: (pub: string, payoutId: string, amount?: string) => req<{ xdr: string; network_passphrase: string }>("POST", "/demo/wallet/pay-deposit", { public: pub, payout_id: payoutId, amount }),
  passkeyAccount: (publicKeyHex: string, credentialId?: string) => req<{ account: string; explorer_url: string }>("POST", "/demo/passkey/account", { public_key: publicKeyHex, credential_id: credentialId }),
  passkeyRegister: (credentialId: string, publicKeyHex: string) => req<{ account: string; created: boolean; explorer_url: string }>("POST", "/v1/passkeys/register", { credential_id: credentialId, public_key: publicKeyHex }),
  passkeyChallenge: () => req<{ challenge: string }>("POST", "/v1/passkeys/challenge", {}),
  passkeyLogin: (b: { credential_id: string; challenge: string; authenticator_data: string; client_data_json: string; signature: string }) => req<{ account: string; explorer_url: string }>("POST", "/v1/passkeys/login", b),
  cctpPlan: (recipient: string) => req<{ applies: boolean; note: string | null; hook_data: string; steps: string[]; caveats: string[]; contracts: Record<string, string> }>("GET", `/v1/cctp/plan?recipient=${encodeURIComponent(recipient)}`),
  cctpAttestation: (burnHash: string) => req<{ status: "pending" | "complete"; message?: string; attestation?: string }>("GET", `/v1/cctp/attestation?tx=${encodeURIComponent(burnHash)}`),
  cctpMint: (message: string, attestation: string) => req<{ hash: string; explorer_url: string; fee_paid_by: string }>("POST", "/v1/cctp/mint", { message, attestation }),
  relayedPrepare: (payoutId: string, caller: string) => req<{ func: string; auth: string[]; sign_indexes: number[]; valid_until: number; fee_payer: string }>("POST", "/v1/relayed/prepare", { payout_id: payoutId, caller }),
  relayedSubmit: (func: string, auth: string[]) => req<{ hash: string; status: string | null; explorer_url: string; fee_paid_by: string }>("POST", "/v1/relayed/submit", { func, auth }),
  sponsoredPrepare: (payoutId: string, caller: string) => req<SponsoredPrep>("POST", "/v1/sponsored/prepare", { payout_id: payoutId, caller }),
  /** Any sender action, signed with a passkey and paid for by the sponsor. */
  sponsoredAction: (b: SponsoredAction) => req<SponsoredPrep>("POST", "/v1/sponsored/prepare", b),
  sponsoredSubmit: (xdr: string, validUntil: number, signatures: { index: number; signature_scval: string }[]) => req<{ hash: string; explorer_url: string; fee_paid_by: string }>("POST", "/v1/sponsored/submit", { xdr, valid_until: validUntil, signatures }),
  balance: (pub: string) => req<{ balance: string }>("GET", `/demo/balance/${pub}`),
};
