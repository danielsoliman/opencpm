import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { writeProject } from "../src/writer/writeProject.ts";
import { calculatedOf, datesOf, scheduleOf, withBasics, type Files } from "./helpers/project.ts";

const TWO_SHIFTS = `calendar shifts "Two shifts"\n    hours-per-day 8\n    mon-fri 08:00-12:00 13:00-17:00\n`;
const SEVEN_DAY = `calendar 7day "Seven"\n    hours-per-day 8\n    mon-sun 08:00-16:00\n`;

const projectWith = (lines: string) =>
  `project "Clinic"\n    id CLINIC\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence progress-override\n${lines}`;
const OPEN_ENDS_CRITICAL = { "project.cpm": projectWith("    open-ends-critical yes\n") };
const RETAINED_LOGIC = { "project.cpm": projectWith("").replace("out-of-sequence progress-override", "out-of-sequence retained-logic") };

const STARTED_AFTER = {
  "FS, A started": `A "Started" 5d\n    progress started 2027-02-22 remaining 3d\n\nB "Started" 4d\n    preds A FS+1d\n    progress started 2027-02-22 remaining 2d\n`,
  "FS with a negative lag": `A "Started" 5d\n    progress started 2027-02-22 remaining 3d\n\nB "Started" 4d\n    preds A FS-1d\n    progress started 2027-02-22 remaining 2d\n`,
  "SS, A started before the data date": `A "Started" 5d\n    progress started 2027-02-22 remaining 3d\n\nB "Started" 4d\n    preds A SS\n    progress started 2027-02-22 remaining 2d\n`,
  "FS, A not started": `A "Not started" 3d\n\nB "Started" 4d\n    preds A FS+2d\n    progress started 2027-02-22 remaining 2d\n`,
  FF: `A "Not started" 5d\n\nB "Started" 4d\n    preds A FF+1d\n    progress started 2027-02-22 remaining 2d\n`,
  SF: `L "Lead" 3d\n\nA "Not started" 2d\n    preds L FS\n\nB "Started" 4d\n    preds A SF+1d\n    progress started 2027-02-22 remaining 2d\n`,
};

const calculated = (activities: string, extra: Files = {}) => calculatedOf(withBasics({ ...extra, "activities.cpm": activities }));
const passes = (activities: string, extra: Files = {}) => datesOf(calculated(activities, extra));

function floatOf(activities: string, extra: Files = {}): Record<string, string> {
  return Object.fromEntries(
    calculated(activities, extra).activities.map((r) => [r.id, r.result === "scheduled" ? `${r.totalFloatHours}${r.critical ? " critical" : ""}` : r.result]),
  );
}

