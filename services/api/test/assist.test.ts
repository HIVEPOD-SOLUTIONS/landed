import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASSIST_LIMITS, DEFAULT_ASSIST_MODEL, assistantFromEnv, createAssistant, createAssistantWith, lintQuestion, parseAssistInput, readSuggestion, type CreateMessage } from "../src/assist.js";
import { DEFAULT_QWEN_BASE_URL, DEFAULT_QWEN_MODEL, QWENCLOUD_SINGAPORE_BASE_URL, isAlibabaHost, isQwenCloudHost, qwenProvider, unwrapAnswer } from "../src/assistQwen.js";

const FEES = { min: 1, max: 100 };
const PLACE = "12 Marina Road, Lagos";
const codes = (q: string, place = PLACE): string[] => lintQuestion(q, place).map((f) => f.code);

describe("the question a person types", () => {
  it("is cleaned and read with the place and an optional fee", () => {
    expect(parseAssistInput({ place: "  12  Marina\nRoad ", question: " Is the shop open?  ", fee: 3 })).toEqual({ place: "12 Marina Road", question: "Is the shop open?", fee: 3 });
    expect(parseAssistInput({ question: "Is the shop open?" })).toEqual({ place: "", question: "Is the shop open?", fee: null });
  });

  it("ignores a fee that is not a positive whole number", () => {
    for (const fee of [0, -2, 1.5, "3", null, Number.NaN, 2_000_000]) expect(parseAssistInput({ question: "Is it open?", fee })).toMatchObject({ fee: null });
  });

  it("says what is wrong in plain words", () => {
    expect(parseAssistInput(null)).toMatch(/JSON object/);
    expect(parseAssistInput({})).toMatch(/question is required/);
    expect(parseAssistInput({ question: "   " })).toBe("Write a question first.");
    expect(parseAssistInput({ question: "x".repeat(ASSIST_LIMITS.rough + 1) })).toMatch(/Shorten it/);
    expect(parseAssistInput({ question: "Is it open?", place: 5 })).toBe("place must be text.");
    expect(parseAssistInput({ question: "Is it open?", place: "p".repeat(ASSIST_LIMITS.place + 1) })).toMatch(/place is longer/);
  });
});

describe("the built-in rules", () => {
  it("find nothing in a plain question about something visible", () => {
    for (const q of ["Is the roof on the building?", "Is the gate at the entrance open right now?", "Is there a queue outside the bank?", "Does the pharmacy have its lights on?", "Is the exit blocked?"]) {
      expect(codes(q), q).toEqual([]);
    }
  });

  it("catch a question that is not yes or no", () => {
    expect(codes("What time does the shop open?")).toContain("not_question");
    expect(codes("How many cars are parked outside?")).toContain("not_question");
  });

  it("catch what a checker cannot see: the future, the past, opinions, the inside, paperwork", () => {
    expect(codes("Will the road be closed tomorrow?")).toContain("future");
    expect(codes("Was the shop painted red last year?")).toContain("past");
    expect(codes("Is this the best restaurant on the street?")).toContain("opinion");
    expect(codes("Is it safe to walk here?")).toContain("opinion");
    expect(codes("Is the shop open inside the back office?")).toContain("inside");
    expect(codes("Does the owner have a licence?")).toContain("paperwork");
  });

  it("catch a question about a person, and personal details", () => {
    expect(codes("Is she at home right now?")).toContain("person");
    expect(codes("Is my husband inside the cafe?")).toEqual(expect.arrayContaining(["person", "inside"]));
    expect(codes("Is the shop open? Call me on 0803 123 4567")).toContain("contact");
    expect(codes("Is the shop open? ade@example.com")).toContain("contact");
    expect(codes("Is it open?", "Call 0803 123 4567")).toContain("contact");
  });

  it("catch two questions in one, a question that is too short or too long, and a missing place", () => {
    expect(codes("Is the shop open and does it sell bread?")).toContain("compound");
    expect(codes("is the shop open and will it be busy")).toContain("compound");
    expect(codes("Is the shop open or is it closed?")).toContain("compound");
    expect(codes("Open?")).toContain("short");
    expect(codes(`Is the shop open ${"really ".repeat(40)}?`)).toContain("long");
    expect(codes("Is the shop open right now?", "")).toContain("place");
    expect(codes("Is the shop open right now?", "NG")).toContain("place");
  });

  it("each say something a person can act on", () => {
    for (const f of lintQuestion("Will she be inside, and is it good?", "")) expect(f.text.length, f.code).toBeGreaterThan(20);
  });
});

describe("what Claude's answer is read as", () => {
  const good = { question: "Is the shop open?", fee: 3, fee_reason: "A short trip.", warnings: ["Say which shop."] };

  it("is a question, a fee, a reason and warnings", () => {
    expect(readSuggestion(JSON.stringify(good), FEES)).toEqual({ question: "Is the shop open?", fee: 3, why: "A short trip.", warnings: ["Say which shop."] });
  });

  it("is nothing when it is not the shape asked for", () => {
    for (const text of ["", "sure!", "[]", "null", JSON.stringify({ fee: 3 }), JSON.stringify({ question: 4, warnings: [] }), JSON.stringify({ question: "Is it open?", warnings: "none" })]) {
      expect(readSuggestion(text, FEES), text).toBeNull();
    }
  });

  it("drops a fee outside the allowed range or not whole, and keeps the rest", () => {
    for (const fee of [0, 101, 2.5, "3", null]) expect(readSuggestion(JSON.stringify({ ...good, fee }), FEES), String(fee)).toMatchObject({ question: "Is the shop open?", fee: null });
    expect(readSuggestion(JSON.stringify({ ...good, fee: 7 }), { min: 5, max: 10 })).toMatchObject({ fee: 7 });
    expect(readSuggestion(JSON.stringify({ ...good, fee: 4 }), { min: 5, max: 10 })).toMatchObject({ fee: null });
  });

  it("is cleaned and capped, because a person reads it", () => {
    const r = readSuggestion(JSON.stringify({ question: "  Is\n the   shop open?\u0000 ", fee: 2, fee_reason: "x".repeat(500), warnings: ["a", "", 5, "b", "c", "d", "e", "f"] }), FEES)!;
    expect(r.question).toBe("Is the shop open?");
    expect(r.why).toHaveLength(240);
    expect(r.warnings).toEqual(["a", "b", "c", "d"]);
  });
});

