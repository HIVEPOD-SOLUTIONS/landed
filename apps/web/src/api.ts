// Typed client for the Landed API. Money is an integer string everywhere.

import type { Rules } from "@landed/shared-browser";
import type { PushPrefs } from "./push";
import type { InboxItem } from "./inbox";

export interface Zone {
  id: number;
  name: string;
  note: string;
  checkers: number;
  on_duty: number;
}

export interface Info {
  demo_mode: boolean;
  network: string;
  contract_id: string;
  contract_url: string;
  token: { id: string; code: string; issuer: string; mode: string };
  passphrase: string;
  rpc: string;
  fee_payer: string;
  zones: Zone[];
  /** Bigints arrive as integer strings. */
  rules: { [K in keyof Rules]: Rules[K] extends bigint ? string : Rules[K] };
  /** The demo's made-up places. */
  places: { id: string; zone: number; place: string; question: string; lat: number; lon: number }[];
  scenarios: { id: string; label: string; note: string }[];
  simulated_checkers: { id: string; name: string; address: string; zone: number }[];
  features?: {
    identity: boolean;
    /** Which ID desk this server runs and what the page must ask for. Absent from a server that predates the choice: simulated. */
    identity_desk?: { label: string; needs_selfie: boolean; id_name: string; simulated: boolean; checks?: string };
    /** Account recovery: how long a started recovery waits, and how many passkeys one account holds. Absent from a server that predates it. */
    recovery?: { delay_seconds: number; max_passkeys: number; guardians?: { max: number }; desk?: { offered: boolean; label: string; simulated: boolean } };
    private_draw: boolean;
    location: boolean;
    appeals: { bond_multiple: number; window_seconds: string; panel: number };
    x402?: { route: string; network: string; scheme: string; asset: string; pay_to: string };
    push?: { public_key: string };
    /** The Ask assistant. Its built-in rules are always there; `ai` is the model's name when an AI is on, and null when it is not. `provider` says whose model it is (a server older than Qwen's arrival says nothing, and means Claude). `fake`: the "AI" is a test server on the owner's machine. */
    assistant?: { ai: string | null; fake?: boolean; provider?: "claude" | "qwen" | null };
  };
  labels: string[];
}

export interface Question {
  v: 1;
  zone: number;
  place: string;
  place_id?: string;
  question: string;
  /** Where the photo has to be taken (degrees, metres), when the requester asked for a location. */
  geo?: { lat: number; lon: number; radius_m: number };
}

/** The place a check asks the photo to be taken, as the API shows it. */
export interface Geo {
  lat: number;
  lon: number;
  radius_m: number;
}

export interface Draft {
  check_id: string;
  question: Question;
  zone: number;
  zone_name: string;
  fee: string;
  stake: string;
  cut: string;
  each_if_match: string;
  wrong_penalty: string;
  no_show_penalty: string;
  eligible_checkers: number;
  seal_window_seconds: string;
  reveal_window_seconds: string;
  decide_window_seconds: string;
  simulated_place: boolean;
  scenario: string | null;
  what_happens: string;
  private: boolean;
  geo: Geo | null;
  hold_period_seconds: string;
  appeal_bond: string;
}

export type CheckStatus = "Draft" | "Sealing" | "Revealing" | "Deciding" | "Final" | "Refunded";
export type SlotState = "Assigned" | "Sealed" | "Revealed" | "NoShow";
export type Answer = "yes" | "no" | null;

export interface SnapSlot {
  checker: string;
  name: string;
  simulated: boolean;
  state: SlotState;
  hid: boolean;
  /** The contract took this checker off duty when it missed this check. */
  off_duty: boolean;
  sealed_round: boolean;
  answer: Answer;
  evidence_hash: string | null;
  evidence_url: string | null;
  code: string;
  lost: string;
  paid: string;
  stake_held: boolean;
  /** Where this checker said it was, sealed with its answer. `verdict` compares it with the place. */
  reading: { lat: number; lon: number; accuracy_m: number; verdict: "near" | "far" | "vague" | "none"; distance_m: number | null } | null;
}

