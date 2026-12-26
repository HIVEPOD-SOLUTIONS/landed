import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { formatRecoveryCode } from "@landed/shared-browser";
import { describe, expect, it } from "vitest";
import type { AccountStatus } from "../src/api";
import { recoveryFileText, recoveryProgress } from "../src/recovery";
import { leftText, whenText } from "../src/RecoveryCard";
import { exportDemoKey, importDemoKey } from "../src/wallet";

const KEY = "ab".repeat(32);
const OTHER = "cd".repeat(32);
const NOW = Date.UTC(2026, 11, 26, 18, 0, 0);

const status = (over: Partial<AccountStatus> = {}): AccountStatus => ({
  account: "C".padEnd(56, "A"),
  version: 2,
  passkeys: [{ id: OTHER }],
  max_passkeys: 5,
  recovery: { enabled: true, delay_seconds: 120 },
  pending: null,
  server_time: NOW / 1000,
  ...over,
});

describe("how far a recovery has got", () => {
  it("is nothing until a recovery for this passkey is on the account", () => {
    expect(recoveryProgress(status(), KEY, 0, NOW)).toEqual({ state: "none" });
    // Someone else's recovery, or an older try, is not this one.
    expect(recoveryProgress(status({ pending: { signer: OTHER, ready_at: NOW / 1000 + 60 } }), KEY, 0, NOW)).toEqual({ state: "none" });
  });

  it("counts down while it waits, then says it is ready", () => {
    const pending = { signer: KEY, ready_at: NOW / 1000 + 90 };
    expect(recoveryProgress(status({ pending }), KEY, 0, NOW)).toEqual({ state: "waiting", secondsLeft: 90, readyAt: pending.ready_at });
    expect(recoveryProgress(status({ pending }), KEY, 0, NOW + 30_500)).toMatchObject({ state: "waiting", secondsLeft: 60 }); // rounds up
    expect(recoveryProgress(status({ pending }), KEY, 0, NOW + 90_000)).toEqual({ state: "ready", readyAt: pending.ready_at });
    expect(recoveryProgress(status({ pending }), KEY, 0, NOW + 400_000)).toMatchObject({ state: "ready" });
  });

  it("reads the time by the server's clock, not this computer's", () => {
    const pending = { signer: KEY, ready_at: NOW / 1000 + 90 };
    // This computer's clock is two minutes fast: by the server's it is still waiting.
    expect(recoveryProgress(status({ pending }), KEY, -120, NOW + 120_000)).toMatchObject({ state: "waiting", secondsLeft: 90 });
  });

  it("is done once the passkey is on the account and nothing is pending", () => {
    expect(recoveryProgress(status({ passkeys: [{ id: KEY }] }), KEY, 0, NOW)).toEqual({ state: "done" });
    // Still pending, so not yet, even though the passkey is somehow listed.
    expect(recoveryProgress(status({ passkeys: [{ id: KEY }], pending: { signer: KEY, ready_at: NOW / 1000 + 10 } }), KEY, 0, NOW)).toMatchObject({ state: "waiting" });
  });
});

describe("the recovery file", () => {
  const account = StrKey.encodeContract(Buffer.alloc(32, 5));
  const code = formatRecoveryCode(account, new Uint8Array(32).fill(7));
  const text = recoveryFileText(code, account, "2 days", new Date(Date.UTC(2026, 11, 26)));

  it("holds the code on a line of its own, the account, the date and the waiting time", () => {
    expect(text.split("\n")).toContain(code);
    expect(text).toContain(`Account:   ${account}`);
    expect(text).toContain("Made:      2026-12-26");
    expect(text).toContain("Waiting time before a recovery takes effect: 2 days");
    expect(text).toMatch(/Lost your passkey\?/);
  });

  it("says what the code can and cannot do, and that it is a testnet demo", () => {
    expect(text).toMatch(/Anyone who has it can start taking over the account/);
    expect(text).toMatch(/TESTNET demo account/);
    expect(text).not.toMatch(/undefined|NaN|\[object/);
  });
});

describe("saying when and how long", () => {
  it("shows the time if it is soon and the date as well if it is not", () => {
    const soon = NOW / 1000 + 90;
    expect(whenText(soon, NOW)).toBe(new Date(soon * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    const far = NOW / 1000 + 2 * 86_400;
    expect(whenText(far, NOW)).toBe(new Date(far * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }));
    expect(whenText(far, NOW)).toMatch(/2026/);
  });

  it("says how long is left in the unit a person would use", () => {
    expect(leftText(0)).toBe("now");
    expect(leftText(-5)).toBe("now");
    expect(leftText(59)).toBe("0:59");
    expect(leftText(125)).toBe("2:05");
    expect(leftText(3600)).toBe("60 minutes");
    expect(leftText(90_000)).toBe("25 hours");
    expect(leftText(172_800)).toBe("2 days");
  });
});

describe("backing up the demo key", () => {
  it("gives back the key it holds, takes a saved one in its place, and trims what was pasted", () => {
    const saved = Keypair.random();
    expect(exportDemoKey()).toMatch(/^S[A-Z2-7]{55}$/);
    expect(importDemoKey(`  ${saved.secret()}\n`)).toBe(saved.publicKey());
    expect(exportDemoKey()).toBe(saved.secret());
  });

  it("refuses anything that is not a Stellar secret key, and keeps the key it had", () => {
    const keep = Keypair.random();
    importDemoKey(keep.secret());
    for (const bad of ["", "hello", Keypair.random().publicKey(), keep.secret().slice(0, 50), `${keep.secret()}x`]) {
      expect(() => importDemoKey(bad), bad).toThrow(/not a Stellar secret key/);
    }
    expect(exportDemoKey()).toBe(keep.secret());
  });
});
