import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "./helpers/calculate.ts";
import { CONSTRAINT_KINDS } from "../src/schema/keywords.ts";
import { readSchedule, readShape } from "../src/schema/readSchedule.ts";
import type { Schedule, ScheduleInput } from "../src/schema/schedule.ts";
import { sameCalculated } from "../testkit/index.ts";
import { scheduleOf, withBasics } from "./helpers/project.ts";

const fiveDay = {
  id: "5day",
  name: "Standard 5-Day",
  hoursPerDay: 8,
  week: {
    mon: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }],
    tue: [{ start: "08:00", end: "16:00" }],
    wed: [{ start: "08:00", end: "16:00" }],
    thu: [{ start: "08:00", end: "16:00" }],
    fri: [{ start: "08:00", end: "16:00" }],
  },
};

function schedule(activities: unknown[], changes: Record<string, unknown> = {}): unknown {
  return {
    project: {
      name: "Clinic Addition",
      id: "CLINIC",
      start: "2027-01-04T00:00",
      dataDate: "2027-03-01T00:00",
      calendar: "5day",
      options: { outOfSequence: "progress-override" },
    },
    calendars: [fiveDay],
    activities,
    ...changes,
  };
}

const activity = (fields: Record<string, unknown> = {}) => ({ id: "A1", name: "Pour", kind: "activity", duration: 480, ...fields });
const milestone = (fields: Record<string, unknown> = {}) => ({ id: "M1", name: "NTP", kind: "milestone", edge: "start", ...fields });
const levelOfEffort = (fields: Record<string, unknown> = {}) => ({ id: "L1", name: "Supervision", kind: "level-of-effort", ...fields });

function read(data: unknown) {
  const result = readSchedule(data);
  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.schedule);
  return result.schedule;
}

function readUnchecked(data: unknown) {
  const { schedule } = readShape(data);
  assert.ok(schedule);
  return schedule;
}

function accepts(data: unknown): void {
  read(data);
}

function rejects(data: unknown, path: string) {
  const result = readSchedule(data);
  assert.equal(result.schedule, undefined);
  assert.deepEqual(
    result.diagnostics.map((d) => [d.code, d.where]),
    [["C0801", { path }]],
  );
}

describe("each bad value gives C0801 with its data path and no schedule", () => {
  test("a negative duration", () => rejects(schedule([activity({ duration: -480 })]), "activities[0].duration"));
  test("a lag of 1.5", () =>
    rejects(schedule([milestone(), activity({ predecessors: [{ id: "M1", type: "FS", lag: 1.5 }] })]), "activities[1].predecessors[0].lag"));
  test("a date without a time", () =>
    rejects(schedule([activity({ constraint: { kind: "start-on-or-after", at: "2027-02-01" } })]), "activities[0].constraint.at"));
  test("a date that isn't a date at all gives one diagnostic", () =>
    rejects(schedule([activity({ constraint: { kind: "start-on-or-after", at: "2027-02-30" } })]), "activities[0].constraint.at"));
  test("an unknown constraint kind", () =>
    rejects(schedule([activity({ constraint: { kind: "mandatory-start", at: "2027-02-01T08:00" } })]), "activities[0].constraint.kind"));
  test("an Activity ID with a space", () => rejects(schedule([activity({ id: "A 1" })]), "activities[0].id"));
});

