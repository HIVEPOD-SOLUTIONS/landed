// npm run ui-tour [-- --url http://localhost:4000]
//
// Drives the REAL web app in a real Chrome (headless) and checks the whole story.
// Every flow starts on the landing page and creates a SENDER account with a passkey;
// every payout is then locked, confirmed or paid with that passkey (fees sponsored).
//   1. a normal flow with a recipient PASSKEY: a WebAuthn virtual authenticator
//      (Chrome's built-in software authenticator) creates the passkey and signs the
//      confirmation, so the app's actual navigator.credentials code runs;
//   2. a failover flow with the "Kill provider A" button;
//   3. a deposit-address flow;
// and saves screenshots at phone (375 px) and desktop width to docs/screenshots/.
//
// Needs a running demo (npm run demo) and Google Chrome (set CHROME=/path to override).
// The virtual authenticator is software: it proves the app's passkey code and the
// contract's verification work together, not that a particular phone's fingerprint
// sensor does.

import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { decodeFunctionData } from "viem";
import { arcTestnet } from "viem/chains";
import { join } from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { CCTP, DEPOSIT_FOR_BURN_WITH_HOOK_ABI, ERC20_APPROVE_ABI, REPO_ROOT, buildBurnCall } from "@landed/shared";

const args = process.argv.slice(2);
const url = (args.includes("--url") ? args[args.indexOf("--url") + 1] : undefined) ?? "http://localhost:4000";
const OUT = join(REPO_ROOT, "docs", "screenshots");
mkdirSync(OUT, { recursive: true });

const log = (m: string) => console.log(`[ui-tour] ${m}`);
const results: { name: string; ok: boolean; note?: string }[] = [];
const check = (name: string, ok: boolean, note?: string) => {
  results.push({ name, ok, note });
  log(`${ok ? "PASS" : "FAIL"} ${name}${note ? `: ${note}` : ""}`);
};

async function text(page: Page): Promise<string> {
  return page.evaluate(() => document.body.innerText);
}

async function waitText(page: Page, re: RegExp, timeoutS: number, what: string): Promise<void> {
  const end = Date.now() + timeoutS * 1000;
  for (;;) {
    if (re.test(await text(page))) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what} (${re})`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function click(page: Page, label: RegExp | string, what = String(label)): Promise<void> {
  const src = label instanceof RegExp ? label.source : label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ok = await page.evaluate((source) => {
    const re = new RegExp(source, "i");
    const els = Array.from(document.querySelectorAll("button, [role=radio]")) as HTMLButtonElement[];
    const el = els.find((e) => re.test(e.innerText) && !e.disabled);
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.click();
    return true;
  }, src);
  if (!ok) throw new Error(`no enabled button matching ${what}`);
}

async function shot(page: Page, name: string): Promise<void> {
  // The phone top bar is sticky; pin it to the top so full-page captures do not repeat it mid-page.
  await page.addStyleTag({ content: ".banner,.topbar{position:static !important}" });
  await page.screenshot({ path: join(OUT, `${name}.png`) as `${string}.png`, fullPage: true });
  log(`screenshot ${name}.png`);
}

/** Create a sender account with a passkey (the virtual authenticator answers), from the Send page. */
async function signUp(page: Page): Promise<string> {
  await waitText(page, /Create account with a passkey/, 30, "the sign-in screen");
  await click(page, /^create account with a passkey$/);
  await page.waitForSelector("[data-testid=account-address]", { timeout: 180_000 });
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem("landed.session.v1") ?? "null") as { kind: string; account: string } | null);
  return session && session.kind === "passkey" ? session.account : "";
}

async function fundWallet(page: Page): Promise<void> {
  await click(page, /get test tokens/);
  await waitText(page, /1000\.00 tUSDC|Added 1,000 test tokens|already has enough/i, 120, "test tokens");
}

async function launch(width: number, height: number, mobile: boolean): Promise<{ browser: Browser; page: Page }> {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
    defaultViewport: { width, height, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile },
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000);
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  return { browser, page };
}

async function addAuthenticator(page: Page): Promise<void> {
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

// ---------------------------------------------------------------------------

async function passkeyFlow(): Promise<void> {
  log("--- 1. normal payout, recipient confirms with a PASSKEY (desktop) ---");
  const { browser, page } = await launch(1100, 900, false);
  try {
    await addAuthenticator(page);
    const supported = await page.goto(`${url}/`).then(() => page.evaluate(() => !!window.PublicKeyCredential));
    check("browser exposes WebAuthn", supported);
    await waitText(page, /The payment didn't\./, 30, "landing page");
    await shot(page, "00-landing-desktop");
    await page.goto(`${url}/#/send`);
    await shot(page, "00-signin-desktop");
    const account = await signUp(page);
    check("sender created an account with a passkey (a C… smart account only the passkey controls)", /^C[A-Z2-7]{55}$/.test(account), account.slice(0, 10) + "…");
    await page.waitForSelector("#amount");
    await fundWallet(page);
    await shot(page, "01-send-desktop");

    await click(page, /create a recipient passkey/);
    await waitText(page, /The recipient, with a passkey/, 90, "passkey creation");
    check("passkey created through navigator.credentials.create and a smart account deployed", true);

    await click(page, /^get quote$/);
    await waitText(page, /Your quote/, 60, "quote");
    await shot(page, "02-quote-desktop");
    await click(page, /^send payout$/);
    await waitText(page, /paying the naira/, 120, "live payout");
    check("payout locked with the sender's passkey signature (fee sponsored)", true);
    await shot(page, "03-live-payout-desktop");

    await waitText(page, /Confirm with your passkey/, 180, "proof, then the passkey confirm card");
    await shot(page, "04-passkey-confirm-desktop");
    await click(page, /confirm with passkey/);
    await waitText(page, /Done\. The payment arrived|Done/, 120, "settlement after the passkey confirmation");
    const t = await text(page);
    check("recipient confirmed with the passkey (WebAuthn assertion verified on chain, fee sponsored)", /Receipt confirmed/i.test(t) || /Settled/i.test(t));
    await shot(page, "05-settled-desktop");
  } finally {
    await browser.close();
  }
}

