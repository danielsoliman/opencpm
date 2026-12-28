import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { committedReport, compareSurfaces, reportAt, surfaceOf, type ApiPath, type Change, type Item } from "../scripts/apiSurface.ts";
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
    assert.equal(itemAt(committed, "NotReadGroup.elements")?.type, "readonly array");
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
    const tree = allPaths(surfaceOf(reportEdits.M9(committedReport()))).filter((path) => path.startsWith("Tree"));
    assert.deepEqual(tree.sort(), ["Tree", "Tree.children", "Tree.children[]", "Tree.name"]);
  });

  test("a report that doesn't type-check is an error naming TypeScript's message (M13)", () => {
    assert.throws(() => surfaceOf(reportEdits.M13(committedReport())), /doesn't compile: TS2304 Cannot find name 'MissingType'/);
  });

  test("a report with no ts block is an error", () => {
    assert.throws(() => surfaceOf("# opencpm\n"), /no ts block/);
  });
});

const line = (change: Change) => {
  switch (change.kind) {
    case "added":
    case "removed":
      return `${change.kind} ${change.item}`;
    case "retyped":
      return `retyped ${change.item}: ${change.from} -> ${change.to}`;
    case "value added":
    case "value removed":
      return `${change.kind} ${change.value} on ${change.items.join(", ")}`;
  }
};
const compare = (old: string, now: string) => {
  const { changes, bump } = compareSurfaces(surfaceOf(old), surfaceOf(now));
  return { lines: changes.map(line).sort(), bump };
};
const edited = (edit: keyof typeof reportEdits) => compare(committedReport(), reportEdits[edit](committedReport()));

describe("comparing two releases", () => {
  test("0.1.1 to 0.1.2: no change", () => {
    assert.deepEqual(compare(reportAt("v0.1.1"), reportAt("v0.1.2")), { lines: [], bump: "none" });
  });

  test("0.1.2 to 0.2.0: the two float fields renamed, breaking", () => {
    assert.deepEqual(compare(reportAt("v0.1.2"), reportAt("v0.2.0")), {
      lines: ["added ActivityResult.freeFloatHours", "added ActivityResult.totalFloatHours", "removed ActivityResult.freeFloatMinutes", "removed ActivityResult.totalFloatMinutes"],
      bump: "breaking",
    });
  });

  test("0.2.0 to 0.2.1: no change, though SourceFile's 13 report lines were rewritten", () => {
    assert.deepEqual(compare(reportAt("v0.2.0"), reportAt("v0.2.1")), { lines: [], bump: "none" });
  });

  test("0.2.1 to CPM-115's merge: compile renamed to calculate, and the fields under it unchanged", () => {
    assert.deepEqual(compare(reportAt("v0.2.1"), reportAt("a3a93b8")), {
      lines: ["added Calculated", "added calculate", "removed Compiled", "removed compile"],
      bump: "breaking",
    });
  });

  test("parseProject's files read the same before and after SourceFile was rebuilt from a schema", () => {
    const filesIn = (tag: string) => surfaceOf(reportAt(tag)).filter((item) => item.paths.some((path) => path.startsWith("parseProject(0:files)")));
    const view = (items: readonly Item[]) => items.map(({ name, type, values }) => ({ name, type, values: [...values] })).sort((a, b) => (a.name < b.name ? -1 : 1));
    assert.ok(filesIn("v0.2.0").length > 0);
    assert.deepEqual(view(filesIn("v0.2.0")), view(filesIn("v0.2.1")));
  });
});

