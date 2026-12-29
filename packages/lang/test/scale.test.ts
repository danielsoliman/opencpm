import { test } from "node:test";
import assert from "node:assert/strict";
import { momentFrom, type Moment } from "../src/compiler/calendar.ts";
import { calculate, calculateUnchecked } from "./helpers/calculate.ts";
import { parseProject } from "../src/parser/parseProject.ts";
import { calendarIdSchema } from "../src/schema/ids.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import { localDateTimeSchema } from "../src/schema/time.ts";
import { calendarFor, cpuMs, MAX_TIME_RATIO, timeRatio } from "../testkit/index.ts";
import { writeProject } from "../src/writer/writeProject.ts";
import { generate, OVER_EVERYTHING } from "./helpers/generate.ts";
import { scheduleOf, sourceFiles, withBasics } from "./helpers/project.ts";

const WALK_BUDGET_MS = 2000;
const CALCULATE_BUDGET_MS = 10_000;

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

const HOLIDAYS = ["01-01", "01-18", "02-15", "05-31", "07-05", "09-06", "10-11", "11-11", "11-25", "12-24", "12-31"];
const TWO_SHIFTS_WITH_HOLIDAYS = [
  `calendar test "Two shifts"`,
  "    hours-per-day 16",
  "    mon-fri 06:00-14:00 14:30-22:30",
  ...[2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033].flatMap((year) => HOLIDAYS.map((day) => `    holiday ${year}-${day}`)),
].join("\n");
const FIVE_YEARS_OF_WORK = 5 * 52 * 5 * 16 * 60;

test(
  `20,000 walks of up to five years on a two-shift calendar with holidays finish in under ${WALK_BUDGET_MS} ms, at most ${MAX_TIME_RATIO} times as long as 2,000`,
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
    const { smallMs, bigMs, ratio } = timeRatio(walks(2000), walks(20000), cpuMs);
    assert.ok(bigMs < WALK_BUDGET_MS, `20,000 walks took ${bigMs.toFixed(0)} ms`);
    assert.ok(ratio <= MAX_TIME_RATIO, `2,000 walks took ${smallMs.toFixed(1)} ms and 20,000 took ${bigMs.toFixed(1)} ms: ${ratio.toFixed(1)} times`);
  },
);

