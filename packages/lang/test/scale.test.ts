import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProject } from "../src/parser/parseProject.ts";
import { toBatten } from "../src/toBatten/toBatten.ts";
import { generate } from "./helpers/generate.ts";
import { sourceFiles } from "./helpers/project.ts";
import { medianMilliseconds } from "./helpers/scale.ts";

const MAX_RATIO = 15;

test("the generated schedule parses, across many files, with every relationship type and both calendars", () => {
  const files = generate(2000);
  const { schedule, diagnostics } = parseProject(sourceFiles(files));
  assert.deepEqual(diagnostics, []);
  assert.equal(schedule?.activities.length, 2000);
  assert.equal(Object.keys(files).length, 3 + 20);
  assert.deepEqual(new Set(schedule?.activities.flatMap((a) => a.predecessors.map((p) => p.type))), new Set(["FS", "SS", "FF", "SF"]));
  assert.deepEqual(new Set(schedule?.activities.map((a) => a.calendar ?? "5day")), new Set(["5day", "6day"]));
});

test(`parseProject then toBatten on 20,000 activities take at most ${MAX_RATIO} times as long as on 2,000`, () => {
  const textAndBack = (count: number) => {
    const files = sourceFiles(generate(count));
    return () => {
      const { schedule } = parseProject(files);
      assert.ok(schedule);
      toBatten(schedule);
    };
  };
  const small = medianMilliseconds(textAndBack(2000));
  const big = medianMilliseconds(textAndBack(20000));
  assert.ok(big <= small * MAX_RATIO, `2,000 activities took ${small.toFixed(0)} ms and 20,000 took ${big.toFixed(0)} ms: ${(big / small).toFixed(1)} times`);
});
