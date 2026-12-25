import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProject } from "../src/parser/parseProject.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import { cpuMs, MAX_TIME_RATIO, timeRatio } from "../testkit/index.ts";
import { writeProject } from "../src/writer/writeProject.ts";
import { generate } from "./helpers/generate.ts";
import { sourceFiles } from "./helpers/project.ts";

test("the generated schedule parses, across many files, with every relationship type and both calendars", () => {
  const files = generate(2000);
  const { schedule, diagnostics } = parseProject(sourceFiles(files));
  assert.deepEqual(diagnostics, []);
  assert.equal(schedule?.activities.length, 2000);
  assert.equal(Object.keys(files).length, 5 + 20);
  assert.deepEqual(new Set(schedule?.activities.flatMap((a) => a.predecessors.map((p) => p.type))), new Set(["FS", "SS", "FF", "SF"]));
  assert.deepEqual(new Set(schedule?.activities.map((a) => a.calendar ?? "5day")), new Set(["5day", "6day"]));
});

test(`parseProject then writeProject on 20,000 activities take at most ${MAX_TIME_RATIO} times as long as on 2,000`, () => {
  const textAndBack = (count: number) => {
    const files = sourceFiles(generate(count));
    return () => {
      const { schedule } = parseProject(files);
      assert.ok(schedule);
      writeProject(schedule);
    };
  };
  const { smallMs, bigMs, ratio } = timeRatio(textAndBack(2000), textAndBack(20000), cpuMs);
  assert.ok(ratio <= MAX_TIME_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
});

test(`writeProject's default layout on 20,000 activities under 2,000 WBS nodes takes at most ${MAX_TIME_RATIO} times as long as 2,000 under 200`, () => {
  const day = [{ start: "08:00", end: "16:00" }];
  const pathOf = (node: number) => [`G${node % 10}`, `N${node}`];
  const fromData = (nodes: number) => {
    const { schedule, diagnostics } = readSchedule({
      project: { name: "Scale", id: "SCALE", start: "2027-01-04T00:00", dataDate: "2027-01-04T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } },
      calendars: [{ id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } }],
      wbs: [
        ...Array.from({ length: 10 }, (_, i) => ({ path: [`G${i}`], name: `Group ${i}` })),
        ...Array.from({ length: nodes }, (_, i) => ({ path: pathOf(i), name: `Node ${i}` })),
      ],
      activities: Array.from({ length: nodes * 10 }, (_, i) => ({ id: `A${i}`, name: `Activity ${i}`, kind: "activity" as const, duration: 480, wbs: pathOf(Math.floor(i / 10)) })),
    });
    assert.deepEqual(diagnostics, []);
    assert.ok(schedule);
    return schedule;
  };
  const small = fromData(200);
  const big = fromData(2000);
  const { smallMs, bigMs, ratio } = timeRatio(() => writeProject(small), () => writeProject(big), cpuMs);
  assert.ok(ratio <= MAX_TIME_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
});
