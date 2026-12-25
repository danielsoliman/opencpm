import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ErrorCode } from "../src/schema/codes.ts";
import { readLines, reportInto, type Fail } from "../src/parser/lines.ts";
import { readActivityId, readCalendarId, readMoment, readWorkTime } from "../src/parser/values.ts";
import { FIVE_DAY, PROJECT, activityOf, parse, scheduleOf } from "./helpers/project.ts";

function collect() {
  const failures: { code: ErrorCode; suggestion?: string }[] = [];
  const fail: Fail = (code, _message, suggestion) => {
    failures.push(suggestion === undefined ? { code } : { code, suggestion });
    return undefined;
  };
  return { failures, fail };
}

const wordsOf = (source: string) => readLines({ path: "a.cpm", source }, reportInto([], "a.cpm")).blocks[0]!.header.words;

describe("identifiers", () => {
  test("project, calendar and wbs can't be Activity IDs", () => {
    for (const reserved of ["project", "calendar", "wbs"]) {
      const { failures, fail } = collect();
      assert.equal(readActivityId(reserved, fail), undefined);
      assert.deepEqual(failures, [{ code: "C0204" }]);
    }
  });

  test("an Activity ID with a space, or longer than 40 characters, gives C0204", () => {
    for (const bad of ["A 1", `"A 1"`, "A".repeat(41)]) {
      const { failures, fail } = collect();
      assert.equal(readActivityId(bad, fail), undefined);
      assert.deepEqual(failures, [{ code: "C0204" }]);
    }
  });

  test("an Activity ID of 40 characters, with dots, dashes and underscores, is accepted", () => {
    const { failures, fail } = collect();
    assert.equal(readActivityId("A".repeat(40), fail), "A".repeat(40));
    assert.equal(readActivityId("CON-1.2_a", fail), "CON-1.2_a");
    assert.deepEqual(failures, []);
  });

  test("a calendar ID can't contain a dot", () => {
    const { failures, fail } = collect();
    assert.equal(readCalendarId("5.day", fail), undefined);
    assert.equal(readCalendarId("5day", fail), "5day");
    assert.deepEqual(failures, [{ code: "C0204" }]);
  });
});

describe("work time", () => {
  test("days, hours, minutes and zero parse", () => {
    const { failures, fail } = collect();
    assert.deepEqual(
      ["5d", "4h", "30m", "1d4h30m", "0d"].map((text) => readWorkTime(text, fail)),
      [
        { days: 5, hours: 0, minutes: 0 },
        { days: 0, hours: 4, minutes: 0 },
        { days: 0, hours: 0, minutes: 30 },
        { days: 1, hours: 4, minutes: 30 },
        { days: 0, hours: 0, minutes: 0 },
      ],
    );
    assert.deepEqual(failures, []);
  });

  test("2.5d gives C0203 suggesting 2d4h on an 8h calendar", () => {
    const { failures, fail } = collect();
    assert.equal(readWorkTime("2.5d", fail, 8), undefined);
    assert.deepEqual(failures, [{ code: "C0203", suggestion: "2d4h" }]);
  });

  test("2.5d suggests 2d5h on a 10h calendar, and nothing when the calendar isn't known", () => {
    const { failures, fail } = collect();
    readWorkTime("2.5d", fail, 10);
    readWorkTime("2.5d", fail);
    assert.deepEqual(failures, [{ code: "C0203", suggestion: "2d5h" }, { code: "C0203" }]);
  });

  test("units out of order give C0203", () => {
    const { failures, fail } = collect();
    assert.equal(readWorkTime("4h1d", fail, 8), undefined);
    assert.equal(readWorkTime("5", fail, 8), undefined);
    assert.equal(readWorkTime("", fail, 8), undefined);
    assert.deepEqual(failures, [{ code: "C0203" }, { code: "C0203" }, { code: "C0203" }]);
  });
});

