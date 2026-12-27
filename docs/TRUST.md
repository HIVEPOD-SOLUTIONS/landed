# What you have to trust

Landed answers yes/no questions about places by sending two independent checkers with money at stake. This page says plainly what the contract enforces and what it does not. Version 1 is a testnet demo.

## What the contract enforces

You do not have to trust anyone for these. They are in `contracts/landed/src/lib.rs` and tested in `contracts/landed/src/test.rs`.

| Rule | How |
|---|---|
| Only the requester can lock a fee | `create_check` needs the requester's signature |
| Only a picked checker can answer | `seal_answer` and `decide` need that checker's signature and an open slot |
| A checker cannot see or copy the other's answer | Answers are sealed first: a hash that binds the check, the checker, the answer, a secret salt and the photo's hash. Reveals open only once both are sealed |
| A reveal cannot be forged | It must hash to the seal. That is why a reveal needs no signature and anyone may relay it |
| A wrong or absent checker pays | Its stake is reserved from its own deposit when it is picked, and it can only withdraw what is not reserved |
| A checker who is not there is not drawn again | The contract takes a checker who misses a check off duty, and picks only among checkers on duty. Coming back needs that checker's own signature |
| A suspended checker cannot work | Suspension takes it off duty, and going back on duty is refused until the owner lifts it. Its free deposit stays its own to withdraw |
| Hiding a sealed answer is never cheaper than losing | The rules refuse any setting where a no-show costs more than a wrong answer, and a hidden answer costs the same as a wrong one |
| The requester is never picked for their own check | Checked in the draw, and after every step of the randomised tests |
| No answer means a refund | `advance` is a time-based call anyone can make; it refunds the fee plus every penalty when nobody is left to answer |
| A real check cannot be turned into a hidden test later | A test's `seal` commits to its answer when the check is created. A real check's seal is random, so no answer and salt will ever open it |
| No token is created or lost | Deposits, locked fees, held penalties, protocol fees, insurance and claimable always add up to the contract's balance |

## What you have to trust in version 1

The **Network** page shows who holds each role below (the owner, the examiner, the ID desk, the keepers, the sponsor and the gateway), read from the contract and from the API (`GET /v1/roles`), with the same limits in plain words.

**The examiner.** One key opens hidden tests, and so decides which checkers fail one. It cannot change a real check's result, move a fee, or touch a deposit except through a test that was sealed before the check ran. A real network needs more than one examiner and a way to challenge one.

**The random draw.** The contract uses Soroban's built-in randomness. That is fine on testnet and not for real money: a validator could influence which checkers are picked.

**That two checkers do not collude.** In a public draw the assignments are public on chain the moment the check is made. Sealed answers stop one checker copying the other; they do not stop two checkers finding each other and agreeing on a lie. Stakes and hidden tests make that costly, not impossible. A **private draw** hides who will answer from everyone, the requester included, until each has already sealed its answer; it does not hide them afterwards, and it takes its seed from the same built-in randomness as the public draw.

**The photos and the locations.** The contract stores a photo's hash, never the photo. It cannot tell a real photo from a fake one. People compare photos: the third checker, the requester and the examiner. A live capture stamped with a one-time code raises the cost of an old or edited picture. It does not stop a determined person with a virtual camera, and it does not stop AI-edited images. A location reading is a number the phone reports: a browser add-on or a rooted phone can change it, and indoors it drifts. A check that requires one makes it costlier to be elsewhere; it does not prove anyone was there.

**The ID desk.** The contract does not know who anyone is. It trusts one key to say that an identity (a salted hash) belongs to an account until a date, and it enforces the rest: one identity holds one account, a statement runs out, and the desk can withdraw an identity for good. So one person cannot hold many seats **if the desk is honest about who is who**. The desk in this demo is simulated and checks nothing, so on testnet it prevents nothing but a second account with the same typed number. An optional desk (`ID_DESK=dojah`, [docs/ID-DESK.md](ID-DESK.md)) asks Dojah to check a NIN and a live selfie before it signs. Dojah's sandbox has made-up data, so even that verifies nobody, and it has been tested only against a fake. Even a live Dojah check proves that a NIN goes with a face, not who is holding the phone. A real network needs a real identity provider, and a desk that is not one party's whim (several signers, a way to challenge it). The desk can also lock a person out for good, and nobody can undo that. Where recovery by ID check is switched on (it is off by default), the desk's key can also start a recovery of an account whose owner opted in: that waits, and a passkey can cancel it, but it is one more thing this one key can do (see below).

**That the seats in a zone are not squatted.** A zone has 24 seats for checkers on duty. A checker who misses a check loses its seat, but an account with a deposit too small to be picked is never drawn, so it never misses and keeps its seat. Twenty-four such accounts would close a zone to everyone else. A real identity check would stop that. The ID desk is that check, but this demo's desk is simulated and accepts any number you type, so here it does not. A minimum deposit to hold a seat would also stop it, and is not built.

**The owner.** The owner can pause new checks, change the rules for new checks, name the examiner, lift a suspension, withdraw protocol fees and upgrade the code. An upgrade can change any rule, including who can move money. It must be announced on chain first and can only run after a delay (60 seconds in the demo; it can only be made longer). For real money the owner should be a multisig account (`npm run multisig`) and the delay should be days. Ownership cannot be renounced.

**The Landed API.** It holds the public text of each question, builds transactions and stores the photos. It cannot sign for you. A question's text is only shown if it matches the hash on chain, and a photo is only stored if it matches the hash its checker revealed. If the API disappeared, checks already on chain could still be finished by calling the contract directly; the photos it stores would be lost.

