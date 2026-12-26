// Recovery by ID check (docs/RECOVERY.md). A person who lost every passkey AND the recovery code passes the same identity check that made them
// a checker (an ID number and a live selfie, checked by the ID provider), and the ID desk starts a recovery of the account that identity is
// tied to. The recovery then waits its delay, and any passkey the account still has can cancel it.
//
// THIS TRUSTS THE DESK. An account can be taken over this way by anyone who passes the identity check as its owner, so it is only as good as
// the provider's check. It is therefore:
//   - OFF unless the server is started with ID_DESK_RECOVERY=on;
//   - never offered with the simulated desk, which checks nothing: anyone could type an ID number and take over an account;
//   - opt-in per account: the account's owner turned it on with a passkey (the contract holds the desk's key only if so);
//   - a warning at start when the provider is a sandbox or a fake, whose data is made up. That is for testing.
//
// Two steps, because the new passkey must be made AFTER the account is known (a passkey made for an account carries that account's address
// in its user handle, so signing in later finds the account): `verifyForRecovery` checks the person and answers with the account and a short-lived
// token; `checkStart` then takes the token and the new passkey. The caller (app.ts) makes the call with the desk's key.
//
// PERSONAL DATA. As for the desk (desk.ts): the ID number and the selfie live in memory for one call and are never stored, logged or echoed.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import { personIdentity } from "@landed/shared";
import type { AccountView } from "./accounts.js";
import type { IdentityProvider } from "./desk.js";

/** How long the token from a passed ID check can be used to start the recovery. */
export const DESK_TOKEN_SECONDS = 600;

export interface DeskRecoverySettings {
  offered: boolean;
  problems: string[];
  warnings: string[];
}

/**
 * ID_DESK_RECOVERY=on turns recovery by ID check on; anything else (or nothing) leaves it off. It needs a provider desk: with the simulated desk
 * the API refuses to start, because the check would be nothing and every account that opted in could be taken by typing a number.
 */
export function deskRecoveryFromEnv(env: Record<string, string | undefined>, provider: IdentityProvider | null): DeskRecoverySettings {
  const raw = (env.ID_DESK_RECOVERY ?? "").trim().toLowerCase();
  const problems: string[] = [];
  const warnings: string[] = [];
  if (raw === "" || raw === "off") return { offered: false, problems, warnings };
  if (raw !== "on") return { offered: false, problems: [`ID_DESK_RECOVERY must be on or off, not "${env.ID_DESK_RECOVERY}"`], warnings };
  if (!provider) {
    problems.push("ID_DESK_RECOVERY=on needs a real ID provider (ID_DESK=dojah). With the simulated desk anyone could type an ID number and take over an account that opted in");
    return { offered: false, problems, warnings };
  }
  warnings.push(
    provider.sandbox
      ? `Recovery by ID check is ON, with "${provider.label}", whose data is made up: it verifies nobody, so anyone who knows an identity number could take over an account that opted in. For testing only`
      : "Recovery by ID check is ON: whoever passes the ID provider's check as an account's owner can start a recovery of it (it waits, and a passkey can cancel). That trusts the ID desk",
  );
  return { offered: true, problems, warnings };
}

// ---------------------------------------------------------------- the token

/** `<payload>.<mac>`: the account, when it stops working and a nonce, signed with a key only this server has. */
export function signToken(key: string, account: string, nowS: number, nonce: string = randomBytes(9).toString("base64url")): string {
  const payload = Buffer.from(JSON.stringify({ a: account, e: nowS + DESK_TOKEN_SECONDS, n: nonce })).toString("base64url");
  return `${payload}.${mac(key, payload)}`;
}

const mac = (key: string, payload: string): string => createHmac("sha256", `landed.desk-recovery.v1|${key}`).update(payload).digest("base64url");

