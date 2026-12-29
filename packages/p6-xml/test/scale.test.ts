import { test } from "node:test";
import assert from "node:assert/strict";
import { activityIdSchema, lagMinutesSchema, localDateTimeSchema, readSchedule, type Activity, type Predecessor, type Schedule, type ScheduleInput } from "@opencpm/lang";
import { generate } from "../../lang/test/helpers/generate.ts";
import { cpuMs, MAX_TIME_RATIO, timeRatio } from "@opencpm/lang/testkit";
import { compareWithP6 } from "../src/compare/compareWithP6.ts";
import type { P6Path } from "../src/place.ts";
import { importP6Xml, type P6ObjectId } from "../src/read.ts";
import { readWbs, type P6Wbs } from "../src/wbs.ts";
import { loadCpm } from "./fixtures.ts";
import { p6Dates, resultOf, withConstraint, withoutConstraint, withoutLinksBetweenLevelsOfEffort, type P6Records } from "./p6Dates.ts";
import { activity, element, p6, relationship, scheduleOf, wbs } from "./p6File.ts";
import { exportP6Xml } from "./p6Schema.ts";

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
    codes: [{ name: "Phase", values: Array.from({ length: 10 }, (_, n) => ({ value: `P${n}` })) }],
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

function assertScales(what: string, small: () => void, big: () => void, maxRatio = MAX_TIME_RATIO) {
  const { smallMs, bigMs, ratio } = timeRatio(small, big, cpuMs);
  assert.ok(ratio <= maxRatio, `2,000 ${what} took ${smallMs.toFixed(0)} ms and 20,000 took ${bigMs.toFixed(0)} ms: ${ratio.toFixed(1)} times`);
}

test(`exporting 20,000 activities takes at most ${MAX_TIME_RATIO} times as long as 2,000, and writes all 20,000`, () => {
  const small = generated(2000);
  const big = generated(20000);
  assertScales("activities", () => exportP6Xml(small), () => exportP6Xml(big));
  assert.equal(exportP6Xml(big).xml?.match(/<Activity>/g)?.length, 20000);
});

test(`importing 20,000 activities takes at most ${MAX_TIME_RATIO} times as long as 2,000, and brings in all 20,000`, () => {
  const small = exportP6Xml(generated(2000)).xml;
  const big = exportP6Xml(generated(20000)).xml;
  assertScales("activities", () => scheduleOf(small), () => scheduleOf(big));
  assert.equal(scheduleOf(big).activities.length, 20000);
});

test(`importing 20,000 expected finishes takes at most ${MAX_TIME_RATIO} times as long as 2,000, and brings in all 20,000`, () => {
  const started = { Status: "In Progress", ActualStartDate: "2027-02-22T08:00:00", ExpectedFinishDate: "2027-03-12T16:00:00" };
  const file = (count: number) => p6({ inside: SITE + numbered(count, (n) => activity(`A${n}`, started)) });
  const small = file(2000);
  const big = file(20000);
  assertScales("expected finishes", () => scheduleOf(small), () => scheduleOf(big));
  assert.equal(scheduleOf(big).activities.filter(({ progress }) => "expectedFinish" in progress).length, 20000);
});

const withCodeValues = (count: number) =>
  p6({
    codes:
      element("ActivityCodeType", { ObjectId: "71", Name: "Phase" }) +
      Array.from({ length: count }, (_, n) => element("ActivityCode", { ObjectId: `${1000 + n}`, CodeTypeObjectId: "71", CodeValue: `P${n}` })).join(""),
  });

test(`importing 20,000 activity code values takes at most ${MAX_TIME_RATIO} times as long as 2,000, and brings in all 20,000`, () => {
  const small = withCodeValues(2000);
  const big = withCodeValues(20000);
  assertScales("activity code values", () => scheduleOf(small), () => scheduleOf(big));
  assert.equal(scheduleOf(big).codes[0]?.values.length, 20000);
});

