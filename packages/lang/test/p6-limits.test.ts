import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readSchedule } from "../src/schema/readSchedule.ts";
import { FIVE_DAY, PROJECT, parse, withBasics, type Files } from "./helpers/project.ts";

const x = (n: number) => "x".repeat(n);

function errorsOf(files: Files) {
  const { schedule, diagnostics } = parse(withBasics(files));
  return { loaded: schedule !== undefined, errors: diagnostics.map((d) => ({ code: d.code, where: d.where })) };
}

const activities = (wbsLine: string): Files => ({ "a.cpm": `${wbsLine}\n\nA1 "Pour" 1d\n` });

describe("P6's length limits in text", () => {
  test("a project name of 100 characters loads; 101 gives C0108 on the project line", () => {
    assert.deepEqual(errorsOf({ "project.cpm": PROJECT.replace(`"Clinic"`, `"${x(100)}"`) }), { loaded: true, errors: [] });
    assert.deepEqual(errorsOf({ "project.cpm": PROJECT.replace(`"Clinic"`, `"${x(101)}"`) }), {
      loaded: false,
      errors: [{ code: "C0108", where: { file: "project.cpm", line: 1 } }],
    });
  });

  test("a calendar name of 255 characters loads; 256 gives C0108 on the calendar line", () => {
    assert.deepEqual(errorsOf({ "calendars/5day.cpm": FIVE_DAY.replace(`"Standard"`, `"${x(255)}"`) }), { loaded: true, errors: [] });
    assert.deepEqual(errorsOf({ "calendars/5day.cpm": FIVE_DAY.replace(`"Standard"`, `"${x(256)}"`) }), {
      loaded: false,
      errors: [{ code: "C0108", where: { file: "calendars/5day.cpm", line: 1 } }],
    });
  });

  test("a WBS code of 40 characters loads; 41 gives C0204 on the wbs line, bare or quoted", () => {
    assert.deepEqual(errorsOf(activities(`wbs SITE.${x(40)} "Utilities"\nwbs SITE "Site"`)), { loaded: true, errors: [] });
    for (const code of [x(41), `"${x(40)} y"`]) {
      assert.deepEqual(errorsOf(activities(`wbs ${code} "Utilities"`)), {
        loaded: false,
        errors: [{ code: "C0204", where: { file: "a.cpm", line: 1 } }],
      });
    }
  });

  test("a WBS name of 100 characters loads; 101 gives C0108 on the wbs line", () => {
    assert.deepEqual(errorsOf(activities(`wbs SITE "${x(100)}"`)), { loaded: true, errors: [] });
    assert.deepEqual(errorsOf(activities(`wbs SITE "${x(101)}"`)), {
      loaded: false,
      errors: [{ code: "C0108", where: { file: "a.cpm", line: 1 } }],
    });
  });

  test("an activity name of 120 characters loads; 121 gives C0108 on the activity's line", () => {
    assert.deepEqual(errorsOf({ "a.cpm": `A1 "${x(120)}" 1d\n` }), { loaded: true, errors: [] });
    const { schedule, diagnostics } = parse(withBasics({ "a.cpm": `A0 "Start" 1d\n\nA1 "${x(121)}" 1d\n` }));
    assert.equal(schedule, undefined);
    assert.deepEqual(
      diagnostics.map((d) => [d.code, d.where, d.message]),
      [["C0108", { file: "a.cpm", line: 3 }, "The activity name is 121 characters long; P6 holds at most 120"]],
    );
  });
});