/** The account (and the nonce) a token was made for, or null when it is forged, damaged or has run out. */
export function readToken(key: string, token: unknown, nowS: number): { account: string; nonce: string } | null {
  if (typeof token !== "string" || token.length > 400) return null;
  const [payload, theirs, extra] = token.split(".");
  if (!payload || !theirs || extra !== undefined) return null;
  const ours = mac(key, payload);
  if (theirs.length !== ours.length || !timingSafeEqual(Buffer.from(theirs), Buffer.from(ours))) return null;
  try {
    const v = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { a?: unknown; e?: unknown; n?: unknown };
    if (typeof v.a !== "string" || !StrKey.isValidContract(v.a) || typeof v.e !== "number" || typeof v.n !== "string" || v.e < nowS) return null;
    return { account: v.a, nonce: v.n };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- step one: who is this?

export interface DeskRecoveryDeps {
  provider: IdentityProvider;
  deskSalt: string;
  chain: { getIdentity(identityHex: string): Promise<{ owner: string | null; revoked: boolean } | null> };
  read: (account: string) => Promise<AccountView | null>;
  /** The desk's public key (hex): an account opted in to THIS key, and a different one cannot be started by this server. */
  deskHex: string;
  tokenKey: string;
  now?: () => number;
  log?: (line: string) => void;
}

export interface StepResult {
  status: number;
  body: Record<string, unknown>;
}

const refuse = (status: number, error: string, message: string): StepResult => ({ status, body: { error, message } });

/** Why this account cannot be recovered by ID check, in plain words; null when it can. */
export function deskRefusal(view: AccountView | null, deskHex: string): string | null {
  if (!view || view.version !== 2) return "The account tied to that ID is not an account that can be recovered this way.";
  if (!view.extended || !view.desk) return "The account tied to that ID did not turn on recovery by ID check, so nothing was started. Only its owner can turn it on, from Your account, while a passkey still works.";
  if (view.desk.key !== deskHex) return "This ID desk is not the one that account chose, so it cannot start a recovery of it.";
  return null;
}

/**
 * Step one. Check the person with the ID provider, find the account that identity is tied to, and say whether it can be recovered this way.
 * It answers with the account (the new passkey is made for it) and a token. A person who is not the identity's owner never gets an account
 * address out of this: the provider refuses first, and only then is anything said about who holds the identity.
 */
export async function verifyForRecovery(d: DeskRecoveryDeps, body: unknown): Promise<StepResult> {
  const b = (body ?? null) as { document?: unknown; selfie?: unknown } | null;
  if (!b || typeof b.selfie !== "string" || b.selfie === "") return refuse(400, "bad_request", `Type your ${d.provider.idName} and take a selfie.`);
  const log = d.log ?? (() => undefined);
  const r = await d.provider.verify({ document: typeof b.document === "string" ? b.document : "", selfie: b.selfie });
  if (!r.ok) return refuse(r.status, r.error, r.message);
  log(`[recovery] ${d.provider.id} confirmed an ID for a recovery (${r.note})`);
  const held = await d.chain.getIdentity(personIdentity(d.deskSalt, r.document).toString("hex"));
  if (!held?.owner) return refuse(404, "no_account", "No account is tied to that ID. Recovery by ID check is only for someone who became a checker with the ID desk.");
  if (held.revoked) return refuse(403, "identity_revoked", "The ID desk withdrew this ID, so it cannot be used to recover an account.");
  if (!StrKey.isValidContract(held.owner)) return refuse(409, "not_recoverable", "The account tied to that ID is not a passkey account, so it has no passkey to recover.");
  const view = await d.read(held.owner);
  const why = deskRefusal(view, d.deskHex);
  if (why) return refuse(409, "not_opted_in", why);
  const now = Math.floor((d.now?.() ?? Date.now()) / 1000);
  return {
    status: 200,
    body: { account: held.owner, token: signToken(d.tokenKey, held.owner, now), expires_in: DESK_TOKEN_SECONDS, delay_seconds: view!.desk!.delaySeconds, simulated: d.provider.sandbox, label: d.provider.label },
  };
}

// ---------------------------------------------------------------- step two: the new passkey

export interface StartRequest {
  account: string;
  nonce: string;
  credentialId: string;
  publicKey: string;
}

const validCredential = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{16,1400}$/.test(v);
const validPoint = (v: unknown): v is string => typeof v === "string" && /^04[0-9a-f]{128}$/i.test(v);

/**
 * Step two, the checks. The token from step one, the new passkey, and the account as it is now. The caller starts the recovery and then
 * calls `used.add(nonce)`: a token starts one recovery.
 */
export async function checkStart(d: Pick<DeskRecoveryDeps, "read" | "deskHex" | "tokenKey" | "now">, used: ReadonlySet<string>, body: unknown, keyIdOf: (credentialId: string) => string): Promise<StartRequest | StepResult> {
  const b = (body ?? null) as { token?: unknown; credential_id?: unknown; public_key?: unknown } | null;
  if (!b || !validCredential(b.credential_id) || !validPoint(b.public_key)) return refuse(400, "bad_request", "token, credential_id (base64url) and public_key (130 hex characters) are required.");
  const t = readToken(d.tokenKey, b.token, Math.floor((d.now?.() ?? Date.now()) / 1000));
  if (!t) return refuse(403, "bad_token", "That ID check has expired or is not valid. Start again from the beginning.");
  if (used.has(t.nonce)) return refuse(409, "token_used", "That ID check was already used to start a recovery. Start again from the beginning.");
  const view = await d.read(t.account);
  const why = deskRefusal(view, d.deskHex);
  if (why) return refuse(409, "not_opted_in", why);
  const publicKey = b.public_key.toLowerCase();
  const id = keyIdOf(b.credential_id);
  if (view!.passkeys.some((p) => p.id === id || Buffer.from(p.key).toString("hex") === publicKey)) return refuse(409, "already_there", "That passkey is already on the account.");
  return { account: t.account, nonce: t.nonce, credentialId: b.credential_id, publicKey };
}