export type AppealState = "Open" | "Upheld" | "Overturned" | "Unresolved";

export interface AppealInfo {
  state: AppealState;
  bond: string;
  appeal_check: string;
  appellant: string;
  original_answer: Answer;
  opened_at: string;
}

export interface TimelineItem {
  at: string;
  text: string;
  name: string;
  txHash: string;
  tone: "ok" | "warn" | "bad";
  explorerUrl: string;
}

export interface Snapshot {
  id: string;
  status: CheckStatus;
  headline: string;
  question: Question | null;
  simulated_place: boolean;
  zone: number;
  zone_name: string;
  requester: string;
  fee: string;
  stake?: string;
  held?: string;
  answer: Answer;
  deadline?: string | null;
  deadline_label?: string;
  window_seconds?: string;
  seconds_left?: number | null;
  server_time: number;
  release_after?: string;
  stakes_released?: boolean;
  test?: { known: "yes" | "no"; failed: number; to_insurance: string } | null;
  scenario?: string | null;
  slots: SnapSlot[];
  timeline: TimelineItem[];
  contract_url: string;
  /** Nobody is picked at creation: checkers who hold a winning ticket take a seat. */
  private_draw?: boolean;
  draw?: { round: number; epoch: number; pool: number } | null;
  beneficiary?: string;
  panel?: number;
  /** Set when this check is the panel of an appeal: the check that was appealed. */
  appeal_of?: string | null;
  geo?: Geo | null;
  /** The answer can no longer change: it is final, no appeal is open, and the time to appeal is over. */
  settled?: boolean;
  can_appeal?: boolean;
  appeal_bond?: string | null;
  appeal_until?: string | null;
  appeal?: AppealInfo | null;
}

export interface Reliability {
  score: number;
  jobs: number;
  label: "New" | "Good" | "Fair" | "Poor";
}

export interface CheckerRow {
  address: string;
  name: string;
  simulated: boolean;
  simulated_id: string | null;
  online: boolean | null;
  zone: number;
  zone_name: string;
  deposit: string;
  reserved: string;
  free: string;
  available: boolean;
  suspended: boolean;
  right: number;
  wrong: number;
  noShows: number;
  testsPassed: number;
  testsFailed: number;
  /** Failed hidden tests since the last reinstatement. The rules' limit suspends. */
  strikes: number;
  reliability: Reliability;
  /** The check this checker missed, if that is why the contract took it off duty. */
  off_duty_after_missing: string | null;
  /** The identity the ID desk attested (a hash, never a name), and until when. */
  identity: string | null;
  identityExpires: string;
  hasChain: boolean;
  chainEnd: string | null;
}

/** A private check with a seat still open, with what a checker needs to tell whether it holds a winning ticket. */
export interface Claimable {
  check_id: string;
  status: "Sealing" | "Deciding";
  question: Question | null;
  zone_name: string;
  fee: string;
  stake: string;
  deadline: string;
  seed: string;
  epoch: number;
  round: number;
  pool: number;
  seats_left: number;
  panel: number;
  appeal_of: string | null;
  geo: Geo | null;
  code: string;
}

export interface IdentityInfo {
  required: boolean;
  desk: { simulated: boolean; provider: string | null; label: string; sandbox: boolean; needs_selfie: boolean; id_name: string; public_key: string; checks: string };
  valid_for_seconds: number;
}

