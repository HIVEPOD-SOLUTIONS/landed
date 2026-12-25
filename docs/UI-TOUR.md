# Browser tour

Generated 2026-12-25T12:53:39.622Z by `npm run ui-tour`: headless Chrome driving the real web app at `http://localhost:4000`, against the testnet contract `CC4M5IL57M2STNV357773VMV5YZY3BJXDPZDKY6FI7EHYH47O7KR6OY6`.

Passkeys came from Chrome's software authenticator and the camera from Chrome's fake camera device. So this shows the app's own passkey and camera code working with the contract. It does not show a particular phone's fingerprint sensor or camera working.

**25 of 25 checks passed.**

| | Check | Note |
|---|---|---|
| passed | browser exposes WebAuthn |  |
| passed | signed out, the app shows no sidebar |  |
| passed | requester created an account with a passkey (a C… smart account only the passkey controls) | CAZP52IONV… |
| passed | fee locked with the requester's passkey signature (network fee sponsored) |  |
| passed | the answer on chain is the made-up truth (Yes), even though one checker lied |  |
| passed | the liar was charged and the two who were right were paid more |  |
| passed | each checker's picture is shown beside its answer | 3 pictures |
| passed | no horizontal scroll at 375 px on the landing page |  |
| passed | an honest check settles with the made-up truth (phone UI) |  |
| passed | both checkers were paid at once |  |
| passed | no horizontal scroll at 375 px on the live check page |  |
| passed | signing in again with the passkey opens the same account | CALOY6BRNX… |
| passed | registered as a checker with the passkey (fee sponsored) | CD3WMMMTKG… |
| passed | deposited 20 test tokens into the contract with the passkey |  |
| passed | the person was picked and sees a one-time code for this check | RCZW9M |
| passed | a live photo was taken through the camera and stamped with the code (Chrome's fake camera device) |  |
| passed | the answer was sealed on chain with the passkey; the answer and photo stayed on the device |  |
| passed | the page opened the sealed answer by itself, the answers matched and the person was paid |  |
| passed | the person's photo is stored as a JPEG and shown on the check | image/jpeg |
| passed | the person went off duty with the passkey, and is no longer in the draw |  |
| passed | a person who did not answer was charged and taken off duty by the contract | You were charged 1.00 tUSDC and taken off duty |
| passed | the deposit is down by the penalty |  |
| passed | going back on duty is the person's own step, signed with the passkey |  |
| passed | before the examiner opens it, nothing on the page marks the check as a test |  |
| passed | the hidden test caught both checkers |  |

Screenshots are in `docs/screenshots/`.