describe("dates and times", () => {
  test("2027-02-30 gives C0201", () => {
    const { failures, fail } = collect();
    assert.equal(readMoment(wordsOf("start 2027-02-30"), 1, fail), undefined);
    assert.deepEqual(failures, [{ code: "C0201" }]);
  });

  test("2027-02-08 25:00 gives C0202", () => {
    const { failures, fail } = collect();
    assert.equal(readMoment(wordsOf("start 2027-02-08 25:00"), 1, fail), undefined);
    assert.deepEqual(failures, [{ code: "C0202" }]);
  });

  test("a date reads with or without its time, and 24:00 is a time", () => {
    const { failures, fail } = collect();
    assert.deepEqual(readMoment(wordsOf("start 2027-02-08"), 1, fail), { moment: { date: "2027-02-08" }, next: 2 });
    assert.deepEqual(readMoment(wordsOf("start 2027-02-08 12:00 x"), 1, fail), { moment: { date: "2027-02-08", clock: "12:00" }, next: 3 });
    assert.deepEqual(readMoment(wordsOf("start 2027-02-08 24:00"), 1, fail), { moment: { date: "2027-02-08", clock: "24:00" }, next: 3 });
    assert.deepEqual(failures, []);
  });
});

const TEN_HOUR = `calendar 10h "Four Tens"
    hours-per-day 10
    mon-thu 07:00-17:00
`;

const SEVEN_AM = `calendar early "Early"
    hours-per-day 8
    mon-fri 07:00-11:00 12:00-16:00
`;

const SUNDAY_OFF = `calendar 5day "Standard"
    hours-per-day 8
    mon-sat 08:00-16:00
`;

const ROUND_THE_CLOCK = `calendar 5day "Always"
    hours-per-day 24
    mon-sun 00:00-24:00
`;

const projectOf = (files: Record<string, string>) => scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, ...files });

describe("work time in minutes", () => {
  test("5d is 2,400 minutes on an 8h calendar and 3,000 on a 10h calendar", () => {
    const schedule = projectOf({ "calendars/10h.cpm": TEN_HOUR, "a.cpm": 'A1 "x" 5d\n\nA2 "y" 5d\n    calendar 10h' });
    assert.deepEqual(
      schedule.activities.map((a) => a.kind === "activity" && a.duration),
      [2400, 3000],
    );
  });

  test("SS+1d from a predecessor on an 8h calendar is 480 minutes, whatever the successor's calendar", () => {
    const schedule = projectOf({
      "calendars/10h.cpm": TEN_HOUR,
      "a.cpm": 'A1 "x" 5d\n\nA2 "y" 5d\n    preds A1 SS+1d\n    calendar 10h\n\nA3 "z" 5d\n    preds A2 SS+1d, A1 FF-1d',
    });
    assert.deepEqual(activityOf(schedule, "A2").predecessors, [{ id: "A1", type: "SS", lag: 480 }]);
    assert.deepEqual(activityOf(schedule, "A3").predecessors, [{ id: "A2", type: "SS", lag: 600 }, { id: "A1", type: "FF", lag: -480 }]);
  });

  test("a duration, a remaining duration and a float threshold each use their own calendar", () => {
    const schedule = scheduleOf({
      "project.cpm": PROJECT.replace("calendar 5day", "calendar 10h") + "    critical float-at-most 1d\n",
      "calendars/5day.cpm": FIVE_DAY,
      "calendars/10h.cpm": TEN_HOUR,
      "a.cpm": 'A1 "x" 2d\n    calendar 5day\n    progress started 2027-02-08 remaining 1d',
    });
    assert.deepEqual(schedule.project.options.critical, { kind: "float-at-most", threshold: 600 });
    const a1 = activityOf(schedule, "A1");
    assert.ok(a1.kind === "activity" && a1.progress.status === "in-progress");
    assert.equal(a1.duration, 960);
    assert.equal(a1.progress.remaining, 480);
  });

  test("2.5d suggests the spelling on the activity's own calendar", () => {
    const { diagnostics } = parse({
      "project.cpm": PROJECT,
      "calendars/5day.cpm": FIVE_DAY,
      "calendars/10h.cpm": TEN_HOUR,
      "a.cpm": 'A1 "x" 2.5d\n    calendar 10h',
    });
    assert.deepEqual(diagnostics.map((d) => [d.code, d.suggestion]), [["C0203", "2d5h"]]);
  });
});

