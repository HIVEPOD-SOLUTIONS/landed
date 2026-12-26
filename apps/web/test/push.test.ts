import { describe, expect, it } from "vitest";
import { explainSubscribeError, urlBase64ToUint8Array, whyUnsupported, type Env } from "../src/push";

const ok: Env = { secure: true, serviceWorker: true, pushManager: true, notification: true, ios: false, standalone: false, serverKey: true };

describe("whether this browser can get notifications", () => {
  it("is fine in an ordinary modern browser", () => {
    expect(whyUnsupported(ok)).toBeNull();
  });

  it("says why when it cannot, most fixable first", () => {
    expect(whyUnsupported({ ...ok, serverKey: false })).toBe("server");
    expect(whyUnsupported({ ...ok, secure: false })).toBe("insecure");
    expect(whyUnsupported({ ...ok, serviceWorker: false })).toBe("browser");
    expect(whyUnsupported({ ...ok, pushManager: false })).toBe("browser");
    expect(whyUnsupported({ ...ok, notification: false })).toBe("browser");
  });

  it("wants an iPhone or iPad to have Landed on the Home Screen first", () => {
    expect(whyUnsupported({ ...ok, ios: true, pushManager: false, notification: false })).toBe("ios-install");
    expect(whyUnsupported({ ...ok, ios: true, standalone: true })).toBeNull();
    expect(whyUnsupported({ ...ok, ios: false, standalone: true })).toBeNull();
  });

  it("blames the server before the browser, because that is the one a visitor cannot change", () => {
    expect(whyUnsupported({ ...ok, serverKey: false, secure: false, serviceWorker: false })).toBe("server");
  });
});

describe("the server's key", () => {
  it("turns base64url text into the bytes a subscription wants, with or without padding", () => {
    const bytes = Buffer.from(Array.from({ length: 65 }, (_, i) => (i * 13 + 250) % 256));
    const text = bytes.toString("base64url");
    expect(text).toMatch(/[-_]/); // the alphabet that differs from plain base64
    expect(Buffer.from(urlBase64ToUint8Array(text)).equals(bytes)).toBe(true);
    expect(Buffer.from(urlBase64ToUint8Array(`${text}=`)).equals(bytes)).toBe(true);
    expect(urlBase64ToUint8Array("")).toHaveLength(0);
  });
});

describe("what a failed subscribe means", () => {
  const named = (name: string, message = "") => Object.assign(new Error(message), { name });
  it("tells a refusal from a browser that cannot reach its push service", () => {
    expect(explainSubscribeError(named("NotAllowedError"))).toMatch(/blocked for this site/);
    expect(explainSubscribeError(named("AbortError", "Registration failed - push service error"))).toMatch(/could not reach its push service/);
    expect(explainSubscribeError(named("InvalidStateError"))).toMatch(/could not reach its push service/);
    expect(explainSubscribeError(new Error("Registration failed - push service error"))).toMatch(/could not reach its push service/);
  });

  it("passes any other message through, and never says nothing", () => {
    expect(explainSubscribeError(new Error("quota exceeded"))).toBe("quota exceeded");
    expect(explainSubscribeError(new Error(""))).toBe("Could not turn notifications on.");
    expect(explainSubscribeError("odd")).toBe("Could not turn notifications on.");
  });
});