describe("AC 41 to AC 44 as schedules", () => {
  test("AC 41: a 1d activity from Monday 08:00 finishes Monday 16:00, and its FS successor starts Tuesday 08:00", () => {
    assert.deepEqual(passes(`A "Pour" 1d\n\nB "Strip" 1d\n    preds A FS\n`), {
      A: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-01T08:00 2027-03-01T16:00",
      B: "2027-03-02T08:00 2027-03-02T16:00 / 2027-03-02T08:00 2027-03-02T16:00",
    });
  });

  test("AC 42: on two shifts, 4h finishes 12:00, 5h finishes 14:00, and the 4h activity's FS successor starts 13:00", () => {
    const activities = `A "Four hours" 4h\n    calendar shifts\n\nC "Five hours" 5h\n    calendar shifts\n\nB "After" 1h\n    preds A FS\n    calendar shifts\n`;
    assert.deepEqual(passes(activities, { "calendars/shifts.cpm": TWO_SHIFTS }), {
      A: "2027-03-01T08:00 2027-03-01T12:00 / 2027-03-01T08:00 2027-03-01T12:00",
      C: "2027-03-01T08:00 2027-03-01T14:00 / 2027-03-01T08:00 2027-03-01T14:00",
      B: "2027-03-01T13:00 2027-03-01T14:00 / 2027-03-01T13:00 2027-03-01T14:00",
    });
  });

  test("AC 43: a holiday moves a 5-day finish one workday later", () => {
    const calendar = `calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    holiday 2027-03-03\n`;
    assert.deepEqual(passes(`A "Five days" 5d\n`, { "calendars/5day.cpm": calendar }), {
      A: "2027-03-01T08:00 2027-03-08T16:00 / 2027-03-01T08:00 2027-03-08T16:00",
    });
  });

  test("AC 43: a work day on a Saturday moves a 5-day finish one workday earlier", () => {
    const calendar = `calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    work 2027-03-06 08:00-16:00\n`;
    const activities = `A "Five days" 5d\n    constraint start-on-or-after 2027-03-04\n`;
    assert.deepEqual(passes(activities), { A: "2027-03-04T08:00 2027-03-10T16:00 / 2027-03-04T08:00 2027-03-10T16:00" });
    assert.deepEqual(passes(activities, { "calendars/5day.cpm": calendar }), {
      A: "2027-03-04T08:00 2027-03-09T16:00 / 2027-03-04T08:00 2027-03-09T16:00",
    });
  });

  test("AC 44: FS from a Monday 16:00 finish puts a start milestone at Tuesday 08:00 and a finish milestone at Monday 16:00", () => {
    const activities = `A "Pour" 1d\n\nMS "Start" milestone start\n    preds A FS\n\nMF "Finish" milestone finish\n    preds A FS\n`;
    assert.deepEqual(passes(activities), {
      A: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-01T08:00 2027-03-01T16:00",
      MS: "2027-03-02T08:00 2027-03-02T08:00 / 2027-03-02T08:00 2027-03-02T08:00",
      MF: "2027-03-01T16:00 2027-03-01T16:00 / 2027-03-01T16:00 2027-03-01T16:00",
    });
  });

  test("AC 44: a finish milestone FF-linked to a 7-day predecessor finishing Sunday 16:00 sits at Monday 08:00", () => {
    const activities = `P "Seven days" 7d\n    calendar 7day\n\nMF "Finish" milestone finish\n    preds P FF\n`;
    assert.deepEqual(passes(activities, { "calendars/7day.cpm": SEVEN_DAY }), {
      P: "2027-03-01T08:00 2027-03-07T16:00 / 2027-02-27T08:00 2027-03-05T16:00",
      MF: "2027-03-08T08:00 2027-03-08T08:00 / 2027-03-05T16:00 2027-03-05T16:00",
    });
  });

  test("AC 44: a zero-duration activity's early dates are at 08:00 and its late dates at 16:00", () => {
    assert.equal(passes(`A "Pour" 1d\n\nZ "Zero" 0d\n    preds A FS\n`).Z, "2027-03-02T08:00 2027-03-02T08:00 / 2027-03-01T16:00 2027-03-01T16:00");
  });

  test("AC 44: a start milestone whose FS successor's late start is Wednesday 08:00 sits late at Wednesday 08:00", () => {
    const activities = `MS "Start" milestone start\n\nB "Later" 1d\n    preds MS FS\n    constraint start-on-or-after 2027-03-03\n`;
    assert.equal(passes(activities).MS, "2027-03-01T08:00 2027-03-01T08:00 / 2027-03-03T08:00 2027-03-03T08:00");
  });

  test("AC 44: a start milestone whose late bound falls in non-work time sits at the previous period's end", () => {
    const activities = `MS "Start" milestone start\n\nB "Sunday" 1d\n    preds MS FS\n    calendar 7day\n    constraint start-on-or-after 2027-03-07\n`;
    assert.equal(passes(activities, { "calendars/7day.cpm": SEVEN_DAY }).MS, "2027-03-01T08:00 2027-03-01T08:00 / 2027-03-05T16:00 2027-03-05T16:00");
  });

  test("AC 44: an SF bound at Tuesday 08:00 sets the early finish at Tuesday 08:00", () => {
    const activities = `P "Later" 1d\n    constraint start-on-or-after 2027-03-02\n\nS "Before it" 1d\n    preds P SF\n`;
    assert.equal(passes(activities).S, "2027-03-01T08:00 2027-03-02T08:00 / 2027-03-02T08:00 2027-03-02T16:00");
  });

  test("AC 44: finish-on-or-after Monday 08:00 on a 5d activity gives an early finish of Friday 16:00", () => {
    assert.equal(
      passes(`A "Five days" 5d\n    constraint finish-on-or-after 2027-03-15 08:00\n`).A,
      "2027-03-08T08:00 2027-03-12T16:00 / 2027-03-08T08:00 2027-03-12T16:00",
    );
  });
});