/** Who holds each role (GET /v1/roles). Public addresses only. A null is a read that failed. */
export interface Roles {
  contract_id: string;
  owner: { address: string; kind: "account" | "contract"; held_here: boolean } | null;
  upgrade: { delay_seconds: number | null; pending: boolean | null };
  examiner: { address: string; held_here: boolean } | null;
  /** `simulated` is true while nothing real is checked: the simulated desk, a provider's sandbox, or a fake. */
  desk: { public_key: string; set_on_chain: boolean; simulated: boolean; label: string; provider: string | null; held_here: boolean; /** This server lets the desk start a recovery of an account whose owner opted in. Absent from a server that predates it. */ recovery?: boolean };
  keepers: string[];
  sponsor: string;
  gateway: string;
}

/** A passkey account, read from the chain (GET /v1/accounts/:account). */
export interface AccountStatus {
  account: string;
  /** 1: one passkey, no recovery (made before recovery existed). 2: up to `max_passkeys` passkeys and a recovery code. */
  version: 1 | 2;
  /** SHA-256 of each passkey's credential id, hex. Null for a version 1 account, which does not store one. */
  passkeys: { id: string | null }[];
  max_passkeys: number;
  recovery: { enabled: boolean; delay_seconds: number | null };
  /** A started recovery: this passkey replaces all the others at `ready_at` (ledger time, seconds). */
  pending: { signer: string; ready_at: number } | null;
  /** The account has the guardian and ID-check functions. A version 2 account made before they existed does not. Absent from an older server. */
  extended?: boolean;
  /** Who may help recover without a passkey or code, how many must agree, and how long a recovery they start waits. */
  guardians?: { addresses: string[]; threshold: number; delay_seconds: number } | null;
  /** Guardian approvals that still count: `signer` is the id of the new passkey they approved. */
  approvals?: { guardian: string; signer: string; at: number }[];
  /** Recovery by ID check: turned on for this account, and whether it is the ID desk this server runs. */
  desk?: { enabled: boolean; delay_seconds: number | null; ours: boolean };
  /** This server offers recovery by ID check (it has a real ID provider and the owner switched it on). */
  desk_offered?: boolean;
  server_time: number;
}

/** What a passed ID check earns: the account that identity is tied to, and a token to start the recovery with. */
export interface DeskRecoveryCheck {
  account: string;
  token: string;
  expires_in: number;
  delay_seconds: number;
  /** The provider's data is made up (a sandbox or a fake): nobody was really verified. */
  simulated: boolean;
  label: string;
}

/** What the Ask assistant says about a question. It is advice: nothing here changes the question or the fee until the person presses a button. */
export interface AssistResult {
  /** "ai": Claude took part. "rules": only the built-in checks ran. */
  mode: "ai" | "rules";
  question: string | null;
  fee: { amount: number; why: string } | null;
  warnings: string[];
  note: string | null;
}

/** What sending tokens needs signed: a passkey account signs an authorisation (the sponsor pays), a demo key signs the whole transaction. */
export type TransferPrep = ({ kind: "sponsored" } & SponsoredPrep) | { kind: "classic"; xdr: string; network_passphrase: string };

export interface IdentityProof {
  identity: string;
  expires_at: string;
  attestation: string;
  desk: string;
  simulated: boolean;
  provider: string | null;
  label: string;
  sandbox: boolean;
  note: string;
}

export interface Job {
  check_id: string;
  status: CheckStatus;
  todo: "seal" | "reveal" | "decide" | null;
  private_draw?: boolean;
  geo?: Geo | null;
  panel?: number;
  question: Question | null;
  zone_name: string;
  fee: string;
  stake: string;
  deadline: string | null;
  code: string;
  my: { state: SlotState; sealed_round: boolean; answer: Answer; lost: string; stake_held: boolean; paid: string; evidence_stored: boolean; off_duty: boolean };
  answer: Answer;
  others: { name: string; answer: Answer; code: string; evidence_url: string | null }[];
}

export interface SponsoredPrep {
  xdr: string;
  valid_until: number;
  signers: { index: number; payload: string }[];
  /** For an appeal: the panel's own check. */
  appeal_id?: string;
}