describe("bad states can't be written", () => {
  test("a milestone with a duration", () => rejects(schedule([milestone({ duration: 480 })]), "activities[0].duration"));
  test("remaining on a not-started activity", () =>
    rejects(schedule([activity({ progress: { status: "not-started", remaining: 240 } })]), "activities[0].progress.remaining"));
  test("an in-progress milestone", () =>
    rejects(schedule([milestone({ progress: { status: "in-progress", actualStart: "2027-02-08T08:00" } })]), "activities[0].progress.status"));
  test("an in-progress activity without remaining", () =>
    rejects(schedule([activity({ progress: { status: "in-progress", actualStart: "2027-02-08T08:00" } })]), "activities[0].progress.remaining"));
  const inProgress = { status: "in-progress", actualStart: "2027-02-08T08:00" };
  const TO_DATE = { expectedFinish: "2027-03-12T16:00" };
  const problemIn = (item: unknown) => {
    const { schedule: none, diagnostics } = readSchedule(schedule([item]));
    assert.equal(none, undefined);
    return diagnostics.map(({ code, where, message }) => [code, "path" in where && where.path, message]);
  };
  for (const [what, item, field, message] of [
    ["an in-progress activity with remaining and an expected finish", activity({ progress: { ...inProgress, remaining: 240, ...TO_DATE } }), "expectedFinish", "An activity in progress has a remaining duration or an expected finish, not both"],
    ["an in-progress activity with neither", activity({ progress: inProgress }), "remaining", "Invalid input: expected number, received undefined"],
    ["a complete activity with an expected finish", activity({ progress: { status: "complete", actualStart: "2027-02-08T08:00", actualFinish: "2027-02-12T16:00", ...TO_DATE } }), "expectedFinish", 'Unknown field "expectedFinish"'],
    ["a level of effort with an expected finish", levelOfEffort({ progress: { ...inProgress, ...TO_DATE } }), "expectedFinish", 'Unknown field "expectedFinish"'],
    ["an as-late-as-possible activity with an expected finish", activity({ constraint: { kind: "as-late-as-possible" }, progress: { ...inProgress, ...TO_DATE } }), "expectedFinish", "An as-late-as-possible activity can't have an expected finish: P6 ignores it"],
    ["an as-late-as-possible activity that hasn't started, with an expected finish", activity({ constraint: { kind: "as-late-as-possible" }, progress: { status: "not-started", ...TO_DATE } }), "expectedFinish", "An as-late-as-possible activity can't have an expected finish: P6 ignores it"],
    ["an as-late-as-possible milestone with an expected finish", milestone({ constraint: { kind: "as-late-as-possible" }, progress: { status: "not-started", ...TO_DATE } }), "expectedFinish", "An as-late-as-possible activity can't have an expected finish: P6 ignores it"],
    ["a complete milestone with an expected finish", milestone({ progress: { status: "complete", at: "2027-02-08T08:00", ...TO_DATE } }), "expectedFinish", 'Unknown field "expectedFinish"'],
    ["a level of effort that hasn't started, with an expected finish", levelOfEffort({ progress: { status: "not-started", ...TO_DATE } }), "expectedFinish", 'Unknown field "expectedFinish"'],
    ["a status that doesn't exist", activity({ progress: { ...inProgress, status: "started", ...TO_DATE } }), "status", "Invalid discriminator value. Expected 'not-started' | 'in-progress' | 'complete'"],
  ] as const) {
    test(`${what}, named with its path and message`, () => assert.deepEqual(problemIn(item), [["C0801", `activities[0].progress.${field}`, message]]));
  }
  test("an expected finish that isn't a date and time", () => rejects(schedule([activity({ progress: { ...inProgress, expectedFinish: "2027-03-12" } })]), "activities[0].progress.expectedFinish"));
  test("calculate refuses both by the same path and message", () => {
    const both = schedule([activity({ progress: { ...inProgress, remaining: 240, ...TO_DATE } })]);
    assert.throws(() => calculate(both as Schedule), /activities\[0\]\.progress\.expectedFinish: An activity in progress has a remaining duration or an expected finish, not both/);
  });
  test("remaining on an in-progress level of effort", () =>
    rejects(
      schedule([levelOfEffort({ progress: { status: "in-progress", actualStart: "2027-02-08T08:00", remaining: 240 } })]),
      "activities[0].progress.remaining",
    ));
  test("a level of effort with a duration", () => rejects(schedule([levelOfEffort({ duration: 480 })]), "activities[0].duration"));
  test("every constraint kind on a level of effort, with one message", () => {
    for (const kind of CONSTRAINT_KINDS) {
      const constraint = kind === "as-late-as-possible" ? { kind } : { kind, at: "2027-02-01T08:00" };
      const { schedule: none, diagnostics } = readSchedule(schedule([levelOfEffort({ constraint })]));
      assert.equal(none, undefined);
      assert.deepEqual(diagnostics, [
        { code: "C0801", where: { path: "activities[0].constraint" }, message: "A level of effort can't have a constraint: its dates come from its relationships" },
      ]);
    }
  });
  test("a date for as-late-as-possible", () =>
    rejects(schedule([activity({ constraint: { kind: "as-late-as-possible", at: "2027-02-01T08:00" } })]), "activities[0].constraint.at"));
  test("a work exception with no periods", () =>
    rejects(schedule([], { calendars: [{ ...fiveDay, exceptions: [{ date: "2027-03-06", kind: "work", periods: [] }] }] }), "calendars[0].exceptions[0].periods"));
  test("24:00 as a period start", () =>
    rejects(schedule([], { calendars: [{ ...fiveDay, week: { mon: [{ start: "24:00", end: "24:00" }] } }] }), "calendars[0].week.mon[0].start"));
  test("hours-per-day off the half-hour", () => rejects(schedule([], { calendars: [{ ...fiveDay, hoursPerDay: 7.3 }] }), "calendars[0].hoursPerDay"));
  test("a missing out-of-sequence option", () =>
    rejects(
      schedule([], { project: { name: "x", id: "X", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: {} } }),
      "project.options.outOfSequence",
    ));
  test("a reserved word as an Activity ID", () => rejects(schedule([activity({ id: "wbs" })]), "activities[0].id"));
  test("node_modules as a WBS code", () => rejects(schedule([], { wbs: [{ path: ["SITE", "node_modules"], name: "Slab" }] }), "wbs[0].path[1]"));
  test("a calendar ID with a dot", () => rejects(schedule([], { calendars: [{ ...fiveDay, id: "5.day" }] }), "calendars[0].id"));
  test("an Activity ID of 41 characters", () => rejects(schedule([activity({ id: "A".repeat(41) })]), "activities[0].id"));
});

