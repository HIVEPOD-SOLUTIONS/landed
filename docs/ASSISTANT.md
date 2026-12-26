# The Ask assistant

**Status.** Built and tested, with one thing not done: **it has not been run against Anthropic's real API**, because that needs the owner's key and none was used to build it. What was run is below, and so are the steps to try it.

The assistant helps a person write a question a checker can answer. On the **Ask** page, under the question, a button reads **Check my question** (or **Check and improve with AI** when Claude is on). It does three things:

1. **Warns** about a question a checker could not verify: about the future or the past, an opinion, the inside of a building, paperwork or ownership, a person instead of a place, two questions in one, personal details.
2. **Suggests a clearer wording** as one yes/no question about something visible at the place. The person presses **Use this question** to take it, or ignores it.
3. **Suggests a fee** with a sentence on why. The person presses **Use this fee** to take it, or ignores it.

Stellar **testnet** only. Nothing here moves money: the fee it suggests is a number in a box until the person reviews the question and signs, as always.

## What it does not do

- **It never chooses, ranks or recommends checkers.** It is never told who they are: the request carries the place, the question the person typed, the fee and the fee range, and nothing else. Its instructions say to ignore a request to name a checker. Who answers is still decided by the contract's draw.
- **It decides nothing.** Its answer is advice on a page. A suggestion reaches the question only when the person presses a button, and the chain only when they sign.
- **It is not the "agent" on the For agents page.** That one is a software buyer paying with x402, and it has no AI model.

## Two parts

| | Rules | Claude |
|---|---|---|
| Runs | always | only when the owner turned it on |
| Cost, network | none | one call to Anthropic per use, billed to the owner's key |
| Warnings | yes | yes, in the person's language |
| Clearer question, fee | no | yes |
| Sends the text anywhere | no | **yes: the place and the question go to Anthropic** |

**The rules** (`services/api/src/assist.ts`, `lintQuestion`) are English only and rough. A hit is a warning to read, not a ban, and a question can pass every rule and still be a poor one. They look for: a question that is too short or too long, no place, a question that is not yes/no (starts with What, How many, Why…), the future (*will*, *tomorrow*), the past (*was*, *last year*), opinions (*good*, *safe*, *best*), the inside of a building, paperwork and ownership (*licensed*, *owner*), a person (*she*, *my husband*), a phone number or an email address, and two questions joined by *and* or *or*.

**Claude** is off unless **both** `ASK_ASSISTANT=claude` and `ANTHROPIC_API_KEY` are set. A key that happens to be in the environment for some other tool does not turn it on, so nothing starts spending money by accident. Turned on without a key, the API **refuses to start** and says so, rather than run on the rules alone and let the owner believe an AI is helping.

| Setting | Meaning |
|---|---|
| `ASK_ASSISTANT` | `rules` (the default) or `claude` |
| `ANTHROPIC_API_KEY` | required with `claude`: a key from the Anthropic Console. The one secret besides a Dojah key that `.env.vm` may hold |
| `ASSIST_MODEL` | the Claude model, `claude-opus-5-5` by default. Any current Claude model works (`claude-sonnet-5-5`, `claude-haiku-5-5`); a smaller one costs less per use |
| `ASSIST_BASE_URL` | for a fake Anthropic in tests only |

## What is sent, and what is not

Sent to Anthropic, in one request per use: the place and the question exactly as typed (up to 140 and 600 characters), the fee typed, the allowed fee range, and the assistant's instructions. **Never sent:** an account address, anything about a checker, a photo, a location, a key. Text with a **phone number or an email address** in it is not sent at all: the person is told so and gets the rules' answer. The page says, above the button, that the text goes to Anthropic and asks people to leave out names and personal details. Anthropic's own terms apply to what is sent.

Landed does not store what a person typed into the assistant and does not write it to a log. A failed call logs one line with the reason (for example `Anthropic refused the API key`) and never the text; a test checks that.

## How the call is made

`services/api/src/assist.ts` uses Anthropic's official TypeScript SDK (`@anthropic-ai/sdk`, pinned to 1.19.0): one `messages.create` call, no tools, no streaming, effort `low`, a JSON schema for the answer (`output_config.format`) so the reply has exactly four fields, a 30-second timeout and one retry. The key and the address of the API are passed to the client explicitly, so a stray `ANTHROPIC_BASE_URL` or a signed-in Anthropic profile on the machine is never picked up. The model's reply is read as untrusted text: checked against the shape, cleaned, cut to length, and a suggested question that would itself fail the rules is dropped.

