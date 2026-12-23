// npm run unpause
// Unpauses the saved deployment if it is paused, signing as the owner (admin). A scenario that stops
// halfway after `pause` (for example `npm run evidence` interrupted during `ownership`) can leave it paused.
import { LandedChain, addr, loadState } from "@landed/shared";

const s = loadState();
const c = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
c.setViewSource(s.keeper.public);

const owner = await c.view<string | null>("get_owner");
const paused = await c.view<boolean>("paused");
console.log(`contract ${s.contractId}: owner ${owner}, paused ${paused}`);
if (!paused) {
  console.log("nothing to do.");
} else if (owner !== s.admin.public) {
  console.log(`the saved admin key (${s.admin.public}) is not the owner, so it cannot unpause. The owner must sign.`);
  process.exit(1);
} else {
  const r = await c.invoke(s.admin.secret, "unpause", addr(s.admin.public));
  console.log(`unpaused in tx ${r.hash}; paused now: ${await c.view<boolean>("paused")}`);
}
