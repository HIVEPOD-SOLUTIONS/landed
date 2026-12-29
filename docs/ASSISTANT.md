# The Ask assistant

**Status.** Built and tested, with one thing not done: **Claude has never been run against Anthropic's real API**, because that needs a key and none was used to build it. **Qwen has**: on 29 December 2026 the live site's helper (`qwen-plus`, on the owner's key) answered a real request. What was run is below, and so are the steps to try it. The AI part can be **Claude** (Anthropic) or **Qwen** (Alibaba Cloud), one at a time.

The assistant helps a person write a question a checker can answer. On the **Ask** page, under the question, a button reads **Check my question** (or **Check and improve with AI** when an AI is on). It does three things:

1. **Warns** about a question a checker could not verify: about the future or the past, an opinion, the inside of a building, paperwork or ownership, a person instead of a place, two questions in one, personal details.
2. **Suggests a clearer wording** as one yes/no question about something visible at the place. The person presses **Use this question** to take it, or ignores it.
3. **Suggests a fee** with a sentence on why. The person presses **Use this fee** to take it, or ignores it.

Stellar **testnet** only. Nothing here moves money: the fee it suggests is a number in a box until the person reviews the question and signs, as always.

## What it does not do

- **It never chooses, ranks or recommends checkers.** It is never told who they are: the request carries the place, the question the person typed, the fee and the fee range, and nothing else. Its instructions say to ignore a request to name a checker. Who answers is still decided by the contract's draw.
- **It decides nothing.** Its answer is advice on a page. A suggestion reaches the question only when the person presses a button, and the chain only when they sign.
- **It is not the "agent" on the For agents page.** That one is a software buyer paying with x402, and it has no AI model.

## Two parts

| | Rules | An AI: Claude or Qwen |
|---|---|---|
| Runs | always | only when the owner turned it on |
| Cost, network | none | one call per use to Anthropic or Alibaba Cloud, billed to the owner's key |
| Warnings | yes | yes, in the person's language |
| Clearer question, fee | no | yes |
| Sends the text anywhere | no | **yes: the place and the question go to Anthropic (Claude) or Alibaba Cloud (Qwen)** |

**The rules** (`services/api/src/assist.ts`, `lintQuestion`) are English only and rough. A hit is a warning to read, not a ban, and a question can pass every rule and still be a poor one. They look for: a question that is too short or too long, no place, a question that is not yes/no (starts with What, How many, Why…), the future (*will*, *tomorrow*), the past (*was*, *last year*), opinions (*good*, *safe*, *best*), the inside of a building, paperwork and ownership (*licensed*, *owner*), a person (*she*, *my husband*), a phone number or an email address, and two questions joined by *and* or *or*.

**Claude** is off unless **both** `ASK_ASSISTANT=claude` and `ANTHROPIC_API_KEY` are set. A key that happens to be in the environment for some other tool does not turn it on, so nothing starts spending money by accident. Turned on without a key, the API **refuses to start** and says so, rather than run on the rules alone and let the owner believe an AI is helping.

| Setting | Meaning |
|---|---|
| `ASK_ASSISTANT` | `rules` (the default) or `claude` |
| `ANTHROPIC_API_KEY` | required with `claude`: a key from the Anthropic Console. The one secret besides a Dojah key that `.env.vm` may hold |
| `ASSIST_MODEL` | the Claude model, `claude-opus-5-5` by default. Any current Claude model works (`claude-sonnet-5-5`, `claude-haiku-5-5`); a smaller one costs less per use |
| `ASSIST_BASE_URL` | for a fake Anthropic in tests only |

**Qwen** is the other choice, and is off unless **both** `ASK_ASSISTANT=qwen` and a key are set, under the same rule: a key that happens to be in the environment for some other tool does not turn it on, and turned on without a key the API refuses to start. Alibaba Cloud serves Qwen through an OpenAI-compatible chat endpoint, so the same settings can also point at another server that speaks that protocol (OpenRouter, a server of your own).

| Setting | Meaning |
|---|---|
| `ASK_ASSISTANT` | `qwen` |
| `QWEN_API_KEY` | required: a key from [QwenCloud](https://home.qwencloud.com/api-keys) (it starts with `sk-ws-`) or from [Alibaba Cloud Model Studio](https://modelstudio.console.alibabacloud.com). `DASHSCOPE_API_KEY`, the name Alibaba's documentation uses, works too; `QWEN_API_KEY` wins when both are set. The one secret besides a Dojah key that `.env.vm` may hold |
| `ASSIST_MODEL` | the model id, `qwen-plus` by default. Alibaba's international catalogue on 27 December 2026 listed `qwen4-max`, `qwen3.7-plus` and `qwen3.8-flash`; names change, so take a current one from the console. Use a model that supports non-thinking mode and JSON output (the current Plus and Flash series do) |
| `QWEN_BASE_URL` | the address, ending in `/compatible-mode/v1`, without `/chat/completions`. The default is Alibaba's international (Singapore) endpoint, `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`. **A key belongs to the region whose console made it**, and another region's endpoint refuses it with a `401`. **A key made at QwenCloud needs QwenCloud's own address**, `https://<region>.maas.qwencloudapi.com/compatible-mode/v1`, for Singapore `https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1` (QwenCloud's documentation lists it). The default address below answered the owner's first QwenCloud key with an HTTP `403` on 28 December 2026 (the reason was not seen: it may be the address, or the account's billing details, see the error codes under *Try Qwen*). Landed warns at start, and `deploy/check-env.sh` warns before a deploy, when an `sk-ws-` key meets any other address. For Alibaba Cloud's own Model Studio console: a key from the China (Beijing) console needs `https://dashscope.aliyuncs.com/compatible-mode/v1`, and Alibaba now recommends the per-workspace address `https://<WorkspaceId>.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` (the older ones still work). It must be `https://`, except for a server on this computer |
| `ASSIST_FAKE` | `on` marks a stand-in server on this computer (tests only): the page then says it is a test, not an AI |