test(`AC 70: 20,000 activities in 200 files calculate in under ${CALCULATE_BUDGET_MS / 1000} seconds, at most ${MAX_TIME_RATIO} times as long as 2,000`, () => {
  const files = generate(20000);
  const big = scheduleOf(files);
  const small = scheduleOf(generate(2000));
  assert.equal(Object.keys(files).length - 5, 200);
  assert.ok(big.activities.some((a) => a.kind === "activity" && a.duration === 2000 * 480), "some activities last 2,000 days");
  for (const schedule of [small, big]) assert.equal(calculate(schedule).calculated, true);
  const { smallMs, bigMs, ratio } = timeRatio(
    () => calculateUnchecked(small),
    () => calculateUnchecked(big),
    cpuMs,
  );
  assert.ok(bigMs < CALCULATE_BUDGET_MS, `20,000 activities took ${bigMs.toFixed(0)} ms`);
  assert.ok(ratio <= MAX_TIME_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
});

for (const outOfSequence of ["progress-override", "retained-logic"] as const) {
  test(`20,000 activities, every tenth started, calculate under ${outOfSequence} in under ${CALCULATE_BUDGET_MS / 1000} seconds, at most ${MAX_TIME_RATIO} times as long as 2,000`, () => {
    const options = { outOfSequence, startedEvery: 10 };
    const big = scheduleOf(generate(20000, options));
    const small = scheduleOf(generate(2000, options));
    assert.equal(big.project.options.outOfSequence, outOfSequence);
    assert.equal(big.activities.filter((a) => a.progress.status === "in-progress").length, 2000);
    for (const schedule of [small, big]) assert.equal(calculate(schedule).calculated, true);
    const { smallMs, bigMs, ratio } = timeRatio(
      () => calculateUnchecked(small),
      () => calculateUnchecked(big),
      cpuMs,
    );
    assert.ok(bigMs < CALCULATE_BUDGET_MS, `20,000 activities took ${bigMs.toFixed(0)} ms`);
    assert.ok(ratio <= MAX_TIME_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
  });
}

test(`the durations of 20,000 activities, a tenth in progress and a tenth complete, calculate in under ${CALCULATE_BUDGET_MS / 1000} seconds, at most ${MAX_TIME_RATIO} times as long as 2,000`, () => {
  const options = { startedEvery: 10, completeEvery: 10 };
  const big = scheduleOf(generate(20000, options));
  const small = scheduleOf(generate(2000, options));
  const statuses = big.activities.map((a) => a.progress.status);
  assert.deepEqual([statuses.filter((s) => s === "in-progress").length, statuses.filter((s) => s === "complete").length], [2000, 2000]);
  for (const schedule of [small, big]) assert.ok(calculate(schedule).activities.every((result) => result.result !== "not-calculated" && result.durations !== undefined));
  const { smallMs, bigMs, ratio } = timeRatio(
    () => calculateUnchecked(small),
    () => calculateUnchecked(big),
    cpuMs,
  );
  assert.ok(bigMs < CALCULATE_BUDGET_MS, `20,000 activities took ${bigMs.toFixed(0)} ms`);
  assert.ok(ratio <= MAX_TIME_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
});

test(`20,000 activities, every tenth started with an expected finish, calculate in under ${CALCULATE_BUDGET_MS / 1000} seconds, at most ${MAX_TIME_RATIO} times as long as 2,000`, () => {
  const options = { outOfSequence: "retained-logic", startedEvery: 10, expectedFinishes: true } as const;
  const big = scheduleOf(generate(20000, options));
  const small = scheduleOf(generate(2000, options));
  assert.equal(big.activities.filter(({ progress }) => progress.status === "in-progress" && "expectedFinish" in progress).length, 2000);
  for (const schedule of [small, big]) assert.equal(calculate(schedule).calculated, true);
  const { smallMs, bigMs, ratio } = timeRatio(
    () => calculateUnchecked(small),
    () => calculateUnchecked(big),
    cpuMs,
  );
  assert.ok(bigMs < CALCULATE_BUDGET_MS, `20,000 activities took ${bigMs.toFixed(0)} ms`);
  assert.ok(ratio <= MAX_TIME_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
});

for (const outOfSequence of ["progress-override", "retained-logic"] as const) {
  test(`20,000 activities, a tenth of them levels of effort in one linked chain, over a chain of complete work and with one over everything, calculate under ${outOfSequence} in under ${CALCULATE_BUDGET_MS / 1000} seconds, at most ${MAX_TIME_RATIO} times as long as 2,000`, () => {
    const options = { outOfSequence, levelsOfEffort: true };
    const files = generate(20000, options);
    const big = scheduleOf(files);
    const small = scheduleOf(generate(2000, options));
    assert.ok(Object.keys(files).length > 200);
    const levelsOfEffort = big.activities.filter(({ kind }) => kind === "level-of-effort");
    assert.equal(levelsOfEffort.length, 2001);
    assert.equal(levelsOfEffort.find(({ id }) => id === OVER_EVERYTHING)?.predecessors.length, 36_000);
    assert.equal(big.activities.filter(({ progress }) => progress.status === "complete").length, 9000);
    assert.equal(calculate(small).calculated, true);
    assert.equal(calculateUnchecked(big).activities.filter(({ result }) => result === "level-of-effort").length, 2001);
    const { smallMs, bigMs, ratio } = timeRatio(
      () => calculateUnchecked(small),
      () => calculateUnchecked(big),
      cpuMs,
    );
    assert.ok(bigMs < CALCULATE_BUDGET_MS, `20,000 activities took ${bigMs.toFixed(0)} ms`);
    assert.ok(ratio <= MAX_TIME_RATIO, `2,000 activities took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
  });
}
