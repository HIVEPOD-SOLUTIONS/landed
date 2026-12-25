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

**The examiner.** One key opens hidden tests, and so decides which checkers fail one. It cannot change a real check's result, move a fee, or touch a deposit except through a test that was sealed before the check ran. A real network needs more than one examiner and a way to challenge one.

**The random draw.** The contract uses Soroban's built-in randomness. That is fine on testnet and not for real money: a validator could influence which checkers are picked.

**That two checkers do not collude.** Assignments are public on chain. Sealed answers stop one checker copying the other; they do not stop two checkers finding each other and agreeing on a lie. Stakes and hidden tests make that costly, not impossible. A private draw would help and is not built.

**The photos.** The contract stores a photo's hash, never the photo. It cannot tell a real photo from a fake one. People compare photos: the third checker, the requester and the examiner. A live capture stamped with a one-time code raises the cost of an old or edited picture. It does not stop a determined person with a virtual camera, and it does not stop AI-edited images.

**One person, one seat.** Registration is open on testnet. With real money, one person could register many accounts and hope to be picked twice for one check. That needs an identity check before a checker can register, which is not built.

**That the seats in a zone are not squatted.** A zone has 24 seats for checkers on duty. A checker who misses a check loses its seat, but an account with a deposit too small to be picked is never drawn, so it never misses and keeps its seat. Twenty-four such accounts would close a zone to everyone else. An identity check, or a minimum deposit to hold a seat, would stop that. Neither is built.

**The owner.** The owner can pause new checks, change the rules for new checks, name the examiner, lift a suspension, withdraw protocol fees and upgrade the code. An upgrade can change any rule, including who can move money. It must be announced on chain first and can only run after a delay (60 seconds in the demo; it can only be made longer). For real money the owner should be a multisig account (`npm run multisig`) and the delay should be days. Ownership cannot be renounced.

**The Landed API.** It holds the public text of each question, builds transactions and stores the photos. It cannot sign for you. A question's text is only shown if it matches the hash on chain, and a photo is only stored if it matches the hash its checker revealed. If the API disappeared, checks already on chain could still be finished by calling the contract directly; the photos it stores would be lost.

**The sponsor.** One account pays the network fees for passkey accounts. It signs only the calls the API itself built for the person's own action. It can refuse to pay; it cannot move anyone's money.

**The passkey account.** `contracts/passkey-account` is small and not audited. It has one key and no recovery: delete the passkey and the account cannot be used again. It does not check the website's origin.

## What a requester cannot do in version 1

- **Appeal a matched answer.** If two checkers agree, that is the result. Only a hidden test can show afterwards that they were wrong, and only if that check was a test.
- **Choose the checkers.** The draw is random among whoever is on duty in the zone with enough free deposit.

## What is simulated in the demo

| | |
|---|---|
| The four checkers in the demo zone | Programs, not people. They read a made-up truth for a made-up place and attach a drawing marked "Simulated photo". |
| The places | Made up. Nobody visits anywhere. |
| The token | A self-issued test token, `tUSDC`. Not Circle's USDC. |
| Timing | Two minutes to answer, not hours. |
| The examiner's knowledge | Comes from the demo's made-up world. A real examiner would have to know the answer some other way, for example by visiting. |

**Real:** the contract and all its logic, every transaction, the deposits, stakes, penalties and payments, the passkey signatures checked on chain, and a person being a checker from a phone with a live photo.

## Safety

A check may only be about the requester's own property, a business, a delivery or a public project. Never a private person's home without their signed consent. The request form will not go on without that being confirmed, and checkers are told not to photograph faces. This is a rule people agree to, not one the contract can enforce.
