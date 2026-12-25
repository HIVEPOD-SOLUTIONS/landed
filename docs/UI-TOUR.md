# Browser tour

Generated 2026-12-25T18:01:48.162Z by `npm run ui-tour`: headless Chrome driving the real web app at `http://localhost:4000`, against the testnet contract `CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP`.

Passkeys came from Chrome's software authenticator and the camera from Chrome's fake camera device. So this shows the app's own passkey and camera code working with the contract. It does not show a particular phone's fingerprint sensor or camera working.

**44 of 44 checks passed.**

| | Check | Note |
|---|---|---|
| passed | browser exposes WebAuthn |  |
| passed | signed out, the app shows no sidebar |  |
| passed | requester created an account with a passkey (a C… smart account only the passkey controls) | CCZWPJYC2T… |
| passed | fee locked with the requester's passkey signature (network fee sponsored) |  |
| passed | the answer on chain is the made-up truth (Yes), even though one checker lied |  |
| passed | the liar was charged and the two who were right were paid more |  |
| passed | each checker's picture is shown beside its answer | 3 pictures |
| passed | no horizontal scroll at 375 px on the landing page |  |
| passed | an honest check settles with the made-up truth (phone UI) |  |
| passed | both checkers were paid at once |  |
| passed | no horizontal scroll at 375 px on the live check page |  |
| passed | signing in again with the passkey opens the same account | CDYQYT4YP5… |
| passed | the join panel asks for an ID number from the simulated ID desk |  |
| passed | registered as a checker with the passkey and the ID desk's statement (fee sponsored) | CDSYIURFCY… |
| passed | the account shows it is ID-verified and has a private-draw key |  |
| passed | deposited 20 test tokens into the contract with the passkey |  |
| passed | the person was picked and sees a one-time code for this check | 8QYVR7 |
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
| passed | two checkers lied the same way and their wrong answer is final | No |
| passed | the requester is offered an appeal, with its price and a countdown |  |
| passed | signing the appeal with the passkey opened a panel of fresh checkers |  |
| passed | the panel's answer is the made-up truth (Yes) |  |
| passed | the first check says a panel overturned its answer, and the answer is now Yes |  |
| passed | the checkers who lied were charged, and the timeline tells the story |  |
| passed | the review says the draw is private and the place is part of the question |  |
| passed | the live page says nobody is picked yet |  |
| passed | two checkers took seats by holding winning tickets |  |
| passed | every checker's location reading is near the place | near, near |
| passed | a private check appears with a winning ticket that only this device could know about |  |
| passed | the phone's location was read and shown as near the place |  |
| passed | took the seat and sealed the answer in one step, signed with the passkey |  |
| passed | the page opened the sealed answer by itself, and the person was paid |  |
| passed | the page says nothing touches the chain or a server |  |
| passed | no horizontal scroll at 375 px on the phone check page |  |
| passed | the passkey test created a passkey, signed, and checked the signature in the browser |  |

Screenshots are in `docs/screenshots/`.