## What is sent, and what is not

Sent to Anthropic (or, with Qwen, to the host in `QWEN_BASE_URL`, Alibaba Cloud by default), in one request per use: the place and the question exactly as typed (up to 140 and 600 characters), the fee typed, the allowed fee range, and the assistant's instructions. **Never sent:** an account address, anything about a checker, a photo, a location, a key. Text with a **phone number or an email address** in it is not sent at all: the person is told so and gets the rules' answer. The page says, above the button, that the text goes to Anthropic or to Alibaba Cloud (whichever is on) and asks people to leave out names and personal details. The provider's own terms apply to what is sent.

Landed does not store what a person typed into the assistant and does not write it to a log. A failed call logs one line with the reason (for example `Anthropic refused the API key`) and never the text; a test checks that.

## How the call is made

`services/api/src/assist.ts` uses Anthropic's official TypeScript SDK (`@anthropic-ai/sdk`, pinned to 1.19.0): one `messages.create` call, no tools, no streaming, effort `low`, a JSON schema for the answer (`output_config.format`) so the reply has exactly four fields, a 30-second timeout and one retry. The key and the address of the API are passed to the client explicitly, so a stray `ANTHROPIC_BASE_URL` or a signed-in Anthropic profile on the machine is never picked up. The model's reply is read as untrusted text: checked against the shape, cleaned, cut to length, and a suggested question that would itself fail the rules is dropped.

**Qwen** (`services/api/src/assistQwen.ts`) uses plain `fetch` and no SDK, because the whole exchange is one `POST {QWEN_BASE_URL}/chat/completions` with the key as a bearer token. The body is the OpenAI chat format: a system message (the same instructions, plus a line naming the four JSON keys, because JSON mode returns valid JSON but not a particular shape, and refuses a prompt that never says "JSON"), the person's text as the user message, `response_format: {"type": "json_object"}` and `max_tokens: 1000`. On Alibaba's own hosts (`*.aliyuncs.com`) it also sends `enable_thinking: false`: a short rewrite needs no reasoning, and a model left thinking is slower and dearer; another server might reject a field it does not know, so it is not sent there. There is a 30-second timeout, and one more try when the server was busy (500, 502, 503, 504) or the connection dropped, but not after a refused key or an exhausted quota. The answer is read as untrusted text in the same way as Claude's (a `<think>` block or a code fence some servers wrap around the JSON is removed first). JSON Schema mode was not used, because only some models support it and a server that does not would quietly ignore it; the keys are named in the prompt and the shape is checked here.

