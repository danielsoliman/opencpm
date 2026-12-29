import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as opencpm from "../src/index.ts";

const FUNCTIONS = ["parseProject", "readProjectFolder", "calculate", "writeProject", "readSchedule", "importP6Xml", "compareWithP6", "exportP6Xml", "summarizeNotRead", "formatWorkTime"];
const VALUES = ["diagnosticCodes", "VERSION"];
const TYPES = [
  ...["SourceFile", "Schedule", "ScheduleInput", "Project", "Activity", "Predecessor", "Constraint", "Calendar", "WbsNode"],
  ...["Calculated", "ActivityResult", "Durations", "Driver", "StartSetBy", "FinishSetBy", "WbsRollup"],
  "Diagnostic",
  ...["ActivityId", "WbsCode", "CalendarId", "LocalDate", "LocalDateTime", "DurationMinutes", "LagMinutes"],
  ...["ImportResult", "ExportResult", "P6Read", "P6Activity", "StoredDates", "StoredDurations", "P6ObjectId", "RecordedLimitation", "ExpectedFinishLeftOut", "ConstraintLeftOut", "ShortenedName", "CpmIssue", "WarningDiagnostic", "NotRead", "NotReadSummary", "NotReadGroup"],
  ...["P6Comparison", "P6Conflict", "P6Difference", "NotComparedReason", "LinkedLevelOfEffort"],
];

const entry = readFileSync(join(import.meta.dirname, "../src/index.ts"), "utf8");
const statements = [...entry.matchAll(/export\s+(type\s+)?\{([^}]*)\}\s*from/g)];
const namesOf = (types: boolean) =>
  statements
    .filter(([, type]) => (type !== undefined) === types)
    .flatMap(([, , names]) => names!.split(","))
    .map((name) => name.trim())
    .filter((name) => name !== "");
const sorted = (names: readonly string[]) => [...names].sort();

test("the entry names every export: no export *, and no export outside an export { … } from list", () => {
  assert.equal(/export\s*\*/.test(entry), false);
  assert.equal([...entry.matchAll(/\bexport\b/g)].length, statements.length);
});

test("the entry exports exactly the 10 public functions and 2 public values", () => {
  assert.deepEqual(sorted(namesOf(false)), sorted([...FUNCTIONS, ...VALUES]));
});

test("the entry exports exactly the 45 public types", () => {
  assert.equal(TYPES.length, 45);
  assert.deepEqual(sorted(namesOf(true)), sorted(TYPES));
});

test("importing the entry gives exactly the 12 runtime names", () => {
  assert.deepEqual(sorted(Object.keys(opencpm)), sorted([...FUNCTIONS, ...VALUES]));
  const functions = Object.entries(opencpm).filter(([, value]) => typeof value === "function");
  assert.deepEqual(sorted(functions.map(([name]) => name)), sorted(FUNCTIONS));
});
