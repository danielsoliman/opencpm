import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { calculate } from "./helpers/calculate.ts";
import { calculatedSchema } from "../src/schema/calculated.ts";
import { VERSION } from "../src/version.ts";
import { sameCalculated } from "../testkit/index.ts";
import { generate } from "./helpers/generate.ts";
import { PROJECT, calculatedOf, parse, scheduleOf, withBasics } from "./helpers/project.ts";

const ACTIVITIES = `M1 "Start" milestone start\n    progress complete 2027-02-01\n\nA "Pour" 2d\n    preds M1 FS\n\nB "Strip" 1d\n    preds A FS+1d\n\nL "Supervision" level-of-effort\n    preds A SS\n\nX "Late as possible" 1d\n    preds A FS\n    constraint as-late-as-possible\n\nM2 "Finish" milestone finish\n    preds B FS, X FS\n`;

describe("AC 18: defaults", () => {
  test("leaving out every option that has a default calculates the same as writing every default", () => {
    const allDefaults = `project "Clinic"
    id CLINIC
    start 2027-01-04
    data-date 2027-03-01
    calendar 5day
    out-of-sequence progress-override
    lag-calendar successor
    ss-lag-from early-start
    total-float finish
    critical float-at-most 0d
    open-ends-critical no
    wbs-separator .
`;
    const left = calculatedOf(withBasics({ "activities.cpm": ACTIVITIES }));
    const written = calculatedOf(withBasics({ "project.cpm": allDefaults, "activities.cpm": ACTIVITIES }));
    assert.ok(sameCalculated(left, written));
  });
});

describe("AC 61: determinism", () => {
  test("calculating the same files twice gives byte-identical JSON", () => {
    const files = generate(500);
    const once = JSON.stringify(calculate(scheduleOf(files)));
    const twice = JSON.stringify(calculate(scheduleOf(files)));
    assert.equal(once, twice);
  });
});

describe("every kind of hand-built result passes calculatedSchema", () => {
  test("scheduled, complete, late-only, level-of-effort and not-calculated, with warnings and limitations", () => {
    const calculated = calculatedOf(withBasics({ "activities.cpm": `${ACTIVITIES}\nK "Over late work" level-of-effort\n    preds X SS\n` }));
    assert.deepEqual(new Set(calculated.activities.map((a) => a.result)), new Set(["scheduled", "complete", "late-only", "level-of-effort", "not-calculated"]));
    assert.deepEqual(new Set(calculated.diagnostics.map((d) => d.severity ?? "error")), new Set(["warning", "limitation"]));
  });

  test("a parsed schedule with no errors always calculates to a result the schema accepts", () => {
    const { schedule } = parse(generate(300));
    assert.ok(schedule);
    assert.ok(calculatedSchema.safeParse(calculate(schedule)).success);
  });
});

describe("the project's must-finish-by date", () => {
  const projectShown = (project: string) => calculatedOf(withBasics({ "project.cpm": project, "activities.cpm": ACTIVITIES })).project;

  test("is in the calculated result when the project has one, and left out when it doesn't", () => {
    assert.equal(projectShown(`${PROJECT}    finish-by 2027-03-12\n`).finishBy, "2027-03-12T16:00");
    assert.equal("finishBy" in projectShown(PROJECT), false);
  });
});

describe("the calculated result names the opencpm version that made it", () => {
  test("calculating examples/clinic gives opencpm equal to VERSION, right after format", () => {
    const clinic = join(import.meta.dirname, "..", "..", "..", "examples", "clinic");
    const paths = readdirSync(clinic, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".cpm"));
    const { schedule } = parse(Object.fromEntries(paths.map((path) => [path, readFileSync(join(clinic, path), "utf8")])));
    assert.ok(schedule);
    const calculated = calculate(schedule);
    assert.equal(calculated.opencpm, VERSION);
    assert.deepEqual(Object.keys(calculated).slice(0, 2), ["format", "opencpm"]);
  });
});

describe("criterion 18: calculated codes", () => {
  test("criterion 1's code calculates to its values with descriptions and colors, in display order, and passes calculatedSchema", () => {
    const work = 'code "Work Area"\n    scope global\n    max-length 10\n    secure yes\n    sort-order 2\n    value X sort-order 30\n    value "S 1" "South Lot" sort-order 20\n    value N "North Lot" sort-order 10 color 9999FF\n';
    const calculated = calculatedOf(withBasics({ "codes/Work Area.cpm": work, "a.cpm": 'A1 "x" 1d\n' }));
    assert.deepEqual(calculated.codes, [
      {
        name: "Work Area",
        values: [
          { value: "N", description: "North Lot", color: "9999FF" },
          { value: "S 1", description: "South Lot" },
          { value: "X", description: "" },
        ],
      },
    ]);
  });

  test("codes come in display order: unnumbered by name", () => {
    const calculated = calculatedOf(withBasics({ "z.cpm": "code Zone\n    value Z\n    value A\n", "a.cpm": "code Area\n" }));
    assert.deepEqual(calculated.codes, [{ name: "Area", values: [] }, { name: "Zone", values: [{ value: "Z", description: "" }, { value: "A", description: "" }] }]);
  });
});