If the AI cannot be reached, answers in a way that cannot be read, runs out of room, or declines the request (Alibaba's content check answers some requests with a `400` that counts as a refusal), the person gets the rules' answer and a line saying the AI did not take part. It is never an error page.

**Server-side refusal fallbacks are not turned on.** Anthropic offers a beta parameter that re-runs a declined request on another model. Without a key it could not be tried here, and a wrong beta setting would quietly make every call fail into the rules' answer, so it was left out. A declined request already degrades to the rules' answer with a note.

**Limits.** Because the route is open and every use costs money, with an AI on it allows 15 requests an hour from one address and 120 an hour in all, and answers `429` beyond that. The rules are not limited.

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

### Try Qwen

1. Make a key in the [QwenCloud console](https://home.qwencloud.com/api-keys) or the [Model Studio console](https://modelstudio.console.alibabacloud.com) **in the region you will call** (Singapore is the international one), and keep it out of files and chats. Optional, before Landed is involved: check that the key and the model work. On **your own computer**:

   ```bash
   read -rs -p "Qwen API key: " K; echo; curl -s -m 30 https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions -H "Authorization: Bearer $K" -H "Content-Type: application/json" -d '{"model":"qwen-plus","messages":[{"role":"user","content":"Reply with the word JSON."}],"response_format":{"type":"json_object"},"enable_thinking":false,"max_tokens":20}'; unset K
   ```

   A chat answer means it works. `401` with `invalid_api_key` means the key is wrong or from another region; `404` or a model error means the model id is not available to this key. **For a QwenCloud key (`sk-ws-…`) put `https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1/chat/completions` in that command** (Singapore; use the region the key was made in). A fake key gets `401` with `invalid_api_key` at both addresses, so a `403` means the key was known and the request was still refused. QwenCloud's error list gives, for `403`: `AccessDenied.Unpurchased` (the account has not completed its billing details), `AllocationQuota.FreeTierOnly` (the free quota is used up and the workspace allows free quota only), `Model.AccessDenied` and `Workspace.AccessDenied` (the key's workspace may not use that model). Landed's log line now shows the code.
2. Start Landed with it, on **your own computer**:

   ```bash
   read -rs -p "Qwen API key: " QWEN_API_KEY; echo; export QWEN_API_KEY
   export ASK_ASSISTANT=qwen
   ./landed stop
   ./landed start
   ```

   The start log (`./landed logs`) says `[api] Ask assistant: Qwen is on. The place and question a person types are sent to dashscope-intl.aliyuncs.com…`. For another region or a workspace address, also `export QWEN_BASE_URL=…`; for another model, `export ASSIST_MODEL=…`.
3. Open **Ask**, choose **My own question**, and press **Check and improve with AI**. Success is labelled "Suggested by Qwen". If it fails the page says the AI did not answer and `./landed logs` has one line saying why (for example `refused the API key (HTTP 401): check QWEN_API_KEY, and that the key was made in the same region as QWEN_BASE_URL`).

To see the page without a key, run `npm run fake-qwen` on **your own computer** and start Landed with the command it prints (`ASSIST_FAKE=on`); the page then says it is a test and not an AI.

**On the VM** (the AWS browser terminal; its `~/landed` is the deploy folder), the same way as for Claude, with these lines instead:

```bash
cd ~/landed && read -rsp "Qwen API key (hidden): " k && echo && printf '\nASK_ASSISTANT=qwen\nQWEN_API_KEY=%s\n' "$k" >> .env.vm; unset k; chmod 600 .env.vm && sh check-env.sh .env.vm
```

It should end with `OK`, after a `WARN` that a key is in the file. Then run **Actions → deploy → Run workflow**. Use one assistant at a time: remove the Claude lines first, or set `ASK_ASSISTANT` only once (the last line wins). To go back to the rules only, run `sed -i '/^ASK_ASSISTANT=/d;/^QWEN_API_KEY=/d;/^DASHSCOPE_API_KEY=/d;/^QWEN_BASE_URL=/d;/^ASSIST_MODEL=/d' .env.vm` and deploy again.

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

**Run on 27 December, for Qwen, on one computer:**

- Unit tests (same file): the request that is built (address, bearer key, the two messages, JSON mode, no setting a server might not know), `enable_thinking` only on Alibaba's hosts, an answer wrapped in a code fence or a `<think>` block, no call when the text has a phone number or an email address, the fall-back for each failure (`401`, `403`, `404`, `429`, `400`, `500`, `503`, no connection, no answer in time, a refusal, a cut-off or unreadable answer) with one line in the log that holds neither the key nor anything a person typed, one more try only when the server was busy, and what the settings do (the key from either name, the model id, the address).
- **Through real `fetch` against a local stand-in for Qwen** (same file, and `npm run fake-qwen` for the page): the request on the wire (path `/compatible-mode/v1/chat/completions`, `Authorization: Bearer <the key given>`, the body), the answer being read, and `401`, `429` and `500` answers falling back to the rules.
- The settings checker's tests for the Qwen lines (`deploy/test/check-env.test.ts`).
- One request with **no key** to Alibaba's international endpoint answered `401` with an error in the OpenAI format, so the address is live and speaks this protocol. Nothing else was sent to Alibaba.
- **On 29 December 2026 a real answer came back.** The owner had turned Qwen on at the live site (`qwen-plus`, the owner's key). One request to its `POST /v1/ask/assist`, with a rough question about a shop on Marina Road, returned `mode: "ai"`, a rewritten question, a fee of 3 with a sentence on why, and four warnings. That shows the service accepts the request this code builds, and that the answer is read. It is one request, not a measure of how good the suggestions are.

**Not run:**

- **A call to Anthropic's real API.** Whether it accepts this exact request (the JSON-schema output setting with this SDK version), and whether the suggestions are any good, are unknown until someone tries it with a key.
- **Anything beyond that one real Qwen answer.** How good Qwen's suggestions are was not measured, and which address the live site's VM uses was not checked. The owner's first live try, on 28 December 2026, was a QwenCloud key at the default `dashscope-intl` address and got an HTTP `403` (the response body was not seen): a key works only at its own region's address. QwenCloud's address above comes from QwenCloud's own documentation and has not been tried with a key by the person who wrote this.
- **Languages other than English** for the rules. Claude answers in the person's language, but nothing was tried.
- How the suggested fees compare with what checkers would accept. The fee guidance in the instructions restates the demo's rules (five times the fee at risk, a 10% cut) and is advice, not a rule: nothing about the money rules changed.