describe("AC 46: each relationship type with zero, positive and negative lag", () => {
  const TYPES = ["FS", "SS", "FF", "SF"] as const;
  const LAGS = [
    ["0", ""],
    ["p", "+1d"],
    ["m", "-1d"],
  ] as const;
  const activities = [
    `P "Predecessor" 2d\n    constraint start-on-or-after 2027-03-03`,
    ...TYPES.flatMap((type) => LAGS.map(([name, lag]) => `${type}${name} "${type}${lag}" 1d\n    preds P ${type}${lag}`)),
  ].join("\n\n");
  const LATE_AT_PROJECT_FINISH = "2027-03-08T08:00 2027-03-08T16:00";

  test("early dates, and late dates held by the tightest of the twelve", () => {
    const early = {
      FS0: "2027-03-05T08:00 2027-03-05T16:00",
      FSp: "2027-03-08T08:00 2027-03-08T16:00",
      FSm: "2027-03-04T08:00 2027-03-04T16:00",
      SS0: "2027-03-03T08:00 2027-03-03T16:00",
      SSp: "2027-03-04T08:00 2027-03-04T16:00",
      SSm: "2027-03-02T08:00 2027-03-02T16:00",
      FF0: "2027-03-04T08:00 2027-03-04T16:00",
      FFp: "2027-03-05T08:00 2027-03-05T16:00",
      FFm: "2027-03-03T08:00 2027-03-04T08:00",
      SF0: "2027-03-02T08:00 2027-03-03T08:00",
      SFp: "2027-03-03T08:00 2027-03-03T16:00",
      SFm: "2027-03-01T08:00 2027-03-02T08:00",
    };
    assert.deepEqual(passes(`${activities}\n`), {
      P: "2027-03-03T08:00 2027-03-04T16:00 / 2027-03-03T08:00 2027-03-04T16:00",
      ...Object.fromEntries(Object.entries(early).map(([id, dates]) => [id, `${dates} / ${LATE_AT_PROJECT_FINISH}`])),
    });
  });
});

