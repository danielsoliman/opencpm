import { test } from "node:test";
import assert from "node:assert/strict";
import { readSchedule, type Schedule, type ScheduleInput } from "@opencpm/lang";
import { writeP6Xml } from "../src/write.ts";

const MAX_RATIO = 15;
const RUNS = 3;
const PER_WBS_NODE = 100;

const workday = [{ start: "07:00", end: "11:00" }, { start: "12:00", end: "16:00" }];

function generated(count: number): Schedule {
  const areas = Math.ceil(count / PER_WBS_NODE);
  const input: ScheduleInput = {
    project: {
      name: "Scale",
      id: "SCALE",
      start: "2027-01-04T07:00",
      dataDate: "2027-01-04T07:00",
      calendar: "5day",
      options: { outOfSequence: "progress-override" },
    },
    calendars: [
      { id: "5day", name: "Five day", hoursPerDay: 8, week: { mon: workday, tue: workday, wed: workday, thu: workday, fri: workday } },
      { id: "6day", name: "Six day", hoursPerDay: 8, week: { mon: workday, tue: workday, wed: workday, thu: workday, fri: workday, sat: workday } },
    ],
    wbs: [
      { path: ["SITE"], name: "Site" },
      ...Array.from({ length: areas }, (_, area) => ({ path: ["SITE", `A${area}`], name: `Area ${area}` })),
    ],
    activities: Array.from({ length: count }, (_, i) => ({
      kind: "activity" as const,
      id: `A${i}`,
      name: `Activity ${i}`,
      duration: 480,
      wbs: ["SITE", `A${Math.floor(i / PER_WBS_NODE)}`],
      ...(i % 2 === 0 ? { calendar: "6day" } : {}),
      codes: [{ type: "Phase", value: `P${i % 10}` }],
      predecessors: [i - 1, i - 2].filter((p) => p >= 0).map((p) => ({ id: `A${p}`, type: "FS" as const })),
    })),
  };
  const { schedule, diagnostics } = readSchedule(input);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

function medianMilliseconds(run: () => void): number {
  run();
  const times = Array.from({ length: RUNS }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  });
  return times.sort((a, b) => a - b)[Math.floor(RUNS / 2)] ?? 0;
}

test(`exporting 20,000 activities takes at most ${MAX_RATIO} times as long as 2,000, and writes all 20,000`, () => {
  const small = generated(2000);
  const big = generated(20000);
  const smallTime = medianMilliseconds(() => writeP6Xml(small));
  const bigTime = medianMilliseconds(() => writeP6Xml(big));
  assert.ok(bigTime <= smallTime * MAX_RATIO, `2,000 activities took ${smallTime.toFixed(0)} ms and 20,000 took ${bigTime.toFixed(0)} ms`);
  assert.equal(writeP6Xml(big).xml?.match(/<Activity>/g)?.length, 20000);
});
