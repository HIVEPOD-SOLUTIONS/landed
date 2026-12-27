# Browser tour

Generated 2026-12-27T00:28:22.858Z by `npm run ui-tour`: headless Chrome driving the real web app at `http://localhost:4000`, against the testnet contract `CBD4ACFFJ3OH5LG5CM3HTOGISUWZJYUG7AHCLAXQAFNKNHT5XUIL2LEP`.

Passkeys came from Chrome's software authenticator and the camera from Chrome's fake camera device. So this shows the app's own passkey and camera code working with the contract. It does not show a particular phone's fingerprint sensor or camera working.

**80 of 80 checks passed.**

| | Check | Note |
|---|---|---|
| passed | browser exposes WebAuthn |  |
| passed | signed out, the app shows no sidebar |  |
| passed | requester created an account with a passkey (a C… smart account only the passkey controls) | CC4BOGVMNV… |
| passed | fee locked with the requester's passkey signature (network fee sponsored) |  |
| passed | the answer on chain is the made-up truth (Yes), even though one checker lied |  |
| passed | the liar was charged and the two who were right were paid more |  |
| passed | each checker's picture is shown beside its answer | 3 pictures |
| passed | no horizontal scroll at 375 px on the landing page |  |
| passed | an honest check settles with the made-up truth (phone UI) |  |
| passed | both checkers were paid at once |  |
| passed | no horizontal scroll at 375 px on the live check page |  |
| passed | signing in again with the passkey opens the same account | CCEMNINOD5… |
| passed | the join panel asks for an ID number from the ID desk that checks nothing |  |
| passed | registered as a checker with the passkey and the ID desk's statement (fee sponsored) | CCPWPO7BMN… |
| passed | the account shows it is ID-verified and has a private-draw key |  |
| passed | deposited 20 test tokens into the contract with the passkey |  |
| passed | the person was picked and sees a one-time code for this check | B3TGZD |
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
| passed | a new account shows its recovery code before anyone is signed in |  |
| passed | the way on is closed until the person says they saved the code |  |
| passed | Your account shows the recovery card: one passkey, a recovery code set |  |
| passed | a backup passkey was added to the account (2 of 5 passkeys) |  |
| passed | signing in with either passkey opens the same account |  |
| passed | the new phone has no passkey for this account: signing in there finds none |  |
| passed | the pasted code is read, and the account it names is shown |  |
| passed | the account's own page shows the recovery that was started, with a way to cancel it |  |
| passed | a passkey cancelled the recovery: the warning is gone |  |
| passed | after the waiting time the recovery finished by itself |  |
| passed | the new phone is signed in to the SAME account |  |
| passed | it holds one passkey and no recovery code (the one used is used up), and says the account is at risk |  |
| passed | the balance the account held before is still there |  |
| passed | the new passkey made a new recovery code, different from the first |  |
| passed | the old phone's passkeys are refused: they were replaced in the recovery |  |
| passed | the sealed answer was on this device, and was taken off it (as if the phone were lost) | 1 record |
| passed | the server holds an encrypted copy of the answer, filed under this check and this account | 3e78c1433c… |
| passed | and it cannot read it: the answer, the salt and the photo are not in it |  |
| passed | when it is time to open the answer, the page says this device does not hold it and offers to restore it |  |
| passed | the passkey opened the copy, the answer matched what was sealed on chain, and the page opened it and the person was paid |  |
| passed | the person went off duty with the passkey, and is no longer in the draw |  |
| passed | each account shows its full wallet address with a Copy button, to give to whoever is sending |  |
| passed | the owner sent 5 test tokens to another wallet address, signed with the passkey (fee sponsored) |  |
| passed | the receiving account holds 1,005 tokens: its own 1,000 and the 5 sent |  |
| passed | the owner named two guardians, both of whom must agree |  |
| passed | the account is found by its address and says how many guardians must approve |  |
| passed | the new phone made a passkey and a help request that names the account and the new passkey |  |
| passed | a guardian is shown whose account is being recovered, and told to approve only what the friend confirmed themselves |  |
| passed | guardian 1 approved with their own passkey (fee sponsored) |  |
| passed | the new phone shows 1 of 2 approvals |  |
| passed | guardian 2 approved with their own passkey (fee sponsored) |  |
| passed | both approved, so the recovery started and is waiting |  |
| passed | after the waiting time the recovery finished by itself |  |
| passed | the new phone is signed in to the SAME account the owner had |  |
| passed | what the account held is still there (1,000 less the 5 sent) |  |
| passed | the guardians are still the account's guardians |  |

Screenshots are in `docs/screenshots/`.
