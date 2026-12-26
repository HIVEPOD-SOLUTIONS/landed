# Test Landed on a real phone

**Status: not done yet.** No real phone has been used. So far passkeys were tested with Chrome's software passkey and the camera with Chrome's fake camera. This file is how you find out what a real fingerprint sensor, face unlock and camera do. Nothing below has been confirmed on a real device. The "expected" results say what the code is built to show, not what a phone was seen to do.

## Why a phone needs https

A phone only lets a web page use a passkey (fingerprint, face or PIN), the camera or the location when the page is secure. Secure means an https address, or `localhost` on the same device.

The demo listens only on this computer by default. If you opened it to your Wi-Fi, its address would look like `http://192.168.1.20:4000`. That is plain http, and it is a number. The phone switches those three features off. Before this change the camera screen then said "No camera was found", which was wrong. It now says the page is not secure.

A passkey also cannot be tied to a number. It needs an address with a name.

`./landed phone` gives the running demo a temporary https address with a name, so a phone can reach it from anywhere.

## What you need

- The demo running on your computer. The first start takes several minutes.
- Internet on the computer.
- One tunnel tool that is already installed: `cloudflared` or `ssh`. The command never installs anything. If it finds neither, it says how to get one and stops.
- A phone with a screen lock set (fingerprint, face or PIN), and internet on the phone. It does not need to be on the same Wi-Fi.
- A current Safari (iPhone) or Chrome (Android). Open the link in the browser itself, not inside a chat app's own browser.

## The commands

```
./landed start       # once, if ./landed status does not say "Landed is live"
./landed phone       # opens the tunnel
```

1. `./landed phone` checks the demo is running. It does not start it.
2. It prints a warning and waits. Read it, then press Enter. (`./landed phone --yes` skips the Enter, not the warning.)
3. After a few seconds it prints an https address, a second address ending in `#/phone-check`, and a QR code. It first waits, up to 60 seconds, for the new address to answer.
4. On the phone, scan the QR code with the camera app and open the link. If that does not work, type the second address by hand.
5. Leave the terminal open. Press Ctrl-C in it when you are done. That closes the tunnel and the link stops working.