const message = (text: string, over: Record<string, unknown> = {}): Anthropic.Message =>
  ({ id: "msg_test", type: "message", role: "assistant", model: DEFAULT_ASSIST_MODEL, content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 20 }, ...over }) as unknown as Anthropic.Message;
const answer = (o: Record<string, unknown> = {}): string => JSON.stringify({ question: "Is the shop on Marina Road open?", fee: 3, fee_reason: "A short trip.", warnings: [], ...o });
const input = { place: PLACE, question: "shop open?", fee: 2 };

function fake(reply: () => Anthropic.Message | Promise<Anthropic.Message>) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const create: CreateMessage = async (p) => {
    calls.push(p);
    return reply();
  };
  return { create, calls };
}

describe("the assistant with only its rules", () => {
  it("answers from the rules, says so, and has no model", async () => {
    const a = createAssistant({ create: null });
    expect(a.model).toBeNull();
    expect(a.provider).toBeNull();
    expect(a.fake).toBe(false);
    expect(await a.assist({ place: PLACE, question: "What time does it open?", fee: null }, FEES)).toEqual({
      mode: "rules",
      question: null,
      fee: null,
      warnings: [expect.stringMatching(/yes or no/)],
      note: null,
    });
  });
});

describe("the assistant with Claude", () => {
  it("offers a clearer question and a fee, and keeps the rules' warnings", async () => {
    const { create } = fake(() => message(answer({ warnings: ["Say which shop."] })));
    const a = createAssistant({ create });
    expect(a.model).toBe(DEFAULT_ASSIST_MODEL);
    expect(a.provider).toBe("claude");
    const r = await a.assist({ place: PLACE, question: "What time does the shop open?", fee: 2 }, FEES);
    expect(r.mode).toBe("ai");
    expect(r.question).toBe("Is the shop on Marina Road open?");
    expect(r.fee).toEqual({ amount: 3, why: "A short trip." });
    expect(r.warnings[0]).toMatch(/yes or no/); // the rules' own warning first
    expect(r.warnings).toContain("Say which shop.");
    expect(r.note).toBeNull();
  });

  it("does not repeat a warning the rules already gave", async () => {
    const { create } = fake(() => message(answer({ warnings: ["A CHECKER ANSWERS YES OR NO. START WITH IS, ARE, DOES, DO, HAS OR CAN, FOR EXAMPLE: IS THE SHOP OPEN?", "Say which shop."] })));
    const r = await createAssistant({ create }).assist({ place: PLACE, question: "What time does it open?", fee: null }, FEES);
    expect(r.warnings.filter((w) => /yes or no/i.test(w))).toHaveLength(1);
  });

  it("sends only the place, the question and the fee: nothing about checkers, and no setting the newest models reject", async () => {
    const { create, calls } = fake(() => message(answer()));
    await createAssistant({ create }).assist(input, FEES);
    expect(calls).toHaveLength(1);
    const p = calls[0]!;
    expect(p.model).toBe(DEFAULT_ASSIST_MODEL);
    expect(p.messages).toHaveLength(1);
    expect(Object.keys(JSON.parse(p.messages[0]!.content as string)).sort()).toEqual(["current_fee", "fee_range", "place", "question"]);
    expect(String(p.system)).toMatch(/never choose, rank, name or recommend checkers/);
    expect(p.output_config).toMatchObject({ effort: "low", format: { type: "json_schema", schema: { additionalProperties: false, required: ["question", "fee", "fee_reason", "warnings"] } } });
    for (const k of ["temperature", "top_p", "top_k", "thinking", "tools", "tool_choice", "stream"]) expect(p, k).not.toHaveProperty(k);
  });

  it("does not offer a suggestion that would fail the rules itself, or one that is the same question", async () => {
    const worse = createAssistant({ create: fake(() => message(answer({ question: "What time does it open?" }))).create });
    expect((await worse.assist(input, FEES)).question).toBeNull();
    const same = createAssistant({ create: fake(() => message(answer({ question: "SHOP OPEN?" }))).create });
    expect((await same.assist(input, FEES)).question).toBeNull();
    const person = createAssistant({ create: fake(() => message(answer({ question: "Is she in the shop?" }))).create });
    expect((await person.assist(input, FEES)).question).toBeNull();
  });

  it("says so when Claude finds no way to turn it into a yes/no question", async () => {
    const r = await createAssistant({ create: fake(() => message(answer({ question: "", warnings: [] }))).create }).assist({ place: PLACE, question: "Is the neighbourhood nice?", fee: null }, FEES);
    expect(r.mode).toBe("ai");
    expect(r.question).toBeNull();
    expect(r.warnings).toContain("The AI could not turn this into a yes/no question about something a checker can see.");
  });

  it("drops a fee outside the range the contract allows", async () => {
    const r = await createAssistant({ create: fake(() => message(answer({ fee: 500 }))).create }).assist(input, FEES);
    expect(r.mode).toBe("ai");
    expect(r.fee).toBeNull();
  });

  it("never sends a phone number or an email address, and says why", async () => {
    const { create, calls } = fake(() => message(answer()));
    const r = await createAssistant({ create }).assist({ place: PLACE, question: "Is the shop open? ring 0803 123 4567", fee: null }, FEES);
    expect(calls).toHaveLength(0);
    expect(r.mode).toBe("rules");
    expect(r.note).toMatch(/never sent to the AI/);
    expect(r.warnings.some((w) => /phone numbers/.test(w))).toBe(true);
  });

  it("falls back to the rules, with a note, when the call fails, and logs nothing a person typed", async () => {
    const logged: string[] = [];
    const secret = "my cousin lives at number 9";
    const a = createAssistant({ create: async () => { throw new Error("socket hang up"); }, log: (l) => logged.push(l) });
    const r = await a.assist({ place: PLACE, question: `Is ${secret} open?`, fee: null }, FEES);
    expect(r.mode).toBe("rules");
    expect(r.note).toMatch(/only the built-in checks ran/);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatch(/assistant: failed: socket hang up/);
    expect(logged.join(" ")).not.toContain(secret);
  });

  it("falls back, with its own note, when Claude declines", async () => {
    const r = await createAssistant({ create: fake(() => message("", { stop_reason: "refusal", content: [] })).create }).assist(input, FEES);
    expect(r.mode).toBe("rules");
    expect(r.note).toMatch(/declined/);
  });

  it("falls back when the answer ran out of room or is not JSON", async () => {
    const logged: string[] = [];
    const cut = createAssistant({ create: fake(() => message(answer(), { stop_reason: "max_tokens" })).create, log: (l) => logged.push(l) });
    expect((await cut.assist(input, FEES)).note).toMatch(/did not answer/);
    const junk = createAssistant({ create: fake(() => message("Sure! Here you go.")).create, log: (l) => logged.push(l) });
    expect((await junk.assist(input, FEES)).note).toMatch(/did not answer/);
    expect(logged).toHaveLength(2);
  });
});

