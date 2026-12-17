import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { committedReport, surfaceOf, type ApiPath, type Item } from "../scripts/apiSurface.ts";
import { reportEdits } from "./helpers/reportEdits.ts";

const committed = surfaceOf(committedReport());
const itemAt = (items: readonly Item[], path: string) => items.find((item) => item.paths.includes(path as ApiPath));
const allPaths = (items: readonly Item[]) => items.flatMap((item) => item.paths);

describe("the surface of the committed API report", () => {
  test("paths that reach the same field are one item, named by the shortest", () => {
    const item = itemAt(committed, "ActivityResult.totalFloatHours");
    assert.equal(item?.name, "ActivityResult.totalFloatHours");
    assert.ok(item.paths.includes("calculate().activities[].totalFloatHours" as ApiPath));
    assert.ok(item.paths.includes("Calculated.activities[].totalFloatHours" as ApiPath));
  });

  test("the same field with two types is two items: a default makes ScheduleInput's optional", () => {
    assert.equal(itemAt(committed, "Schedule.project.wbsSeparator")?.type, "string");
    assert.equal(itemAt(committed, "ScheduleInput.project.wbsSeparator")?.type, "string | undefined");
  });

  test("only exported names start a path: no path starts at a zod schema", () => {
    assert.deepEqual(allPaths(committed).filter((path) => /^\w+Schema\b/.test(path)), []);
  });

  test("a built-in type is recorded by name and only its type arguments are walked", () => {
    assert.equal(itemAt(committed, "P6Read.activities")?.type, "ReadonlyMap");
    assert.ok(itemAt(committed, "P6Read.activities<1>.stored"));
    assert.deepEqual(allPaths(committed).filter((path) => /\.(forEach|charAt|toString)\b/.test(path)), []);
  });

  test("a lookup table's value is a path, and every route to a named table is one item", () => {
    const item = itemAt(committed, "NotRead[string]");
    assert.equal(item?.type, "number");
    assert.ok(item.paths.includes("summarizeNotRead(0:report)[string]" as ApiPath));
    assert.ok(item.paths.includes("P6Read.notRead[string]" as ApiPath));
  });

  test("a type built with & is walked: NotReadGroup's fields and P6ObjectId's brand", () => {
    assert.equal(itemAt(committed, "NotReadGroup.elements")?.type, "array");
    assert.deepEqual([...(itemAt(committed, "P6ObjectId.brand")?.values ?? [])], ['"P6ObjectId"']);
    assert.equal(itemAt(committed, "P6ObjectId")?.type, "string");
  });

  test("a list of allowed values keeps each value, and a boolean keeps none", () => {
    assert.ok(itemAt(committed, "Diagnostic.code")?.values.has('"C0101"'));
    const boolean = itemAt(committed, "Schedule.project.options.openEndsCritical");
    assert.equal(boolean?.type, "boolean");
    assert.equal(boolean.values.size, 0);
  });

  test("a union's type text lists its members sorted, whatever order TypeScript prints them in", () => {
    const unions = committed.filter((item) => item.type.includes(" | ")).map((item) => item.type.split(" | "));
    assert.ok(unions.length > 0);
    for (const members of unions) assert.deepEqual(members, [...members].sort());
  });

  test("a function is walked by its parameters and return", () => {
    assert.equal(itemAt(committed, "parseProject")?.type, "function");
    assert.ok(itemAt(committed, "parseProject(0:files)[].path"));
    assert.ok(itemAt(committed, "parseProject().diagnostics[].code"));
  });
});

describe("reading a changed report", () => {
  test("a type that refers to itself stops at the repeat (M9)", () => {
    const tree = allPaths(surfaceOf(reportEdits.M9.apply(committedReport()))).filter((path) => path.startsWith("Tree"));
    assert.deepEqual(tree.sort(), ["Tree", "Tree.children", "Tree.children[]", "Tree.name"]);
  });

  test("a report that doesn't type-check is an error naming TypeScript's message (M13)", () => {
    assert.throws(() => surfaceOf(reportEdits.M13.apply(committedReport())), /doesn't compile: TS2304 Cannot find name 'MissingType'/);
  });

  test("a report with no ts block is an error", () => {
    assert.throws(() => surfaceOf("# opencpm\n"), /no ts block/);
  });
});

test("the package's own test script type-checks with the repo's TypeScript 7, not typescript-6's tsc", () => {
  const manifest: { scripts: { test: string } } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8"));
  assert.match(manifest.scripts.test, /^\.\.\/\.\.\/node_modules\/\.bin\/tsc -p \. /);
});
