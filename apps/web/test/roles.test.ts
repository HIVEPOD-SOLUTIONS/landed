import { describe, expect, it } from "vitest";
import { span } from "../src/WhoRunsWhat";

describe("how long an upgrade waits, in words", () => {
  it("uses the unit a person would say it in", () => {
    expect([1, 60, 119].map(span)).toEqual(["1 second", "60 seconds", "119 seconds"]);
    expect([120, 600, 3600, 7199].map(span)).toEqual(["2 minutes", "10 minutes", "60 minutes", "120 minutes"]);
    expect([7200, 86_400, 172_799].map(span)).toEqual(["2 hours", "24 hours", "48 hours"]);
    expect([172_800, 259_200, 14 * 86_400].map(span)).toEqual(["2 days", "3 days", "14 days"]);
  });
});
