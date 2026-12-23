// npm run ui-tour [-- --url http://localhost:4000]
//
// Drives the REAL web app in a real Chrome (headless) and checks the whole story:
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
import { join } from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { REPO_ROOT } from "@landed/shared";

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
  // The testnet banner is sticky; pin it to the top so full-page captures do not repeat it mid-page.
  await page.addStyleTag({ content: ".banner{position:static !important}" });
  await page.screenshot({ path: join(OUT, `${name}.png`) as `${string}.png`, fullPage: true });
  log(`screenshot ${name}.png`);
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
    const supported = await page.goto(`${url}/#/send`).then(() => page.evaluate(() => !!window.PublicKeyCredential));
    check("browser exposes WebAuthn", supported);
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
    await waitText(page, /paying the naira/, 90, "live payout");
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
    await page.goto(`${url}/#/send`);
    await page.waitForSelector("#amount");
    await fundWallet(page);
    await shot(page, "10-send-phone");
    await click(page, /^get quote$/);
    await waitText(page, /Your quote/, 60, "quote");
    await shot(page, "11-quote-phone");
    await click(page, /^send payout$/);
    await waitText(page, /paying the naira/, 90, "live payout");
    await click(page, /kill provider a/);
    await waitText(page, /Kill provider A: done/, 20, "kill acknowledged");
    await shot(page, "12-live-countdown-phone");
    await waitText(page, /taking over|Backup in progress/i, 150, "backup takes over");
    await shot(page, "13-backup-takes-over-phone");
    await waitText(page, /Confirm below|Did the recipient get the money/, 120, "backup proof");
    await click(page, /yes, i got it/);
    await waitText(page, /The first provider failed, but the payment still arrived/, 90, "settled after failover");
    check("failover: provider A killed, provider B completed the payout (phone UI)", true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    check("no horizontal scroll at 375 px on the live payout page", !overflow);
    await shot(page, "14-settled-after-failover-phone");
    await page.goto(`${url}/#/providers`);
    await waitText(page, /Inside the contract/, 30, "providers page");
    await shot(page, "15-providers-phone");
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
    await page.goto(`${url}/#/send`);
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
    check("paying the address funded the payout", true);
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
    await page.waitForSelector("#amount");
    await fundWallet(page);
    await click(page, /create an openzeppelin wallet/);
    await waitText(page, /The recipient, with an OpenZeppelin wallet/, 240, "OpenZeppelin wallet creation (deployed through the relayer)");
    check("OpenZeppelin smart account created through Smart Account Kit and deployed by the relayer", true);
    await click(page, /^get quote$/);
    await waitText(page, /Your quote/, 60, "quote");
    await click(page, /^send payout$/);
    await waitText(page, /paying the naira/, 90, "live payout");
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

async function main() {
  const health = await fetch(`${url}/health`).then((r) => r.ok, () => false);
  if (!health) throw new Error(`No demo at ${url}. Start it with: npm run demo`);
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
  for (const [name, fn] of [["passkey", passkeyFlow], ["failover", failoverFlow], ["deposit", depositFlow], ["oz", ozFlow]] as const) {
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
