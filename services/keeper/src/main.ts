import { LandedChain, errorText, installCrashGuard, loadState, rateLimited } from "@landed/shared";
import { createKeeper } from "./keeper.js";

installCrashGuard("keeper");

const s = loadState();
const which = process.env.KEEPER ?? "1";
const kp = which === "2" ? s.keeper2 : s.keeper;
const chain = new LandedChain(s.network.rpc, s.network.passphrase, s.contractId);
chain.setViewSource(kp.public);

// The keeper finds checks from the contract's own events, not from the API: it needs nobody's help.
let cursor = Number(process.env.KEEPER_START_LEDGER ?? s.deployedLedger);

const keeper = createKeeper({
  getCheck: (id) => chain.getCheck(id),
  chainTime: () => chain.chainTime(),
  call: (action, id) => (action === "advance" ? chain.advance(kp.secret, Buffer.from(id, "hex")) : chain.releaseStakes(kp.secret, Buffer.from(id, "hex"))),
  discover: async () => {
    const opened: string[] = [];
    const closed: string[] = [];
    const { events, latest } = await chain.events(cursor);
    for (const e of events) {
      if (!e.checkId) continue;
      if (e.name === "created") opened.push(e.checkId);
      if (e.name === "refunded" || e.name === "stakes_released" || e.name === "test_revealed") closed.push(e.checkId);
    }
    cursor = Math.max(cursor, latest - 1);
    return { opened, closed };
  },
  log: (m) => console.log(`[keeper ${which}] ${m}`),
});

console.log(`[keeper ${which}] watching ${s.contractId} as ${kp.public}`);
let running = false;
const tickFailed = rateLimited(console.log); // a failing network once wrote this line every 3 seconds for hours
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await keeper.tick();
  } catch (e) {
    tickFailed(`[keeper ${which}] tick failed: ${errorText(e)}`);
  } finally {
    running = false;
  }
}, 3000);