describe("the settings", () => {
  it("leave Claude off unless ASK_ASSISTANT=claude, even when a key is in the environment for some other tool", () => {
    for (const env of [{}, { ASK_ASSISTANT: "" }, { ASK_ASSISTANT: "rules" }, { ASK_ASSISTANT: "off" }, { ANTHROPIC_API_KEY: "sk-ant-for-another-tool" }]) {
      const s = assistantFromEnv(env);
      expect(s.assistant.model, JSON.stringify(env)).toBeNull();
      expect(s.problems).toEqual([]);
      expect(s.warnings).toEqual([]);
    }
  });

  it("stop the API when Claude is asked for without a key, rather than run on the rules and let the owner believe an AI helps", () => {
    for (const env of [{ ASK_ASSISTANT: "claude" }, { ASK_ASSISTANT: "claude", ANTHROPIC_API_KEY: "  " }]) {
      const s = assistantFromEnv(env);
      expect(s.problems).toEqual([expect.stringMatching(/needs ANTHROPIC_API_KEY/)]);
      expect(s.assistant.model).toBeNull();
    }
  });

  it("turn Claude on with a key, name the model, and warn the owner what that means", () => {
    const s = assistantFromEnv({ ASK_ASSISTANT: "Claude", ANTHROPIC_API_KEY: "sk-ant-test" });
    expect(s.problems).toEqual([]);
    expect(s.assistant.model).toBe(DEFAULT_ASSIST_MODEL);
    expect(s.assistant.fake).toBe(false);
    expect(s.warnings).toEqual([expect.stringMatching(/sent to Anthropic.*billed to this key/)]);
    expect(assistantFromEnv({ ASK_ASSISTANT: "claude", ANTHROPIC_API_KEY: "sk-ant-test", ASSIST_MODEL: "claude-haiku-5-5" }).assistant.model).toBe("claude-haiku-5-5");
  });

  it("refuse a setting that cannot be used", () => {
    expect(assistantFromEnv({ ASK_ASSISTANT: "gpt" }).problems).toEqual([expect.stringMatching(/must be rules, claude or qwen/)]);
    expect(assistantFromEnv({ ASK_ASSISTANT: "claude", ANTHROPIC_API_KEY: "k", ASSIST_MODEL: "gpt-5" }).problems).toEqual([expect.stringMatching(/Claude model id/)]);
    expect(assistantFromEnv({ ASK_ASSISTANT: "claude", ANTHROPIC_API_KEY: "k", ASSIST_BASE_URL: "ftp://x" }).problems).toEqual([expect.stringMatching(/http/)]);
    const fake = assistantFromEnv({ ASK_ASSISTANT: "claude", ANTHROPIC_API_KEY: "k", ASSIST_BASE_URL: "http://127.0.0.1:9" });
    expect(fake.warnings.join(" ")).toMatch(/fake Anthropic/);
    expect(fake.assistant.fake).toBe(true); // so the page says it is a test, not an AI
  });
});