const wbsSideBySide = (count: number) =>
  Array.from({ length: count }, (_, n): P6Wbs => ({
    placed: { kind: "Project/WBS", element: { name: "WBS", text: "", children: [] }, place: `Project.WBS[${n}]` as P6Path },
    objectId: `${n}` as P6ObjectId,
    code: `W${n}`,
    name: `Area ${n}`,
  }));

test(`placing 20,000 WBS side by side takes at most ${MAX_TIME_RATIO} times as long as 2,000, and places all 20,000`, () => {
  const small = wbsSideBySide(2000);
  const big = wbsSideBySide(20000);
  assertScales("WBS side by side", () => readWbs(small, "."), () => readWbs(big, "."));
  assert.equal(readWbs(big, ".").paths.size, 20000);
});

const numbered = (count: number, one: (n: number) => string) => Array.from({ length: count }, (_, n) => one(n)).join("");
const SITE = wbs("100", "SITE", "Sitework");

const REFUSED: Record<string, (count: number) => string> = {
  "bad durations": (count) => p6({ inside: SITE + numbered(count, (n) => activity(`A${n}`, { PlannedDuration: "five" })) }),
  "bad lags": (count) =>
    p6({ inside: SITE + activity("A0", { ObjectId: "0" }) + numbered(count, (n) => activity(`A${n + 1}`, { ObjectId: `${n + 1}` }) + relationship(n, n + 1, "Finish to Start", "five")) }),
  "code values that clash": (count) =>
    p6({
      codes:
        element("ActivityCodeType", { ObjectId: "71", Name: "Phase" }) +
        numbered(count * 2, (n) => element("ActivityCode", { ObjectId: `${1000 + n}`, CodeTypeObjectId: "71", CodeValue: `P${n % count}` })),
    }),
};

for (const [what, file] of Object.entries(REFUSED)) {
  test(`refusing 20,000 ${what} takes at most ${MAX_TIME_RATIO} times as long as 2,000, and lists all 20,000`, () => {
    const small = file(2000);
    const big = file(20000);
    assertScales(what, () => importP6Xml(small), () => importP6Xml(big));
    assert.equal(importP6Xml(big).diagnostics.length, 20000);
  });
}

const MAX_RATIO_WITHOUT_READING_A_WHOLE_LIST = 18;

type Comparable = { schedule: Schedule; activities: P6Records; unexplained: string[] };

const untouched = (count: number): Comparable => {
  const schedule = generated(count);
  return { schedule, activities: p6Dates(schedule), unexplained: [] };
};

function withCauses(count: number, causes: number): Comparable {
  const unexplained = Array.from({ length: causes }, (_, n) => `A${(n * count) / causes}`);
  const schedule = generated(count);
  const starts = p6Dates(schedule);
  const daysLate = (id: string, n: number) => {
    const at = new Date(`${starts.get(id)!.stored.earlyStart}Z`);
    at.setUTCDate(at.getUTCDate() + 28 * (n + 1));
    return at.toISOString().slice(0, 16);
  };
  const held = unexplained.reduce((constrained, id, n) => withConstraint(constrained, id, "start-on-or-after", daysLate(id, n)), schedule);
  return { schedule: withoutConstraint(held, ...unexplained), activities: p6Dates(held), unexplained };
}

function withWrongDurations(count: number): Comparable {
  const { schedule, activities } = untouched(count);
  const wrong = new Map([...activities].map(([id, record]) => [id, { ...record, durations: { remaining: 1, atCompletion: 1 } }]));
  return { schedule, activities: wrong, unexplained: [...wrong.keys()] };
}

const startedToOneDate = (count: number): Comparable => {
  const { activities, ...rest } = generated(count);
  const progress = { status: "in-progress" as const, actualStart: localDateTimeSchema.parse("2026-12-28T07:00"), expectedFinish: localDateTimeSchema.parse("2027-03-05T16:00") };
  const schedule: Schedule = {
    ...rest,
    activities: activities.map((activity) => {
      assert.ok(activity.kind === "activity");
      return { ...activity, progress, predecessors: activity.predecessors.map((link) => ({ ...link, type: "FF" })) };
    }),
  };
  return { schedule, activities: p6Dates(schedule), unexplained: [] };
};