describe("P6's length limits in a code file", () => {
  test("a code name of 40 characters loads; 41 gives C0204 on the code line", () => {
    assert.deepEqual(errorsOf({ "codes/a.cpm": `code ${x(40)}\n` }), { loaded: true, errors: [] });
    assert.deepEqual(errorsOf({ "codes/a.cpm": `code ${x(41)}\n` }), { loaded: false, errors: [{ code: "C0204", where: { file: "codes/a.cpm", line: 1 } }] });
  });

  test("a value of 60 characters loads; 61 gives C0204 on the value line", () => {
    assert.deepEqual(errorsOf({ "codes/a.cpm": `code Area\n    value ${x(60)}\n` }), { loaded: true, errors: [] });
    assert.deepEqual(errorsOf({ "codes/a.cpm": `code Area\n    value ${x(61)}\n` }), { loaded: false, errors: [{ code: "C0204", where: { file: "codes/a.cpm", line: 2 } }] });
  });

  test("a value's description of 120 characters loads; 121 gives C0108 on the value line", () => {
    assert.deepEqual(errorsOf({ "codes/a.cpm": `code Area\n    value N "${x(120)}"\n` }), { loaded: true, errors: [] });
    assert.deepEqual(errorsOf({ "codes/a.cpm": `code Area\n    value N "${x(121)}"\n` }), { loaded: false, errors: [{ code: "C0108", where: { file: "codes/a.cpm", line: 2 } }] });
  });
});

describe("P6's half-hour calendar periods in text", () => {
  const calendar = (lines: string) => ({ "calendars/5day.cpm": `calendar 5day "Standard"\n    hours-per-day 8\n${lines}` });

  test("periods on :00 and :30, and ending at 24:00, load", () => {
    assert.deepEqual(errorsOf(calendar(`    mon-fri 07:30-11:30 12:00-16:00\n    sat 20:00-24:00\n    work 2027-03-06 06:30-14:30\n`)), {
      loaded: true,
      errors: [],
    });
  });

  test("a period that starts or ends off the half hour gives C0202 on its line, in the week and in a work exception", () => {
    assert.deepEqual(
      errorsOf(calendar(`    mon-thu 07:15-11:00 12:00-16:00\n    fri 07:00-11:45\n    work 2027-03-06 06:00-14:10 "Pour"\n`)),
      {
        loaded: false,
        errors: [
          { code: "C0202", where: { file: "calendars/5day.cpm", line: 3 } },
          { code: "C0202", where: { file: "calendars/5day.cpm", line: 4 } },
          { code: "C0202", where: { file: "calendars/5day.cpm", line: 5 } },
        ],
      },
    );
  });

  test("work time in minutes is still allowed: the half hour is for calendar periods only", () => {
    assert.deepEqual(errorsOf({ "a.cpm": `A1 "Pour" 1h15m\n    preds A0 FS+20m\nA0 "Start" 1d\n` }), { loaded: true, errors: [] });
  });
});

describe("P6's limits in a schedule built in code", () => {
  const period = (start: string, end: string) => [{ start, end }];
  const schedule = (changes: { project?: object; calendar?: object; wbs?: object[]; activity?: object }) => ({
    project: {
      name: "Clinic",
      id: "CLINIC",
      start: "2027-01-04T00:00",
      dataDate: "2027-03-01T00:00",
      calendar: "5day",
      options: { outOfSequence: "progress-override" },
      ...changes.project,
    },
    calendars: [{ id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: period("08:00", "16:00") }, ...changes.calendar }],
    wbs: changes.wbs ?? [],
    activities: [{ id: "A1", name: x(120), kind: "activity", duration: 480, ...changes.activity }],
  });
  const pathsOf = (data: unknown) => readSchedule(data).diagnostics.map((d) => [d.code, d.where]);

  test("every limit at its value loads", () => {
    const atLimit = schedule({
      project: { name: x(100) },
      calendar: { name: x(255), week: { mon: period("07:30", "24:00") } },
      wbs: [{ path: [x(40)], name: x(100) }],
    });
    assert.deepEqual(pathsOf(atLimit), []);
  });

  test("each limit broken gives C0801 at its place", () => {
    const over = schedule({
      project: { name: x(101) },
      calendar: { name: x(256), week: { mon: period("07:15", "16:00"), tue: period("08:00", "16:45") } },
      wbs: [{ path: [x(41)], name: x(101) }],
      activity: { name: x(121) },
    });
    assert.deepEqual(pathsOf(over), [
      ["C0801", { path: "activities[0].name" }],
      ["C0801", { path: "calendars[0].name" }],
      ["C0801", { path: "calendars[0].week.mon[0].start" }],
      ["C0801", { path: "calendars[0].week.tue[0].end" }],
      ["C0801", { path: "project.name" }],
      ["C0801", { path: "wbs[0].name" }],
      ["C0801", { path: "wbs[0].path[0]" }],
    ]);
  });
});
