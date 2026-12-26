import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASSIST_LIMITS, DEFAULT_ASSIST_MODEL, assistantFromEnv, createAssistant, lintQuestion, parseAssistInput, readSuggestion, type CreateMessage } from "../src/assist.js";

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
    expect(assistantFromEnv({ ASK_ASSISTANT: "gpt" }).problems).toEqual([expect.stringMatching(/must be rules or claude/)]);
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
