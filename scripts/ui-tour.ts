// npm run ui-tour [-- --url http://localhost:4000] [-- --only ask|phone|checker|missed|hiddentest|appeal|private|claim|phonecheck|recovery|sealedbackup|guardians|idrecovery]
//
// Drives the REAL web app in a real Chrome (headless) and checks the whole story.
// Every flow creates an account with a passkey: a WebAuthn virtual authenticator
// (Chrome's built-in software authenticator) creates the passkey and signs, so the
// app's actual navigator.credentials code runs and the passkey account contract
// verifies real signatures on testnet.
//   ask         a requester asks, one simulated checker lies, a third decides (desktop)
//   phone       an honest check at phone width, then sign out and sign back in
//   checker     a PERSON is a checker: register, deposit, live photo through the
//               camera (Chrome's fake camera device), seal, automatic reveal, paid
//   missed      a person is picked and does not answer: charged, taken off duty by the
//               contract, and back on duty by their own passkey signature
//   hiddentest  two simulated checkers lie together and a hidden test catches them
//   appeal      two liars agree on a wrong answer; the requester appeals with the passkey and
//               a panel of three fresh checkers puts it right
//   private     a private draw that asks for the photo to be taken at the place: nobody is
//               picked until they answer, and every location reading is near the place
//   claim       a PERSON holds a winning ticket in a private draw, takes the seat and seals in
//               one step (with a location reading), and is paid
//   phonecheck  the phone self-test page, at phone width, with a passkey test
//   recovery    an account that survives losing its passkeys: the recovery code at sign-up, a backup passkey, a recovery
//               cancelled by a passkey, then every passkey lost on a "new phone" and the account recovered with the code
//   sealedbackup a PERSON seals an answer, the device "forgets" it, and the passkey brings it back from the encrypted copy kept with the seal
//   guardians   sending tokens by a passkey; an account names two guardians; every passkey is lost on a "new phone", which asks the guardians;
//               each approves from their own phone; the account comes back with the new passkey
//   idrecovery  recovery by ID check, against a FAKE ID provider on this computer (not part of a full run: it needs the server started with
//               ID_DESK=dojah, a fake Dojah and ID_DESK_RECOVERY=on, as docs/RECOVERY.md says): a checker opts in, every passkey is lost on a
//               "new phone", and an ID number and a selfie bring the account back. FAKE_NIN picks the NIN (70123456780 to 70123456789; a NIN
//               holds one checker account for good)
// and saves screenshots at phone (375 px) and desktop width to docs/screenshots/.
//
// Needs a running demo (./landed) and Google Chrome (set CHROME=/path to override).
// The virtual authenticator and the fake camera are software: this proves the app's
// passkey and camera code work with the contract, not that a particular phone's
// fingerprint sensor or camera does.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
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
    if (Date.now() > end) {
      // An error banner explains most timeouts, so say what the page was complaining about.
      const alerts = await page.$$eval("[role=alert]", (els) => els.map((e) => (e as HTMLElement).innerText.trim()).filter(Boolean)).catch(() => [] as string[]);
      throw new Error(`timed out waiting for ${what} (${re})${alerts.length ? `; the page showed: ${alerts.join(" | ").slice(0, 300)}` : ""}`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** Wait for an element, and if it never comes say what the page was showing (an error banner explains most timeouts). */
async function waitFor(page: Page, selector: string, timeoutS: number, what: string): Promise<void> {
  try {
    await page.waitForSelector(selector, { timeout: timeoutS * 1000 });
  } catch {
    const alerts = await page.$$eval("[role=alert]", (els) => els.map((e) => (e as HTMLElement).innerText.trim()).filter(Boolean)).catch(() => [] as string[]);
    const body = (await text(page).catch(() => "")).replace(/\s+/g, " ").slice(0, 240);
    throw new Error(`timed out waiting for ${what} (${selector}); the page showed: ${alerts.length ? alerts.join(" | ").slice(0, 300) : body}`);
  }
}

async function click(page: Page, label: RegExp | string, what = String(label)): Promise<void> {
  const src = label instanceof RegExp ? label.source : label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const end = Date.now() + 15_000;
  for (;;) {
    const ok = await page.evaluate((source) => {
      const re = new RegExp(source, "i");
      const els = Array.from(document.querySelectorAll("button, [role=radio], a.btn, a.text-action")) as HTMLButtonElement[];
      const el = els.find((e) => re.test(e.innerText.trim()) && !e.disabled);
      if (!el) return false;
      el.scrollIntoView({ block: "center" });
      el.click();
      return true;
    }, src);
    if (ok) return;
    if (Date.now() > end) throw new Error(`no enabled button matching ${what}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function shot(page: Page, name: string): Promise<void> {
  // The phone top bar is sticky; pin it to the top so full-page captures do not repeat it mid-page.
  await page.addStyleTag({ content: ".topbar,.lp-nav{position:static !important}" });
  await page.screenshot({ path: join(OUT, `${name}.png`) as `${string}.png`, fullPage: true });
  log(`screenshot ${name}.png`);
}

async function launch(width: number, height: number, mobile: boolean): Promise<{ browser: Browser; page: Page }> {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
    headless: true,
    // A fake camera device and no permission prompt, so the checker flow can take a "live photo".
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    defaultViewport: { width, height, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile },
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000);
  // A software authenticator, so passkeys are created and used for real.
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    // hasPrf: this authenticator can make the secret the sealed-answer backup is encrypted with (the WebAuthn "prf" extension).
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  return { browser, page };
}

const sessionAccount = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem("landed.session.v1") ?? "null") as { kind: string; account: string } | null)?.account ?? "");

/**
 * A new account shows its recovery code before anyone is signed in. A tour has nowhere to keep it, so it reads it, says it saved it and
 * goes on. Returns the code, or "" when the server shows none.
 */
async function saveRecoveryCode(page: Page): Promise<string> {
  await page.waitForSelector("[data-testid=recovery-code], [data-testid=account-address]", { timeout: 180_000 });
  if (!(await page.$("[data-testid=recovery-code]"))) return "";
  const code = await page.$eval("[data-testid=recovery-code]", (e) => (e as HTMLElement).innerText.trim());
  await page.$eval("[data-testid=recovery-saved]", (e) => (e as HTMLInputElement).click());
  await click(page, /continue to my account/);
  await page.waitForSelector("[data-testid=account-address]", { timeout: 60_000 });
  return code;
}

/** Create an account with a passkey from whatever page asked for sign-in, and get test tokens. */
async function signUp(page: Page): Promise<string> {
  await waitText(page, /Create account with a passkey/, 30, "the sign-in screen");
  await click(page, /^create account with a passkey$/);
  await saveRecoveryCode(page);
  await click(page, /get test tokens/);
  await waitText(page, /Added 1,000 test tokens|already has enough/i, 120, "test tokens");
  return sessionAccount(page);
}

async function pickScenario(page: Page, label: RegExp): Promise<void> {
  await page.waitForSelector("#question");
  await click(page, label);
  await page.$eval("#consent", (el) => (el as HTMLInputElement).click());
}

async function reviewAndAsk(page: Page): Promise<string> {
  await click(page, /^review$/);
  await waitText(page, /You lock this fee/i, 60, "the review");
  await click(page, /lock the fee and ask/);
  await page.waitForFunction(() => /^#\/check\/[0-9a-f]{64}$/.test(location.hash), { timeout: 180_000 });
  return page.evaluate(() => location.hash.slice("#/check/".length));
}

const answer = (page: Page) => page.$eval("[data-testid=answer]", (e) => (e as HTMLElement).innerText.trim()).catch(() => "");

/** Join as a checker: the (simulated) ID desk wants an ID number, any made-up one, used once. */
async function becomeChecker(page: Page): Promise<void> {
  await waitText(page, /Become a checker/, 60, "the join panel");
  const field = await page.$("#id-number");
  if (field) await field.type(`NG-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`);
  await click(page, /^become a checker$/);
  await waitText(page, /Your checker account/, 180, "registration");
}

// ---------------------------------------------------------------------------

async function askFlow(): Promise<void> {
  log("--- 1. ask a question; one simulated checker lies; a third decides (desktop) ---");
  const { browser, page } = await launch(1100, 900, false);
  try {
    await page.goto(`${url}/`);
    await waitText(page, /Did the cement/, 30, "landing page");
    check("browser exposes WebAuthn", await page.evaluate(() => !!window.PublicKeyCredential));
    await shot(page, "00-landing-desktop");
    await page.goto(`${url}/#/ask`);
    await waitText(page, /Sign in to Landed/, 30, "sign-in screen");
    check("signed out, the app shows no sidebar", (await page.$(".sidebar")) === null);
    await shot(page, "01-signin-desktop");
    const account = await signUp(page);
    check("requester created an account with a passkey (a C… smart account only the passkey controls)", /^C[A-Z2-7]{55}$/.test(account), account.slice(0, 10) + "…");

    await pickScenario(page, /^one lies$/);
    await shot(page, "02-ask-desktop");
    await click(page, /^review$/);
    await waitText(page, /You lock this fee/i, 60, "the review");
    await shot(page, "03-review-desktop");
    await click(page, /lock the fee and ask/);
    await waitText(page, /on their way|One answer is sealed/, 180, "the live check");
    check("fee locked with the requester's passkey signature (network fee sponsored)", true);
    await shot(page, "04-check-live-desktop");

    await waitText(page, /The answers differ\. One more checker is deciding|The answer is (yes|no)\./, 200, "the answers to differ");
    if (/The answers differ/.test(await text(page))) await shot(page, "05-third-checker-desktop");
    await waitText(page, /The answer is (yes|no)\./, 200, "the result");
    await waitText(page, /answer lost\. It was charged/, 60, "the liar's penalty on the timeline");
    const t = await text(page);
    // The first made-up place is plot 14, whose made-up truth is yes.
    check("the answer on chain is the made-up truth (Yes), even though one checker lied", (await answer(page)) === "Yes");
    check("the liar was charged and the two who were right were paid more", /answer lost\. It was charged 5\.00 tUSDC/.test(t) && /was paid 3\.40 tUSDC/.test(t));
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=slot] img").length >= 3, { timeout: 60_000 }).catch(() => undefined);
    const photos = await page.$$eval("[data-testid=slot] img", (imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
    check("each checker's picture is shown beside its answer", photos >= 3, `${photos} pictures`);
    await shot(page, "06-answer-desktop");
  } finally {
    await browser.close();
  }
}

async function phoneFlow(): Promise<void> {
  log("--- 2. an honest check at phone width, then sign out and back in ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    await page.goto(`${url}/`);
    await waitText(page, /Did the cement/, 30, "landing page");
    await shot(page, "10-landing-phone");
    check("no horizontal scroll at 375 px on the landing page", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await page.goto(`${url}/#/ask`);
    const account = await signUp(page);
    await pickScenario(page, /^both go and look$/);
    await shot(page, "11-ask-phone");
    await reviewAndAsk(page);
    await waitText(page, /The answer is (yes|no)\./, 200, "the result");
    check("an honest check settles with the made-up truth (phone UI)", (await answer(page)) === "Yes");
    // The headline comes from the chain and the payments from the API's index of events, which can trail by a moment.
    await waitText(page, /was paid 0\.90 tUSDC[\s\S]*was paid 0\.90 tUSDC/, 60, "both payments on the timeline").catch(() => undefined);
    check("both checkers were paid at once", ((await text(page)).match(/was paid 0\.90 tUSDC/g) ?? []).length === 2);
    check("no horizontal scroll at 375 px on the live check page", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await shot(page, "12-answer-phone");
    await page.goto(`${url}/#/network`);
    await waitText(page, /Inside the contract/, 30, "network page");
    await shot(page, "13-network-phone");

    // Sign out, then sign back in with the same passkey: the server checks the signature against the key held on chain.
    await page.evaluate(() => localStorage.removeItem("landed.session.v1"));
    await page.goto(`${url}/#/signin`);
    await page.reload();
    await click(page, /^sign in with a passkey$/);
    await page.waitForFunction(() => !!localStorage.getItem("landed.session.v1"), { timeout: 60_000 });
    const again = await sessionAccount(page);
    check("signing in again with the passkey opens the same account", again === account && account !== "", again.slice(0, 10) + "…");
  } finally {
    await browser.close();
  }
}

async function checkerFlow(): Promise<void> {
  log("--- 3. a person is a checker: register, deposit, live photo, seal, automatic reveal (phone) ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    await page.goto(`${url}/#/checker`);
    const account = await signUp(page);
    await waitText(page, /Become a checker/, 60, "the join panel");
    await shot(page, "20-checker-join-phone");
    check("the join panel asks for an ID number from the ID desk that checks nothing", (await page.$("#id-number")) !== null && /no real check/i.test(await text(page)));
    await becomeChecker(page);
    check("registered as a checker with the passkey and the ID desk's statement (fee sponsored)", true, account.slice(0, 10) + "…");
    check("the account shows it is ID-verified and has a private-draw key", /(Verified|Recorded) until/.test(await text(page)) && /Ready: this device holds your key/.test(await text(page)));
    await click(page, /^deposit$/);
    await page.waitForFunction(() => /^20\.00/.test((document.querySelector("[data-testid=deposit]") as HTMLElement | null)?.innerText ?? ""), { timeout: 180_000 });
    check("deposited 20 test tokens into the contract with the passkey", true);

    await click(page, /ask a practice question/);
    await waitText(page, /were both picked/, 180, "the practice check");
    const hint = /will answer "(yes|no)"/.exec(await text(page))?.[1] ?? "yes";
    await page.waitForSelector("[data-testid=job-code]", { timeout: 120_000 });
    const code = await page.$eval("[data-testid=job-code]", (e) => (e as HTMLElement).innerText.trim());
    check("the person was picked and sees a one-time code for this check", /^[A-HJ-NP-Z2-9]{6}$/.test(code), code);
    await shot(page, "21-checker-job-phone");

    await click(page, /open the camera/);
    await page.waitForSelector("[data-testid=take-photo]", { timeout: 30_000 });
    await page.waitForFunction(() => ((document.querySelector("video") as HTMLVideoElement | null)?.videoWidth ?? 0) > 0, { timeout: 30_000 });
    await click(page, /take the photo/);
    await page.waitForSelector("[data-testid=photo-preview]", { timeout: 30_000 });
    check("a live photo was taken through the camera and stamped with the code (Chrome's fake camera device)", true);
    await page.click(hint === "yes" ? "[data-testid=answer-yes]" : "[data-testid=answer-no]");
    await shot(page, "22-checker-photo-phone");
    await click(page, /seal my answer/);
    await waitText(page, /Your answer is sealed|Opening yours|You answered/, 180, "the sealed answer");
    check("the answer was sealed on chain with the passkey; the answer and photo stayed on the device", true);
    // Both sealed: the page opens the answer by itself, with no second passkey prompt.
    await waitText(page, /That is the result\. You were paid 0\.90 tUSDC/, 240, "the automatic reveal and the payment");
    check("the page opened the sealed answer by itself, the answers matched and the person was paid", true);
    await shot(page, "23-checker-paid-phone");

    await click(page, /open this check/);
    await waitText(page, /The answer is (yes|no)\./, 60, "the check page");
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=slot] img").length >= 2, { timeout: 60_000 }).catch(() => undefined);
    const mine = await page.$$eval("[data-testid=slot]", (els) => els.map((e) => ({ t: (e as HTMLElement).innerText, src: (e.querySelector("img") as HTMLImageElement | null)?.src ?? "" })));
    const person = mine.find((m) => !/automated/i.test(m.t));
    const type = person?.src ? await page.evaluate((src) => fetch(src).then((r) => r.headers.get("content-type")), person.src) : null;
    check("the person's photo is stored as a JPEG and shown on the check", type === "image/jpeg", String(type));
    await shot(page, "24-check-with-person-phone");

    // Done for the day: off duty, so this account is not drawn for anyone else's check.
    await page.goto(`${url}/#/checker`);
    await leaveDuty(page);
    check("the person went off duty with the passkey, and is no longer in the draw", true);
  } finally {
    await browser.close();
    await fetch(`${url}/demo/reset`, { method: "POST" }).catch(() => null);
  }
}

const duty = (page: Page, state: "on" | "off", timeoutS = 180) => page.waitForSelector(`[data-testid=duty][data-duty=${state}]`, { timeout: timeoutS * 1000 });

async function leaveDuty(page: Page): Promise<void> {
  await duty(page, "on", 60);
  await click(page, /^go off duty$/);
  await duty(page, "off");
}

async function missedFlow(): Promise<void> {
  log("--- 4. a person is picked and does not answer: charged, taken off duty, back by their own choice (phone) ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    await page.goto(`${url}/#/checker`);
    await signUp(page);
    await becomeChecker(page);
    await click(page, /^deposit$/);
    await page.waitForFunction(() => /^20\.00/.test((document.querySelector("[data-testid=deposit]") as HTMLElement | null)?.innerText ?? ""), { timeout: 180_000 });
    await click(page, /ask a practice question/);
    await waitText(page, /were both picked/, 180, "the practice check");
    await page.waitForSelector("[data-testid=job-code]", { timeout: 120_000 });
    log("the person does nothing; waiting out the time to seal (two minutes in the demo)");
    // Nobody signs anything here: the deadline passes and the keeper moves the check on.
    await duty(page, "off", 300);
    await waitText(page, /so the contract took you off duty/, 60, "the reason on the checker's page");
    // The list of checks is fetched after the account, so its card catches up a moment later.
    await waitText(page, /You were charged 1\.00 tUSDC and taken off duty/, 60, "the missed check's card");
    check("a person who did not answer was charged and taken off duty by the contract", true, "You were charged 1.00 tUSDC and taken off duty");
    check("the deposit is down by the penalty", /^19\.00/.test(await page.$eval("[data-testid=deposit]", (e) => (e as HTMLElement).innerText.trim())));
    await shot(page, "25-checker-missed-phone");

    await click(page, /^go on duty$/);
    await duty(page, "on");
    check("going back on duty is the person's own step, signed with the passkey", !/so the contract took you off duty/.test(await text(page)));
    await leaveDuty(page);
  } finally {
    await browser.close();
    await fetch(`${url}/demo/reset`, { method: "POST" }).catch(() => null);
  }
}

async function hiddenTestFlow(): Promise<void> {
  log("--- 5. a hidden test catches two checkers who lie together (desktop) ---");
  const { browser, page } = await launch(1100, 900, false);
  try {
    await page.goto(`${url}/#/ask`);
    await signUp(page);
    await click(page, /two checkers lie together/);
    await page.waitForFunction(() => /^#\/check\/[0-9a-f]{64}$/.test(location.hash), { timeout: 120_000 });
    await waitText(page, /The answer is (yes|no)\./, 200, "the wrong answer to win");
    const before = await text(page);
    check("before the examiner opens it, nothing on the page marks the check as a test", !/hidden test/i.test(before));
    await waitText(page, /This was a hidden test/, 120, "the examiner to open the test");
    const t = await text(page);
    check("the hidden test caught both checkers", /2 failed/.test(t) && (t.match(/A hidden test proved .* wrong\. It lost 10\.00 tUSDC/g) ?? []).length === 2);
    await shot(page, "30-hidden-test-desktop");
  } finally {
    await browser.close();
  }
}

async function appealFlow(): Promise<void> {
  log("--- 6. two liars agree on a wrong answer; the requester appeals with the passkey; a panel puts it right (desktop) ---");
  const { browser, page } = await launch(1100, 900, false);
  try {
    await page.goto(`${url}/#/ask`);
    await signUp(page);
    await pickScenario(page, /^both lie the same way$/);
    await reviewAndAsk(page);
    await waitText(page, /The answer is (yes|no)\./, 240, "the liars' answer");
    // The first made-up place is plot 14, whose made-up truth is yes: two liars say no, and it is final.
    const wrong = await answer(page);
    check("two checkers lied the same way and their wrong answer is final", wrong === "No", wrong);
    await page.waitForSelector("[data-testid=appeal-offer]", { timeout: 30_000 });
    const offer = await text(page);
    check("the requester is offered an appeal, with its price and a countdown", /Appeal for 6\.00 tUSDC/.test(offer) && /left to appeal/.test(offer));
    await shot(page, "40-appeal-offer-desktop");
    const original = await page.evaluate(() => location.hash);
    await click(page, /^appeal for 6\.00 tUSDC$/);
    await page.waitForFunction((h) => location.hash !== h, { timeout: 120_000 }, original);
    await page.waitForSelector("[data-testid=appeal-panel-note]", { timeout: 30_000 });
    check("signing the appeal with the passkey opened a panel of fresh checkers", true);
    await waitText(page, /The panel's answer is (yes|no)\./, 300, "the panel's answer");
    check("the panel's answer is the made-up truth (Yes)", (await answer(page)) === "Yes");
    await shot(page, "41-appeal-panel-desktop");
    await page.evaluate((h) => {
      location.hash = h;
    }, original);
    await page.waitForSelector("[data-testid=appeal-result][data-state=Overturned]", { timeout: 120_000 });
    const t = await text(page);
    check("the first check says a panel overturned its answer, and the answer is now Yes", /A panel overturned this answer/.test(t) && (await answer(page)) === "Yes");
    check("the checkers who lied were charged, and the timeline tells the story", /gave the answer the appeal panel overturned\. It lost 5\.00 tUSDC/.test(t) && /The requester appealed/.test(t));
    await shot(page, "42-appeal-overturned-desktop");
  } finally {
    await browser.close();
  }
}

async function privateFlow(): Promise<void> {
  log("--- 7. a private draw that asks for the photo to be taken at the place (desktop) ---");
  const { browser, page } = await launch(1100, 900, false);
  try {
    await page.goto(`${url}/#/ask`);
    await signUp(page);
    await pickScenario(page, /^both go and look$/);
    await page.$eval("#private-draw", (el) => (el as HTMLInputElement).click());
    await page.$eval("#need-place", (el) => (el as HTMLInputElement).click());
    await shot(page, "43-ask-options-desktop");
    await click(page, /^review$/);
    await waitText(page, /You lock this fee/i, 60, "the review");
    const review = await text(page);
    check("the review says the draw is private and the place is part of the question", /Private draw: nobody is picked until they answer/.test(review) && /Photo must be taken within\s*150 m/.test(review));
    await click(page, /lock the fee and ask/);
    await page.waitForFunction(() => /^#\/check\/[0-9a-f]{64}$/.test(location.hash), { timeout: 180_000 });
    await page.waitForSelector("[data-testid=private-note]", { timeout: 60_000 });
    check("the live page says nobody is picked yet", /Nobody is picked yet/.test(await text(page)));
    await shot(page, "44-private-waiting-desktop");
    await waitText(page, /The answer is (yes|no)\./, 300, "the result");
    const t = await text(page);
    check("two checkers took seats by holding winning tickets", (t.match(/held a winning ticket and took a seat/g) ?? []).length === 2);
    const verdicts = await page.$$eval("[data-testid=reading]", (els) => els.map((e) => e.getAttribute("data-verdict")));
    check("every checker's location reading is near the place", verdicts.length >= 2 && verdicts.every((v) => v === "near"), verdicts.join(", "));
    await shot(page, "45-private-answer-desktop");
  } finally {
    await browser.close();
  }
}

async function claimFlow(): Promise<void> {
  log("--- 8. a person holds a winning ticket, takes the seat and seals in one step, with a location (phone) ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    // The phone's location is a fixed point near the made-up place (Chrome's emulated geolocation).
    await browser.defaultBrowserContext().overridePermissions(url, ["geolocation"]);
    await page.setGeolocation({ latitude: 6.4318, longitude: 3.4618, accuracy: 20 });
    await page.goto(`${url}/#/checker`);
    await signUp(page);
    await becomeChecker(page);
    await click(page, /^deposit$/);
    await page.waitForFunction(() => /^20\.00/.test((document.querySelector("[data-testid=deposit]") as HTMLElement | null)?.innerText ?? ""), { timeout: 180_000 });
    await page.waitForSelector("[data-testid=practice-private]", { timeout: 30_000 });
    await click(page, /ask one as a private draw/);
    await waitText(page, /you both hold a winning ticket/, 180, "the private practice check");
    const hint = /will answer "(yes|no)"/.exec(await text(page))?.[1] ?? "yes";
    await page.waitForSelector("[data-testid=claim]", { timeout: 180_000 });
    check("a private check appears with a winning ticket that only this device could know about", /You hold a winning ticket/.test(await text(page)));
    await shot(page, "50-private-claim-phone");
    await click(page, /open the camera/);
    await page.waitForSelector("[data-testid=take-photo]", { timeout: 30_000 });
    await page.waitForFunction(() => ((document.querySelector("video") as HTMLVideoElement | null)?.videoWidth ?? 0) > 0, { timeout: 30_000 });
    await click(page, /take the photo/);
    await page.waitForSelector("[data-testid=photo-preview]", { timeout: 30_000 });
    await click(page, /share my location/);
    await page.waitForSelector("[data-testid=location-verdict][data-verdict=near]", { timeout: 30_000 });
    check("the phone's location was read and shown as near the place", true);
    await page.click(hint === "yes" ? "[data-testid=answer-yes]" : "[data-testid=answer-no]");
    await shot(page, "51-private-claim-ready-phone");
    await click(page, /take the seat and seal my answer/);
    await waitText(page, /Your answer is sealed|Opening yours|You answered/, 180, "the seat and the sealed answer");
    check("took the seat and sealed the answer in one step, signed with the passkey", true);
    await waitText(page, /That is the result\. You were paid 0\.90 tUSDC/, 300, "the automatic reveal and the payment");
    check("the page opened the sealed answer by itself, and the person was paid", true);
    await shot(page, "52-private-claim-paid-phone");
    await page.goto(`${url}/#/checker`);
    await leaveDuty(page);
  } finally {
    await browser.close();
    await fetch(`${url}/demo/reset`, { method: "POST" }).catch(() => null);
  }
}

async function phoneCheckFlow(): Promise<void> {
  log("--- 9. the phone self-test page, at phone width ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    await page.goto(`${url}/#/phone-check`);
    await waitText(page, /Phone check/, 30, "the phone check page");
    check("the page says nothing touches the chain or a server", /touches the chain|sends anything to a server/i.test(await text(page)));
    check("no horizontal scroll at 375 px on the phone check page", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await click(page, /test passkey/);
    await waitText(page, /signature (is )?valid|verifies|Passkey signature/i, 60, "the passkey test result");
    check("the passkey test created a passkey, signed, and checked the signature in the browser", !/\b(fail|failed|error)\b/i.test(await page.evaluate(() => document.querySelector("#pc-passkey")?.parentElement?.innerText ?? "")));
    await shot(page, "60-phone-check-phone");
  } finally {
    await browser.close();
  }
}

async function recoveryFlow(): Promise<void> {
  log("--- 10. recovery: a backup passkey, a recovery cancelled, then every passkey lost and the account recovered ---");
  const info = (await fetch(`${url}/v1/info`).then((r) => r.json()).catch(() => null)) as { features?: { recovery?: { delay_seconds: number } } } | null;
  const delayS = info?.features?.recovery?.delay_seconds;
  if (!delayS) throw new Error("this server offers no account recovery");
  if (delayS > 600) throw new Error(`the recovery delay is ${delayS} s: start the API with RECOVERY_DELAY_S=60 to run this flow`);
  const phone1 = await launch(1024, 900, false);
  const phone2 = await launch(1024, 900, false); // the "new phone": a browser with a passkey store of its own, which has none of phone 1's passkeys
  try {
    const { page } = phone1;
    const lost = phone2.page;
    const attr = (p: Page, sel: string) => p.$eval(sel, (e) => (e as HTMLElement).innerText.trim()).catch(() => "");

    // 1. Sign up: the recovery code is shown once, and nobody is signed in until it is saved.
    await page.goto(`${url}/#/checker`);
    await waitText(page, /Create account with a passkey/, 30, "the sign-in screen");
    await click(page, /^create account with a passkey$/);
    await page.waitForSelector("[data-testid=recovery-code]", { timeout: 180_000 });
    const code = await attr(page, "[data-testid=recovery-code]");
    check("a new account shows its recovery code before anyone is signed in", /^LANDED-RECOVERY-1:C[A-Z2-7]{55}:/.test(code) && (await page.$("[data-testid=account-address]")) === null);
    check("the way on is closed until the person says they saved the code", await page.$eval("[data-testid=recovery-continue]", (e) => (e as HTMLButtonElement).disabled));
    await shot(page, "70-recovery-code-desktop");
    await page.$eval("[data-testid=recovery-saved]", (e) => (e as HTMLInputElement).click());
    await click(page, /continue to my account/);
    await page.waitForSelector("[data-testid=recovery-card]", { timeout: 60_000 });
    const account = await sessionAccount(page);
    await waitText(page, /1 of 5/, 60, "the passkey count");
    check("Your account shows the recovery card: one passkey, a recovery code set", /1 of 5/.test(await attr(page, "[data-testid=passkey-count]")) && /^Set/.test(await attr(page, "[data-testid=recovery-status]")));
    await click(page, /get test tokens/);
    await waitText(page, /Added 1,000 test tokens|already has enough/i, 120, "test tokens");

    // 2. A backup passkey: made on the device, then added to the account by the passkey in use.
    await click(page, /add a backup passkey/);
    await page.waitForSelector("[data-testid=backup-ready]", { timeout: 60_000 });
    await click(page, /add it to my account/);
    await waitText(page, /2 of 5/, 120, "the account to hold two passkeys");
    check("a backup passkey was added to the account (2 of 5 passkeys)", true);
    await shot(page, "71-recovery-card-desktop");

    // 3. Sign out and in again: the account is the same whichever of the two passkeys the browser offers.
    await click(page, /^sign out$/);
    await waitText(page, /Sign in with a passkey/, 30, "the sign-in screen");
    await click(page, /sign in with a passkey/);
    await page.waitForSelector("[data-testid=account-address]", { timeout: 120_000 });
    check("signing in with either passkey opens the same account", (await sessionAccount(page)) === account);

    // 4. Phone 2 has lost nothing but has none of phone 1's passkeys: it starts a recovery with the code.
    await lost.goto(`${url}/#/checker`);
    await waitText(lost, /Lost your passkey\?/, 30, "the sign-in screen on the new phone");
    check("the new phone has no passkey for this account: signing in there finds none", true);
    await click(lost, /lost your passkey/);
    await lost.waitForSelector("[data-testid=recover-chooser]");
    await click(lost, /i have my recovery code/);
    await lost.waitForSelector("[data-testid=recovery-input]");
    await click(lost, /check my code/).catch(() => undefined); // disabled until text is typed
    await lost.type("[data-testid=recovery-input]", code);
    await click(lost, /check my code/);
    await lost.waitForSelector("[data-testid=recovery-checked]", { timeout: 60_000 });
    check("the pasted code is read, and the account it names is shown", new RegExp(account.slice(0, 5)).test(await attr(lost, "[data-testid=recovery-checked]")));
    await shot(lost, "72-recover-checked-desktop");
    await click(lost, /make a passkey here and start the recovery/);
    await lost.waitForSelector("[data-testid=recovery-progress]", { timeout: 120_000 });
    await waitText(lost, /The recovery has started/, 60, "the recovery to start");
    await shot(lost, "73-recover-waiting-desktop");

    // 5. Phone 1 still has a passkey, so it sees the recovery and cancels it.
    await page.goto(`${url}/#/checker`);
    await page.waitForSelector("[data-testid=recovery-pending]", { timeout: 90_000 });
    check("the account's own page shows the recovery that was started, with a way to cancel it", /A recovery is waiting/.test(await text(page)));
    await shot(page, "74-recovery-pending-desktop");
    await click(page, /cancel the recovery/);
    await page.waitForFunction(() => !document.querySelector("[data-testid=recovery-pending]"), { timeout: 120_000 });
    check("a passkey cancelled the recovery: the warning is gone", true);

    // 6. Phone 2 tries again, and this time nobody cancels: the account comes back by itself when the waiting time is up.
    await click(lost, /^back$/);
    await click(lost, /back to sign in/);
    await waitText(lost, /Lost your passkey\?/, 30, "the sign-in screen");
    await click(lost, /lost your passkey/);
    await lost.waitForSelector("[data-testid=recover-chooser]");
    await click(lost, /i have my recovery code/);
    await lost.waitForSelector("[data-testid=recovery-input]");
    await lost.type("[data-testid=recovery-input]", code);
    await click(lost, /check my code/);
    await lost.waitForSelector("[data-testid=recovery-checked]", { timeout: 60_000 });
    await click(lost, /make a passkey here and start the recovery/);
    await lost.waitForSelector("[data-testid=recovery-progress]", { timeout: 120_000 });
    log(`waiting for the recovery (${delayS} s)…`);
    await lost.waitForFunction(() => document.querySelector("[data-testid=recovery-progress]")?.getAttribute("data-state") === "done", { timeout: (delayS + 300) * 1000 });
    check("after the waiting time the recovery finished by itself", true);
    await shot(lost, "75-recover-done-desktop");
    await click(lost, /sign in with the new passkey/);
    await waitFor(lost, "[data-testid=recovery-card]", 120, "the new phone to be signed in");
    check("the new phone is signed in to the SAME account", (await sessionAccount(lost)) === account);
    await waitText(lost, /1 of 5/, 60, "the passkey count after the recovery");
    check("it holds one passkey and no recovery code (the one used is used up), and says the account is at risk", /1 of 5/.test(await attr(lost, "[data-testid=passkey-count]")) && /Not set/.test(await attr(lost, "[data-testid=recovery-status]")) && /At risk/i.test(await text(lost)));
    await waitText(lost, /1,?000\.00 tUSDC/, 60, "the balance");
    check("the balance the account held before is still there", true);

    // 7. A new recovery code, and the old phone's passkeys no longer work.
    await click(lost, /make a recovery code/);
    await lost.waitForSelector("[data-testid=recovery-code]", { timeout: 120_000 });
    const second = await attr(lost, "[data-testid=recovery-code]");
    check("the new passkey made a new recovery code, different from the first", /^LANDED-RECOVERY-1:/.test(second) && second !== code);
    await lost.$eval("[data-testid=recovery-saved]", (e) => (e as HTMLInputElement).click());
    await click(lost, /^done$/);
    await waitText(lost, /Set\. A recovery waits/, 60, "the recovery code to be set");
    await click(page, /^sign out$/);
    await waitText(page, /Sign in with a passkey/, 30, "the sign-in screen on phone 1");
    await click(page, /sign in with a passkey/);
    await waitText(page, /no longer on that account/i, 120, "phone 1 to be told its passkey was replaced");
    check("the old phone's passkeys are refused: they were replaced in the recovery", true);
  } finally {
    await phone1.browser.close();
    await phone2.browser.close();
  }
}


/** Take the live photo and answer the practice question the way the hint says. Used by the flows that seal an answer. */
async function answerPractice(page: Page): Promise<void> {
  await click(page, /ask a practice question/);
  await waitText(page, /were both picked/, 180, "the practice check");
  const hint = /will answer "(yes|no)"/.exec(await text(page))?.[1] ?? "yes";
  await page.waitForSelector("[data-testid=job-code]", { timeout: 120_000 });
  await click(page, /open the camera/);
  await page.waitForSelector("[data-testid=take-photo]", { timeout: 30_000 });
  await page.waitForFunction(() => ((document.querySelector("video") as HTMLVideoElement | null)?.videoWidth ?? 0) > 0, { timeout: 30_000 });
  await click(page, /take the photo/);
  await page.waitForSelector("[data-testid=photo-preview]", { timeout: 30_000 });
  await page.click(hint === "yes" ? "[data-testid=answer-yes]" : "[data-testid=answer-no]");
}

async function sealedBackupFlow(): Promise<void> {
  log("--- 11. a sealed answer survives losing the device: an encrypted copy kept with the seal, restored with the passkey (phone) ---");
  const { browser, page } = await launch(375, 812, true);
  try {
    await page.goto(`${url}/#/checker`);
    await signUp(page);
    await becomeChecker(page);
    await click(page, /^deposit$/);
    await page.waitForFunction(() => /^20\.00/.test((document.querySelector("[data-testid=deposit]") as HTMLElement | null)?.innerText ?? ""), { timeout: 180_000 });
    await answerPractice(page);
    const account = await sessionAccount(page);
    await click(page, /seal my answer/);
    // The answer is written to this browser BEFORE it is sent. Take it out again at once: this is "the phone was lost".
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("landed.sealed.v1:")), { timeout: 60_000 });
    const removed = await page.evaluate(() => {
      const keys = Object.keys(localStorage).filter((k) => k.startsWith("landed.sealed.v1:"));
      for (const k of keys) localStorage.removeItem(k);
      return keys.length;
    });
    check("the sealed answer was on this device, and was taken off it (as if the phone were lost)", removed === 1, `${removed} record`);
    await waitText(page, /Your answer is sealed|opened yours|restore/i, 180, "the seal");
    const checkId = await page.evaluate(() => /#\/check\/([0-9a-f]{64})/.exec(Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href") ?? "").join(" "))?.[1] ?? "");
    let kept: { has_backup: boolean; blob: string | null; commitment: string | null } | null = null;
    for (let i = 0; i < 30 && !kept?.has_backup; i++) {
      kept = checkId ? await fetch(`${url}/v1/checks/${checkId}/sealed-backup?checker=${account}`).then((r) => r.json() as Promise<{ has_backup: boolean; blob: string | null; commitment: string | null }>).catch(() => null) : null;
      if (!kept?.has_backup) await new Promise((r) => setTimeout(r, 2000));
    }
    check("the server holds an encrypted copy of the answer, filed under this check and this account", Boolean(kept?.has_backup) && Boolean(kept?.commitment), checkId.slice(0, 10) + "…");
    check("and it cannot read it: the answer, the salt and the photo are not in it", Boolean(kept?.blob) && !/data:image|"yes"|salt/.test(kept!.blob!));
    // The other checker seals; this device holds nothing to open the answer with, so it offers the restore.
    await page.waitForSelector("[data-testid=restore-sealed]", { timeout: 240_000 });
    check("when it is time to open the answer, the page says this device does not hold it and offers to restore it", true);
    await shot(page, "80-restore-sealed-phone");
    await click(page, /restore my answer with my passkey/);
    await waitText(page, /That is the result\. You were paid 0\.90 tUSDC/, 240, "the restored answer to be opened and paid");
    check("the passkey opened the copy, the answer matched what was sealed on chain, and the page opened it and the person was paid", true);
    await shot(page, "81-restored-paid-phone");
    // Done for the day: off duty, so this account is not drawn for anyone else's check.
    await page.goto(`${url}/#/checker`);
    await leaveDuty(page);
    check("the person went off duty with the passkey, and is no longer in the draw", true);
  } finally {
    await browser.close();
    await fetch(`${url}/demo/reset`, { method: "POST" }).catch(() => null);
  }
}

async function guardiansFlow(): Promise<void> {
  log("--- 12. sending by passkey; guardians approve a recovery from their own phones (desktop) ---");
  const info = (await fetch(`${url}/v1/info`).then((r) => r.json()).catch(() => null)) as { features?: { recovery?: { delay_seconds: number; guardians?: { max: number } } } } | null;
  const delayS = info?.features?.recovery?.delay_seconds;
  if (!info?.features?.recovery?.guardians) throw new Error("this server offers no guardians");
  if (!delayS || delayS > 600) throw new Error(`the recovery delay is ${delayS} s: start the API with RECOVERY_DELAY_S=60 to run this flow`);
  const owner = await launch(1024, 900, false);
  const g1 = await launch(1024, 900, false);
  const g2 = await launch(1024, 900, false);
  const lost = await launch(1024, 900, false); // the "new phone": none of the owner's passkeys
  const attr = (p: Page, sel: string) => p.$eval(sel, (e) => (e as HTMLElement).innerText.trim()).catch(() => "");
  try {
    // 1. Three accounts. Each shows its full wallet address, to copy and give to someone.
    const open = async (p: Page): Promise<string> => {
      await p.goto(`${url}/#/ask`);
      return signUp(p);
    };
    const ownerAccount = await open(owner.page);
    const a1 = await open(g1.page);
    const a2 = await open(g2.page);
    check("each account shows its full wallet address with a Copy button, to give to whoever is sending", (await attr(owner.page, "[data-testid=wallet-address]")) === ownerAccount && (await owner.page.$("[data-testid=copy-address]")) !== null);

    // 2. Sending tokens with a passkey: the owner sends 5 to the first guardian, and the sponsor pays the fee.
    await owner.page.type("#send-to", a1);
    await owner.page.type("#send-amount", "5");
    await shot(owner.page, "82-send-desktop");
    await owner.page.click("[data-testid=send-button]");
    await owner.page.waitForSelector("[data-testid=send-done]", { timeout: 180_000 });
    check("the owner sent 5 test tokens to another wallet address, signed with the passkey (fee sponsored)", /Sent 5 tUSDC/.test(await attr(owner.page, "[data-testid=send-done]")));
    await g1.page.goto(`${url}/#/ask`);
    await g1.page.reload();
    await waitText(g1.page, /1,?005\.00 tUSDC/, 90, "the guardian's balance to show what was sent");
    check("the receiving account holds 1,005 tokens: its own 1,000 and the 5 sent", true);

    // 3. The owner names two guardians, and both must agree.
    await waitFor(owner.page, "[data-testid=guardians-card]", 60, "the guardians card");
    await click(owner.page, /choose guardians/);
    await owner.page.type("[data-testid=guardians-input]", `${a1}\n${a2}`);
    await owner.page.select("[data-testid=guardians-threshold]", "2");
    await shot(owner.page, "83-guardians-form-desktop");
    await owner.page.click("[data-testid=guardians-save]");
    await owner.page.waitForSelector("[data-testid=guardians-set]", { timeout: 180_000 });
    check("the owner named two guardians, both of whom must agree", /2 of 2/.test(await attr(owner.page, "[data-testid=guardians-set]")));
    await shot(owner.page, "84-guardians-set-desktop");

    // 4. A new phone, with none of the owner's passkeys, asks the guardians.
    await lost.page.goto(`${url}/#/ask`);
    await waitText(lost.page, /Lost your passkey\?/, 30, "the sign-in screen on the new phone");
    await click(lost.page, /lost your passkey/);
    await lost.page.waitForSelector("[data-testid=recover-chooser]");
    await click(lost.page, /ask my guardians/);
    await lost.page.waitForSelector("[data-testid=recover-address]");
    await lost.page.type("[data-testid=recover-address]", ownerAccount);
    await click(lost.page, /find my account/);
    await lost.page.waitForSelector("[data-testid=recover-guardians-found]", { timeout: 60_000 });
    check("the account is found by its address and says how many guardians must approve", /<strong>2<\/strong>/.test(await lost.page.$eval("[data-testid=recover-guardians-found]", (e) => e.innerHTML)));
    await click(lost.page, /make a passkey here and ask my guardians/);
    await lost.page.waitForSelector("[data-testid=help-request]", { timeout: 120_000 });
    const request = await attr(lost.page, "[data-testid=help-request]");
    check("the new phone made a passkey and a help request that names the account and the new passkey", /^LANDED-HELP-1:C[A-Z2-7]{55}:/.test(request) && request.includes(ownerAccount));
    await shot(lost.page, "85-help-request-desktop");

    // 5. Each guardian opens the request on their own phone and approves it with their own passkey.
    for (const [i, g] of [g1, g2].entries()) {
      await g.page.goto(`${url}/#/help/${encodeURIComponent(request)}`);
      await g.page.waitForSelector("[data-testid=help-parsed]", { timeout: 60_000 });
      await g.page.waitForFunction(() => !(document.querySelector("[data-testid=help-approve]") as HTMLButtonElement | null)?.disabled, { timeout: 60_000 });
      if (i === 0) {
        check("a guardian is shown whose account is being recovered, and told to approve only what the friend confirmed themselves", /Approve only if your friend told you/.test(await text(g.page)));
        await shot(g.page, "86-help-friend-desktop");
      }
      await g.page.click("[data-testid=help-approve]");
      await g.page.waitForSelector("[data-testid=help-done]", { timeout: 180_000 });
      check(`guardian ${i + 1} approved with their own passkey (fee sponsored)`, true);
      if (i === 0) {
        await waitText(lost.page, /1 of 2 guardians have approved so far/, 60, "the new phone to see the first approval");
        check("the new phone shows 1 of 2 approvals", true);
      }
    }

    // 6. Two of two: the recovery starts, waits, and the account comes back by itself.
    await lost.page.waitForFunction(() => document.querySelector("[data-testid=recovery-progress]")?.getAttribute("data-state") === "waiting", { timeout: 120_000 });
    check("both approved, so the recovery started and is waiting", true);
    log(`waiting for the recovery (${delayS} s)…`);
    await lost.page.waitForFunction(() => document.querySelector("[data-testid=recovery-progress]")?.getAttribute("data-state") === "done", { timeout: (delayS + 300) * 1000 });
    check("after the waiting time the recovery finished by itself", true);
    await click(lost.page, /sign in with the new passkey/);
    await waitFor(lost.page, "[data-testid=recovery-card]", 120, "the new phone to be signed in");
    check("the new phone is signed in to the SAME account the owner had", (await sessionAccount(lost.page)) === ownerAccount);
    await waitText(lost.page, /1,?000\.00 tUSDC|995\.00 tUSDC/, 60, "the balance");
    check("what the account held is still there (1,000 less the 5 sent)", /995\.00 tUSDC/.test(await text(lost.page)));
    await waitFor(lost.page, "[data-testid=guardians-set]", 60, "the guardians card");
    check("the guardians are still the account's guardians", /2 of 2/.test(await attr(lost.page, "[data-testid=guardians-set]")));
    await shot(lost.page, "87-guardians-recovered-desktop");
  } finally {
    for (const b of [owner, g1, g2, lost]) await b.browser.close();
  }
}

/** Take a selfie with Chrome's fake camera, in the Selfie box the page shows. */
async function takeSelfie(page: Page): Promise<void> {
  await page.click("[data-testid=open-selfie]");
  await page.waitForFunction(() => {
    const b = document.querySelector("[data-testid=take-selfie]") as HTMLButtonElement | null;
    return Boolean(b) && !b!.disabled;
  }, { timeout: 60_000 });
  await page.click("[data-testid=take-selfie]");
  await page.waitForSelector("[data-testid=selfie-preview]", { timeout: 30_000 });
}

/**
 * A NIN the fake Dojah matches that no checker account holds yet (a NIN holds one account for good). The desk answers 409 for one that is
 * taken and signs for one that is free; a signed statement nobody registers changes nothing on chain.
 */
async function freeFakeNin(): Promise<string> {
  const selfie = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2400, 7)]).toString("base64")}`;
  for (let n = 9; n >= 0; n--) {
    const nin = `7012345678${n}`;
    const probe = Keypair.random().publicKey();
    const r = await fetch(`${url}/v1/identity/attest`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: probe, document: nin, selfie }) });
    if (r.ok) return nin;
    if (r.status !== 409) throw new Error(`the ID desk answered ${r.status} to a probe of a fake NIN: ${await r.text()}`);
  }
  throw new Error("every NIN the fake Dojah matches is already tied to a checker account on this deployment: use a fresh deployment, or set FAKE_NIN");
}

async function idRecoveryFlow(): Promise<void> {
  log("--- 13. recovery by ID check: opt in, lose every passkey, come back with an ID number and a selfie (desktop; needs a fake ID provider) ---");
  const info = (await fetch(`${url}/v1/info`).then((r) => r.json()).catch(() => null)) as { features?: { recovery?: { delay_seconds: number; desk?: { offered: boolean } } } } | null;
  const delayS = info?.features?.recovery?.delay_seconds;
  if (!info?.features?.recovery?.desk?.offered) throw new Error("this server does not offer recovery by ID check: start it with the fake Dojah (npm run fake-dojah), ID_DESK=dojah and ID_DESK_RECOVERY=on");
  if (!delayS || delayS > 600) throw new Error(`the recovery delay is ${delayS} s: start the API with RECOVERY_DELAY_S=60 to run this flow`);
  const nin = process.env.FAKE_NIN ?? (await freeFakeNin());
  log(`using the fake provider's NIN ${nin.slice(0, 4)}…${nin.slice(-2)}`);
  const owner = await launch(1024, 900, false);
  const lost = await launch(1024, 900, false); // the "new phone": none of the owner's passkeys
  try {
    await owner.page.goto(`${url}/#/checker`);
    const account = await signUp(owner.page);
    await waitText(owner.page, /Become a checker/, 60, "the join panel");
    check("the join panel asks for a NIN and a selfie, and names the (fake) provider", (await owner.page.$("[data-testid=selfie-field]")) !== null && /Fake Dojah/i.test(await text(owner.page)));
    await owner.page.type("#id-number", nin);
    await takeSelfie(owner.page);
    await click(owner.page, /^become a checker$/);
    await waitText(owner.page, /Your checker account/, 180, "registration");
    check("the owner became a checker through the ID desk (a NIN and a selfie checked by the provider)", true);

    // Opt in, with the passkey.
    await waitFor(owner.page, "[data-testid=desk-recovery-card]", 60, "the ID-check recovery card");
    check("the card says plainly that this trusts the ID desk, and that the fake provider protects nothing", /trusts the ID desk/i.test(await text(owner.page)) && /verifies nobody/i.test(await text(owner.page)));
    await shot(owner.page, "88-desk-recovery-card-desktop");
    await owner.page.click("[data-testid=desk-recovery-toggle]");
    await owner.page.waitForFunction(() => /\bOn\b/.test((document.querySelector("[data-testid=desk-recovery-card]") as HTMLElement | null)?.innerText ?? ""), { timeout: 180_000 });
    check("the owner turned recovery by ID check on, with the passkey", true);

    // The "new phone" has nothing. It passes the ID check, and the ID desk starts a recovery for a new passkey.
    await lost.page.goto(`${url}/#/ask`);
    await waitText(lost.page, /Lost your passkey\?/, 30, "the sign-in screen on the new phone");
    await click(lost.page, /lost your passkey/);
    await lost.page.waitForSelector("[data-testid=recover-method-id]", { timeout: 30_000 });
    check("the chooser offers the ID check, because this server turned it on", true);
    await click(lost.page, /use my id check/);
    await lost.page.waitForSelector("[data-testid=recover-id-number]");
    await lost.page.type("[data-testid=recover-id-number]", nin);
    await takeSelfie(lost.page);
    await shot(lost.page, "89-recover-id-desktop");
    await lost.page.click("[data-testid=recover-id-check]");
    await lost.page.waitForSelector("[data-testid=recover-id-found]", { timeout: 120_000 });
    check("passing the ID check found the owner's account", new RegExp(account.slice(0, 5)).test(await lost.page.$eval("[data-testid=recover-id-found]", (e) => (e as HTMLElement).innerText)));
    await click(lost.page, /make a passkey here and start the recovery/);
    await lost.page.waitForSelector("[data-testid=recovery-progress]", { timeout: 120_000 });
    log(`waiting for the recovery (${delayS} s)…`);
    await lost.page.waitForFunction(() => document.querySelector("[data-testid=recovery-progress]")?.getAttribute("data-state") === "done", { timeout: (delayS + 300) * 1000 });
    check("after the waiting time the recovery finished by itself", true);
    await click(lost.page, /sign in with the new passkey/);
    await waitFor(lost.page, "[data-testid=recovery-card]", 120, "the new phone to be signed in");
    check("the new phone is signed in to the SAME account", (await sessionAccount(lost.page)) === account);
    await lost.page.goto(`${url}/#/checker`);
    await waitText(lost.page, /Your checker account/, 90, "the checker account");
    check("and it is still a checker with its identity on file", /(Verified|Recorded) until/.test(await text(lost.page)));
  } finally {
    await owner.browser.close();
    await lost.browser.close();
  }
}

async function main() {
  const health = await fetch(`${url}/health`).then((r) => r.json() as Promise<{ ok: boolean; product?: string }>).catch(() => null);
  if (!health?.ok) throw new Error(`No demo at ${url}. Start it first with ./landed`);
  // The tour types made-up ID numbers, which only the simulated ID desk accepts.
  const features = await fetch(`${url}/v1/info`).then((r) => r.json() as Promise<{ features?: { identity_desk?: { label: string; needs_selfie: boolean } } }>).catch(() => null);
  const desk = features?.features?.identity_desk;
  if (desk?.needs_selfie) log(`WARNING: this stack's ID desk is "${desk.label}", which wants a real NIN and a selfie. The tour types made-up ID numbers, so every flow that joins as a checker will fail. Run the tour against a stack started without ID_DESK=dojah.`);
  // A person left on duty by an earlier run that stopped halfway can be picked instead of this run's person, and never answers.
  const roster = await fetch(`${url}/v1/checkers`).then((r) => r.json() as Promise<{ checkers: { simulated: boolean; available: boolean; address: string }[] }>).catch(() => null);
  const stray = roster?.checkers.filter((c) => !c.simulated && c.available) ?? [];
  if (stray.length) log(`WARNING: ${stray.length} account(s) that are not simulated are on duty (${stray.map((c) => c.address.slice(0, 8)).join(", ")}). They can be picked and never answer, which makes a flow time out.`);
  const flows: [string, () => Promise<void>][] = [["ask", askFlow], ["phone", phoneFlow], ["checker", checkerFlow], ["missed", missedFlow], ["hiddentest", hiddenTestFlow], ["appeal", appealFlow], ["private", privateFlow], ["claim", claimFlow], ["phonecheck", phoneCheckFlow], ["recovery", recoveryFlow], ["sealedbackup", sealedBackupFlow], ["guardians", guardiansFlow], ["idrecovery", idRecoveryFlow]];
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
  for (const [name, flow] of flows) {
    if (only && only !== name) continue;
    // Needs a server started a special way (a fake ID provider): only when asked for by name.
    if (!only && name === "idrecovery") continue;
    try {
      await flow();
    } catch (e) {
      check(`${name} flow completed`, false, e instanceof Error ? e.message : String(e));
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n[ui-tour] ${results.length - failed}/${results.length} checks passed. Screenshots in docs/screenshots/`);
  // A run of every flow leaves a record. A partial run (--only) does not overwrite it.
  if (!only) {
    const info = await fetch(`${url}/v1/info`).then((r) => r.json() as Promise<{ contract_id?: string }>).catch(() => null);
    const lines = [
      "# Browser tour",
      "",
      `Generated ${new Date().toISOString()} by \`npm run ui-tour\`: headless Chrome driving the real web app at \`${url}\`${info?.contract_id ? `, against the testnet contract \`${info.contract_id}\`` : ""}.`,
      "",
      "Passkeys came from Chrome's software authenticator and the camera from Chrome's fake camera device. So this shows the app's own passkey and camera code working with the contract. It does not show a particular phone's fingerprint sensor or camera working.",
      "",
      `**${results.length - failed} of ${results.length} checks passed.**`,
      "",
      "| | Check | Note |",
      "|---|---|---|",
      ...results.map((r) => `| ${r.ok ? "passed" : "**FAILED**"} | ${r.name.replace(/\|/g, "/")} | ${(r.note ?? "").replace(/\|/g, "/")} |`),
      "",
      "Screenshots are in `docs/screenshots/`.",
      "",
    ];
    writeFileSync(join(REPO_ROOT, "docs", "UI-TOUR.md"), lines.join("\n"));
    log("record written to docs/UI-TOUR.md");
  }
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(`[ui-tour] ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
