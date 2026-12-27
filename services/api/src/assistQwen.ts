// The Qwen side of the Ask assistant (docs/ASSISTANT.md): one HTTPS call to an OpenAI-compatible chat endpoint, which is how Alibaba Cloud
// Model Studio serves Qwen (https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope). The same call works
// against any server that speaks that protocol, so QWEN_BASE_URL can also name OpenRouter, a server of your own, or a local one.
//
// It uses fetch and no SDK: the whole exchange is one POST. Nothing here chooses, ranks or recommends checkers (it is never told who they
// are), and a person's text is never logged. The key travels only in the Authorization header.
//
// Not yet run against Alibaba's real service: the tests use a stand-in on this computer, so they show what is put on the wire and that the
// answer is read, not that Alibaba accepts the request.

import type { Provider, Reply } from "./assist.js";

/** The model used unless ASSIST_MODEL names another. Alibaba's catalogue changes: a current id from the Model Studio console works too. */
export const DEFAULT_QWEN_MODEL = "qwen-plus";

/**
 * Alibaba Cloud's international (Singapore) endpoint. An API key belongs to one region and is refused by another's endpoint, so a key made in
 * the China (Beijing) console needs https://dashscope.aliyuncs.com/compatible-mode/v1, and Alibaba now recommends a per-workspace address,
 * https://<WorkspaceId>.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1. The older addresses still work.
 */
export const DEFAULT_QWEN_BASE_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";

/** Added to the instructions, because JSON mode returns valid JSON but does not say which keys it should hold, and needs the word JSON in the prompt. */
const REPLY_AS_JSON = `

Reply with one JSON object and nothing else: no code fences and no commentary. It has exactly these keys: "question" (a string), "fee" (an integer), "fee_reason" (a string) and "warnings" (an array of strings).`;

const MAX_TOKENS = 1000;

/** A call that gave no answer. It holds what the server said about the failure, never what a person typed. */
export class QwenError extends Error {
  constructor(
    message: string,
    readonly kind: "http" | "network" | "timeout" | "unreadable",
    readonly status: number | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "QwenError";
  }

  /** Worth one more try: the server was busy or the connection dropped. A refused key or an exhausted quota is not. */
  get retryable(): boolean {
    return this.kind === "network" || this.status === 500 || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

/** The answer's text without what some servers put around it: a <think> block (Qwen3 run locally) or a code fence. */
export function unwrapAnswer(text: string): string {
  let t = text.replace(/^\s*<think>[\s\S]*?<\/think>/i, "").trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(t);
  if (fenced) t = fenced[1]!.trim();
  return t;
}

/** True for Alibaba Cloud's own hosts: only they know `enable_thinking`, and another server might reject a field it does not know. */
export function isAlibabaHost(hostname: string): boolean {
  return /(^|\.)aliyuncs\.com$/i.test(hostname);
}

const sleepFor = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export interface QwenOptions {
  /** The API key. It is sent as a bearer token and nowhere else. */
  key: string;
  /** The address ending in /v1 (or /compatible-mode/v1), without /chat/completions. */
  baseURL: string;
  model: string;
  /** True when the server is a stand-in on this computer (tests): the page must not call it an AI. */
  fake?: boolean;
  /** For tests. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export function qwenProvider(o: QwenOptions): Provider {
  const base = o.baseURL.replace(/\/+$/, "");
  const url = new URL(base);
  const host = url.host;
  const send = o.fetch ?? fetch;
  const timeoutMs = o.timeoutMs ?? 30_000;
  const sleep = o.sleep ?? sleepFor;

  async function once(payload: string): Promise<Reply> {
    let res: Response;
    let raw: string;
    try {
      res = await send(`${base}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${o.key}`, "content-type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(timeoutMs),
      });
      raw = await res.text();
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new QwenError(timedOut ? "timed out" : "could not connect", timedOut ? "timeout" : "network");
    }
    let data: { error?: { code?: unknown; type?: unknown }; choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] } | null = null;
    try {
      data = JSON.parse(raw);
    } catch {
      /* handled below: a failure may not be JSON, and neither may a broken answer */
    }
    if (!res.ok) {
      const code = typeof data?.error?.code === "string" ? data.error.code : typeof data?.error?.type === "string" ? data.error.type : null;
      // Alibaba's content check refuses some requests with a 400: that is the model declining, not a fault.
      if (res.status === 400 && code !== null && /inspection|content_filter|moderation/i.test(code)) return { declined: true };
      throw new QwenError(`HTTP ${res.status}`, "http", res.status, code);
    }
    const choice = data?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== "string") throw new QwenError("no text in the answer", "unreadable", res.status);
    if (choice?.finish_reason === "content_filter") return { declined: true };
    return { text: unwrapAnswer(content), cut: choice?.finish_reason === "length" };
  }

  return {
    id: "qwen",
    model: o.model,
    fake: o.fake === true,
    async ask(system, user) {
      const body: Record<string, unknown> = {
        model: o.model,
        messages: [
          { role: "system", content: `${system}${REPLY_AS_JSON}` },
          { role: "user", content: user },
        ],
        response_format: { type: "json_object" },
        max_tokens: MAX_TOKENS,
      };
      // A short rewrite needs no reasoning, and a model left thinking is slower, dearer and, for some, cannot return JSON.
      if (isAlibabaHost(url.hostname)) body.enable_thinking = false;
      const payload = JSON.stringify(body);
      try {
        return await once(payload);
      } catch (e) {
        if (!(e instanceof QwenError && e.retryable)) throw e;
        await sleep(400);
        return once(payload);
      }
    },
    failure(e) {
      if (e instanceof QwenError) {
        if (e.kind === "timeout") return `${host} did not answer within ${Math.round(timeoutMs / 1000)} seconds`;
        if (e.kind === "network") return `could not reach ${host}`;
        if (e.kind === "unreadable") return `${host} answered ${e.status} with something that is not a chat answer: check QWEN_BASE_URL`;
        if (e.status === 401 || e.status === 403) return `${host} refused the API key (HTTP ${e.status}): check QWEN_API_KEY, and that the key was made in the same region as QWEN_BASE_URL`;
        if (e.status === 404) return `${host} answered 404: check QWEN_BASE_URL and ASSIST_MODEL`;
        if (e.status === 429) return `${host} is rate limiting this key, or its quota is used up (HTTP 429)`;
        return `${host} answered ${e.status}${e.code ? ` (${e.code})` : ""}`;
      }
      return `failed: ${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}`;
    },
  };
}