describe("every union branch is accepted", () => {
  const branches: Record<string, unknown> = {
    "activity, not started": activity(),
    "activity, not started, with an expected finish": activity({ progress: { status: "not-started", expectedFinish: "2027-03-26T16:00" } }),
    "milestone, not started, with an expected finish": milestone({ progress: { status: "not-started", expectedFinish: "2027-03-31T08:00" } }),
    "as late as possible, with an expected finish that's undefined": activity({ constraint: { kind: "as-late-as-possible" }, progress: { status: "in-progress", actualStart: "2027-02-08T08:00", remaining: 240, expectedFinish: undefined } }),
    "activity, in progress": activity({ progress: { status: "in-progress", actualStart: "2027-02-08T08:00", remaining: 240 } }),
    "activity, in progress to an expected finish": activity({ progress: { status: "in-progress", actualStart: "2027-02-08T08:00", expectedFinish: "2027-03-12T16:00" } }),
    "activity, complete": activity({ progress: { status: "complete", actualStart: "2027-02-08T08:00", actualFinish: "2027-02-08T16:00" } }),
    "start milestone, not started": milestone(),
    "finish milestone, complete": milestone({ edge: "finish", progress: { status: "complete", at: "2027-02-08T16:00" } }),
    "level of effort, not started": levelOfEffort(),
    "level of effort, in progress": levelOfEffort({ progress: { status: "in-progress", actualStart: "2027-02-08T08:00" } }),
    "level of effort, complete": levelOfEffort({ progress: { status: "complete", actualStart: "2027-02-08T08:00", actualFinish: "2027-02-12T16:00" } }),
    "a dated constraint": activity({ constraint: { kind: "finish-on-or-before", at: "2027-03-07T16:00" } }),
    "as late as possible": activity({ constraint: { kind: "as-late-as-possible" } }),
  };
  for (const [name, item] of Object.entries(branches)) {
    test(name, () => accepts(schedule([item])));
  }

  test("holiday and work exceptions", () =>
    accepts(
      schedule([], {
        calendars: [
          {
            ...fiveDay,
            exceptions: [
              { date: "2027-05-31", kind: "holiday", name: "Memorial Day" },
              { date: "2027-03-06", kind: "work", periods: [{ start: "07:00", end: "15:00" }], name: "Concrete pour" },
            ],
          },
        ],
      }),
    ));

  test("critical by float and by longest path", () => {
    for (const critical of [{ kind: "float-at-most", threshold: 4800 }, { kind: "longest-path" }]) {
      accepts(
        schedule([], {
          project: { name: "x", id: "X", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override", critical } },
        }),
      );
    }
  });

  test("24:00 as a period end", () =>
    accepts(schedule([], { calendars: [{ ...fiveDay, week: { mon: [{ start: "00:00", end: "24:00" }] } }] })));
});

test("readSchedule fills in every default", () => {
  const filled = read(schedule([milestone(), activity({ predecessors: [{ id: "M1", type: "FS" }] })]));
  assert.deepEqual(filled.project.options, {
    outOfSequence: "progress-override",
    lagCalendar: "successor",
    ssLagFrom: "early-start",
    totalFloat: "finish",
    critical: { kind: "float-at-most", threshold: 0 },
    openEndsCritical: false,
  });
  assert.equal(filled.project.wbsSeparator, ".");
  assert.deepEqual(filled.wbs, []);
  assert.equal(filled.calendars[0]?.scope, "project");
  assert.deepEqual(filled.calendars[0]?.week.sat, []);
  assert.deepEqual(filled.calendars[0]?.exceptions, []);
  assert.deepEqual(filled.activities[1]?.predecessors, [{ id: "M1", type: "FS", lag: 0 }]);
  assert.deepEqual(filled.activities[1]?.progress, { status: "not-started" });
  assert.deepEqual(filled.activities[1]?.codes, []);
  assert.deepEqual(filled.activities[1]?.wbs, []);
});

test("readSchedule reads back its own output, default separator included", () => {
  const filled = read(schedule([milestone(), activity({ predecessors: [{ id: "M1", type: "FS" }] })]));
  assert.deepEqual(read(filled), filled);
  assert.equal(read(schedule([], { project: { ...filled.project, wbsSeparator: "." } })).project.wbsSeparator, ".");
});

test("an object literal typed as ScheduleInput needs no defaults", () => {
  const input: ScheduleInput = {
    project: { name: "x", id: "X", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "retained-logic" } },
    calendars: [fiveDay],
    activities: [{ id: "A1", name: "Pour", kind: "activity", duration: 480 }],
  };
  accepts(input);
});