describe("dates without a time", () => {
  test("the start and data date mean 00:00; written times are kept", () => {
    const schedule = projectOf({});
    assert.equal(schedule.project.start, "2027-01-04T00:00");
    assert.equal(schedule.project.dataDate, "2027-03-01T00:00");
    const timed = scheduleOf({ "project.cpm": PROJECT.replace("data-date 2027-03-01", "data-date 2027-03-01 17:00"), "calendars/5day.cpm": FIVE_DAY });
    assert.equal(timed.project.dataDate, "2027-03-01T17:00");
  });

  test("an actual start on a calendar starting at 07:00 means 07:00; a written 12:00 means 12:00", () => {
    const schedule = projectOf({
      "calendars/early.cpm": SEVEN_AM,
      "a.cpm": 'A1 "x" 5d\n    calendar early\n    progress started 2027-02-08 remaining 2d\n\nA2 "y" 5d\n    calendar early\n    progress started 2027-02-08 12:00 remaining 2d',
    });
    const starts = schedule.activities.map((a) => a.progress.status === "in-progress" && a.progress.actualStart);
    assert.deepEqual(starts, ["2027-02-08T07:00", "2027-02-08T12:00"]);
  });

  test("a finish means the end of that day's last period", () => {
    const schedule = projectOf({ "calendars/early.cpm": SEVEN_AM, "a.cpm": 'A1 "x" 5d\n    calendar early\n    progress complete 2027-02-08 2027-02-12' });
    const progress = activityOf(schedule, "A1").progress;
    assert.deepEqual(progress, { status: "complete", actualStart: "2027-02-08T07:00", actualFinish: "2027-02-12T16:00" });
  });

  test("finish-on-or-before 2027-03-07 means 24:00 on a Sunday with no work", () => {
    const schedule = scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": SUNDAY_OFF, "a.cpm": 'A1 "x" 1d\n    constraint finish-on-or-before 2027-03-07' });
    assert.deepEqual(activityOf(schedule, "A1").constraint, { kind: "finish-on-or-before", at: "2027-03-08T00:00" });
  });

  test("finish-on-or-before 2027-03-07 means 24:00 on a calendar that works round the clock", () => {
    const schedule = scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": ROUND_THE_CLOCK, "a.cpm": 'A1 "x" 1d\n    constraint finish-on-or-before 2027-03-07' });
    assert.deepEqual(activityOf(schedule, "A1").constraint, { kind: "finish-on-or-before", at: "2027-03-08T00:00" });
  });

  test("a start on a day with no work means 00:00", () => {
    const schedule = scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": SUNDAY_OFF, "a.cpm": 'A1 "x" 1d\n    constraint start-on-or-after 2027-03-07' });
    assert.deepEqual(activityOf(schedule, "A1").constraint, { kind: "start-on-or-after", at: "2027-03-07T00:00" });
  });

  test("exceptions change a day's default times", () => {
    const schedule = projectOf({
      "calendars/5day.cpm": `${FIVE_DAY}    work 2027-03-06 07:00-15:00\n    holiday 2027-03-08\n`,
      "a.cpm": 'A1 "x" 1d\n    constraint start-on 2027-03-06\n\nA2 "y" 1d\n    constraint finish-on 2027-03-08',
    });
    assert.deepEqual(activityOf(schedule, "A1").constraint, { kind: "start-on", at: "2027-03-06T07:00" });
    assert.deepEqual(activityOf(schedule, "A2").constraint, { kind: "finish-on", at: "2027-03-09T00:00" });
  });

  test("a complete milestone's date takes its own edge's default", () => {
    const schedule = projectOf({ "a.cpm": 'M1 "x" milestone start\n    progress complete 2027-02-08\n\nM2 "y" milestone finish\n    progress complete 2027-02-08' });
    assert.deepEqual(
      schedule.activities.map((a) => a.progress.status === "complete" && "at" in a.progress && a.progress.at),
      ["2027-02-08T08:00", "2027-02-08T16:00"],
    );
  });

  test("finish-by takes the project calendar's finish default", () => {
    const schedule = projectOf({ "project.cpm": `${PROJECT}    finish-by 2028-06-30\n` });
    assert.equal(schedule.project.finishBy, "2028-06-30T16:00");
  });

  test("a written 24:00 is 00:00 the next day", () => {
    const schedule = projectOf({ "a.cpm": 'A1 "x" 1d\n    constraint finish-on 2027-03-05 24:00' });
    assert.deepEqual(activityOf(schedule, "A1").constraint, { kind: "finish-on", at: "2027-03-06T00:00" });
  });
});

