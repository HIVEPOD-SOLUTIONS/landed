// npm run multisig -- status | adopt [--signers 3] [--threshold 2] | handback
//
// Puts the Landed contract under an M-of-N multisig account (contracts/multisig-account), so
// upgrading, pausing, changing rules and withdrawing fees all need M keys. Testnet only.
//   status    who owns the contract, and the saved multisig keys if there are any
//   adopt     deploy a multisig account, save its keys (STATE_DIR/multisig.json) and move ownership to it
//   handback  give the ownership back to the saved admin key, signed by M of the saved keys
// The keys in multisig.json are TESTNET secrets in the git-ignored state directory. Never commit them.
// The admin account pays the fees: no running service sends transactions from it, so nothing
// races it for its sequence numbers.
import { LandedChain, adoptMultisig, handBackFromMultisig, loadMultisig, loadState, multisigFor } from "@landed/shared";

const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const s = loadState();
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(s.keeper.public);
const log = (m: string) => console.log(`[multisig] ${m}`);
const owner = await chain.view<string | null>("get_owner");
// The keys of whichever saved multisig account owns the contract now, else the latest saved ones.
const file = (owner ? multisigFor(owner) : null) ?? loadMultisig();

switch (args[0]) {
  case "adopt": {
    if (owner !== s.admin.public) throw new Error(`the saved admin ${s.admin.public} is not the owner (${owner}); hand ownership back first`);
    const r = await adoptMultisig(chain, s.admin, s.admin, { signers: Number(flag("signers") ?? 3), threshold: Number(flag("threshold") ?? 2), log });
    for (const t of r.txs) log(`${t.kind}\n    https://stellar.expert/explorer/testnet/tx/${t.hash}`);
    log(`done. The contract is now owned by ${r.file.contractId}. To undo: npm run multisig -- handback`);
    break;
  }
  case "handback": {
    if (!file) throw new Error("no saved multisig keys (STATE_DIR/multisig.json)");
    if (owner !== file.contractId) throw new Error(`the saved multisig ${file.contractId} is not the owner (${owner})`);
    for (const t of await handBackFromMultisig(chain, file, s.admin, s.admin)) log(`${t.kind}\n    https://stellar.expert/explorer/testnet/tx/${t.hash}`);
    log(`done. The owner is ${s.admin.public} again.`);
    break;
  }
  default:
    log(`contract ${s.contractId}`);
    log(`owner ${owner}${owner === s.admin.public ? " (the saved admin key)" : owner === file?.contractId ? " (the saved multisig account)" : ""}`);
    log(file ? `saved multisig ${file.contractId}: ${file.threshold} of ${file.signers.length}` : "no saved multisig");
}
