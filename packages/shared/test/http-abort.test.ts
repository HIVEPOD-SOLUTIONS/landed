import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

// Regression: @hono/node-server 1.13.7 crashed the whole process when a client hung up
// on a slow POST handler that never read its body (our /attest/strays). That killed all
// three attestors at once. The fixed library must survive it.
describe("an HTTP service survives a client that gives up early", () => {
  it("keeps running and keeps answering", async () => {
    const app = new Hono();
    app.post("/slow", async (c) => {
      await new Promise((r) => setTimeout(r, 600));
      return c.json({ ok: true });
    });
    app.get("/health", (c) => c.json({ ok: true }));
    const errors: Error[] = [];
    const onError = (e: Error) => errors.push(e);
    process.on("uncaughtException", onError);
    const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
    await new Promise((r) => setTimeout(r, 200));
    const port = (server.address() as { port: number }).port;
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 150);
    await fetch(`http://127.0.0.1:${port}/slow`, { method: "POST", body: "{}", headers: { "content-type": "application/json" }, signal: ctl.signal }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 1000));
    process.off("uncaughtException", onError);
    const still = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);
    server.close();
    expect(errors.map((e) => e.message)).toEqual([]);
    expect(still).toBe(true);
  });
});
