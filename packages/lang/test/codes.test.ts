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
    ...range("C01", 1, 10),
    ...range("C02", 1, 4),
    ...range("C03", 1, 3),
    ...range("C04", 1, 8),
    ...range("C05", 1, 17),
    ...range("C06", 1, 9),
    ...range("C07", 1, 8),
    ...range("C08", 1, 3),
    ...range("C09", 1, 4),
    "C0910",
    "C0911",
    "C0912",
    "C0913",
    "C0915",
    "C0916",
    "C1002",
    "C1003",
    "C1004",
  ]);
});

test("criterion 25: the warnings are exactly C0303, C0508, C0605, C0606, C0608, C0609, C0703, C0705, C0706, C0707, C0708, C1002, C1003 and C1004", () => {
  assert.deepEqual(WARNING_CODES, ["C0303", "C0508", "C0605", "C0606", "C0608", "C0609", "C0703", "C0705", "C0706", "C0707", "C0708", "C1002", "C1003", "C1004"]);
});

test("AC 5: the limitations are exactly C0910, C0911, C0912, C0913, C0915 and C0916", () => {
  assert.deepEqual(LIMITATION_CODES, ["C0910", "C0911", "C0912", "C0913", "C0915", "C0916"]);
});

test("every code is exactly one of error, warning or limitation", () => {
  assert.equal(ERROR_CODES.length + WARNING_CODES.length + LIMITATION_CODES.length, DIAGNOSTIC_CODES.length);
});

test("every C09 row names its CPM issue and what you see", () => {
  const c09 = DIAGNOSTIC_CODES.filter((code) => code.startsWith("C09"));
  assert.equal(c09.length, 10);
  for (const code of c09) {
    const entry = diagnosticCodes[code];
    assert.ok("issue" in entry && /^CPM-\d+$/.test(entry.issue), code);
    assert.ok("whatYouSee" in entry && entry.whatYouSee.length > 0, code);
  }
});

test("diagnostics sort by code, then file and line, then data path", () => {
  const at = (code: "C0601" | "C0501", where: Diagnostic["where"]): Diagnostic => ({ code, where, message: "" });
  const sorted = sortDiagnostics([
    at("C0601", { path: "activities[10].predecessors[0]" }),
    at("C0601", { file: "b.cpm", line: 1 }),
    at("C0601", { path: "activities[2].predecessors[1]" }),
    at("C0501", { file: "a.cpm", line: 9 }),
    at("C0601", { file: "a.cpm", line: 12 }),
    at("C0601", { path: "activities[2].predecessors[0]" }),
    at("C0601", { file: "a.cpm", line: 3 }),
  ]);
  assert.deepEqual(
    sorted.map((d) => [d.code, d.where]),
    [
      ["C0501", { file: "a.cpm", line: 9 }],
      ["C0601", { file: "a.cpm", line: 3 }],
      ["C0601", { file: "a.cpm", line: 12 }],
      ["C0601", { file: "b.cpm", line: 1 }],
      ["C0601", { path: "activities[2].predecessors[0]" }],
      ["C0601", { path: "activities[2].predecessors[1]" }],
      ["C0601", { path: "activities[10].predecessors[0]" }],
    ],
  );
});

test("severity is tied to the code at runtime", () => {
  const where = { file: "a.cpm", line: 1 };
  assert.ok(diagnosticSchema.safeParse({ code: "C0601", where, message: "" }).success);
  assert.ok(diagnosticSchema.safeParse({ code: "C0303", severity: "warning", where, message: "" }).success);
  assert.ok(diagnosticSchema.safeParse({ code: "C0910", severity: "limitation", where, message: "" }).success);
  assert.equal(diagnosticSchema.safeParse({ code: "C0303", where, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "C0601", severity: "warning", where, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "C0910", severity: "warning", where, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "C0601", where: { ...where, path: "activities[0]" }, message: "" }).success, false);
  assert.equal(diagnosticSchema.safeParse({ code: "C0601", where, message: "", extra: true }).success, false);
});

type Accepts<T> = [T] extends [Diagnostic] ? true : false;
type Base = { where: { file: string; line: number }; message: string };

test("severity is tied to the code by type", () => {
  const errorWithoutSeverity: Accepts<Base & { code: "C0601" }> = true;
  const warningWithoutSeverity: Accepts<Base & { code: "C0303" }> = false;
  const errorMarkedWarning: Accepts<Base & { code: "C0601"; severity: "warning" }> = false;
  const limitationWithoutSeverity: Accepts<Base & { code: "C0910" }> = false;
  const limitationMarkedWarning: Accepts<Base & { code: "C0910"; severity: "warning" }> = false;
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
