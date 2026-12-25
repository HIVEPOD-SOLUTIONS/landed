import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, dataLayout, layoutOfSpec } from "../src/node.js";

const field = (name: string, doc = "") => new xdr.ScSpecUdtStructFieldV0({ doc, name, type: xdr.ScSpecTypeDef.scSpecTypeU32() });
const struct = (name: string, fields: xdr.ScSpecUdtStructFieldV0[], doc = "") => xdr.ScSpecEntry.scSpecEntryUdtStructV0(new xdr.ScSpecUdtStructV0({ doc, lib: "", name, fields }));
const fn = (name: string) => xdr.ScSpecEntry.scSpecEntryFunctionV0(new xdr.ScSpecFunctionV0({ doc: "", name, inputs: [], outputs: [] }));

describe("the data layout fingerprint", () => {
  const checker = struct("Checker", [field("deposit"), field("right")]);

  it("ignores doc comments, functions and the order types are declared in", () => {
    const base = layoutOfSpec([checker, struct("Rules", [field("min_fee")])]);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(layoutOfSpec([struct("Rules", [field("min_fee", "smallest fee")], "The rules."), fn("new_view"), struct("Checker", [field("deposit", "its own money"), field("right")])])).toBe(base);
  });

  it("changes when a stored type gains, loses or renames a field", () => {
    const base = layoutOfSpec([checker]);
    expect(layoutOfSpec([struct("Checker", [field("deposit"), field("right"), field("strikes")])])).not.toBe(base);
    expect(layoutOfSpec([struct("Checker", [field("deposit")])])).not.toBe(base);
    expect(layoutOfSpec([struct("Checker", [field("deposit"), field("correct")])])).not.toBe(base);
  });

  it("refuses something that declares no data types", () => {
    expect(() => layoutOfSpec([fn("only_a_function")])).toThrow(/no data types/);
  });

  const wasm = join(REPO_ROOT, "artifacts", "landed.wasm");
  it.skipIf(!existsSync(wasm))("reads the built contract, and tells it from another contract", () => {
    const landed = dataLayout(readFileSync(wasm));
    expect(landed).toMatch(/^[0-9a-f]{64}$/);
    expect(dataLayout(readFileSync(wasm))).toBe(landed);
    expect(dataLayout(readFileSync(join(REPO_ROOT, "artifacts", "milestone_escrow.wasm")))).not.toBe(landed);
  });
});
