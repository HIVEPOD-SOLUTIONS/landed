# The ID desk

**Status.** Two desks are built. The **simulated** desk is the default and is what the live demo uses: it checks nothing. The **Dojah** desk is optional and switched on by settings: it sends a NIN and a live selfie to [Dojah](https://dojah.io) and signs only when Dojah says the selfie matches the photo on file for that NIN. It was tested here against a **fake Dojah** that answers the way Dojah's documentation describes. **It has not been run against Dojah itself.** That needs the owner's Dojah keys, and the steps are below.

Stellar **testnet** only. Nothing here touches money.

## What the contract needs, and what it does not

The contract does not know anyone. It trusts one ed25519 key, the **ID desk**, to say "this identity (a salted hash) belongs to this account until this date". It enforces the rest itself: one identity holds one account, a statement runs out, and the desk can withdraw an identity for good. None of that depends on how the desk decides, so swapping the simulated desk for a real one changes no contract and no signature format. Only the decision to sign changes.

## The two desks

| | Simulated (default) | Dojah |
|---|---|---|
| Asks the person for | any number of 4 to 40 characters | a NIN (11 digits) and a live selfie |
| What it checks | nothing | with Dojah: the NIN exists and the selfie matches the photo on file for it, at a score of at least `DOJAH_THRESHOLD` (default 90) |
| In Dojah's **sandbox** | not applicable | the call is real, the data is made up, so it **verifies nobody** (the page says so) |
| What this server keeps | a salted hash of the number, the account and two dates | the same. Never the number, the selfie, the name or the birth date |
| Used by | the live demo, `npm run evidence`, `npm run ui-tour`, `npm run smoke` | whoever starts it with `ID_DESK=dojah` |

The page always says which desk it is talking to (a badge by the ID field, on the ID desk row of **Your checker account**, and on the **Network** page's *Who runs what*): "ID desk (no real check)", "Dojah sandbox (mock data)", "Fake Dojah (local test server)" or "Dojah".

## What happens when someone becomes a checker with the Dojah desk

1. The page asks for the NIN and takes a **selfie from the front camera** (live, never a file from the gallery), scaled so its longer side is at most 640 pixels, as a JPEG.
2. `POST /v1/identity/attest` receives `{ account, document, selfie }`. It refuses at once, without calling Dojah, when the NIN is not 11 digits, the picture is not a JPEG or PNG of 1 to 700 kB, or the **rate limit** is reached (5 tries an hour for an account, 30 an hour for an address). A call to Dojah can cost money, so the desk counts before it asks. A request it refuses for its own reasons counts as a try too, but the page checks the NIN before it sends, so a person meets that only through a bad picture.
3. The desk calls Dojah's `POST /api/v1/kyc/nin/verify` with `{ nin, selfie_image (base64), threshold }`, the secret key in the `Authorization` header exactly as it is (Dojah answers 401 to `Bearer <key>`) and the app id in `AppId`. It gives up after 20 seconds and never follows a redirect.
4. It signs only when Dojah answers 200 with `entity.selfie_verification.match` equal to `true` **and** the score is at least the threshold. Any other answer, or one it cannot read, is a refusal. **It never guesses that someone passed.**
5. Only then does it ask the chain whether this person already holds an account, so a failed check reveals nothing about who is registered. The fingerprint comes from the NIN the person **typed** (Dojah's answer masks it), and Dojah has just confirmed that this NIN goes with this selfie.
6. It signs `identity | account | expiry` with the desk key. The page sends that to the contract with the passkey, as before.
7. The page forgets the selfie after every try, whether the desk accepted it or not.

**Personal data.** The NIN and the selfie live in memory for one call. They are not stored, logged, put in an error message or echoed back. The name and birth date in Dojah's answer are read and dropped. A test (`services/api/test/desk.test.ts`) fails if the NIN, the picture, a name or a key appears in a result, a record or a log line.

## Settings

| Setting | Meaning |
|---|---|
| `ID_DESK` | `simulated` (the default) or `dojah` |
| `DOJAH_APP_ID`, `DOJAH_SECRET_KEY` | required with `dojah`: the app's id and secret key from the Dojah dashboard |
| `DOJAH_ENV` | `sandbox` (the default) or `production`. **Production prints a warning**: real people's ID numbers and selfies go to Dojah |
| `DOJAH_THRESHOLD` | the lowest match score that counts, 50 to 100 (default 90) |
| `DOJAH_BASE_URL` | for a fake Dojah in tests only |

A half-set desk **stops the API from starting** and names the setting that is wrong (never its value). It does not fall back to the simulated desk without saying so. If a Dojah app id or key is set while `ID_DESK` is not `dojah`, the server says it is ignoring it.

The sandbox or production choice rests on `DOJAH_ENV`, not on the key's shape: Dojah's documentation does not say what a sandbox key looks like.

## Try it without a Dojah account: the fake

A fake Dojah on your computer, so the whole page can be tried. **It checks nothing real.**

```bash
npm run fake-dojah
```

It prints the exact command to start Landed against it. In another terminal:

```bash
ID_DESK=dojah DOJAH_APP_ID=fake-app-id DOJAH_SECRET_KEY=fake-secret-key DOJAH_BASE_URL=http://127.0.0.1:4591 ./landed start
```

Open **Be a checker**, type a NIN, take a selfie. These NINs are made up here, not Dojah's:

| NIN | The fake answers |
|---|---|
| `70123456780` to `70123456789` | a match, score 99.81 |
| `70000000001` | no match, score 38.5 |
| `70000000000` | 200 with no selfie result (the desk must refuse to guess) |
| `70000000402`, `…424`, `…429`, `…500` | that status |
| any other 11 digits | 404, no record |

The page then says "Fake Dojah (local test server)".

## Try it against Dojah's sandbox (you do this one)

The author cannot create a Dojah account or hold your keys. These steps are for you, on your own computer. **Never paste a key into a chat, a ticket or a commit.** If something fails, send the error text, never the key.

1. Sign up at dojah.io and create an app. In the dashboard turn the **Sandbox** switch on (top right; the page says "You are in sandbox mode"), then open **Developers → Configuration**. The **Sandbox Private Keys** value, which starts `test_sk_`, is the secret key (`DOJAH_SECRET_KEY`). The **App ID** in your app's row of the table under the keys, a 24-character code, is `DOJAH_APP_ID`. The public key (`test_pk_…`) is not used. Dojah's documentation says the sandbox is free. If a key ever appears in a screenshot or a chat, press **Generate New Keys** and use the new one.
2. In a terminal **on your own computer** (where Landed runs at http://localhost:4000; the VM has no `./landed`), put them in the shell without writing them to a file:

   ```bash
   export DOJAH_APP_ID=<the app id>
   read -rs -p "Dojah secret key: " DOJAH_SECRET_KEY; echo; export DOJAH_SECRET_KEY
   ```

3. Stop the running demo if there is one, then start it with the Dojah desk:

   ```bash
   ./landed stop
   ID_DESK=dojah ./landed start
   ```

   The start log (`./landed logs`, stop it with Ctrl+C) says `[api] ID desk: Dojah sandbox (mock data)`.
4. Open **Be a checker**. Type the sandbox NIN Dojah documents, `70123456789`, and take a selfie.
5. Success: the page registers you and the ID desk row reads "Verified until … Dojah sandbox (mock data)". Dojah's sandbox returns **made-up data**, so this proves the call works and nobody was verified.

What is not documented by Dojah, and so unknown until you run it: what the sandbox does with a selfie (it may match anything, or fail a blank picture). If the answer is refused, the page says why in plain words, and the server's log has one line with the status and Dojah's own error words (numbers masked, never the NIN or the picture): `./landed logs` on your computer (Ctrl+C to stop it), or on the VM `cd ~/landed && docker compose -f docker-compose.cd.yml --env-file .env.vm logs --tail 100 landed | grep '\[desk\]'`. A made-up NIN is refused with "No record was found for that ID number" (seen on the live site on 26 December), so use `70123456789`. If that one is also refused, the log line says whether Dojah answered "not found" or the address is wrong.

A sandbox NIN is one person: **one sandbox NIN can register one checker account**. A second account with the same NIN is refused (`identity_taken`), which is the rule working. Use `./landed stop`, then start again with `ID_DESK` unset when you are done, to go back to the simulated desk. `npm run evidence` ignores `ID_DESK` on purpose and runs the simulated desk, so a Dojah setting in your shell cannot break it. `npm run ui-tour` and `npm run smoke` run against whatever is running and warn at the start if it is a provider desk, because they type made-up ID numbers.

## On a server

The Docker/VM deployment stays on the simulated desk unless you change `.env.vm` on the VM. Once this code has been deployed (check: `curl -s https://<DOMAIN>/v1/info` mentions `identity_desk`), switching to Dojah's sandbox needs no new push:

1. **On the VM** (the AWS browser terminal; its `~/landed` is the deploy folder, not your code checkout), add the three settings to `.env.vm` without showing the key, and check the file. It asks for the App ID, then for the secret key, which stays hidden:

   ```bash
   cd ~/landed && read -rp "Dojah App ID: " a && read -rsp "Dojah secret key (hidden): " k && echo && printf '\nID_DESK=dojah\nDOJAH_APP_ID=%s\nDOJAH_SECRET_KEY=%s\n' "$a" "$k" >> .env.vm; unset a k; chmod 600 .env.vm && sh check-env.sh .env.vm
   ```

   It should end with `OK`, after a `WARN` that a secret key is in the file (expected: keep the file private and use a sandbox key only). A `FAIL` names the setting that is wrong and never prints a value.
2. On GitHub open **Actions → deploy → Run workflow** (branch `main`). The deploy checks the file again, restarts the container with the new settings and waits until the site is healthy.
3. Check it: `curl -s https://<DOMAIN>/v1/info | grep -o '"identity_desk":{[^}]*}'` should name "Dojah sandbox (mock data)", and **Be a checker** on the site should ask for a NIN and a selfie.

If the site still says "ID desk (no real check)" after a green deploy, the container was not recreated. On the VM, `IMAGE_PREFIX=<your Docker Hub user name> docker compose -f docker-compose.cd.yml --env-file .env.vm up -d --force-recreate landed` forces it.

To go back to the simulated desk, on the VM run `sed -i '/^ID_DESK=/d;/^DOJAH_/d' .env.vm` and run the deploy again.

**Think before switching the live site.** With the Dojah desk, **Be a checker** needs a NIN that Dojah's sandbox accepts. Dojah documents one, `70123456789`, and says nothing about other numbers: on 26 December a made-up one was refused with "No record was found for that ID number". One NIN can register only one account, so after the first person, everyone who types it is told it already belongs to another account. The simulated desk accepts any number once, which is why the live demo uses it. A middle way is to keep the live site simulated and show the Dojah desk from your own computer. `.env.vm` holds the one secret the deploy allows: use a **sandbox** key only, and never copy the file into the repository or a chat.

## What was run, and what was not

**Run on 26 December, on one computer:**

- The tests: `services/api/test/desk.test.ts` (41 tests: the request the desk sends, URL, method, headers and body, checked against Dojah's documentation; every refusal; the NIN, the picture, a name and a key kept out of every result, record and log line, and what the log says when Dojah refuses; the limits; both desks' decisions), `apps/web/test/identity.test.ts` (13, including the dark-picture check), `deploy/test/check-env.test.ts` (21, seven of them on the ID desk settings). The whole suite: 30 files, 653 tests, all passing, and both `tsc` projects clean.
- In a browser, against a **throwaway second API** (own port, a copy of the database, this build of the web app, a fake Dojah inside it) on the same testnet contract as the demo: an empty NIN and a NIN with no selfie are stopped by the page; the camera is asked for the **front** camera; the selfie comes out as a 640 x 480 JPEG and the camera switches off; a NIN the fake answers with "no match" is refused in plain words and the selfie is dropped; `70123456789` is accepted and the account is **registered on chain** ("Verified until … Fake Dojah (local test server)"); the **renewal** form (shown by moving the page's clock forward, since a statement lasts 30 days) took a new selfie and renewed on chain; the Network page's ID desk card names the provider; there is no horizontal scroll at 375 px; and the same build with the simulated desk shows the old form (no selfie) and registers as before. The API's log held no NIN, no picture and no key, and what the fake received matched the documented request (the secret as it is in `Authorization`, `AppId`, `nin`, `selfie_image`, `threshold`). After the first live try produced an almost black selfie, the camera was changed to wait 1.2 s after its first picture and to refuse a picture whose average brightness is under 35 of 255 ("The picture is too dark"), and that was seen working with a stand-in camera switched between dim and lit.

**Not run:**

- **Dojah itself.** Every answer above came from the fake.
- **A real camera or phone.** This computer has none, so the browser run used a stand-in stream drawn on a canvas. The camera code is the check photo's, facing the other way; `docs/PHONE-TEST.md` is where a real phone result would go.
- Safari and Firefox.
- `npm run ui-tour` and `npm run evidence` after this change. The simulated desk's page was exercised by hand and by the tests above; the tour was not re-run.

The three test accounts the browser run registered are off duty and hold no deposit, so none can be picked. Their identities stay on the testnet contract.

## What this does not do

- **It is not verified against Dojah.** The fake follows the documented request and response, and the tests check the request the desk sends (URL, headers, body) against that. Dojah can differ. The landing page and the README call the ID desk simulated, which is true of the simulated desk and of Dojah's sandbox; if `DOJAH_ENV=production` is ever used, that copy has to change.
- **The sandbox verifies nobody.** Its data is made up.
- **A live selfie is not proof of liveness.** The page asks for the camera, not a file, but a person with a virtual camera can feed it any picture. Dojah offers a separate liveness product; this does not use it.
- **Production needs more than a key.** Real people's ID numbers and selfies need their informed consent, a paid Dojah account, a data-protection assessment (in Nigeria, the NDPA) and a retention policy. This is a testnet demo, and nothing here has had that review.
- **One desk is one party's word.** However it decides, the contract trusts a single key. `docs/TRUST.md` says what that costs.
- **A stolen NIN with a matching face is a match.** The desk checks the NIN goes with the face; it cannot tell who is holding the phone.

## Where the code is

`services/api/src/desk.ts` (the decision, the Dojah client, the settings), `services/api/src/app.ts` (the two routes), `apps/web/src/Selfie.tsx` and `apps/web/src/identity.ts` (the page), `scripts/fake-dojah.ts` (the fake), `services/api/test/desk.test.ts`, `apps/web/test/identity.test.ts` and `deploy/test/check-env.test.ts` (the tests).