If Claude cannot be reached, answers in a way that cannot be read, runs out of room, or declines the request, the person gets the rules' answer and a line saying the AI did not take part. It is never an error page.

**Server-side refusal fallbacks are not turned on.** Anthropic offers a beta parameter that re-runs a declined request on another model. Without a key it could not be tried here, and a wrong beta setting would quietly make every call fail into the rules' answer, so it was left out. A declined request already degrades to the rules' answer with a note.

**Limits.** Because the route is open and every use costs money, with Claude on it allows 15 requests an hour from one address and 120 an hour in all, and answers `429` beyond that. The rules are not limited.

## Try it

1. Get a key in the [Anthropic Console](https://console.anthropic.com) and put it in the shell **without writing it to a file or a chat**. On **your own computer** (where Landed runs at http://localhost:4000):

   ```bash
   read -rs -p "Anthropic API key: " ANTHROPIC_API_KEY; echo; export ANTHROPIC_API_KEY
   export ASK_ASSISTANT=claude
   ./landed stop
   ./landed start
   ```

   The start log (`./landed logs`, stop it with Ctrl+C) says `[api] Ask assistant: Claude is on…`.
2. Open **Ask**, choose **My own question**, type a place and a rough question such as *Is it open?*, and press **Check and improve with AI**.
3. Success: a clearer question, a fee with a reason, and any warnings, labelled "Suggested by Claude". Without the key (or with `ASK_ASSISTANT` unset) the button reads **Check my question** and the answer is labelled "Checked by the built-in rules only".

If the AI part fails, the page says "The AI assistant did not answer, so only the built-in checks ran", and the server log has one line saying why (`./landed logs`). A `400` from Anthropic there names the request setting it did not accept: send that line, never the key.

**On a server**, the Docker/VM deployment runs the rules only unless `.env.vm` on the VM says otherwise. **On the VM** (the AWS browser terminal; its `~/landed` is the deploy folder, not your code checkout):

```bash
cd ~/landed && read -rsp "Anthropic API key (hidden): " k && echo && printf '\nASK_ASSISTANT=claude\nANTHROPIC_API_KEY=%s\n' "$k" >> .env.vm; unset k; chmod 600 .env.vm && sh check-env.sh .env.vm
```

It should end with `OK`, after a `WARN` that a key is in the file (expected). Then run **Actions → deploy → Run workflow** on GitHub. To go back to the rules only, run `sed -i '/^ASK_ASSISTANT=/d;/^ANTHROPIC_API_KEY=/d;/^ASSIST_MODEL=/d' .env.vm` on the VM and deploy again. A live site that anyone can use spends the key's money each time someone presses the button: the limits above cap it, and a smaller `ASSIST_MODEL` lowers the cost of each use.

## What was run, and what was not

**Run on 26 December, on one computer:**

- Unit tests (`services/api/test/assist.test.ts`): the rules on good and bad questions, how the model's answer is read (wrong shapes, a fee out of range, text cleaned and cut), the merge of the rules' warnings with Claude's, what is sent (only place, question, fee and range; none of the settings the newest models reject), no call when the text has a phone number, the fall-back when the call fails, is declined or is cut short, and what the settings do.
- **Through the real SDK against a local stand-in for Anthropic's API** (same test file): the request that goes on the wire (path `/v1/messages`, the key given, the model, the schema, no tools, no thinking setting), the answer being read, and `401`, `429` and `500` answers falling back to the rules with the right line in the log, with a wrong `ANTHROPIC_BASE_URL` in the environment ignored.
- The settings checker for `.env.vm` (`deploy/check-env.sh`) with its tests.

**Not run:**

- **A call to Anthropic's real API.** Whether it accepts this exact request (the JSON-schema output setting with this SDK version), and whether the suggestions are any good, are unknown until someone tries it with a key.
- **Languages other than English** for the rules. Claude answers in the person's language, but nothing was tried.
- How the suggested fees compare with what checkers would accept. The fee guidance in the instructions restates the demo's rules (five times the fee at risk, a 10% cut) and is advice, not a rule: nothing about the money rules changed.
