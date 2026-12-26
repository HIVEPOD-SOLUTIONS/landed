// Pure helpers for the API: the words on the timeline, the headline, reliability,
// the demo's "what should the simulated checkers do" plans, and the rule for which
// transactions the API will relay. No I/O here, so all of it is unit-tested.

import { Address, Operation, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { formatUnits, isNetworkError, type AppealView, type CheckView, type Status, type Tier } from "@landed/shared";

export interface IndexedEvent {
  name: string;
  checkId: string | null;
  subject: string | null;
  data: Record<string, unknown>;
  ledger: number;
  txHash: string;
  closedAt: string;
}

export interface TimelineItem {
  at: string;
  text: string;
  name: string;
  txHash: string;
  /** "ok", "warn" or "bad": how the app should colour the step. */
  tone: "ok" | "warn" | "bad";
}

const money = (v: unknown, code: string): string => `${formatUnits(BigInt(String(v ?? "0")))} ${code}`;
const yesNo = (v: unknown): string => (v ? "YES" : "NO");

/** One line of plain words for one contract event. `nameOf` turns an address into a name. */
export function describeEvent(e: IndexedEvent, nameOf: (addr: string) => string, code: string): TimelineItem | null {
  const d = e.data;
  const who = nameOf(String(d.checker ?? ""));
  const line = (text: string, tone: TimelineItem["tone"] = "ok"): TimelineItem => ({ at: e.closedAt, text, name: e.name, txHash: e.txHash, tone });
  switch (e.name) {
    case "created":
      if (d.appeal_of) {
        return line(`An appeal panel was opened. The ${money(d.fee, code)} bond is locked in the contract, which picked ${Number(d.panel ?? 3)} fresh checkers at random.`);
      }
      if (d.private_draw) {
        return line(`Check created. The ${money(d.fee, code)} fee is locked in the contract. Nobody is picked yet: checkers who hold a winning ticket take a seat after they have been to the place, so nobody can know in advance who will answer.`);
      }
      return line(`Check created. The ${money(d.fee, code)} fee is locked in the contract, which picked two checkers at random.`);
    case "assigned":
      return line(d.sealed_round ? `${who} was picked, with its stake at risk.` : `${who} was picked to give one more answer, in the open.`);
    case "claimed":
      return line(d.sealed_round ? `${who} held a winning ticket and took a seat. Its sealed answer is in.` : `${who} held a winning ticket and took the seat to answer in the open.`);
    case "claims_open":
      return Number(d.epoch) === 0 ? null : line(d.deciding ? "The answers differ. A seat is open for one more checker to answer in the open." : "Nobody opened an answer in time, so the seats are open again for a fresh pair.", "warn");
    case "draw_widened":
      return line(`Too few checkers took a seat, so the draw was widened (round ${Number(d.round) + 1}): more tickets win now.`, "warn");
    case "appeal_opened":
      return line(`The requester appealed. A bond of ${money(d.bond, code)} is locked and a panel of fresh checkers will decide.`, "warn");
    case "appeal_settled": {
      const state = Number(d.state);
      if (state === 1) return line("The panel agreed with the first answer, so it stands.");
      if (state === 2) {
        return line(`The panel overturned the answer: it is now ${yesNo(Number(d.answer) === 1)}. The checkers on the wrong side lost half their stake, ${money(d.to_panel, code)} of it went to the panel${BigInt(String(d.repaid ?? "0")) > 0n ? ` and ${money(d.repaid, code)} went back to a checker who had been penalised for being right` : ""}. The bond was returned.`, "bad");
      }
      return line("The panel could not reach an answer, so the first answer stands and the bond was returned.", "warn");
    }
    case "sealed":
      return line(`${who} sent a sealed answer. Nobody can read it yet.`);
    case "reveal_open":
      return line("Both answers are sealed. The checkers can now open them.");
    case "revealed":
      return line(`${who} answered ${yesNo(d.yes)}${d.sealed_round ? "" : " in the open"}${Number(d.accuracy_m) > 0 ? `, with a location reading good to ${Number(d.accuracy_m)} m` : ""}.`);
    case "no_show":
      return line(
        d.hid_answer
          ? `${who} sealed an answer and never opened it. It was charged ${money(d.penalty, code)}, the same as a wrong answer${d.off_duty ? ", and taken off duty" : ""}.`
          : `${who} did not show up. It was charged ${money(d.penalty, code)}${d.off_duty ? ", taken off duty" : ""} and replaced.`,
        "warn",
      );
    case "slashed":
      return line(
        Number(d.reason) === 1
          ? `A hidden test proved ${who} wrong. It lost ${money(d.amount, code)} of its stake.`
          : Number(d.reason) === 2
            ? `${who} gave the answer the appeal panel overturned. It lost ${money(d.amount, code)} of its stake.`
            : `${who}'s answer lost. It was charged ${money(d.amount, code)}.`,
        "bad",
      );
    case "paid":
      return line(`${who} was paid ${money(d.amount, code)}.`);
    case "final":
      return line(`The answer is ${yesNo(d.yes)}. It is saved on Stellar${BigInt(String(d.from_others ?? "0")) > 0n ? `, and the two who were right shared ${money(d.from_others, code)} lost by others` : ""}.`);
    case "refunded":
      return line(
        `No answer was reached. The requester was repaid ${money(d.amount, code)}${BigInt(String(d.penalties_included ?? "0")) > 0n ? `, which includes ${money(d.penalties_included, code)} in penalties` : ""}.`,
        "warn",
      );
    case "stakes_released":
      return line("The hold period ended and the checkers' stakes were released.");
    case "test_revealed":
      return line(
        `This was a hidden test. The known answer was ${yesNo(d.yes)}. ${Number(d.failed) === 0 ? "Every checker passed." : `${Number(d.failed)} checker${Number(d.failed) === 1 ? "" : "s"} failed.`}`,
        Number(d.failed) === 0 ? "ok" : "bad",
      );
    case "repaid":
      return line(`${who} was right all along and got back ${money(d.amount, code)}.`);
    default:
      return null;
  }
}

/** The one sentence at the top of a check's page. */
export function headline(c: CheckView, appeal: AppealView | null = null): string {
  const sealed = c.slots.filter((s) => s.sealedRound && s.state === "Sealed").length;
  const revealed = c.slots.filter((s) => s.state === "Revealed").length;
  const panel = c.appealOf !== null;
  switch (c.status) {
    case "Sealing":
      if (c.privateDraw && c.slots.filter((s) => s.sealedRound && s.state !== "NoShow").length === 0) {
        return panel ? "An appeal panel is open. Fresh checkers take their seats after they have been to the place." : "Nobody is picked yet. Checkers take a seat after they have been to the place.";
      }
      if (panel) return sealed === 0 ? "A panel of three fresh checkers is on its way." : `${sealed} of ${c.panel} panel answers are sealed.`;
      return sealed === 0 ? "Two checkers are on their way." : "One answer is sealed. Waiting for the other.";
    case "Revealing":
      return panel ? "The panel's answers are sealed. Opening them." : "Both answers are sealed. Opening them.";
    case "Deciding":
      return revealed >= 2 ? "The answers differ. One more checker is deciding." : "One checker hid its answer. Another is answering in the open.";
    case "Final": {
      const word = c.answer === "yes" ? "yes" : "no";
      if (appeal?.state === "Open") return `The answer is ${word}, but the requester appealed. A panel is deciding.`;
      if (appeal?.state === "Overturned") return `A panel overturned the first answer. The answer is now ${word}.`;
      if (appeal?.state === "Upheld") return `The answer is ${word}. A panel reviewed it and agreed.`;
      if (panel) return `The panel's answer is ${word}.`;
      return `The answer is ${word}.`;
    }
    case "Refunded":
      return "No answer was reached. The requester was repaid.";
  }
}

/** What the countdown on the page is counting down to. */
export function deadlineLabel(status: Status): string {
  switch (status) {
    case "Sealing":
      return "Time left to send sealed answers";
    case "Revealing":
      return "Time left to open the sealed answers";
    case "Deciding":
      return "Time left for the extra answer";
    default:
      return "";
  }
}

/** The status the indexed events imply, so the API can tell when its index is behind the chain. */
export function derivedStatus(events: IndexedEvent[]): Status | null {
  let status: Status | null = null;
  for (const e of events) {
    if (e.name === "created") status = "Sealing";
    else if (e.name === "reveal_open") status = "Revealing";
    else if (e.name === "assigned") status = e.data.sealed_round ? "Sealing" : "Deciding";
    else if (e.name === "claims_open") status = e.data.deciding ? "Deciding" : "Sealing";
    else if (e.name === "final") status = "Final";
    else if (e.name === "refunded") status = "Refunded";
  }
  return status;
}

/**
 * A bytes field of an indexed event, as lowercase hex, or null if it is not bytes. The index keeps
 * what the chain library gave it, and for bytes that is a Uint8Array, which JSON turns into
 * `{"0":150,"1":226,…}`; a hex string or a plain list of numbers is read too.
 */
export function bytesHex(v: unknown): string | null {
  if (typeof v === "string") return /^[0-9a-f]+$/i.test(v) ? v.toLowerCase() : null;
  const byIndex = Array.isArray(v) ? v : v && typeof v === "object" ? Object.keys(v).map((_, i) => (v as Record<string, unknown>)[String(i)]) : null;
  if (!byIndex || byIndex.length === 0) return null;
  if (!byIndex.every((b) => typeof b === "number" && Number.isInteger(b) && b >= 0 && b <= 255)) return null;
  return Buffer.from(byIndex as number[]).toString("hex");
}

export interface Reliability {
  score: number;
  jobs: number;
  label: Tier;
}

/** Jobs a checker needs before its score is shown as more than "New". Same as the contract. */
export const SCORE_MIN_JOBS = 5;

/**
 * A checker's public reliability, from the counters the contract keeps. Same formula as
 * `reliability_of` in the contract: round(100 * (right + 1) / (jobs + 2 * testsFailed + 2)).
 * Informational: it moves no money.
 */
export function reliability(right: number, wrong: number, noShows: number, testsFailed: number): Reliability {
  const jobs = right + wrong + noShows;
  const denom = jobs + 2 * testsFailed + 2;
  const score = Math.floor((200 * (right + 1) + denom) / (2 * denom));
  const label: Tier = jobs < SCORE_MIN_JOBS ? "New" : score >= 90 ? "Good" : score >= 70 ? "Fair" : "Poor";
  return { score, jobs, label };
}

// --- Demo plans -----------------------------------------------------------------
//
// DEMO ONLY. A simulated checker asks the API what to do on a check. "honest" is the
// default. The others exist so a person can watch the contract deal with a checker
// who lies, stays away, or seals an answer and hides it.

export type Behaviour = "honest" | "lie" | "absent" | "hide" | "far";
export const BEHAVIOURS: Behaviour[] = ["honest", "lie", "absent", "hide", "far"];

/** Presets a requester can pick in the demo. `first` and `second` are the two sealed-round checkers in pick order; `extra` is anyone picked later. */
export type Scenario = "honest" | "one_lies" | "one_absent" | "one_hides" | "both_lie" | "liar_wins";
export const SCENARIOS: Record<Scenario, { label: string; note: string; first: Behaviour; second: Behaviour; extra: Behaviour }> = {
  honest: { label: "Both go and look", note: "The two answers match and both checkers are paid at once.", first: "honest", second: "honest", extra: "honest" },
  one_lies: { label: "One lies", note: "The answers differ, a third checker decides, and the liar pays the two who were right.", first: "lie", second: "honest", extra: "honest" },
  one_absent: { label: "One stays away", note: "When the time to seal runs out it is charged a no-show penalty, taken off duty and replaced.", first: "absent", second: "honest", extra: "honest" },
  one_hides: { label: "One hides its answer", note: "It seals, then never opens. That costs the same as a wrong answer, and one more checker answers.", first: "hide", second: "honest", extra: "honest" },
  both_lie: { label: "Both lie the same way", note: "They match, so they are paid. Only a hidden test catches this: try it with a hidden test.", first: "lie", second: "lie", extra: "lie" },
  liar_wins: { label: "A liar wins the vote", note: "One honest checker loses to two liars. Only a hidden test puts it right, and repays the honest one.", first: "honest", second: "lie", extra: "lie" },
};

/**
 * What a simulated checker should do on a check. An explicit per-checker plan wins; otherwise the
 * check's scenario decides by pick order. `sealedOrder` is this checker's position among the
 * sealed-round checkers ever picked for the check (0 = first), or -1 if it was picked as an extra.
 */
export function planFor(scenario: Scenario | null, explicit: Behaviour | null, sealedOrder: number): Behaviour {
  if (explicit) return explicit;
  if (!scenario) return "honest";
  const sc = SCENARIOS[scenario];
  if (sealedOrder === 0) return sc.first;
  if (sealedOrder === 1) return sc.second;
  if (sealedOrder < 0) return sc.extra;
  // A replacement in the sealed round (after a no-show) just does its job.
  return "honest";
}

// --- Relaying -------------------------------------------------------------------

export interface AllowArgs {
  passphrase: string;
  contractId: string;
  tokenId: string;
  tokenCode: string;
  tokenIssuer: string;
}

/**
 * The API relays signed transactions for wallets, but only ones that touch Landed: a call on the
 * Landed contract or the demo token's contract, or a trustline to the demo token. It is not an
 * open relay.
 */
export function transactionAllowed(envelopeXdr: string, a: AllowArgs): { ok: true } | { ok: false; reason: string } {
  let ops: xdr.Operation[];
  try {
    const tx = TransactionBuilder.fromXDR(envelopeXdr, a.passphrase);
    ops = "operations" in tx ? (tx.operations as unknown as xdr.Operation[]) : [];
  } catch {
    return { ok: false, reason: "not a valid transaction envelope" };
  }
  if (ops.length === 0) return { ok: false, reason: "no operations" };
  for (const raw of ops as unknown as Array<ReturnType<typeof Operation.fromXDRObject>>) {
    const op = raw as any;
    if (op.type === "changeTrust") {
      const line = op.line;
      if (line && line.code === a.tokenCode && line.issuer === a.tokenIssuer) continue;
      return { ok: false, reason: "only a trustline to the demo token is allowed" };
    }
    if (op.type === "invokeHostFunction") {
      const fn = op.func as xdr.HostFunction;
      if (fn.type !== "hostFunctionTypeInvokeContract") return { ok: false, reason: "only contract invocations are allowed" };
      const target = Address.fromScAddress(fn.invokeContract.contractAddress).toString();
      if (target === a.contractId || target === a.tokenId) continue;
      return { ok: false, reason: "contract is not Landed or the demo token" };
    }
    return { ok: false, reason: `operation ${op.type} is not allowed` };
  }
  return { ok: true };
}

/** Text limits for a question, so the public record stays small and readable. */
export const LIMITS = { place: 140, question: 200, evidenceBytes: 1_500_000 };

/** Trim, collapse whitespace and drop control characters. */
export function cleanText(s: unknown): string {
  return typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
}

/** What kind of picture is this? Only real raster images are accepted from people. */
export function sniffImage(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

// ---------------------------------------------------------------- reading the chain when the network is unsteady

interface ReadOptions {
  /** Wait before the second try. */
  waitMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Run a read of the chain. If the NETWORK fails (a connect that timed out, a request that was aborted), try once more
 * after a short wait: a read does no harm twice. Anything else, such as the contract's own "no", is thrown at once.
 */
export async function readAgain<T>(read: () => Promise<T>, o: ReadOptions = {}): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    await (o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(o.waitMs ?? 300);
    return await read();
  }
}

/**
 * Read each checker's record, all at once. A read the network failed is tried once more, and if it fails again the record
 * from the last good read (`last`) is used. Dropping the checker instead made a whole zone look short of checkers ("only
 * one checker free") when it was the network, not the zone, that failed. An address the contract says is no checker is left
 * out (null), as before.
 */
export async function readProfiles<P>(addrs: string[], read: (addr: string) => Promise<P>, last: ReadonlyMap<string, P>, o: ReadOptions = {}): Promise<(P | null)[]> {
  return Promise.all(
    addrs.map(async (a) => {
      try {
        return await readAgain(() => read(a), o);
      } catch (e) {
        return isNetworkError(e) ? (last.get(a) ?? null) : null;
      }
    }),
  );
}