describe("comparing a changed report with the committed one", () => {
  test("M1, NotRead holds text: one retyped lookup value, breaking", () => {
    assert.deepEqual(edited("M1"), { lines: ["retyped NotRead[string]: number -> string"], bump: "breaking" });
  });

  test("M2, NotReadGroup loses elements: one removal, its children implied", () => {
    assert.deepEqual(edited("M2"), { lines: ["removed NotReadGroup.elements"], bump: "breaking" });
  });

  test("M3, P6ObjectId's brand renamed: one value out, one in, breaking", () => {
    assert.deepEqual(edited("M3"), { lines: ['value added "P6Id" on P6ObjectId.brand', 'value removed "P6ObjectId" on P6ObjectId.brand'], bump: "breaking" });
  });

  test("M4, a new error code: one value line, naming the reason an activity isn't compared too, and the warning codes untouched", () => {
    assert.deepEqual(edited("M4"), { lines: ['value added "C0999" on Diagnostic.code, NotComparedReason.code'], bump: "addition" });
  });

  test("M5, a retired error code: one value line, breaking", () => {
    assert.deepEqual(edited("M5"), { lines: ['value removed "C0102" on Diagnostic.code, NotComparedReason.code'], bump: "breaking" });
  });

  test("M6, totalFloatHours becomes a string: one retype, breaking", () => {
    assert.deepEqual(edited("M6"), { lines: ["retyped ActivityResult.totalFloatHours: number -> string"], bump: "breaking" });
  });

  test("M7, a union reordered: no change", () => {
    assert.deepEqual(edited("M7"), { lines: [], bump: "none" });
  });

  test("M8, a shorter alias for ActivityResult: one addition, nothing removed", () => {
    assert.deepEqual(edited("M8"), { lines: ["added A"], bump: "addition" });
  });

  test("M9, a self-referencing type: one addition", () => {
    assert.deepEqual(edited("M9"), { lines: ["added Tree"], bump: "addition" });
  });

  test("M10, wbsSeparator loses its default: ScheduleInput's field retyped, Schedule's unchanged", () => {
    assert.deepEqual(edited("M10"), { lines: ["retyped ScheduleInput.project.wbsSeparator: string | undefined -> string"], bump: "breaking" });
  });

  test("M11, progress leaves level-of-effort only: no change, the blind spot CPM-114 is filed to close", () => {
    assert.deepEqual(edited("M11"), { lines: [], bump: "none" });
  });

  test("M12, a new code in every list in the report: one value line", () => {
    assert.deepEqual(edited("M12"), { lines: ['value added "C0999" on Diagnostic.code, NotComparedReason.code, Calculated.diagnostics[].code'], bump: "addition" });
  });

  test("M15, a warning code becomes an error code: the warnings lose it, breaking", () => {
    assert.deepEqual(edited("M15"), { lines: ['value removed "C0303" on WarningDiagnostic.code'], bump: "breaking" });
  });

  test("M16, calculate returns nothing it used to: each route under it is removed, though Calculated still exists", () => {
    const { lines, bump } = edited("M16");
    assert.equal(bump, "breaking");
    assert.ok(lines.includes("removed calculate().activities"));
    assert.deepEqual(lines.filter((l) => !l.startsWith("removed calculate().")), []);
  });

  test("M17, VERSION narrowed from any string to one value: a retype, breaking", () => {
    assert.deepEqual(edited("M17"), { lines: ["retyped VERSION: string -> string literal"], bump: "breaking" });
  });

  test("M18, ActivityId's zod brand renamed: the brand's name is seen", () => {
    assert.deepEqual(edited("M18"), { lines: ["added ActivityId.[$brand].ActivityKey", "removed ActivityId.[$brand].ActivityId"], bump: "breaking" });
  });

  test("M19, dataDate gains a default: the retype is named after ScheduleInput, where it happened", () => {
    assert.deepEqual(edited("M19"), { lines: ["retyped ScheduleInput.project.dataDate: string -> string | undefined"], bump: "breaking" });
  });

  test("M20, parseProject's files lose readonly: a readonly list reads differently from a mutable one", () => {
    assert.deepEqual(edited("M20"), { lines: ["retyped parseProject(0:files): readonly array -> array"], bump: "breaking" });
  });

  test("M14, a boolean with a default becomes a string: a retype on each side, no value lines", () => {
    assert.deepEqual(edited("M14"), {
      lines: ["retyped Project.options.openEndsCritical: boolean -> string", "retyped ScheduleInput.project.options.openEndsCritical: boolean | undefined -> string | undefined"],
      bump: "breaking",
    });
  });
});

test("the package's own test script type-checks with the repo's TypeScript 7, not typescript-6's tsc", () => {
  const manifest: { scripts: { test: string } } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8"));
  assert.match(manifest.scripts.test, /^\.\.\/\.\.\/node_modules\/\.bin\/tsc -p \. /);
});