describe("AC 33 and AC 34: calculating data", () => {
  test("a Schedule written as an object literal calculates to the same JSON as its .cpm text, apart from diagnostic locations and order", () => {
    const text = scheduleOf(
      withBasics({
        "activities.cpm": `M1 "NTP" milestone start\n\nA1 "Mobilize" 5d\n    preds M1 FS\n\nA2 "Pipe" 2d\n    preds A1 FS, M1 SS+1d\n    constraint finish-on-or-before 2027-03-12\n`,
      }),
    );
    const day = [{ start: "08:00", end: "16:00" }];
    const data: ScheduleInput = {
      project: { name: "Clinic", id: "CLINIC", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } },
      calendars: [{ id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } }],
      activities: [
        { id: "M1", name: "NTP", kind: "milestone", edge: "start" },
        { id: "A1", name: "Mobilize", kind: "activity", duration: 2400, predecessors: [{ id: "M1", type: "FS" }] },
        {
          id: "A2",
          name: "Pipe",
          kind: "activity",
          duration: 960,
          predecessors: [{ id: "A1", type: "FS" }, { id: "M1", type: "SS", lag: 480 }],
          constraint: { kind: "finish-on-or-before", at: "2027-03-12T16:00" },
        },
      ],
    };
    const fromText = calculate(text);
    const fromData = calculate(read(data));
    assert.equal(fromText.calculated, true);
    assert.ok(fromText.diagnostics.length > 0);
    assert.ok(sameCalculated(fromText, fromData));
  });

  test("an unknown predecessor ID gives C0601 with its data path", () => {
    const calculated = calculate(readUnchecked(schedule([milestone(), activity({ predecessors: [{ id: "NOPE", type: "FS" }] })])));
    assert.equal(calculated.calculated, false);
    assert.deepEqual(
      calculated.diagnostics.map((d) => [d.code, d.where]),
      [["C0601", { path: "activities[1].predecessors[0]" }]],
    );
  });

  test("overlapping work periods give C0403", () => {
    const overlapping = { ...fiveDay, week: { ...fiveDay.week, tue: [{ start: "08:00", end: "12:00" }, { start: "11:00", end: "16:00" }] } };
    const calculated = calculate(readUnchecked(schedule([activity()], { calendars: [overlapping] })));
    assert.deepEqual(
      calculated.diagnostics.map((d) => [d.code, d.where]),
      [["C0403", { path: "calendars[0].week.tue[1]" }]],
    );
  });
});