// The real SDK, pointed at a local stand-in for Anthropic's API. This shows what is put on the wire and that the answer is read; it cannot
// show that Anthropic accepts the request: that needs a real key (docs/ASSISTANT.md).
describe("through the real SDK, against a local stand-in for Anthropic", () => {
  interface Seen {
    method?: string;
    url?: string;
    headers: IncomingHttpHeaders;
    body: Record<string, any>;
  }
  const seen: Seen[] = [];
  let reply: () => { status: number; body: unknown } = () => ({ status: 200, body: message(answer()) });
  let server: Server;
  let base = "";
  const saved = { ANTHROPIC_BASE_URL: process.env.ANTHROPIC_BASE_URL, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : {} });
        const r = reply();
        res.writeHead(r.status, { "content-type": "application/json" });
        res.end(JSON.stringify(r.body));
      });
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // A stray base URL in the environment (a proxy for another tool) must not redirect the assistant.
    process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:1";
    process.env.ANTHROPIC_API_KEY = "sk-ant-not-this-one";
  });
  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise((ok) => server.close(ok));
  });

  const live = () => assistantFromEnv({ ASK_ASSISTANT: "claude", ANTHROPIC_API_KEY: "sk-ant-test-key", ASSIST_BASE_URL: base }, { log: (l) => logs.push(l) });
  const logs: string[] = [];

  it("posts one request to /v1/messages with the key it was given, and reads the answer", async () => {
    seen.length = 0;
    reply = () => ({ status: 200, body: message(answer({ warnings: ["Say which shop."] })) });
    const r = await live().assistant.assist(input, FEES);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "POST", url: "/v1/messages" });
    // This SDK presents the key as a bearer token; older ones used x-api-key. Either way it is the key given, not the one in the environment.
    const h = seen[0]!.headers;
    expect(h["x-api-key"] ?? String(h.authorization).replace(/^Bearer /, "")).toBe("sk-ant-test-key");
    expect(h["anthropic-version"]).toBeTruthy();
    const b = seen[0]!.body;
    expect(b.model).toBe(DEFAULT_ASSIST_MODEL);
    expect(b.max_tokens).toBe(4000);
    expect(b.output_config.effort).toBe("low");
    expect(b.output_config.format.type).toBe("json_schema");
    expect(b.output_config.format.schema.required).toEqual(["question", "fee", "fee_reason", "warnings"]);
    expect(Object.keys(JSON.parse(b.messages[0].content)).sort()).toEqual(["current_fee", "fee_range", "place", "question"]);
    for (const k of ["temperature", "top_p", "top_k", "thinking", "tools", "tool_choice", "stream"]) expect(b, k).not.toHaveProperty(k);
    expect(r).toMatchObject({ mode: "ai", question: "Is the shop on Marina Road open?", fee: { amount: 3 } });
    expect(r.warnings).toContain("Say which shop.");
  });

  it("falls back to the rules, and tells the owner why, when Anthropic refuses the key", async () => {
    logs.length = 0;
    reply = () => ({ status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } });
    const r = await live().assistant.assist(input, FEES);
    expect(r.mode).toBe("rules");
    expect(r.note).toMatch(/only the built-in checks ran/);
    expect(logs).toEqual(["[api] assistant: Anthropic refused the API key: check ANTHROPIC_API_KEY"]);
  });

  it("falls back to the rules when Anthropic is rate limiting the key or failing", async () => {
    for (const [status, type] of [[429, "rate_limit_error"], [500, "api_error"]] as const) {
      logs.length = 0;
      reply = () => ({ status, body: { type: "error", error: { type, message: "try later" } } });
      const r = await live().assistant.assist(input, FEES);
      expect(r.mode, String(status)).toBe("rules");
      expect(logs, String(status)).toHaveLength(1);
      expect(logs[0], String(status)).toMatch(status === 429 ? /rate limiting this key/ : /answered 500/);
    }
  }, 30_000);
});

// ---------------------------------------------------------------- Qwen

const chat = (text: string, over: { finish?: string } = {}): Response =>
  new Response(
    JSON.stringify({ id: "chatcmpl-test", object: "chat.completion", model: DEFAULT_QWEN_MODEL, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: over.finish ?? "stop" }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
const failed = (status: number, error: Record<string, unknown>): Response => new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } });

interface Sent {
  url: string;
  init: RequestInit;
}
/** A stand-in for fetch: each call gets the next reply, and the last one repeats. */
function fakeFetch(...replies: (() => Response | Promise<Response>)[]) {
  const sent: Sent[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), init: init ?? {} });
    return replies[Math.min(sent.length - 1, replies.length - 1)]!();
  }) as typeof fetch;
  return { fetch: f, sent };
}
const noWait = async () => undefined;
const qwen = (f: typeof fetch, over: Partial<Parameters<typeof qwenProvider>[0]> = {}) => qwenProvider({ key: "sk-qwen-test", baseURL: DEFAULT_QWEN_BASE_URL, model: DEFAULT_QWEN_MODEL, fetch: f, sleep: noWait, ...over });
const bodyOf = (s: Sent): Record<string, any> => JSON.parse(String(s.init.body));