describe("24:00 on 9999-12-31 gives C0201, naming the activity or project that holds it and its line", () => {
  const constrained = (constraint: string) => `wbs S "Site"\n\nA1 "x" 1d\n    constraint ${constraint}\n`;
  const activityAt = { file: "a.cpm", line: 3 };
  const projectAt = { file: "project.cpm", line: 1 };
  const cases: [string, Record<string, string>, { where: { file: string; line: number }; whose: string }][] = [
    ["a finish constraint on a round-the-clock calendar", { "calendars/5day.cpm": ROUND_THE_CLOCK, "a.cpm": constrained("finish-on-or-before 9999-12-31") }, { where: activityAt, whose: "A1's" }],
    ["a finish constraint on a holiday", { "calendars/5day.cpm": `${FIVE_DAY}    holiday 9999-12-31\n`, "a.cpm": constrained("finish-on 9999-12-31") }, { where: activityAt, whose: "A1's" }],
    ["a written 24:00", { "a.cpm": constrained("start-on 9999-12-31 24:00") }, { where: activityAt, whose: "A1's" }],
    ["an actual finish", { "calendars/5day.cpm": ROUND_THE_CLOCK, "a.cpm": 'wbs S "Site"\n\nA1 "x" 1d\n    progress complete 2027-02-08 9999-12-31\n' }, { where: activityAt, whose: "A1's" }],
    ["a complete finish milestone", { "calendars/5day.cpm": ROUND_THE_CLOCK, "a.cpm": 'wbs S "Site"\n\nM1 "x" milestone finish\n    progress complete 9999-12-31\n' }, { where: activityAt, whose: "M1's" }],
    ["finish-by", { "calendars/5day.cpm": ROUND_THE_CLOCK, "project.cpm": `${PROJECT}    finish-by 9999-12-31\n` }, { where: projectAt, whose: "The project's" }],
    ["the data date", { "project.cpm": PROJECT.replace("data-date 2027-03-01", "data-date 9999-12-31 24:00") }, { where: projectAt, whose: "The project's" }],
  ];
  for (const [name, files, { where, whose }] of cases) {
    test(name, () => {
      const { schedule, diagnostics } = parse({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, ...files });
      assert.equal(schedule, undefined);
      assert.deepEqual(diagnostics, [{ code: "C0201", where, message: `${whose} date 9999-12-31 means 24:00, which falls past the year 9999: write an earlier date or time` }]);
    });
  }

  test("23:59 on 9999-12-31 still loads", () => {
    const schedule = projectOf({ "calendars/5day.cpm": ROUND_THE_CLOCK, "a.cpm": constrained("finish-on 9999-12-31 23:59") });
    assert.deepEqual(activityOf(schedule, "A1").constraint, { kind: "finish-on", at: "9999-12-31T23:59" });
  });
});