/** What the ID desk signed, as the contract's register and verify calls take it. */
export interface ProofBody {
  identity: string;
  expires_at: string;
  attestation: string;
}

/** A location reading, sealed with an answer or given in the open. `accuracy_m` 0 means none. */
export interface ReadingBody {
  lat_e6: number;
  lon_e6: number;
  accuracy_m: number;
}

/** One action by one account. Each maps to exactly one contract call, built by the API. */
export type Action =
  | { action: "create_check"; check_id: string }
  | { action: "register_checker"; zone: number; proof?: ProofBody; chain_end?: string }
  | { action: "verify_identity"; proof: ProofBody }
  | { action: "set_chain"; chain_end: string }
  | { action: "deposit" | "withdraw"; amount: string }
  | { action: "set_available"; available: boolean }
  | { action: "seal"; check_id: string; commitment: string }
  | ({ action: "claim_seal"; check_id: string; secret: string; commitment: string })
  | ({ action: "decide"; check_id: string; yes: boolean; evidence_hash: string } & Partial<ReadingBody>)
  | ({ action: "claim_decide"; check_id: string; secret: string; yes: boolean; evidence_hash: string } & Partial<ReadingBody>)
  | { action: "open_appeal"; check_id: string }
  | { action: "claim" };

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

/**
 * How a READ that fails for a moment is tried again: after 0.4 s, then after 1.2 s. The API's own call to the Stellar
 * network can fail for a moment (its answer is then a 5xx), or the API can be restarting (the browser's fetch throws).
 * Only a GET is ever repeated: a write may already have reached the chain, so the browser never sends one twice.
 * The tests set `delaysMs` to zeros.
 */
export const retryPolicy: { delaysMs: number[] } = { delaysMs: [400, 1200] };
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function once<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiFailure("The Landed API is not reachable right now.", 0, null);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiFailure(json?.message ?? json?.error ?? `Request failed (${res.status})`, res.status, json);
  return json as T;
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (method !== "GET") return once<T>(method, path, body);
  for (let attempt = 0; ; attempt++) {
    try {
      return await once<T>(method, path, body);
    } catch (e) {
      const transient = e instanceof ApiFailure && (e.status === 0 || e.status >= 500);
      const wait = retryPolicy.delaysMs[attempt];
      if (!transient || wait === undefined) throw e;
      await pause(wait);
    }
  }
}

type Tx = { hash: string; explorer_url: string };