async function failoverFlow(): Promise<void> {
  log("--- 2. failover with the Kill button (phone width) ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    await addAuthenticator(page);
    await page.goto(`${url}/#/send`);
    const account = await signUp(page);
    await page.waitForSelector("#amount");
    await fundWallet(page);
    await shot(page, "10-send-phone");
    await click(page, /^get quote$/);
    await waitText(page, /Your quote/, 60, "quote");
    await shot(page, "11-quote-phone");
    await click(page, /^send payout$/);
    await waitText(page, /paying the naira/, 120, "live payout");
    await click(page, /kill provider a/);
    await waitText(page, /Kill provider A: done/, 20, "kill acknowledged");
    await shot(page, "12-live-countdown-phone");
    await waitText(page, /taking over|Backup in progress/i, 150, "backup takes over");
    await shot(page, "13-backup-takes-over-phone");
    await waitText(page, /Confirm below|Did the recipient get the money/, 120, "backup proof");
    await click(page, /yes, i got it/);
    await waitText(page, /The first provider failed, but the payment still arrived/, 120, "settled after failover");
    check("failover: provider A killed, provider B completed the payout; the sender confirmed with the passkey (phone UI)", true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    check("no horizontal scroll at 375 px on the live payout page", !overflow);
    await shot(page, "14-settled-after-failover-phone");
    await page.goto(`${url}/#/providers`);
    await waitText(page, /Inside the contract/, 30, "providers page");
    await shot(page, "15-providers-phone");
    // Sign out, then sign back in with the same passkey: the server checks the signature against the key held on chain.
    await page.evaluate(() => localStorage.removeItem("landed.session.v1"));
    await page.goto(`${url}/#/signin`);
    await page.reload();
    await click(page, /^sign in with a passkey$/);
    await waitText(page, /You are signed in|Send money to a bank account/, 60, "sign-in");
    const again = await page.evaluate(() => (JSON.parse(localStorage.getItem("landed.session.v1") ?? "null") as { account: string } | null)?.account ?? "");
    check("signing in again with the passkey opens the same account", again === account && account !== "", again.slice(0, 10) + "…");
  } finally {
    await browser.close();
    // The Kill button left provider A stopped: revive it so the next flow can get a quote.
    await fetch(`${url}/demo/reset`, { method: "POST" }).catch(() => null);
  }
}

async function depositFlow(): Promise<void> {
  log("--- 3. deposit address (phone width) ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    await addAuthenticator(page);
    await page.goto(`${url}/#/send`);
    await signUp(page);
    await page.waitForSelector("#amount");
    await fundWallet(page);
    await click(page, /from any wallet/);
    await click(page, /^get quote$/);
    await waitText(page, /Your quote/, 60, "quote");
    await click(page, /create deposit address/);
    await waitText(page, /Pay from any wallet/, 90, "deposit panel");
    const addr = await page.$eval("[data-testid=deposit-address]", (e) => (e as HTMLElement).innerText.trim());
    check("deposit address is a W… muxed contract address", /^W[A-Z2-7]{68,}$/.test(addr), addr.slice(0, 14) + "…");
    await shot(page, "20-deposit-address-phone");
    await click(page, /pay the exact amount/);
    await waitText(page, /Deposit received/, 120, "funding after the deposit");
    check("paying the address from the passkey account funded the payout", true);
    await shot(page, "21-funded-phone");
  } finally {
    await browser.close();
  }
}

async function ozFlow(): Promise<void> {
  log("--- 4. recipient confirms with an OpenZeppelin smart account (Smart Account Kit, relayer pays) ---");
  const { browser, page } = await launch(1100, 900, false);
  try {
    await addAuthenticator(page);
    await page.goto(`${url}/#/send`);
    await signUp(page);
    await page.waitForSelector("#amount");
    await fundWallet(page);
    await click(page, /create an openzeppelin wallet/);
    await waitText(page, /The recipient, with an OpenZeppelin wallet/, 240, "OpenZeppelin wallet creation (deployed through the relayer)");
    check("OpenZeppelin smart account created through Smart Account Kit and deployed by the relayer", true);
    await click(page, /^get quote$/);
    await waitText(page, /Your quote/, 60, "quote");
    await click(page, /^send payout$/);
    await waitText(page, /paying the naira/, 120, "live payout");
    await waitText(page, /Confirm with your OpenZeppelin wallet/, 180, "proof, then the OpenZeppelin confirm card");
    await shot(page, "30-oz-confirm-desktop");
    await click(page, /confirm with passkey/);
    await waitText(page, /Done\. The payment arrived|Done/, 180, "settlement after the OpenZeppelin confirmation");
    const t = await text(page);
    check("recipient confirmed with the OpenZeppelin account (passkey signature verified on chain, relayer paid the fee)", /Receipt confirmed/i.test(t) || /Settled/i.test(t));
    await shot(page, "31-oz-settled-desktop");
  } finally {
    await browser.close();
  }
}

/**
 * CCTP from the browser, with a STAND-IN EVM wallet (window.ethereum) and a FAKE of Circle's attestation
 * service. It proves the frontend asks the wallet for the right two Arc transactions and carries Circle's
 * answer to the API. It does not move real USDC: the final mint is refused by Circle's real forwarder on
 * testnet, because the fake message is not a real one, and the card must show that refusal.
 *
 * Needs the Circle-USDC instance, with the API started pointing at the fake attestation service:
 *   LANDED_STATE_DIR=$PWD/.landed-circle CCTP_IRIS_URL=http://127.0.0.1:4591 npm run demo
 *   LANDED_STATE_DIR=$PWD/.landed-circle npm run ui-tour -- --only cctp
 */
async function cctpFlow(): Promise<void> {
  log("--- 4b. CCTP from the browser (stand-in EVM wallet, fake attestation service) ---");
  const info = (await (await fetch(`${url}/demo/info`)).json()) as { token: { mode: string } };
  if (info.token.mode !== "circle") {
    log("SKIP cctp: this demo uses the self-issued token. Start the Circle-USDC instance (see the comment above this flow).");
    return;
  }
  const irisPort = Number(new URL(process.env.CCTP_IRIS_URL ?? "http://127.0.0.1:4591").port || 4591);
  const iris = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ messages: [{ message: `0x${"ab".repeat(120)}`, attestation: `0x${"cd".repeat(65)}`, status: "complete" }] }));
    void req;
  }).listen(irisPort, "127.0.0.1");
  const { browser, page } = await launch(1100, 900, false);
  const EVM = "0x1111111111111111111111111111111111111111";
  try {
    // Injected as plain JavaScript text: functions passed to evaluateOnNewDocument get helper calls added
    // by the TypeScript runner that do not exist inside the page.
    await page.evaluateOnNewDocument(`
      (function () {
        var account = ${JSON.stringify(EVM)};
        var chainIdHex = ${JSON.stringify(`0x${arcTestnet.id.toString(16)}`)};
        var calls = [];
        var n = 0;
        window.__evm = { calls: calls };
        function hash(i) { return "0x" + i.toString(16).padStart(64, "0"); }
        window.ethereum = {
          on: function () {},
          removeListener: function () {},
          request: async function (args) {
            calls.push({ method: args.method, params: args.params });
            switch (args.method) {
              case "eth_requestAccounts":
              case "eth_accounts": return [account];
              case "eth_chainId": return chainIdHex;
              case "wallet_switchEthereumChain": return null;
              case "eth_sendTransaction": n += 1; return hash(n + 0xa000);
              case "eth_getTransactionReceipt":
                return { transactionHash: args.params[0], blockHash: hash(9), blockNumber: "0x10", from: account, to: account, status: "0x1", gasUsed: "0x5208", cumulativeGasUsed: "0x5208", effectiveGasPrice: "0x1", logs: [], logsBloom: "0x" + "00".repeat(256), transactionIndex: "0x0", type: "0x2", contractAddress: null };
              case "eth_blockNumber": return "0x11";
              default: return "0x1";
            }
          }
        };
      })();
    `);
    await addAuthenticator(page);
    await page.goto(`${url}/#/send`);
    const recipient = await signUp(page);
    await page.waitForSelector("[data-testid=cctp-card]");
    await page.$eval("#cctp-amount", (el) => ((el as HTMLInputElement).value = ""));
    await page.type("#cctp-amount", "5");
    await click(page, /bridge from arc/);
    // Fake attestation arrives at once; the mint then goes to the REAL forwarder, which refuses the fake message.
    const consoleErrors: string[] = [];
    page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
    page.on("pageerror", (e) => consoleErrors.push(String(e)));
    try {
      await waitText(page, /Circle's forwarder refused this message/, 120, "the mint step to be refused by Circle's forwarder");
    } catch (e) {
      const card = await page.$eval("[data-testid=cctp-card]", (el) => (el as HTMLElement).innerText).catch(() => "(card not found)");
      log(`card shows:\n${card}\nconsole errors: ${consoleErrors.join(" | ") || "none"}`);
      throw e;
    }

    const sent = await page.evaluate(() => ((window as unknown as { __evm: { calls: { method: string; params?: { to: string; data: string; from: string }[] }[] } }).__evm.calls.filter((c) => c.method === "eth_sendTransaction").map((c) => c.params![0]!)));
    check("the wallet was asked for exactly two transactions (approve, then burn)", sent.length === 2, `${sent.length} sent`);
    const want = buildBurnCall(5_000_000n, recipient);
    const approve = decodeFunctionData({ abi: ERC20_APPROVE_ABI, data: sent[0]!.data as `0x${string}` });
    check("approve: Arc USDC, spender is the Arc TokenMessenger, amount 5 USDC", sent[0]!.to.toLowerCase() === CCTP.arc.usdc.toLowerCase() && approve.args[0].toLowerCase() === CCTP.arc.tokenMessenger.toLowerCase() && approve.args[1] === 5_000_000n);
    const burn = decodeFunctionData({ abi: DEPOSIT_FOR_BURN_WITH_HOOK_ABI, data: sent[1]!.data as `0x${string}` });
    check("burn goes to the Arc TokenMessenger", sent[1]!.to.toLowerCase() === CCTP.arc.tokenMessenger.toLowerCase());
    check("burn arguments are exactly the safe ones: Circle's forwarder as mintRecipient AND destinationCaller, this wallet only in the hook data", JSON.stringify(burn.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) === JSON.stringify(want.burn.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    const calls = await page.evaluate(() => (window as unknown as { __evm: { calls: { method: string }[] } }).__evm.calls.map((c) => c.method));
    check("the app asked the wallet for an account and to switch to Arc Testnet", calls.includes("eth_requestAccounts") && calls.includes("wallet_switchEthereumChain"));
    const states = await page.$$eval("[data-testid=cctp-steps] li", (lis) => lis.map((l) => `${l.getAttribute("data-step")}:${l.getAttribute("data-state")}`));
    check("every step before the mint shows as done", ["prepare", "wallet", "network", "approve", "burn", "attest"].every((k) => states.includes(`${k}:done`)), states.join(" "));
    check("the failed mint step is not marked done and a Resume button is offered", !states.includes("mint:done") && (await page.$("[data-testid=cctp-resume]")) !== null);
  } finally {
    iris.close();
    await browser.close();
  }
}

async function main() {
  const health = await fetch(`${url}/health`).then((r) => r.ok, () => false);
  if (!health) throw new Error(`No demo at ${url}. Start it with: npm run demo`);
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
  for (const [name, fn] of [["passkey", passkeyFlow], ["failover", failoverFlow], ["deposit", depositFlow], ["oz", ozFlow], ["cctp", cctpFlow]] as const) {
    if (only && only !== name) continue;
    try {
      await fn();
    } catch (e) {
      check(`${name} flow`, false, e instanceof Error ? e.message : String(e));
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n[ui-tour] ${results.length - failed}/${results.length} checks passed. Screenshots in docs/screenshots/`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