describe("what a Qwen answer is cleaned to", () => {
  it("drops a <think> block or a code fence around the JSON, and nothing else", () => {
    expect(unwrapAnswer('{"a":1}')).toBe('{"a":1}');
    expect(unwrapAnswer('<think>hmm, a shop</think>\n{"a":1}')).toBe('{"a":1}');
    expect(unwrapAnswer('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(unwrapAnswer('```\n{"a":1}\n```')).toBe('{"a":1}');
    expect(unwrapAnswer('  <think>x</think>```json\n{"a":1}```  ')).toBe('{"a":1}');
    expect(unwrapAnswer("Sure! Here you go.")).toBe("Sure! Here you go.");
  });

  it("knows Alibaba's own hosts, and not a look-alike", () => {
    for (const h of ["dashscope-intl.aliyuncs.com", "dashscope.aliyuncs.com", "cn-hongkong.dashscope.aliyuncs.com", "ws-123.ap-southeast-1.maas.aliyuncs.com"]) expect(isAlibabaHost(h), h).toBe(true);
    for (const h of ["openrouter.ai", "127.0.0.1", "evilaliyuncs.com", "aliyuncs.com.evil.example"]) expect(isAlibabaHost(h), h).toBe(false);
  });

  it("knows QwenCloud's hosts too, and not a look-alike", () => {
    for (const h of ["ap-southeast-1.maas.qwencloudapi.com", "eu-central-1.maas.qwencloudapi.com", "token-plan.maas.qwencloudapi.com"]) {
      expect(isAlibabaHost(h), h).toBe(true);
      expect(isQwenCloudHost(h), h).toBe(true);
    }
    for (const h of ["dashscope-intl.aliyuncs.com", "evilqwencloudapi.com", "qwencloudapi.com.evil.example", "openrouter.ai"]) expect(isQwenCloudHost(h), h).toBe(false);
    expect(isAlibabaHost("evilqwencloudapi.com")).toBe(false);
    expect(QWENCLOUD_SINGAPORE_BASE_URL).toBe("https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1");
  });

  it("tells QwenCloud's host not to think as well, and posts to its documented path", async () => {
    const f = fakeFetch(() => chat(answer()));
    await createAssistantWith(qwen(f.fetch, { key: "sk-ws-test", baseURL: QWENCLOUD_SINGAPORE_BASE_URL })).assist(input, FEES);
    expect(f.sent[0]!.url).toBe("https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1/chat/completions");
    expect(bodyOf(f.sent[0]!).enable_thinking).toBe(false);
    expect((f.sent[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer sk-ws-test");
  });
});

describe("the assistant with Qwen", () => {
  it("posts the question to /chat/completions with the key as a bearer token, and reads the answer", async () => {
    const { fetch: f, sent } = fakeFetch(() => chat(answer({ warnings: ["Say which shop."] })));
    const a = createAssistantWith(qwen(f));
    expect(a.model).toBe(DEFAULT_QWEN_MODEL);
    expect(a.provider).toBe("qwen");
    expect(a.fake).toBe(false);
    const r = await a.assist({ place: PLACE, question: "What time does the shop open?", fee: 2 }, FEES);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`${DEFAULT_QWEN_BASE_URL}/chat/completions`);
    expect(sent[0]!.init.method).toBe("POST");
    expect(sent[0]!.init.headers).toEqual({ authorization: "Bearer sk-qwen-test", "content-type": "application/json" });
    const b = bodyOf(sent[0]!);
    expect(b.model).toBe(DEFAULT_QWEN_MODEL);
    expect(b.messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
    expect(b.messages[0].content).toMatch(/never choose, rank, name or recommend checkers/);
    expect(b.messages[0].content).toMatch(/JSON/); // JSON mode refuses a prompt that does not say the word
    expect(Object.keys(JSON.parse(b.messages[1].content)).sort()).toEqual(["current_fee", "fee_range", "place", "question"]);
    expect(b.response_format).toEqual({ type: "json_object" });
    expect(b.max_tokens).toBe(1000);
    expect(b.enable_thinking).toBe(false);
    for (const k of ["temperature", "top_p", "stream", "tools", "tool_choice"]) expect(b, k).not.toHaveProperty(k);
    expect(r.mode).toBe("ai");
    expect(r.question).toBe("Is the shop on Marina Road open?");
    expect(r.fee).toEqual({ amount: 3, why: "A short trip." });
    expect(r.warnings[0]).toMatch(/yes or no/); // the rules' own warning first
    expect(r.warnings).toContain("Say which shop.");
    expect(r.note).toBeNull();
  });

  it("tells only Alibaba's hosts not to think, because another server may reject a field it does not know", async () => {
    const other = fakeFetch(() => chat(answer()));
    await createAssistantWith(qwen(other.fetch, { baseURL: "https://openrouter.ai/api/v1" })).assist(input, FEES);
    expect(other.sent[0]!.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(bodyOf(other.sent[0]!)).not.toHaveProperty("enable_thinking");
    const workspace = fakeFetch(() => chat(answer()));
    await createAssistantWith(qwen(workspace.fetch, { baseURL: "https://ws-123.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/" })).assist(input, FEES);
    expect(workspace.sent[0]!.url).toBe("https://ws-123.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions");
    expect(bodyOf(workspace.sent[0]!).enable_thinking).toBe(false);
  });

  it("reads an answer a server wrapped in a code fence or a <think> block", async () => {
    for (const text of [`\`\`\`json\n${answer()}\n\`\`\``, `<think>a shop, on a road</think>\n${answer()}`]) {
      const r = await createAssistantWith(qwen(fakeFetch(() => chat(text)).fetch)).assist(input, FEES);
      expect(r.mode, text.slice(0, 12)).toBe("ai");
      expect(r.question).toBe("Is the shop on Marina Road open?");
    }
  });

  it("never sends a phone number or an email address, and says why", async () => {
    const { fetch: f, sent } = fakeFetch(() => chat(answer()));
    const r = await createAssistantWith(qwen(f)).assist({ place: PLACE, question: "Is the shop open? mail me ade@example.com", fee: null }, FEES);
    expect(sent).toHaveLength(0);
    expect(r.mode).toBe("rules");
    expect(r.note).toMatch(/never sent to the AI/);
  });

  it("falls back to the rules when the key is refused, and logs why without the key or anything a person typed", async () => {
    const logged: string[] = [];
    const secret = "my cousin lives at number 9";
    const { fetch: f, sent } = fakeFetch(() => failed(401, { message: `Incorrect API key provided: sk-qwen-test. ${secret}`, type: "invalid_request_error", code: "invalid_api_key" }));
    const r = await createAssistantWith(qwen(f), (l) => logged.push(l)).assist({ place: PLACE, question: `Is ${secret} open?`, fee: null }, FEES);
    expect(r.mode).toBe("rules");
    expect(r.note).toMatch(/only the built-in checks ran/);
    expect(sent).toHaveLength(1); // a refused key is not tried again
    expect(logged).toEqual(["[api] assistant: dashscope-intl.aliyuncs.com refused the API key (HTTP 401, invalid_api_key): check QWEN_API_KEY, and that the key was made in the same region as QWEN_BASE_URL"]);
    expect(logged.join(" ")).not.toContain("sk-qwen-test");
    expect(logged.join(" ")).not.toContain(secret);
  });

  it("says what to change when a QwenCloud key (sk-ws-…) is refused at the default address, without printing the key", async () => {
    const logged: string[] = [];
    const key = "sk-ws-H.SECRETPART-do-not-print";
    const { fetch: f, sent } = fakeFetch(() => failed(403, { code: "AccessDenied", message: `Access denied for ${key}` }));
    const r = await createAssistantWith(qwen(f, { key }), (l) => logged.push(l)).assist(input, FEES);
    expect(r.mode).toBe("rules");
    expect(sent).toHaveLength(1);
    expect(logged).toEqual([`[api] assistant: dashscope-intl.aliyuncs.com refused the API key (HTTP 403, AccessDenied): a QwenCloud key (sk-ws-…) works only at QwenCloud's address for the region it was made in. Set QWEN_BASE_URL=${QWENCLOUD_SINGAPORE_BASE_URL} for Singapore`]);
    expect(logged.join(" ")).not.toContain("SECRETPART");
  });

  it("puts the server's own reason before a guess about the address: a QwenCloud key refused for billing is told to finish its billing details", async () => {
    const logged: string[] = [];
    const { fetch: f } = fakeFetch(() => failed(403, { code: "AccessDenied.Unpurchased", message: "Access to model denied. Make sure you are eligible for using the model." }));
    await createAssistantWith(qwen(f, { key: "sk-ws-test" }), (l) => logged.push(l)).assist(input, FEES); // at the default address
    expect(logged).toEqual(["[api] assistant: dashscope-intl.aliyuncs.com refused the API key (HTTP 403, AccessDenied.Unpurchased): the account has not completed its billing details in the console, or is not eligible for this model"]);
  });

  it("does not send a QwenCloud key to the wrong place twice: at QwenCloud's own address a refusal is worded by its code", async () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ code: "AccessDenied.Unpurchased" }, /\(HTTP 403, AccessDenied\.Unpurchased\): the account has not completed its billing details/],
      [{ code: "AllocationQuota.FreeTierOnly" }, /\(HTTP 403, AllocationQuota\.FreeTierOnly\): the free quota is used up/],
      [{ code: "invalid_api_key" }, /\(HTTP 403, invalid_api_key\): check QWEN_API_KEY, and that the key was made in the same region/],
    ];
    for (const [error, words] of cases) {
      const logged: string[] = [];
      const { fetch: f } = fakeFetch(() => failed(403, error));
      await createAssistantWith(qwen(f, { key: "sk-ws-test", baseURL: QWENCLOUD_SINGAPORE_BASE_URL }), (l) => logged.push(l)).assist(input, FEES);
      expect(logged).toHaveLength(1);
      expect(logged[0]).toContain("ap-southeast-1.maas.qwencloudapi.com refused the API key");
      expect(logged[0]).toMatch(words);
    }
  });

  it("shows a server's error code only when it is one short word, so a log line cannot be forged", async () => {
    for (const code of ["bad\ncode [api] forged line", "x".repeat(65), "has space", "<script>"]) {
      const logged: string[] = [];
      const { fetch: f } = fakeFetch(() => failed(401, { code }));
      await createAssistantWith(qwen(f), (l) => logged.push(l)).assist(input, FEES);
      expect(logged, code).toEqual(["[api] assistant: dashscope-intl.aliyuncs.com refused the API key (HTTP 401): check QWEN_API_KEY, and that the key was made in the same region as QWEN_BASE_URL"]);
    }
  });

  it("words each kind of failure for the owner, and tries again only when the server was busy", async () => {
    const cases: [number, Record<string, unknown>, RegExp, number][] = [
      [403, { type: "invalid_request_error" }, /refused the API key \(HTTP 403, invalid_request_error\)/, 1],
      [403, {}, /refused the API key \(HTTP 403\): check QWEN_API_KEY/, 1],
      [404, { type: "invalid_request_error", code: "model_not_found" }, /answered 404: check QWEN_BASE_URL and ASSIST_MODEL/, 1],
      [429, { type: "invalid_request_error" }, /rate limiting this key, or its quota is used up/, 1],
      [400, { type: "invalid_request_error", code: "invalid_parameter_error" }, /answered 400 \(invalid_parameter_error\)/, 1],
      [500, { type: "server_error" }, /answered 500 \(server_error\)/, 2],
      [503, { type: "server_error", code: "service_unavailable" }, /answered 503 \(service_unavailable\)/, 2],
    ];
    for (const [status, error, words, calls] of cases) {
      const logged: string[] = [];
      const { fetch: f, sent } = fakeFetch(() => failed(status, error));
      const r = await createAssistantWith(qwen(f), (l) => logged.push(l)).assist(input, FEES);
      expect(r.mode, String(status)).toBe("rules");
      expect(r.note, String(status)).toMatch(/only the built-in checks ran/);
      expect(sent, String(status)).toHaveLength(calls);
      expect(logged, String(status)).toHaveLength(1);
      expect(logged[0], String(status)).toMatch(words);
    }
  });

  it("answers from the second try when the server was busy the first time", async () => {
    const { fetch: f, sent } = fakeFetch(() => failed(503, { type: "server_error" }), () => chat(answer()));
    const r = await createAssistantWith(qwen(f)).assist(input, FEES);
    expect(sent).toHaveLength(2);
    expect(r.mode).toBe("ai");
  });

  it("falls back when it cannot connect, or the server does not answer in time", async () => {
    const down = fakeFetch(() => {
      throw new TypeError("fetch failed");
    });
    const logged: string[] = [];
    const r = await createAssistantWith(qwen(down.fetch), (l) => logged.push(l)).assist(input, FEES);
    expect(r.mode).toBe("rules");
    expect(down.sent).toHaveLength(2); // a dropped connection is tried once more
    expect(logged).toEqual(["[api] assistant: could not reach dashscope-intl.aliyuncs.com"]);
    const hang = (async (_url: unknown, init?: RequestInit) => new Promise<Response>((_ok, no) => init?.signal?.addEventListener("abort", () => no(init.signal!.reason)))) as typeof fetch;
    const slow: string[] = [];
    const s = await createAssistantWith(qwen(hang, { timeoutMs: 30 }), (l) => slow.push(l)).assist(input, FEES);
    expect(s.mode).toBe("rules");
    expect(slow).toHaveLength(1);
    expect(slow[0]).toMatch(/did not answer within/);
  });

  it("falls back, with its own note, when the service declines", async () => {
    const byCheck = await createAssistantWith(qwen(fakeFetch(() => failed(400, { type: "data_inspection_failed", message: "Input data may contain inappropriate content." })).fetch)).assist(input, FEES);
    expect(byCheck.mode).toBe("rules");
    expect(byCheck.note).toMatch(/declined/);
    const byFinish = await createAssistantWith(qwen(fakeFetch(() => chat("", { finish: "content_filter" })).fetch)).assist(input, FEES);
    expect(byFinish.note).toMatch(/declined/);
  });

  it("falls back when the answer ran out of room, is not JSON, or is not a chat answer", async () => {
    const logged: string[] = [];
    for (const f of [fakeFetch(() => chat(answer(), { finish: "length" })).fetch, fakeFetch(() => chat("Sure! Here you go.")).fetch]) {
      expect((await createAssistantWith(qwen(f), (l) => logged.push(l)).assist(input, FEES)).note).toMatch(/did not answer/);
    }
    expect(logged).toHaveLength(2);
    const odd: string[] = [];
    const r = await createAssistantWith(qwen(fakeFetch(() => new Response("<html>gateway</html>", { status: 200 })).fetch), (l) => odd.push(l)).assist(input, FEES);
    expect(r.mode).toBe("rules");
    expect(odd).toEqual(["[api] assistant: dashscope-intl.aliyuncs.com answered 200 with something that is not a chat answer: check QWEN_BASE_URL"]);
  });
});

describe("the settings for Qwen", () => {
  const ON = { ASK_ASSISTANT: "qwen", QWEN_API_KEY: "sk-qwen-test" };

  it("leave Qwen off unless ASK_ASSISTANT=qwen, even when a key is in the environment for some other tool", () => {
    for (const env of [{ QWEN_API_KEY: "k" }, { DASHSCOPE_API_KEY: "k" }, { ASK_ASSISTANT: "rules", QWEN_API_KEY: "k" }]) {
      const s = assistantFromEnv(env);
      expect(s.assistant.model, JSON.stringify(env)).toBeNull();
      expect(s.assistant.provider).toBeNull();
      expect(s.problems).toEqual([]);
      expect(s.warnings).toEqual([]);
    }
  });

  it("stop the API when Qwen is asked for without a key, rather than run on the rules and let the owner believe an AI helps", () => {
    for (const env of [{ ASK_ASSISTANT: "qwen" }, { ASK_ASSISTANT: "qwen", QWEN_API_KEY: "  ", DASHSCOPE_API_KEY: "" }]) {
      const s = assistantFromEnv(env);
      expect(s.problems).toEqual([expect.stringMatching(/needs QWEN_API_KEY/)]);
      expect(s.assistant.model).toBeNull();
    }
  });

  it("turn Qwen on with a key, name the model and the host, and warn the owner what that means", () => {
    const s = assistantFromEnv({ ...ON, ASK_ASSISTANT: "Qwen" });
    expect(s.problems).toEqual([]);
    expect(s.assistant.provider).toBe("qwen");
    expect(s.assistant.model).toBe(DEFAULT_QWEN_MODEL);
    expect(s.assistant.fake).toBe(false);
    expect(s.warnings).toEqual([expect.stringMatching(/sent to dashscope-intl\.aliyuncs\.com.*billed to this key/)]);
    expect(assistantFromEnv({ ...ON, ASSIST_MODEL: "qwen3.7-plus" }).assistant.model).toBe("qwen3.7-plus");
    const dash = assistantFromEnv({ ASK_ASSISTANT: "qwen", DASHSCOPE_API_KEY: "sk-dash" });
    expect(dash.problems).toEqual([]);
    expect(dash.assistant.provider).toBe("qwen");
  });

  it("warn at start-up when a QwenCloud key (sk-ws-…) is paired with an address that is not QwenCloud's, and never print the key", () => {
    const key = "sk-ws-H.SECRETPART";
    const wrong = assistantFromEnv({ ASK_ASSISTANT: "qwen", QWEN_API_KEY: key });
    expect(wrong.problems).toEqual([]);
    expect(wrong.warnings).toHaveLength(2);
    expect(wrong.warnings[0]).toBe(`The Qwen key looks like a QwenCloud key (sk-ws-…), which works only at QwenCloud's address for the region it was made in, and dashscope-intl.aliyuncs.com will most likely refuse it: set QWEN_BASE_URL=${QWENCLOUD_SINGAPORE_BASE_URL} for Singapore`);
    expect(wrong.warnings.join(" ")).not.toContain("SECRETPART");
    // DASHSCOPE_API_KEY is the same key under Alibaba's own name.
    expect(assistantFromEnv({ ASK_ASSISTANT: "qwen", DASHSCOPE_API_KEY: key }).warnings[0]).toMatch(/looks like a QwenCloud key/);
    // At QwenCloud's address, or with a key of another kind, there is nothing to warn about.
    const right = assistantFromEnv({ ASK_ASSISTANT: "qwen", QWEN_API_KEY: key, QWEN_BASE_URL: QWENCLOUD_SINGAPORE_BASE_URL });
    expect(right.warnings).toEqual([expect.stringMatching(/sent to ap-southeast-1\.maas\.qwencloudapi\.com.*billed to this key/)]);
    expect(assistantFromEnv({ ASK_ASSISTANT: "qwen", QWEN_API_KEY: "sk-0123456789abcdef" }).warnings).toHaveLength(1);
  });

  it("accept a model id as Alibaba, OpenRouter and local servers write it, and refuse anything else", () => {
    for (const model of ["qwen-plus", "qwen3.7-plus", "qwen3.8-flash", "qwen/qwen3-max", "qwen3:8b", "Qwen2.5-7B-Instruct"]) expect(assistantFromEnv({ ...ON, ASSIST_MODEL: model }).problems, model).toEqual([]);
    for (const model of ["has space", "-qwen", "qwen;rm", "x".repeat(81), "qwen\nplus"]) expect(assistantFromEnv({ ...ON, ASSIST_MODEL: model }).problems, model).toEqual([expect.stringMatching(/ASSIST_MODEL must be a model id/)]);
  });

  it("accept an https address, or a server on this computer, and refuse the rest", () => {
    for (const url of ["https://dashscope.aliyuncs.com/compatible-mode/v1", "https://ws-1.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/", "https://openrouter.ai/api/v1", "http://127.0.0.1:4593/compatible-mode/v1", "http://localhost:11434/v1", "http://[::1]:11434/v1"]) {
      expect(assistantFromEnv({ ...ON, QWEN_BASE_URL: url }).problems, url).toEqual([]);
    }
    const refused: [string, RegExp][] = [
      ["http://example.com/v1", /must start with https/],
      ["ftp://example.com/v1", /must start with https/],
      ["not a url", /web address/],
      ["https://user:pass@example.com/v1", /user name or password/],
      ["https://example.com/v1?key=1", /\? or #/],
    ];
    for (const [url, why] of refused) expect(assistantFromEnv({ ...ON, QWEN_BASE_URL: url }).problems, url).toEqual([expect.stringMatching(why)]);
  });

  it("mark a stand-in so the page says it is a test, and say that ASSIST_BASE_URL belongs to Claude", () => {
    const standIn = assistantFromEnv({ ...ON, QWEN_BASE_URL: "http://127.0.0.1:4593/compatible-mode/v1", ASSIST_FAKE: "on" });
    expect(standIn.assistant.fake).toBe(true);
    expect(standIn.warnings.join(" ")).toMatch(/ASSIST_FAKE is set/);
    expect(assistantFromEnv({ ...ON, ASSIST_BASE_URL: "http://127.0.0.1:9" }).warnings.join(" ")).toMatch(/ASSIST_BASE_URL is for Claude and is ignored/);
  });
});

// The real fetch, pointed at a local stand-in for Qwen's API. This shows what is put on the wire and that the answer is read; it cannot show
// that Alibaba Cloud accepts the request: that needs a real key (docs/ASSISTANT.md).
describe("through real fetch, against a local stand-in for Qwen", () => {
  interface Seen {
    method?: string;
    url?: string;
    headers: IncomingHttpHeaders;
    body: Record<string, any>;
  }
  const seen: Seen[] = [];
  const logs: string[] = [];
  const completion = (text: string) => ({ id: "chatcmpl-test", object: "chat.completion", model: DEFAULT_QWEN_MODEL, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] });
  let reply: () => { status: number; body: unknown } = () => ({ status: 200, body: completion(answer()) });
  let server: Server;
  let base = "";

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : {} });
        const r = reply();
        res.writeHead(r.status, { "content-type": "application/json" });
        res.end(JSON.stringify(r.body));
      });
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((ok) => server.close(ok));
  });

  // The trailing slash on the address is on purpose: it must not double up in the path.
  const live = (env: Record<string, string> = {}) => assistantFromEnv({ ASK_ASSISTANT: "qwen", QWEN_API_KEY: "sk-qwen-test", QWEN_BASE_URL: `${base}/compatible-mode/v1/`, ASSIST_FAKE: "on", ...env }, { log: (l) => logs.push(l) });

  it("posts one request to /compatible-mode/v1/chat/completions with the key it was given, and reads the answer", async () => {
    seen.length = 0;
    reply = () => ({ status: 200, body: completion(answer({ warnings: ["Say which shop."] })) });
    const s = live();
    expect(s.problems).toEqual([]);
    expect(s.assistant.fake).toBe(true);
    const r = await s.assistant.assist(input, FEES);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "POST", url: "/compatible-mode/v1/chat/completions" });
    expect(seen[0]!.headers.authorization).toBe("Bearer sk-qwen-test");
    expect(String(seen[0]!.headers["content-type"])).toMatch(/application\/json/);
    const b = seen[0]!.body;
    expect(b.model).toBe(DEFAULT_QWEN_MODEL);
    expect(b.response_format).toEqual({ type: "json_object" });
    expect(b.messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
    expect(Object.keys(JSON.parse(b.messages[1].content)).sort()).toEqual(["current_fee", "fee_range", "place", "question"]);
    expect(b).not.toHaveProperty("enable_thinking"); // not an Alibaba host
    expect(r).toMatchObject({ mode: "ai", question: "Is the shop on Marina Road open?", fee: { amount: 3 } });
    expect(r.warnings).toContain("Say which shop.");
  });

  it("uses QWEN_API_KEY, or DASHSCOPE_API_KEY when that is all there is", async () => {
    seen.length = 0;
    reply = () => ({ status: 200, body: completion(answer()) });
    await live({ QWEN_API_KEY: "", DASHSCOPE_API_KEY: "sk-dash" }).assistant.assist(input, FEES);
    await live({ QWEN_API_KEY: "sk-qwen", DASHSCOPE_API_KEY: "sk-dash" }).assistant.assist(input, FEES);
    expect(seen.map((x) => x.headers.authorization)).toEqual(["Bearer sk-dash", "Bearer sk-qwen"]);
  });

  it("falls back to the rules, and tells the owner why, when the service refuses the key", async () => {
    logs.length = 0;
    reply = () => ({ status: 401, body: { error: { message: "Incorrect API key provided.", type: "invalid_request_error", param: null, code: "invalid_api_key" } } });
    const r = await live().assistant.assist(input, FEES);
    expect(r.mode).toBe("rules");
    expect(r.note).toMatch(/only the built-in checks ran/);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^\[api\] assistant: 127\.0\.0\.1:\d+ refused the API key \(HTTP 401, invalid_api_key\)/);
  });

  it("falls back to the rules when the service is rate limiting the key or failing", async () => {
    for (const [status, type] of [[429, "rate_limit_error"], [500, "server_error"]] as const) {
      logs.length = 0;
      reply = () => ({ status, body: { error: { message: "try later", type } } });
      const r = await live().assistant.assist(input, FEES);
      expect(r.mode, String(status)).toBe("rules");
      expect(logs, String(status)).toHaveLength(1);
      expect(logs[0], String(status)).toMatch(status === 429 ? /rate limiting this key/ : /answered 500/);
    }
  }, 30_000);
});