export const api = {
  info: () => req<Info>("GET", "/v1/info"),
  /** Check a question, and ask for a clearer wording and a fee. The place and question are sent to Anthropic only when the server runs the AI part. */
  assist: (b: { place: string; question: string; fee?: number }) => req<AssistResult>("POST", "/v1/ask/assist", b),
  draft: (b: { requester: string; zone: number; place: string; place_id?: string; question: string; fee: string; consent: boolean; scenario?: string; private?: boolean; location?: Geo }) => req<Draft>("POST", "/v1/checks", b),
  check: (id: string) => req<Snapshot>("GET", `/v1/checks/${id}`),
  recent: (requester: string) => req<{ checks: { id: string; zone_name: string; place: string; question: string; fee: string; created_at: number; status: CheckStatus; answer: Answer }[] }>("GET", `/v1/checks?requester=${requester}`),
  result: (id: string) => req<Record<string, unknown>>("GET", `/v1/results/${id}`),
  checkers: () => req<{ checkers: CheckerRow[]; totals: Record<string, string> | null; rules: Info["rules"]; zones: Zone[]; contract_id: string; contract_url: string }>("GET", "/v1/checkers"),
  checker: (addr: string) => req<CheckerRow & { balance: string; claimable: string }>("GET", `/v1/checkers/${addr}`),
  jobs: (addr: string) => req<{ jobs: Job[]; server_time: number }>("GET", `/v1/checkers/${addr}/jobs`),
  claimable: (addr: string) => req<{ checks: Claimable[]; server_time: number }>("GET", `/v1/checkers/${addr}/claimable`),
  identity: () => req<IdentityInfo>("GET", "/v1/identity"),
  roles: () => req<Roles>("GET", "/v1/roles"),
  /** The selfie (a JPEG data URL) goes only to a desk that checks one, once, and is not kept. A POST is never sent twice by the browser. */
  attest: (account: string, document: string, selfie?: string) => req<IdentityProof>("POST", "/v1/identity/attest", { account, document, ...(selfie ? { selfie } : {}) }),
  /** For a classic key that pays its own fee: an unsigned transaction to sign. */
  actionTx: (b: Action & { caller: string }) => req<{ xdr: string; network_passphrase: string; appeal_id?: string }>("POST", "/v1/actions/tx", b),
  submit: (xdr: string) => req<Tx>("POST", "/v1/transactions", { xdr }),
  /** For a passkey account: the sponsor pays, the passkey signs the authorisation. */
  sponsoredPrepare: (b: Action & { caller: string }) => req<SponsoredPrep>("POST", "/v1/sponsored/prepare", b),
  /** `backup`: an encrypted copy of a sealed answer (backup.ts), kept with the seal; the server cannot read it. */
  sponsoredSubmit: (xdr: string, validUntil: number, signatures: { index: number; signature_scval: string }[], backup?: { check_id: string; blob: string }) =>
    req<Tx & { fee_paid_by: string; backed_up?: boolean }>("POST", "/v1/sponsored/submit", { xdr, valid_until: validUntil, signatures, ...(backup ? { backup } : {}) }),
  /** The encrypted copy of a checker's sealed answer, if one was kept, and the commitment sealed on chain (to check what is restored against). */
  sealedBackup: (checkId: string, checker: string) => req<{ has_backup: boolean; blob: string | null; commitment: string | null; state: string | null }>("GET", `/v1/checks/${checkId}/sealed-backup?checker=${checker}`),
  /** Opening a sealed answer needs no signature: the salt is the proof. The photo goes with it. */
  reveal: (id: string, b: { checker: string; yes: boolean; salt: string; evidence_hash: string; data?: string } & Partial<ReadingBody>) => req<Tx & { evidence_stored: boolean; evidence_note: string | null }>("POST", `/v1/checks/${id}/reveal`, b),
  evidence: (b: { check_id: string; checker: string; data: string }) => req<{ hash: string; url: string }>("POST", "/v1/evidence", b),
  /** `recoveryKeyHex` is the public half of the recovery code the browser made (64 hex characters); the secret never leaves the browser. */
  passkeyRegister: (credentialId: string, publicKeyHex: string, recoveryKeyHex?: string) =>
    req<{ account: string; created: boolean; version?: 1 | 2; recovery?: { enabled: boolean; delay_seconds: number }; explorer_url: string }>("POST", "/v1/passkeys/register", { credential_id: credentialId, public_key: publicKeyHex, ...(recoveryKeyHex ? { recovery_key: recoveryKeyHex } : {}) }),
  passkeyChallenge: () => req<{ challenge: string }>("POST", "/v1/passkeys/challenge", {}),
  passkeyLogin: (b: { credential_id: string; challenge: string; authenticator_data: string; client_data_json: string; signature: string; user_handle?: string }) => req<{ account: string; version?: 1 | 2; explorer_url: string }>("POST", "/v1/passkeys/login", b),
  // --- account recovery (services/api/src/accounts.ts, docs/RECOVERY.md) ---
  account: (account: string) => req<AccountStatus>("GET", `/v1/accounts/${account}`),
  /** A change to the account (add or remove a passkey, set or cancel the recovery code, start a recovery): sign what comes back, then send it with `sponsoredSubmit`. */
  accountPrepare: (account: string, b: Record<string, unknown>) => req<SponsoredPrep>("POST", `/v1/accounts/${account}/prepare`, b),
  /** A guardian approves a recovery of `account` to the new passkey: sign what comes back with the GUARDIAN's passkey, then send it with `sponsoredSubmit`. */
  accountApprove: (account: string, b: { guardian: string; credential_id: string; public_key: string }) => req<SponsoredPrep>("POST", `/v1/accounts/${account}/approve`, b),
  /** Recovery by ID check, step one: the ID number and a live selfie. The picture is sent once and not kept. */
  deskRecoverVerify: (b: { document: string; selfie: string }) => req<DeskRecoveryCheck>("POST", "/v1/recover/desk/verify", b),
  /** Step two: the new passkey, with the token from step one. The ID desk starts the recovery. */
  deskRecoverStart: (b: { token: string; credential_id: string; public_key: string }) => req<{ hash: string; explorer_url: string; account: string; ready_at: number | null }>("POST", "/v1/recover/desk/start", b),
  finishRecovery: (account: string) => req<Tx>("POST", `/v1/accounts/${account}/finish-recovery`, {}),
  /** Send the token to another wallet address: `amount` is in the token's smallest unit (7 decimals). Sign what comes back. */
  transfer: (b: { from: string; to: string; amount: string }) => req<TransferPrep>("POST", "/v1/transfers", b),
  // --- demo only ---
  walletPrepare: (pub: string) => req<{ needs_trustline: boolean; xdr?: string; network_passphrase?: string }>("POST", "/demo/wallet/prepare", { public: pub }),
  walletFund: (pub: string) => req<{ funded: boolean; balance: string }>("POST", "/demo/wallet/fund", { public: pub }),
  balance: (pub: string) => req<{ balance: string }>("GET", `/demo/balance/${pub}`),
  plan: (id: string, checker: string, behave: "honest" | "lie" | "absent" | "hide" | "far") => req<{ ok: boolean; name: string; behave: string }>("POST", `/demo/checks/${id}/plan`, { checker, behave }),
  hiddenTest: (b: { place_id?: string; scenario?: string }) => req<{ check_id: string }>("POST", "/demo/hidden-test", b),
  duty: (b: { zone: number; mode?: "all"; keep?: number; hold?: boolean }) => req<{ ok: boolean; on_duty: string[]; off_duty: string[]; they_return: string | null }>("POST", "/demo/duty", b),
  practice: (checker: string, isPrivate = false) => req<{ check_id: string; partner: string; place: string; question: string; hint: "yes" | "no"; private: boolean }>("POST", "/demo/practice", { checker, ...(isPrivate ? { private: true } : {}) }),
  reset: () => req<{ ok: boolean; message: string }>("POST", "/demo/reset"),
  // --- notifications (services/api/src/notify.ts) ---
  pushSubscribe: (b: { account: string; subscription: PushSubscriptionJSON; prefs?: PushPrefs }) => req<{ ok: boolean; prefs: PushPrefs }>("POST", "/v1/push/subscribe", b),
  pushState: (endpoint: string) => req<{ subscribed: false } | { subscribed: true; account: string; prefs: PushPrefs }>("POST", "/v1/push/state", { endpoint }),
  pushPrefs: (endpoint: string, prefs: Partial<PushPrefs>) => req<{ ok: boolean; prefs: PushPrefs }>("POST", "/v1/push/prefs", { endpoint, prefs }),
  pushUnsubscribe: (endpoint: string) => req<{ ok: boolean; removed: number }>("POST", "/v1/push/unsubscribe", { endpoint }),
  pushTest: (endpoint: string) => req<{ ok: boolean; status: number }>("POST", "/v1/push/test", { endpoint }),
  /** The bell: what this account was told, newest first; `after` asks only for what is newer than an id the page has. */
  notifications: (account: string, after = 0) => req<{ items: InboxItem[]; latest: number }>("GET", `/v1/notifications/${account}?after=${after}&limit=50`),
};
