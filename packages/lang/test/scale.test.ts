import { test } from "node:test";
import assert from "node:assert/strict";
import { momentFrom, type Moment } from "../src/compiler/calendar.ts";
import { calculate, calculateUnchecked } from "./helpers/calculate.ts";
import { calendarIdSchema } from "../src/schema/ids.ts";
import { localDateTimeSchema } from "../src/schema/time.ts";
import { calendarFor, cpuMs, MAX_TIME_RATIO, timeRatio } from "../testkit/index.ts";
import { generate } from "./helpers/generate.ts";
import { scheduleOf, withBasics } from "./helpers/project.ts";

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
