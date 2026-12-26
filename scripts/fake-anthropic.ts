// A stand-in for Anthropic's API, so the Ask assistant's AI part can be tried on one computer without a key or an account. It answers
// POST /v1/messages in the shape the real API does, with a canned rewrite (a capital letter and a question mark, a fee of 2 or 3),
// and checks nothing about the question. It is a fake: the page says so when Landed is started against it. See docs/ASSISTANT.md.
//
//   npm run fake-anthropic        prints the command to start Landed against it

import { createServer } from "node:http";

const port = Number(process.env.FAKE_ANTHROPIC_PORT ?? 4592);

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "not_found_error", message: "this is a fake Anthropic: only POST /v1/messages exists" } }));
      return;
    }
    let asked = { place: "", question: "", current_fee: null as number | null };
    try {
      const body = JSON.parse(raw) as { messages?: { content?: unknown }[] };
      asked = { ...asked, ...JSON.parse(String(body.messages?.[0]?.content ?? "{}")) };
    } catch {
      /* answer anyway: a fake does not complain */
    }
    const rough = asked.question.trim().replace(/[?.!\s]+$/, "");
    const question = rough === "" ? "" : `${rough.charAt(0).toUpperCase()}${rough.slice(1)}?`;
    const answer = { question, fee: asked.question.length > 60 ? 3 : 2, fee_reason: "A made-up reason from the fake Anthropic.", warnings: ["This answer came from a fake Anthropic server, not an AI."] };
    console.log(`[fake-anthropic] answered one request (${asked.question.length} characters of question)`);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_fake", type: "message", role: "assistant", model: "fake-anthropic", content: [{ type: "text", text: JSON.stringify(answer) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`[fake-anthropic] listening on http://127.0.0.1:${port}. It is a fake: it checks nothing and is not an AI.`);
  console.log("In another terminal, on your own computer, start Landed against it:\n");
  console.log(`  ./landed stop`);
  console.log(`  ASK_ASSISTANT=claude ANTHROPIC_API_KEY=fake-key ASSIST_BASE_URL=http://127.0.0.1:${port} ./landed start\n`);
});