const COMPARED: Record<string, { comparable: (count: number) => Comparable; maxRatio: number }> = {
  "untouched activities": { comparable: untouched, maxRatio: MAX_RATIO_WITHOUT_READING_A_WHOLE_LIST },
  "activities in progress with an expected finish": { comparable: startedToOneDate, maxRatio: MAX_RATIO_WITHOUT_READING_A_WHOLE_LIST },
  "activities whose durations all differ": { comparable: withWrongDurations, maxRatio: MAX_RATIO_WITHOUT_READING_A_WHOLE_LIST },
  "activities behind one unexplained one": { comparable: (count) => withCauses(count, 1), maxRatio: MAX_TIME_RATIO },
  "activities in a chain with 20 causes in a row": { comparable: (count) => withCauses(count, 20), maxRatio: MAX_TIME_RATIO },
};

for (const [what, { comparable, maxRatio }] of Object.entries(COMPARED)) {
  test(`comparing 20,000 ${what} takes at most ${maxRatio} times as long as 2,000, and finds exactly the unexplained ones`, () => {
    const small = comparable(2000);
    const big = comparable(20000);
    for (const { schedule, activities, unexplained } of [small, big]) {
      const comparisons = compareWithP6({ schedule, activities });
      assert.equal(comparisons.length, schedule.activities.length);
      assert.deepEqual(comparisons.flatMap(({ id, result }) => (result === "unexplained" ? [String(id)] : [])).sort(), [...unexplained].sort());
      const others = unexplained.length === 0 ? "matches" : "thrown-off";
      assert.equal(comparisons.filter(({ result }) => result === others).length, schedule.activities.length - unexplained.length);
    }
    assertScales(what, () => compareWithP6(small), () => compareWithP6(big), maxRatio);
  });
}

function levelsOfEffortOnOneCause(count: number) {
  const generated = withoutLinksBetweenLevelsOfEffort(loadCpm(generate(count, { levelsOfEffort: true })));
  const open = generated.activities.slice(count / 2, count).filter(({ kind }) => kind === "activity");
  const [cause] = open.map(({ id }) => id);
  assert.ok(cause);
  const link = (id: Predecessor["id"], type: Predecessor["type"]): Predecessor => ({ id, type, lag: lagMinutesSchema.parse(0) });
  const levelsOfEffort = open.map(
    ({ id, name, wbs, codes }): Activity => ({ id: activityIdSchema.parse(`L-${id}`), name, kind: "level-of-effort", progress: { status: "not-started" }, wbs, codes, predecessors: [link(cause, "SS"), link(id, "FF")] }),
  );
  const schedule: Schedule = { ...generated, activities: [...generated.activities, ...levelsOfEffort] };
  return { schedule, activities: p6Dates(withConstraint(schedule, cause, "start-on-or-after", "2027-04-01T08:00")), cause, linked: levelsOfEffort.map(({ id }) => id) };
}

test(`comparing 20,000 activities in many files, with 9,000 levels of effort linked to one unexplained activity, takes at most ${MAX_TIME_RATIO} times as long as 2,000, and lists all 9,000`, () => {
  const small = levelsOfEffortOnOneCause(2000);
  const big = levelsOfEffortOnOneCause(20000);
  assert.equal(big.linked.length, 9000);
  for (const { schedule, activities, cause, linked } of [small, big]) {
    const comparisons = compareWithP6({ schedule, activities });
    assert.deepEqual(comparisons.flatMap(({ id, result }) => (result === "unexplained" ? [id] : [])), [cause]);
    assert.deepEqual(resultOf(comparisons, cause, "unexplained").throwsOff.filter((id) => id.startsWith("L-")), linked);
  }
  assertScales("activities with levels of effort", () => compareWithP6(small), () => compareWithP6(big));
});
