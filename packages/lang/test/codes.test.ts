import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DIAGNOSTIC_CODES,
  ERROR_CODES,
  LIMITATION_CODES,
  WARNING_CODES,
  diagnosticCodes,
} from "../src/schema/codes.ts";
import { diagnosticSchema, sortDiagnostics, type Diagnostic } from "../src/schema/diagnostic.ts";
import { didYouMean } from "../src/schema/didYouMean.ts";

const range = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(2, "0")}`);

test("the code table is the spec's", () => {
  assert.deepEqual(DIAGNOSTIC_CODES, [
    ...range("B01", 1, 10),
    ...range("B02", 1, 4),
    ...range("B03", 1, 3),
    ...range("B04", 1, 8),
    ...range("B05", 1, 10),
    ...range("B06", 1, 7),
    ...range("B07", 1, 3),
    "B0801",
    ...range("B09", 1, 4),
    "B0910",
    "B0911",
    ...range("B09", 13, 16),
  ]);
});

test("the warnings are exactly B0303, B0508, B0605, B0606 and B0703", () => {
  assert.deepEqual(WARNING_CODES, ["B0303", "B0508", "B0605", "B0606", "B0703"]);
});

test("the limitations are exactly B0910, B0911 and B0913 to B0916", () => {
  assert.deepEqual(LIMITATION_CODES, ["B0910", "B0911", "B0913", "B0914", "B0915", "B0916"]);
});

test("every code is exactly one of error, warning or limitation", () => {
  assert.equal(ERROR_CODES.length + WARNING_CODES.length + LIMITATION_CODES.length, DIAGNOSTIC_CODES.length);
});

test("every B09 row names its BAT issue and what you see", () => {
  const b09 = DIAGNOSTIC_CODES.filter((code) => code.startsWith("B09"));
  assert.equal(b09.length, 10);
  for (const code of b09) {
    const entry = diagnosticCodes[code];
    assert.ok("issue" in entry && /^BAT-\d+$/.test(entry.issue), code);
    assert.ok("whatYouSee" in entry && entry.whatYouSee.length > 0, code);
  }
});

test("diagnostics sort by code, then file and line, then data path", () => {
  const at = (code: "B0601" | "B0501", where: Diagnostic["where"]): Diagnostic => ({ code, where, message: "" });
  const sorted = sortDiagnostics([
    at("B0601", { path: "activities[10].predecessors[0]" }),
    at("B0601", { file: "b.batten", line: 1 }),
    at("B0601", { path: "activities[2].predecessors[1]" }),
    at("B0501", { file: "a.batten", line: 9 }),
    at("B0601", { file: "a.batten", line: 12 }),
    at("B0601", { path: "activities[2].predecessors[0]" }),
    at("B0601", { file: "a.batten", line: 3 }),
  ]);
  assert.deepEqual(
    sorted.map((d) => [d.code, d.where]),
    [
      ["B0501", { file: "a.batten", line: 9 }],
      ["B0601", { file: "a.batten", line: 3 }],
      ["B0601", { file: "a.batten", line: 12 }],
      ["B0601", { file: "b.batten", line: 1 }],
      ["B0601", { path: "activities[2].predecessors[0]" }],
      ["B0601", { path: "activities[2].predecessors[1]" }],
      ["B0601", { path: "activities[10].predecessors[0]" }],
    ],
  );
});

test("severity is tied to the code at runtime", () => {
  const where = { file: "a.batten", line: 1 };
  assert.ok(diagnosticSchema.safeParse({ code: "B0601", where, message: "" }).success);
  assert.ok(diagnosticSchema.safeParse({ code: "B0303", severity: "warning", where, message: "" }).success);
  assert.ok(diagnosticSchema.safeParse({ code: "B0910", severity: "limitation", where, message: "" }).success);
  assert.equal(diagnosticSchema.safeParse({ code: "B0303", where, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "B0601", severity: "warning", where, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "B0910", severity: "warning", where, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "B0601", where: { ...where, path: "activities[0]" }, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "B0601", where, message: "", extra: true }).success, false);
});

type Accepts<T> = [T] extends [Diagnostic] ? true : false;
type Base = { where: { file: string; line: number }; message: string };

test("severity is tied to the code by type", () => {
  const errorWithoutSeverity: Accepts<Base & { code: "B0601" }> = true;
  const warningWithoutSeverity: Accepts<Base & { code: "B0303" }> = false;
  const errorMarkedWarning: Accepts<Base & { code: "B0601"; severity: "warning" }> = false;
  const limitationWithoutSeverity: Accepts<Base & { code: "B0910" }> = false;
  const limitationMarkedWarning: Accepts<Base & { code: "B0910"; severity: "warning" }> = false;
  assert.deepEqual(
    [errorWithoutSeverity, warningWithoutSeverity, errorMarkedWarning, limitationWithoutSeverity, limitationMarkedWarning],
    [true, false, false, false, false],
  );
});

test("did you mean finds a word within two edits, ignoring case", () => {
  const properties = ["preds", "constraint", "calendar", "progress", "codes"];
  assert.equal(didYouMean("pred", properties), "preds");
  assert.equal(didYouMean("Calender", properties), "calendar");
  assert.equal(didYouMean("predecessors", properties), undefined);
});