describe("AC 48: each dated constraint's effect, on activities with no successors", () => {
  test("start-on and start-on-or-after push the early start; start-on and start-on-or-before hold the late start", () => {
    const activities = [
      `SO "start-on" 1d\n    constraint start-on 2027-03-03`,
      `SA "start-on-or-after" 1d\n    constraint start-on-or-after 2027-03-03`,
      `SB "start-on-or-before" 1d\n    constraint start-on-or-before 2027-03-03`,
      `FA "finish-on-or-after" 1d\n    constraint finish-on-or-after 2027-03-05`,
    ].join("\n\n");
    assert.deepEqual(passes(`${activities}\n`), {
      SO: "2027-03-03T08:00 2027-03-03T16:00 / 2027-03-03T08:00 2027-03-03T16:00",
      SA: "2027-03-03T08:00 2027-03-03T16:00 / 2027-03-05T08:00 2027-03-05T16:00",
      SB: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-03T08:00 2027-03-03T16:00",
      FA: "2027-03-05T08:00 2027-03-05T16:00 / 2027-03-05T08:00 2027-03-05T16:00",
    });
  });

  test("finish-on and finish-on-or-after push the early finish; finish-on and finish-on-or-before hold the late finish", () => {
    const activities = [
      `FO "finish-on" 1d\n    constraint finish-on 2027-03-03`,
      `FA "finish-on-or-after" 1d\n    constraint finish-on-or-after 2027-03-05`,
      `FB "finish-on-or-before" 1d\n    constraint finish-on-or-before 2027-03-03`,
    ].join("\n\n");
    assert.deepEqual(passes(`${activities}\n`), {
      FO: "2027-03-03T08:00 2027-03-03T16:00 / 2027-03-03T08:00 2027-03-03T16:00",
      FA: "2027-03-05T08:00 2027-03-05T16:00 / 2027-03-05T08:00 2027-03-05T16:00",
      FB: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-03T08:00 2027-03-03T16:00",
    });
  });

  test("a start constraint doesn't move an in-progress activity in either pass", () => {
    const activities = `A "Started" 3d\n    constraint start-on 2027-03-03\n    progress started 2027-02-22 remaining 2d\n`;
    assert.equal(passes(activities).A, "2027-03-01T08:00 2027-03-02T16:00 / 2027-03-01T08:00 2027-03-02T16:00");
  });

  test("a finish constraint doesn't move an in-progress activity's early dates, and finish-on and finish-on-or-before still hold its late finish", () => {
    const started = (kind: string) => `A "Started" 5d\n    constraint ${kind} 2027-03-10\n    progress started 2027-02-22 remaining 3d\n\nB "After" 1d\n    preds A FS\n\nZ "Sets the finish" 15d\n`;
    const AFTER = "2027-03-04T08:00 2027-03-04T16:00 / 2027-03-19T08:00 2027-03-19T16:00";
    const early = "2027-03-01T08:00 2027-03-03T16:00";
    const lateDates = { "finish-on": "2027-03-08T08:00 2027-03-10T16:00", "finish-on-or-after": "2027-03-16T08:00 2027-03-18T16:00", "finish-on-or-before": "2027-03-08T08:00 2027-03-10T16:00" };
    for (const [kind, late] of Object.entries(lateDates)) {
      const { A, B } = passes(started(kind));
      assert.deepEqual({ A, B }, { A: `${early} / ${late}`, B: AFTER }, kind);
    }
  });
});

describe("AC 49: open ends and the anchor", () => {
  test("an open end finishes late at the project finish", () => {
    assert.deepEqual(passes(`A "Short" 1d\n\nB "Long" 3d\n`), {
      A: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-03T08:00 2027-03-03T16:00",
      B: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
    });
  });

  test("float is in work hours on the activity's own calendar, whatever its hours-per-day, and part hours are decimals", () => {
    const tens = { "calendars/tens.cpm": `calendar tens "Tens"\n    hours-per-day 10\n    mon-fri 07:00-17:00\n` };
    const activities = `A "Short" 1d\n\nB "Long" 3d\n\nC "Half" 4h\n\nD "Ten-hour day" 1d\n    calendar tens\n\nE "Short of a day" 7h30m\n`;
    assert.deepEqual(floatOf(activities, tens), { A: "16", B: "0 critical", C: "20", D: "19", E: "16.5" });
    const open = calculated(activities, tens).activities.find((r) => r.id === "E");
    assert.equal(open?.result === "scheduled" && open.freeFloatHours, 16.5);
  });

  test("with finish-by, every late finish is at most that date, and float goes negative", () => {
    const activities = `A "First" 1d\n\nB "Second" 2d\n    preds A FS\n`;
    const finishBy = { "project.cpm": projectWith("    finish-by 2027-03-02\n") };
    assert.deepEqual(passes(activities, finishBy), {
      A: "2027-03-01T08:00 2027-03-01T16:00 / 2027-02-26T08:00 2027-02-26T16:00",
      B: "2027-03-02T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-02T16:00",
    });
    assert.deepEqual(floatOf(activities, finishBy), { A: "-8 critical", B: "-8 critical" });
  });

  test("with open-ends-critical yes, an open end's late finish is its early finish, snapped back: a finish milestone at Monday 08:00 gets Friday 16:00", () => {
    const activities = `A "Open" 5d\n\nMF "Milestone" milestone finish\n    constraint finish-on-or-after 2027-03-08 08:00\n\nC "Longest" 10d\n`;
    assert.deepEqual(passes(activities, OPEN_ENDS_CRITICAL), {
      A: "2027-03-01T08:00 2027-03-05T16:00 / 2027-03-01T08:00 2027-03-05T16:00",
      MF: "2027-03-08T08:00 2027-03-08T08:00 / 2027-03-05T16:00 2027-03-05T16:00",
      C: "2027-03-01T08:00 2027-03-12T16:00 / 2027-03-01T08:00 2027-03-12T16:00",
    });
    assert.deepEqual(floatOf(activities, OPEN_ENDS_CRITICAL), { A: "0 critical", MF: "0 critical", C: "0 critical" });
    assert.equal(passes(activities).A, "2027-03-01T08:00 2027-03-05T16:00 / 2027-03-08T08:00 2027-03-12T16:00");
  });

  test("a finish-on-or-before earlier than an open end's early finish still wins", () => {
    const activities = `A "Held" 5d\n    constraint finish-on-or-before 2027-03-03\n`;
    assert.equal(passes(activities, OPEN_ENDS_CRITICAL).A, "2027-03-01T08:00 2027-03-05T16:00 / 2027-02-25T08:00 2027-03-03T16:00");
  });

  test("an activity whose only successor is in progress through FS isn't an open end, and takes the anchor", () => {
    const activities = `P "Unfinished" 1d\n\nS "Started" 4d\n    preds P FS\n    progress started 2027-02-22 remaining 3d\n`;
    assert.equal(passes(activities, OPEN_ENDS_CRITICAL).P, "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-03T08:00 2027-03-03T16:00");
  });
});

