import { test } from "node:test";
import assert from "node:assert/strict";
import { momentFrom, type Moment } from "../src/compiler/calendar.ts";
import { compile } from "../src/compiler/compile.ts";
import { parseProject } from "../src/parser/parseProject.ts";
import { calendarIdSchema } from "../src/schema/ids.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import { localDateTimeSchema } from "../src/schema/time.ts";
import { calendarFor, timeRatio } from "../src/testing.ts";
import { writeProject } from "../src/writer/writeProject.ts";
import { generate } from "./helpers/generate.ts";
import { scheduleOf, sourceFiles, withBasics } from "./helpers/project.ts";
import { medianMilliseconds } from "./helpers/scale.ts";

const MAX_RATIO = 15;
const WALK_BUDGET_MS = 2000;
const COMPILE_BUDGET_MS = 10_000;

test("a machine that gets twice as busy partway through the timing doesn't read as the work growing", () => {
  const BUSIER_FROM_RUN = 6;
  let clock = 0;
  let runs = 0;
  const work = (ms: number) => () => {
    runs += 1;
    clock += runs >= BUSIER_FROM_RUN ? ms * 2 : ms;
  };
  assert.equal(timeRatio(work(2), work(20), () => clock).ratio, 10);
});

test("the generated schedule parses, across many files, with every relationship type and both calendars", () => {
  const files = generate(2000);
  const { schedule, diagnostics } = parseProject(sourceFiles(files));
  assert.deepEqual(diagnostics, []);
  assert.equal(schedule?.activities.length, 2000);
  assert.equal(Object.keys(files).length, 3 + 20);
  assert.deepEqual(new Set(schedule?.activities.flatMap((a) => a.predecessors.map((p) => p.type))), new Set(["FS", "SS", "FF", "SF"]));
  assert.deepEqual(new Set(schedule?.activities.map((a) => a.calendar ?? "5day")), new Set(["5day", "6day"]));
});

test(`parseProject then writeProject on 20,000 activities take at most ${MAX_RATIO} times as long as on 2,000`, () => {
  const textAndBack = (count: number) => {
    const files = sourceFiles(generate(count));
    return () => {
      const { schedule } = parseProject(files);
      assert.ok(schedule);
      writeProject(schedule);
    };
  };
  const small = medianMilliseconds(textAndBack(2000));
  const big = medianMilliseconds(textAndBack(20000));
  assert.ok(big <= small * MAX_RATIO, `2,000 activities took ${small.toFixed(0)} ms and 20,000 took ${big.toFixed(0)} ms: ${(big / small).toFixed(1)} times`);
});

test(`writeProject's default layout on 20,000 activities under 2,000 WBS nodes takes at most ${MAX_RATIO} times as long as 2,000 under 200`, () => {
  const day = [{ start: "08:00", end: "16:00" }];
  const pathOf = (node: number) => [`G${node % 10}`, `N${node}`];
  const fromData = (nodes: number) => {
    const { schedule, diagnostics } = readSchedule({
      project: { name: "Scale", id: "SCALE", start: "2027-01-04T00:00", dataDate: "2027-01-04T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } },
      calendars: [{ id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } }],
      wbs: Array.from({ length: nodes }, (_, i) => ({ path: pathOf(i), name: `Node ${i}` })),
      activities: Array.from({ length: nodes * 10 }, (_, i) => ({ id: `A${i}`, name: `Activity ${i}`, kind: "activity" as const, duration: 480, wbs: pathOf(Math.floor(i / 10)) })),
    });
    assert.deepEqual(diagnostics, []);
    assert.ok(schedule);
    return schedule;
  };
  const small = fromData(200);
  const big = fromData(2000);
  const smallMs = medianMilliseconds(() => writeProject(small));
  const bigMs = medianMilliseconds(() => writeProject(big));
  assert.ok(bigMs <= smallMs * MAX_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${(bigMs / smallMs).toFixed(1)} times`);
});

const HOLIDAYS = ["01-01", "01-18", "02-15", "05-31", "07-05", "09-06", "10-11", "11-11", "11-25", "12-24", "12-31"];
const TWO_SHIFTS_WITH_HOLIDAYS = [
  `calendar test "Two shifts"`,
  "    hours-per-day 16",
  "    mon-fri 06:00-14:00 14:30-22:30",
  ...[2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033].flatMap((year) => HOLIDAYS.map((day) => `    holiday ${year}-${day}`)),
].join("\n");
const FIVE_YEARS_OF_WORK = 5 * 52 * 5 * 16 * 60;

test(
  `20,000 walks of up to five years on a two-shift calendar with holidays finish in under ${WALK_BUDGET_MS} ms, at most ${MAX_RATIO} times as long as 2,000`,
  () => {
    const calendar = calendarFor(scheduleOf(withBasics({ "calendars/test.cpm": `${TWO_SHIFTS_WITH_HOLIDAYS}\n` })), calendarIdSchema.parse("test"));
    const from = momentFrom(localDateTimeSchema.parse("2029-01-01T00:00"));
    const walks = (count: number) => () => {
      for (let i = 0; i < count; i++) {
        const start = (from + ((i * 7919) % 525_600)) as Moment;
        const minutes = 1 + ((i * 104_729) % FIVE_YEARS_OF_WORK);
        calendar.walk(start, i % 2 === 0 ? minutes : -minutes);
      }
    };
    const small = medianMilliseconds(walks(2000));
    const big = medianMilliseconds(walks(20000));
    assert.ok(big < WALK_BUDGET_MS, `20,000 walks took ${big.toFixed(0)} ms`);
    assert.ok(big <= small * MAX_RATIO, `2,000 walks took ${small.toFixed(1)} ms and 20,000 took ${big.toFixed(1)} ms: ${(big / small).toFixed(1)} times`);
  },
);

test(`AC 70: 20,000 activities in 200 files compile in under ${COMPILE_BUDGET_MS / 1000} seconds, at most ${MAX_RATIO} times as long as 2,000`, () => {
  const files = generate(20000);
  const big = scheduleOf(files);
  const small = scheduleOf(generate(2000));
  assert.equal(Object.keys(files).length - 3, 200);
  assert.ok(big.activities.some((a) => a.kind === "activity" && a.duration === 2000 * 480), "some activities last 2,000 days");
  const smallMs = medianMilliseconds(() => assert.equal(compile(small).calculated, true));
  const bigMs = medianMilliseconds(() => assert.equal(compile(big).calculated, true));
  assert.ok(bigMs < COMPILE_BUDGET_MS, `20,000 activities took ${bigMs.toFixed(0)} ms`);
  assert.ok(bigMs <= smallMs * MAX_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${(bigMs / smallMs).toFixed(1)} times`);
});
