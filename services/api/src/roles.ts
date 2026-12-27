// Who holds each role, for the "Who runs what" panel on the Network page. Public addresses only: the keys themselves
// never leave the state folder, and nothing here can change a thing.
//
// What the CONTRACT says (owner, examiner, ID desk, upgrade delay) is read from the contract, because that is what it enforces.
// The keepers, the sponsor and the x402 gateway are not known to the contract at all: they are accounts this server runs,
// so they come from this server's own state.

export interface RolesState {
  contractId: string;
  admin: { public: string };
  examiner: { public: string };
  keeper: { public: string };
  keeper2: { public: string };
  sponsor: { public: string };
  gateway: { public: string };
}

/** The two contract reads this needs. `LandedChain` has both. */
export interface RolesChain {
  view<T = unknown>(method: string): Promise<T>;
  getAttester(): Promise<string | null>;
}

export interface Roles {
  contract_id: string;
  /** Who the contract answers to. `contract` is a multisig account; `held_here` is true while this server holds the key. */
  owner: { address: string; kind: "account" | "contract"; held_here: boolean } | null;
  /** The upgrade timelock, and whether an upgrade has been announced and is waiting. */
  upgrade: { delay_seconds: number | null; pending: boolean | null };
  examiner: { address: string; held_here: boolean } | null;
  /** An ed25519 public key as hex, not a Stellar address. `simulated` is true while nothing real is checked: the simulated desk, a provider's sandbox, or a fake. `provider` is null at the simulated desk. */
  desk: { public_key: string; set_on_chain: boolean; simulated: boolean; label: string; provider: string | null; held_here: boolean; recovery: boolean };
  keepers: string[];
  sponsor: string;
  gateway: string;
}

/** Any one read that fails is reported as unknown (null), not as an error: the panel still shows the rest. */
const orNull = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export async function rolesOf(chain: RolesChain, s: RolesState, deskPublicHex: string, desk: { simulated: boolean; label: string; provider: string | null; recovery?: boolean } = { simulated: true, label: "ID desk (no real check)", provider: null }): Promise<Roles> {
  const [owner, examiner, attester, delay, pending] = await Promise.all([
    orNull(chain.view<string | null>("get_owner")),
    orNull(chain.view<string>("get_examiner")),
    orNull(chain.getAttester()),
    orNull(chain.view<bigint | number>("get_upgrade_delay")),
    orNull(chain.view<unknown>("get_pending_upgrade")),
  ]);
  return {
    contract_id: s.contractId,
    owner: owner ? { address: owner, kind: owner.startsWith("C") ? "contract" : "account", held_here: owner === s.admin.public } : null,
    // `get_pending_upgrade` is an Option: nothing means none. A failed read (null from orNull, and from None) is shown as unknown only when the delay failed too.
    upgrade: { delay_seconds: delay === null ? null : Number(delay), pending: delay === null ? null : pending !== null && pending !== undefined },
    examiner: examiner ? { address: examiner, held_here: examiner === s.examiner.public } : null,
    desk: { public_key: attester ?? deskPublicHex, set_on_chain: attester !== null, simulated: desk.simulated, label: desk.label, provider: desk.provider, held_here: (attester ?? deskPublicHex) === deskPublicHex, recovery: desk.recovery === true },
    keepers: [s.keeper.public, s.keeper2.public],
    sponsor: s.sponsor.public,
    gateway: s.gateway.public,
  };
}