describe("AC 50: the data date", () => {
  test("a not-started activity with no predecessors, or with predecessors finished before the data date, starts at the data date", () => {
    const activities = `A "Alone" 1d\n\nP "Done" 3d\n    progress complete 2027-02-15 2027-02-19\n\nB "After done" 1d\n    preds P FS\n`;
    assert.deepEqual(passes(activities), {
      A: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-01T08:00 2027-03-01T16:00",
      P: "none",
      B: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-01T08:00 2027-03-01T16:00",
    });
  });
});

describe("AC 51: Progress Override", () => {
  test("FS into an in-progress activity from an unfinished predecessor is moot in both passes, and is still written", () => {
    const activities = `P "Unfinished" 3d\n\nS "Started" 4d\n    preds P FS\n    progress started 2027-02-22 remaining 2d\n`;
    assert.deepEqual(passes(activities), {
      P: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      S: "2027-03-01T08:00 2027-03-02T16:00 / 2027-03-02T08:00 2027-03-03T16:00",
    });
    const schedule = scheduleOf(withBasics({ "activities.cpm": activities }));
    assert.match(writeProject(schedule).find((file) => file.path === "activities.cpm")?.source ?? "", /preds P FS\n/);
  });

  test("FF in the same position pushes the early finish, and early start is early finish minus remaining", () => {
    const activities = `P "Unfinished" 3d\n\nS "Started" 4d\n    preds P FF\n    progress started 2027-02-22 remaining 2d\n`;
    assert.deepEqual(passes(activities), {
      P: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      S: "2027-03-02T08:00 2027-03-03T16:00 / 2027-03-02T08:00 2027-03-03T16:00",
    });
  });

  test("AC 3.8: Retained Logic's FS and SS cases leave the remaining duration at the data date", () => {
    for (const name of ["FS, A started", "FS with a negative lag", "SS, A started before the data date", "FS, A not started"] as const) {
      assert.match(passes(STARTED_AFTER[name]).B ?? "", /^2027-03-01T08:00 2027-03-02T16:00 \//, name);
    }
  });

  test("AC 3.8: SF from a predecessor starting after the remaining duration would sets the early finish, as under Retained Logic", () => {
    assert.deepEqual(passes(STARTED_AFTER.SF), {
      L: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      A: "2027-03-04T08:00 2027-03-05T16:00 / 2027-03-04T08:00 2027-03-05T16:00",
      B: "2027-03-03T08:00 2027-03-04T16:00 / 2027-03-04T08:00 2027-03-05T16:00",
    });
  });

  test("relationships into a complete activity are moot in both passes", () => {
    const activities = `P "Unfinished" 3d\n\nS "Done" 2d\n    preds P FS\n    progress complete 2027-02-15 2027-02-16\n\nQ "Short" 1d\n    preds P SS\n    progress complete 2027-02-15 2027-02-15\n`;
    assert.deepEqual(passes(activities), {
      P: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      S: "none",
      Q: "none",
    });
  });
});

describe("Retained Logic", () => {
  test("AC 3.1: FS from an unfinished predecessor holds the remaining duration to its early finish plus the lag", () => {
    assert.deepEqual(passes(STARTED_AFTER["FS, A started"], RETAINED_LOGIC), {
      A: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      B: "2027-03-05T08:00 2027-03-08T16:00 / 2027-03-05T08:00 2027-03-08T16:00",
    });
  });

  test("AC 3.2: a negative FS lag is subtracted", () => {
    assert.deepEqual(passes(STARTED_AFTER["FS with a negative lag"], RETAINED_LOGIC), {
      A: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      B: "2027-03-03T08:00 2027-03-04T16:00 / 2027-03-03T08:00 2027-03-04T16:00",
    });
  });

  test("AC 3.3: SS with no lag from a predecessor started before the data date leaves the remaining duration at the data date", () => {
    assert.deepEqual(passes(STARTED_AFTER["SS, A started before the data date"], RETAINED_LOGIC), {
      A: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      B: "2027-03-01T08:00 2027-03-02T16:00 / 2027-03-02T08:00 2027-03-03T16:00",
    });
  });

  test("AC 3.4: FS from a not-started predecessor holds the remaining duration to its early finish plus the lag", () => {
    assert.deepEqual(passes(STARTED_AFTER["FS, A not started"], RETAINED_LOGIC), {
      A: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      B: "2027-03-08T08:00 2027-03-09T16:00 / 2027-03-08T08:00 2027-03-09T16:00",
    });
  });

  test("AC 3.5: FF from a predecessor finishing after the remaining duration would sets the early finish", () => {
    assert.deepEqual(passes(STARTED_AFTER.FF, RETAINED_LOGIC), {
      A: "2027-03-01T08:00 2027-03-05T16:00 / 2027-03-01T08:00 2027-03-05T16:00",
      B: "2027-03-05T08:00 2027-03-08T16:00 / 2027-03-05T08:00 2027-03-08T16:00",
    });
  });

  test("AC 3.6: SF from a predecessor starting after the remaining duration would sets the early finish", () => {
    assert.deepEqual(passes(STARTED_AFTER.SF, RETAINED_LOGIC), {
      L: "2027-03-01T08:00 2027-03-03T16:00 / 2027-03-01T08:00 2027-03-03T16:00",
      A: "2027-03-04T08:00 2027-03-05T16:00 / 2027-03-04T08:00 2027-03-05T16:00",
      B: "2027-03-03T08:00 2027-03-04T16:00 / 2027-03-04T08:00 2027-03-05T16:00",
    });
  });

  test("AC 3.7: in the backward pass, a started successor that drives the finish holds its FS predecessor's late finish to its late start minus the lag", () => {
    const activities = `A "Not started" 2d\n\nB "Started" 4d\n    preds A FS+1d\n    progress started 2027-02-22 remaining 3d\n\nX "Short" 1d\n`;
    assert.deepEqual(passes(activities, RETAINED_LOGIC), {
      A: "2027-03-01T08:00 2027-03-02T16:00 / 2027-03-01T08:00 2027-03-02T16:00",
      B: "2027-03-04T08:00 2027-03-08T16:00 / 2027-03-04T08:00 2027-03-08T16:00",
      X: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-08T08:00 2027-03-08T16:00",
    });
  });
});

describe("CPM-135: Retained Logic carries logic through a complete activity whose predecessor isn't complete", () => {
  const COMPLETE_OUT_OF_SEQUENCE = `L "Lead-in" 5d\n\nC "Done out of sequence" 3d\n    preds L FS\n    progress complete 2027-02-22 2027-02-24\n\nB "Started" 4d\n    preds C FS\n    progress started 2027-02-22 remaining 2d\n\nX "Long" 10d\n`;

  test("the successor waits for the open predecessor's early finish, and the open predecessor's late finish waits for the successor's late start", () => {
    assert.deepEqual(passes(COMPLETE_OUT_OF_SEQUENCE, RETAINED_LOGIC), {
      L: "2027-03-01T08:00 2027-03-05T16:00 / 2027-03-04T08:00 2027-03-10T16:00",
      C: "none",
      B: "2027-03-08T08:00 2027-03-09T16:00 / 2027-03-11T08:00 2027-03-12T16:00",
      X: "2027-03-01T08:00 2027-03-12T16:00 / 2027-03-01T08:00 2027-03-12T16:00",
    });
  });

  test("the successor is driven by its relationship from the complete activity", () => {
    const b = calculated(COMPLETE_OUT_OF_SEQUENCE, RETAINED_LOGIC).activities.find((r) => r.id === "B");
    assert.ok(b?.result === "scheduled");
    assert.deepEqual(b.drivenBy, [{ kind: "relationship", predecessor: "C", type: "FS" }]);
  });

  test("the logic passes along a chain of complete activities", () => {
    const activities = `L "Lead-in" 5d\n\nC1 "Done first" 2d\n    preds L FS\n    progress complete 2027-02-22 2027-02-23\n\nC2 "Done second" 2d\n    preds C1 FS\n    progress complete 2027-02-24 2027-02-25\n\nS "Next" 1d\n    preds C2 FS\n`;
    assert.equal(passes(activities, RETAINED_LOGIC).S, "2027-03-08T08:00 2027-03-08T16:00 / 2027-03-08T08:00 2027-03-08T16:00");
  });

  test("a negative lag on the relationship out of the complete activity doesn't pull the successor before the open predecessor's early finish", () => {
    const activities = `L "Lead-in" 5d\n\nC "Done out of sequence" 3d\n    preds L FS\n    progress complete 2027-02-22 2027-02-24\n\nS "Next" 1d\n    preds C FS-2d\n`;
    assert.equal(passes(activities, RETAINED_LOGIC).S, "2027-03-08T08:00 2027-03-08T16:00 / 2027-03-08T08:00 2027-03-08T16:00");
  });

  test("the complete activity has no remaining dates, so it never sets the project finish, even when a lag into it ends past every open activity", () => {
    const activities = `L "Lead-in" 5d\n\nC "Done out of sequence" 3d\n    preds L FS+2d\n    progress complete 2027-02-22 2027-02-24\n`;
    assert.equal(calculated(activities, RETAINED_LOGIC).project.finish, "2027-03-05T16:00");
  });

  test("under Progress Override the complete activity carries nothing, and its successor starts at the data date", () => {
    const activities = `L "Lead-in" 5d\n\nC "Done out of sequence" 3d\n    preds L FS\n    progress complete 2027-02-22 2027-02-24\n\nS "Next" 1d\n    preds C FS\n`;
    assert.equal(passes(activities).S, "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-05T08:00 2027-03-05T16:00");
  });
});

describe("CPM-139: a lag out of a complete activity that carries Retained Logic", () => {
  const leadIn = (rest: string) => passes(`L "Lead-in" 5d\n\n${rest}`, RETAINED_LOGIC);

  test("is measured from the open predecessor's early finish, less the days used up between the actual finish and the data date, in both passes", () => {
    const dates = leadIn(`C "Done early" 3d\n    preds L FS\n    progress complete 2027-02-22 2027-02-24\n\nS "Next" 1d\n    preds C FS+10d\n`);
    assert.equal(dates.S, "2027-03-18T08:00 2027-03-18T16:00 / 2027-03-18T08:00 2027-03-18T16:00");
    assert.equal(dates.L, "2027-03-01T08:00 2027-03-05T16:00 / 2027-03-01T08:00 2027-03-05T16:00");
  });

  test("into another complete activity, holds back nothing in the forward pass and still counts in the backward pass", () => {
    const dates = leadIn(`C1 "Done first" 2d\n    preds L FS\n    progress complete 2027-02-22 2027-02-23\n\nC2 "Done second" 2d\n    preds C1 FS+10d\n    progress complete 2027-02-24 2027-02-25\n\nS "Next" 1d\n    preds C2 FS\n`);
    assert.equal(dates.S, "2027-03-08T08:00 2027-03-08T16:00 / 2027-03-08T08:00 2027-03-08T16:00");
    assert.equal(dates.L, "2027-03-01T08:00 2027-03-05T16:00 / 2027-02-18T08:00 2027-02-24T16:00");
  });
});

describe("AC 52: SS from an in-progress predecessor", () => {
  test("uses the remaining lag, never below 0, and in the backward pass holds the predecessor's late start", () => {
    const activities = `P "Started" 5d\n    progress started 2027-02-25 remaining 3d\n\nS3 "SS+3d" 1d\n    preds P SS+3d\n    constraint finish-on-or-before 2027-03-01\n\nS1 "SS+1d" 1d\n    preds P SS+1d\n`;
    assert.deepEqual(passes(activities), {
      P: "2027-03-01T08:00 2027-03-03T16:00 / 2027-02-26T08:00 2027-03-02T16:00",
      S3: "2027-03-02T08:00 2027-03-02T16:00 / 2027-03-01T08:00 2027-03-01T16:00",
      S1: "2027-03-01T08:00 2027-03-01T16:00 / 2027-03-03T08:00 2027-03-03T16:00",
    });
  });
});

describe("AC 53: complete activities", () => {
  test("a complete activity has no early or late dates, and its successors use its actual dates", () => {
    const activities = `P "Done" 3d\n    progress complete 2027-02-15 2027-02-26\n\nS "After" 1d\n    preds P FS+2d\n`;
    assert.deepEqual(passes(activities), { P: "none", S: "2027-03-03T08:00 2027-03-03T16:00 / 2027-03-03T08:00 2027-03-03T16:00" });
  });

  test("a complete level of effort, a complete As Late As Possible activity and a complete milestone are each complete, the milestone with its one date as both actuals", () => {
    const activities = `L "Supervision" level-of-effort\n    progress complete 2027-02-01 2027-02-12\n\nX "Late" 2d\n    constraint as-late-as-possible\n    progress complete 2027-02-15 2027-02-16\n\nM "Done" milestone finish\n    progress complete 2027-02-19\n\nA "Next" 1d\n    preds M FS\n`;
    const result = calculated(activities);
    const done = { remainingHours: 0, durationPercentComplete: 100 };
    assert.deepEqual(
      result.activities.filter((a) => a.id !== "A"),
      [
        {
          id: "L",
          result: "level-of-effort",
          status: "complete",
          actualStart: "2027-02-01T08:00",
          actualFinish: "2027-02-12T16:00",
          durations: { remainingHours: 0, actualHours: 80, atCompletionHours: 80 },
          startSetBy: [{ kind: "typed" }],
          finishSetBy: [{ kind: "typed" }],
        },
        { id: "M", result: "complete", actualStart: "2027-02-19T16:00", actualFinish: "2027-02-19T16:00", durations: { ...done, plannedHours: 0, actualHours: 0, atCompletionHours: 0 } },
        { id: "X", result: "complete", actualStart: "2027-02-15T08:00", actualFinish: "2027-02-16T16:00", durations: { ...done, plannedHours: 16, actualHours: 16, atCompletionHours: 16 } },
      ],
    );
    assert.deepEqual(result.diagnostics.filter((d) => d.severity === "limitation"), []);
  });

  test("an actual finish after the data date counts as the data date", () => {
    const activities = `P "Done late" 3d\n    progress complete 2027-02-24 2027-03-03\n\nS "After" 1d\n    preds P FS+1d\n`;
    assert.equal(passes(activities).S, "2027-03-02T08:00 2027-03-02T16:00 / 2027-03-02T08:00 2027-03-02T16:00");
  });
});

describe("AC 54: a finish constraint", () => {
  test("pushes the early finish, and the early start moves back by the duration", () => {
    assert.equal(
      passes(`A "Three days" 3d\n    constraint finish-on-or-after 2027-03-10\n`).A,
      "2027-03-08T08:00 2027-03-10T16:00 / 2027-03-08T08:00 2027-03-10T16:00",
    );
  });
});
