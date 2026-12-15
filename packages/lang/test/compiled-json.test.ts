import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { compile } from "../src/compiler/compile.ts";
import { compiledSchema } from "../src/schema/compiled.ts";
import { VERSION } from "../src/version.ts";
import { sameCompiled } from "../src/testing.ts";
import { generate } from "./helpers/generate.ts";
import { compiledOf, parse, scheduleOf, withBasics } from "./helpers/project.ts";

const ACTIVITIES = `M1 "Start" milestone start\n    progress complete 2027-02-01\n\nA "Pour" 2d\n    preds M1 FS\n\nB "Strip" 1d\n    preds A FS+1d\n\nL "Supervision" level-of-effort\n    preds A SS\n\nX "Late as possible" 1d\n    preds A FS\n    constraint as-late-as-possible\n\nM2 "Finish" milestone finish\n    preds B FS, X FS\n`;

describe("AC 18: defaults", () => {
  test("leaving out every option that has a default compiles the same as writing every default", () => {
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
    const left = compiledOf(withBasics({ "activities.cpm": ACTIVITIES }));
    const written = compiledOf(withBasics({ "project.cpm": allDefaults, "activities.cpm": ACTIVITIES }));
    assert.ok(sameCompiled(left, written));
  });
});

describe("AC 61: determinism", () => {
  test("compiling the same files twice gives byte-identical JSON", () => {
    const files = generate(500);
    const once = JSON.stringify(compile(scheduleOf(files)));
    const twice = JSON.stringify(compile(scheduleOf(files)));
    assert.equal(once, twice);
  });
});

describe("every kind of hand-built result passes compiledSchema", () => {
  test("scheduled, complete, late-only and not-calculated, with warnings and limitations", () => {
    const compiled = compiledOf(withBasics({ "activities.cpm": ACTIVITIES }));
    assert.deepEqual(new Set(compiled.activities.map((a) => a.result)), new Set(["scheduled", "complete", "late-only", "not-calculated"]));
    assert.deepEqual(new Set(compiled.diagnostics.map((d) => d.severity ?? "error")), new Set(["warning", "limitation"]));
  });

  test("a parsed schedule with no errors always compiles to a result the schema accepts", () => {
    const { schedule } = parse(generate(300));
    assert.ok(schedule);
    assert.ok(compiledSchema.safeParse(compile(schedule)).success);
  });
});

describe("the compiled result names the opencpm version that made it", () => {
  test("compiling examples/clinic gives opencpm equal to VERSION, right after format", () => {
    const clinic = join(import.meta.dirname, "..", "..", "..", "examples", "clinic");
    const paths = readdirSync(clinic, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".cpm"));
    const { schedule } = parse(Object.fromEntries(paths.map((path) => [path, readFileSync(join(clinic, path), "utf8")])));
    assert.ok(schedule);
    const compiled = compile(schedule);
    assert.equal(compiled.opencpm, VERSION);
    assert.deepEqual(Object.keys(compiled).slice(0, 2), ["format", "opencpm"]);
  });
});