Options: `--yes` (do not wait for Enter), `--port 4000` (the demo's port), `--wait 90` (wait longer for the address), `--no-wait` (skip that wait).

It picks `cloudflared` if you have it, then `ssh` (to localhost.run).

## Read this before you start

- **While it runs, anyone who has the link can use the demo.** That includes its reset and test-token buttons. Do not post the link. Close it when you are done.
- It is the Stellar testnet. The tokens are test tokens and the checkers are simulated. No real money.
- The tunnel service ends the https connection for you, so it can see the traffic.
- With `ssh`, the first run adds localhost.run's key to `~/.ssh/known_hosts`.
- **Passkeys belong to the address they were made at.** An account you make on the tunnel address is separate from one made on `localhost`. The next tunnel gets a new address, so passkeys from this session will not work then, and those testnet accounts cannot be signed for from the new address. An account made before 26 December 2026 has no recovery. A newer one can be recovered with its recovery code, from any address, which makes a new passkey for that address (docs/RECOVERY.md); a backup passkey belongs to the address it was made at, like any passkey.

## Checklist

Do these in order. Write what you see in the table below.

1. **Open the phone check.** Open the address that ends in `#/phone-check`.
   Expect a page called "Phone check" with a Results box. Under "1. This page", these should say PASS: secure page, address (a name ending in `trycloudflare.com` or `lhr.life`), passkeys offered, fingerprint/face/PIN passkey, camera, location. If one says FAIL, write it in Notes and read the line under it.

2. **Test passkey.** Tap it. The phone asks for your fingerprint, face or PIN, then asks again.
   Expect PASS for: passkey made, algorithm ES256, public key read, signed, signature verifies in the browser, signature after lowS() verifies.
   - "Public key read from" says `getPublicKey()` on most browsers. It says "the attestation data" on one that lacks that call. Both are fine.
   - "High-s signature returned" is "yes" about half the time. Tap "Sign again" up to six times until you see "yes: lowS() flipped it" once. Record whether you saw it. The contract refuses a high s, so the flip is what makes those signatures work.
   - Tap "Sign after a pause". The real app asks for a passkey a moment after a tap, once it has talked to the server. Some browsers (we expect Safari to be one) may only allow a passkey prompt right after a tap. We have not verified that. If this one fails and the first one passed, write it in Notes: the app's actions may need a change.

3. **Test camera.** Tap it and allow the camera. You should see a live picture. Tap "Take one frame".
   Expect PASS for: one frame captured, frame is not blank, camera released. "Which camera" should say back camera on a phone. The preview must not be black, and the camera light must go out afterwards.

4. **Test location.** Tap it and allow location.
   Expect "Location found", the latitude and longitude rounded to 3 decimals, the accuracy in metres and the time taken. Outdoors, under about 30 metres is normal for GPS. Indoors it is often 100 metres or more. A check that requires a place refuses a reading worse than 200 metres, so this shows whether your phone can satisfy one.

5. **Copy results.** Tap it, paste into a note, and take a screenshot of the Results box. The copied text contains your location, rounded to about 100 metres. Delete that line before you share it, if you prefer.

6. **Make a requester account.** Open the address (without `#/phone-check`), go to Ask, and tap "Create account with a passkey". Use the fingerprint or face.
   Expect an account (an address starting with C). Tap "Get test tokens". Pick a made-up place, tick the consent box, tap "Review", then "Lock the fee and ask". Each of those actions asks for the passkey. Expect an answer ("The answer is yes" or "no") within a few minutes. Testnet is slow.

7. **Sign out and sign in.** Tap "Sign in with a passkey". Expect the same account.

8. **Be a checker with the camera.** Go to "Be a checker". Type any ID number you make up (the simulated ID desk checks nothing and takes a number once), tap "Become a checker", then "Deposit", then "Ask a practice question" (or "Ask one as a private draw", to take a seat by ticket). When you are picked you see a one-time code. Tap "Open the camera" and allow it. Tap "Take the photo".
   Expect the picture to carry the code and the time along the bottom, and the camera light to go out. Choose Yes or No, tap "Seal my answer", and keep the page open. It opens the answer by itself and pays you.
   Also try this: with the camera on, switch to another app and come back. Expect the camera to be off, with a note, until you tap "Open the camera" again.

9. **Location in the checker's answer.** On the same screen, tap "Share my location" before you seal. Expect "You are about N m from the place, good to M m". The practice place is in Lekki, Lagos, so unless you are standing there it will say you are far from it: that is the right answer, and it shows the screen telling the truth. (A requester who ticks "Require the photo to be taken at the place" makes the contract refuse an answer from far away; the app stops you from sealing one.) If you want to see "near" on your own phone, ask your own question on the Ask page with "Require the photo to be taken at the place" and "Use my location", from another device or account.

10. **Clean up.** Delete the passkeys named "Landed phone check ..." and any you made on the tunnel address from the phone's passkey list. Menus differ by phone and version. Then press Ctrl-C in the terminal. Expect "The tunnel is closed."

## Results

Fill one row per phone and browser. Use pass, fail or not tried. Leave a column empty if you did not get to it.

| Device | OS version | Browser | Passkey create | Passkey sign | High-s seen | Camera | Location | Notes |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |
| | | | | | | | | |
| | | | | | | | | |

## If something goes wrong

| You see | It means | Try |
|---|---|---|
| "not secure (plain http at 192.168...)" | The phone opened the Wi-Fi address | Open the https link from `./landed phone` instead |
| "Passkeys cannot be tied to an IP number" | The address is a number such as `127.0.0.1` | Use `http://localhost:4000` on the computer, or the https link on the phone |
| "The camera is blocked for this page" | You said no, or the browser's site setting says no | Allow the camera for this site in the browser's settings, then tap Open the camera again |
| "The camera is busy or could not start" | Another app or tab has the camera | Close it and try again |
| "The passkey request was cancelled or timed out" | You cancelled, you waited too long, or this phone has no passkey for this address | Try again. A passkey made at another address will not work here |
| "Landed is not running" | The demo is down | `./landed start` |
| "No tunnel tool was found" | Neither `cloudflared` nor `ssh` is installed | Install one as the message says, then run again |
| "The address did not answer" | A new address can take a moment, or this computer's DNS is slow | Run it again. If the phone can open the address anyway, use `--no-wait` |
| ssh says "Connection timed out" | Your network blocks outgoing ssh | Try another network, or install `cloudflared` |
| `cloudflared` complains about a config file | A file in `~/.cloudflared` is in the way (from Cloudflare's documentation; not verified here) | Move it aside, or use ssh |

## What this does NOT prove

- **Syncing.** A passkey that iCloud Keychain or Google Password Manager copies to another device, or that you recover on a new phone. The phone check only shows whether the passkey says it can be copied.
- **The QR sign-in with a desktop.** Using the phone as the passkey for a laptop ("hybrid" transport).
- **Other devices and browsers.** Older phones and browsers, Firefox, Samsung Internet, and other fingerprint or face sensors. One phone is one data point.
- **Security keys** (USB or NFC) as the passkey.
- **That a photo cannot be faked.** `docs/TRUST.md` says a live photo only raises the cost.
- **That location is good enough to prove a place.** The test shows what one phone said once.
- **That the tunnel tools print what the script expects.** The script reads their output. That reading was tested only on sample text written from their documentation, not on a real run.
- **Anything about mainnet or real money.** It is all testnet.

## What was and was not tested by the author

Done: unit tests for the error texts, the secure-page rules, the passkey key reading and the signature check; Chrome with its software passkey, fake camera and a made-up location, driving the phone check page and the camera; the tunnel script against stand-in tools (nothing was opened); the terminal QR code decoded back to its address by a separate program.

Not done: a real phone, a real fingerprint or face, a real tunnel (neither `cloudflared` nor a connection to localhost.run was used), a phone scanning the QR code on a screen.
