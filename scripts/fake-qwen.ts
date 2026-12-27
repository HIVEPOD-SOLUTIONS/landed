// A stand-in for Alibaba Cloud's Qwen API, so the Ask assistant's Qwen part can be tried on one computer without a key or an account. It
// answers POST /compatible-mode/v1/chat/completions in the shape the real service does (the OpenAI chat format), with a canned rewrite
// (a capital letter and a question mark, a fee of 2 or 3), and checks nothing about the question. It refuses a request with no bearer
// token, as the real one does. It is a fake: the page says so when Landed is started against it. See docs/ASSISTANT.md.
//
//   npm run fake-qwen        prints the command to start Landed against it

import { createServer } from "node:http";

const port = Number(process.env.FAKE_QWEN_PORT ?? 4593);

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST" || req.url !== "/compatible-mode/v1/chat/completions") {
      return send(404, { error: { message: "this is a fake Qwen: only POST /compatible-mode/v1/chat/completions exists", type: "invalid_request_error", code: "not_found" } });
    }
    if (!/^Bearer \S+$/.test(String(req.headers.authorization ?? ""))) return send(401, { error: { message: "No API-key provided.", type: "invalid_request_error" } });
    let model = "fake-qwen";
    let asked = { place: "", question: "", current_fee: null as number | null };
    try {
      const body = JSON.parse(raw) as { model?: unknown; messages?: { role?: string; content?: unknown }[] };
      if (typeof body.model === "string") model = body.model;
      const user = body.messages?.find((m) => m.role === "user");
      asked = { ...asked, ...JSON.parse(String(user?.content ?? "{}")) };
    } catch {
      /* answer anyway: a fake does not complain */
    }
    const rough = asked.question.trim().replace(/[?.!\s]+$/, "");
    const question = rough === "" ? "" : `${rough.charAt(0).toUpperCase()}${rough.slice(1)}?`;
    const answer = { question, fee: asked.question.length > 60 ? 3 : 2, fee_reason: "A made-up reason from the fake Qwen.", warnings: ["This answer came from a fake Qwen server, not an AI."] };
    console.log(`[fake-qwen] answered one request (${asked.question.length} characters of question)`);
    send(200, {
      id: "chatcmpl-fake",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(answer) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
    });
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`[fake-qwen] listening on http://127.0.0.1:${port}. It is a fake: it checks nothing and is not an AI.`);
  console.log("In another terminal, on your own computer, start Landed against it:\n");
  console.log(`  ./landed stop`);
  console.log(`  ASK_ASSISTANT=qwen QWEN_API_KEY=fake-key QWEN_BASE_URL=http://127.0.0.1:${port}/compatible-mode/v1 ASSIST_FAKE=on ./landed start\n`);
});