**The sponsor.** One account pays the network fees for passkey accounts. It signs only the calls the API itself built for the person's own action. It can refuse to pay; it cannot move anyone's money.

**The passkey account.** Two versions exist and neither is audited; neither checks the website's origin. `contracts/passkey-account` (made before 26 December 2026) has one key and no recovery: delete the passkey and the account cannot be used again. `contracts/passkey-account-v2` (every new account) holds up to five passkeys and an optional **recovery key**, an ed25519 key whose secret is a code the owner keeps offline. That key can do one thing, start a recovery, which replaces every passkey after a waiting time unless a passkey of the account cancels it. So the account's security now includes **who has the recovery code**: a person who loses every passkey cannot cancel a thief's recovery, so whoever holds the code wins, and a leaked code (while you still have a passkey) is dealt with by making a new one. The recovery key is made in the owner's browser and the server puts its public half on the account, so a server that swapped it would hold a recovery code for that account: the same trust as the page itself. The owner, the ID desk, the examiner and the sponsor have no part in it and gain no power from it. [docs/RECOVERY.md](RECOVERY.md).

**Guardians, and the ID check as a way back.** An owner may name guardians: enough of them together can take the account after the waiting time unless a passkey of the owner cancels it, so they are trusted with the account (not with its money while a passkey works). An owner may also opt in to recovery by ID check: then **the ID desk key can start a recovery of that account** (that key is held by whoever runs the server, the Network page says "Key on this server", and the account checks only the key's signature, not that anyone passed a check: the ID check is a rule the server follows, so the operator could start one without it), so whoever controls that key and the provider's check can take any account that opted in, after the waiting time. It is off unless the server owner turns it on, and with the simulated desk (or a sandbox or fake provider) it would protect nothing, so the server refuses the first and warns of the second. A sealed-answer backup is an encrypted copy the server keeps but cannot read; whoever has the passkey's secret can. See [RECOVERY.md](RECOVERY.md).

**The Ask assistant.** Off by default. With `ASK_ASSISTANT=claude` or `qwen`, the place and the question a person types on Ask are sent to Anthropic (Claude) or to Alibaba Cloud (Qwen, at the address in `QWEN_BASE_URL`), which returns a suggested wording, a fee and warnings. That company sees the text (not accounts, checkers, photos or locations; text with a phone number or an email address is not sent) and its own terms apply to it. What it says is advice the person may use or ignore: it cannot change a question, a fee or a check, and it is never told who the checkers are. It can be wrong, and a person can be misled by a confident suggestion. The owner's key pays for every use. The built-in rules, which run with no AI, send nothing anywhere. See [ASSISTANT.md](ASSISTANT.md).

**Appeals.** A requester can appeal once, while the winners' stakes are held, by putting up a bond; three checkers who answered nothing before decide. The panel is as trustworthy as any check: it can be wrong, or fooled by the same fake photos. What an appeal adds is a second look, at a price, with the first checkers' stakes still in the contract. The requester pays for the first fee in full even when an answer is overturned.

**Push notifications.** The Landed API keeps, for each browser that turns them on, the address its push service gave it and the keys to encrypt for it, tied to an account. It cannot move money by it. Anyone can subscribe a browser to any account's notifications: what they would hear (picked, paid, charged, the answer) is already public on chain, but a subscription is not a login. Messages are encrypted for the browser, so Google, Mozilla, Apple or Microsoft, who carry them, see that Landed pushed something and when, not what. The API holds a throwaway signing key for this (`vapid.json`); someone who stole it could send messages that look like Landed's to browsers already subscribed, not read anyone's. Delivery is best effort and at most once: the check page is the truth. The **bell** keeps the same messages on the server for 30 days and serves them to anyone who asks for an account's address (`GET /v1/notifications/<account>`, no login): they say nothing a check's own page does not, but they are not private.

**The x402 gateway.** An agent pays a plain token transfer to the gateway account; the gateway fronts the fee, creates the check naming the agent as beneficiary, and only then settles the payment. The gateway holds a float of the test token and signs `create_check` itself. It cannot take the agent's money except through the transfer the agent signed for exactly the price, and a refund goes from the contract to the agent, not through the gateway. The risk it carries is one fee: a payer who empties their account in the seconds between the check and the settlement.

## What a requester cannot do in version 1

- **Appeal twice, or appeal for someone else.** One appeal, by the person who asked.
- **Choose the checkers.** The draw is random among whoever is on duty in the zone with enough free deposit (and, in a private draw, whoever holds a winning ticket first).

## What is simulated in the demo

| | |
|---|---|
| The seven checkers in the demo zone | Programs, not people. They read a made-up truth for a made-up place, attach a drawing marked "DRAWING, NOT A PHOTO" and report a location near the place. |
| The ID desk | Simulated: it checks nothing. (The optional Dojah desk sends a NIN and a selfie to Dojah's sandbox, which has made-up data.) |
| The places | Made up. Nobody visits anywhere. |
| The token | A self-issued test token, `tUSDC`. Not Circle's USDC. |
| Timing | Two minutes to answer, not hours. |
| The examiner's knowledge | Comes from the demo's made-up world. A real examiner would have to know the answer some other way, for example by visiting. |

**Real:** the contract and all its logic, every transaction, the deposits, stakes, penalties and payments, the passkey signatures checked on chain, and a person being a checker from a phone with a live photo.

## Safety

A check may only be about the requester's own property, a business, a delivery or a public project. Never a private person's home without their signed consent. The request form will not go on without that being confirmed, and checkers are told not to photograph faces. This is a rule people agree to, not one the contract can enforce.
