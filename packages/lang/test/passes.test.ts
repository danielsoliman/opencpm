import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { forwardPass } from "../src/compiler/forward.ts";
import { buildGraph } from "../src/compiler/graph.ts";
import { localDateTimeFromMinutes } from "../src/schema/time.ts";
import { scheduleOf, withBasics, type Files } from "./helpers/project.ts";

const TWO_SHIFTS = `calendar shifts "Two shifts"\n    hours-per-day 8\n    mon-fri 08:00-12:00 13:00-17:00\n`;
const SEVEN_DAY = `calendar 7day "Seven"\n    hours-per-day 8\n    mon-sun 08:00-16:00\n`;

function early(activities: string, extra: Files = {}): Record<string, string> {
  const graph = buildGraph(scheduleOf(withBasics({ ...extra, "activities.batten": activities })), new Map());
  const dates = forwardPass(graph);
  return Object.fromEntries(
    graph.nodes.map((node, i) => {
      const d = dates[i];
      return [node.activity.id, d ? `${localDateTimeFromMinutes(d.start)} ${localDateTimeFromMinutes(d.finish)}` : "none"];
    }),
  );
}

describe("AC 41 to AC 44 as schedules: early dates", () => {
  test("AC 41: a 1d activity from Monday 08:00 finishes Monday 16:00, and its FS successor starts Tuesday 08:00", () => {
    assert.deepEqual(early(`A "Pour" 1d\n\nB "Strip" 1d\n    preds A FS\n`), {
      A: "2027-03-01T08:00 2027-03-01T16:00",
      B: "2027-03-02T08:00 2027-03-02T16:00",
    });
  });

  test("AC 42: on two shifts, 4h finishes 12:00, 5h finishes 14:00, and the 4h activity's FS successor starts 13:00", () => {
    const activities = `A "Four hours" 4h\n    calendar shifts\n\nC "Five hours" 5h\n    calendar shifts\n\nB "After" 1h\n    preds A FS\n    calendar shifts\n`;
    assert.deepEqual(early(activities, { "calendars/shifts.batten": TWO_SHIFTS }), {
      A: "2027-03-01T08:00 2027-03-01T12:00",
      C: "2027-03-01T08:00 2027-03-01T14:00",
      B: "2027-03-01T13:00 2027-03-01T14:00",
    });
  });

  test("AC 43: a holiday moves a 5-day finish one workday later", () => {
    const calendar = `calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    holiday 2027-03-03\n`;
    assert.deepEqual(early(`A "Five days" 5d\n`, { "calendars/5day.batten": calendar }), { A: "2027-03-01T08:00 2027-03-08T16:00" });
  });

  test("AC 43: a work day on a Saturday moves a 5-day finish one workday earlier", () => {
    const calendar = `calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    work 2027-03-06 08:00-16:00\n`;
    const activities = `A "Five days" 5d\n    constraint start-on-or-after 2027-03-04\n`;
    assert.deepEqual(early(activities), { A: "2027-03-04T08:00 2027-03-10T16:00" });
    assert.deepEqual(early(activities, { "calendars/5day.batten": calendar }), { A: "2027-03-04T08:00 2027-03-09T16:00" });
  });

  test("AC 44: FS from a Monday 16:00 finish puts a start milestone at Tuesday 08:00 and a finish milestone at Monday 16:00", () => {
    const activities = `A "Pour" 1d\n\nMS "Start" milestone start\n    preds A FS\n\nMF "Finish" milestone finish\n    preds A FS\n`;
    assert.deepEqual(early(activities), {
      A: "2027-03-01T08:00 2027-03-01T16:00",
      MS: "2027-03-02T08:00 2027-03-02T08:00",
      MF: "2027-03-01T16:00 2027-03-01T16:00",
    });
  });

  test("AC 44: a finish milestone FF-linked to a 7-day predecessor finishing Sunday 16:00 sits at Monday 08:00", () => {
    const activities = `P "Seven days" 7d\n    calendar 7day\n\nMF "Finish" milestone finish\n    preds P FF\n`;
    assert.deepEqual(early(activities, { "calendars/7day.batten": SEVEN_DAY }), {
      P: "2027-03-01T08:00 2027-03-07T16:00",
      MF: "2027-03-08T08:00 2027-03-08T08:00",
    });
  });

  test("AC 44: a zero-duration activity's early dates are at 08:00", () => {
    assert.deepEqual(early(`A "Pour" 1d\n\nZ "Zero" 0d\n    preds A FS\n`).Z, "2027-03-02T08:00 2027-03-02T08:00");
  });

  test("AC 44: an SF bound at Tuesday 08:00 sets the early finish at Tuesday 08:00", () => {
    const activities = `P "Later" 1d\n    constraint start-on-or-after 2027-03-02\n\nS "Before it" 1d\n    preds P SF\n`;
    assert.deepEqual(early(activities).S, "2027-03-01T08:00 2027-03-02T08:00");
  });

  test("AC 44: finish-on-or-after Monday 08:00 on a 5d activity gives an early finish of Friday 16:00", () => {
    assert.deepEqual(early(`A "Five days" 5d\n    constraint finish-on-or-after 2027-03-15 08:00\n`).A, "2027-03-08T08:00 2027-03-12T16:00");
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

  test("early dates", () => {
    assert.deepEqual(early(`${activities}\n`), {
      P: "2027-03-03T08:00 2027-03-04T16:00",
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
    });
  });
});

describe("AC 48: each dated constraint's effect on early dates, on activities with no successors", () => {
  test("start constraints push the start; on-or-before constraints don't move early dates; finish constraints push the finish", () => {
    const activities = [
      `SO "start-on" 1d\n    constraint start-on 2027-03-03`,
      `SA "start-on-or-after" 1d\n    constraint start-on-or-after 2027-03-03`,
      `SB "start-on-or-before" 1d\n    constraint start-on-or-before 2027-03-03`,
      `FO "finish-on" 1d\n    constraint finish-on 2027-03-05`,
      `FA "finish-on-or-after" 1d\n    constraint finish-on-or-after 2027-03-05`,
      `FB "finish-on-or-before" 1d\n    constraint finish-on-or-before 2027-03-05`,
    ].join("\n\n");
    assert.deepEqual(early(`${activities}\n`), {
      SO: "2027-03-03T08:00 2027-03-03T16:00",
      SA: "2027-03-03T08:00 2027-03-03T16:00",
      SB: "2027-03-01T08:00 2027-03-01T16:00",
      FO: "2027-03-05T08:00 2027-03-05T16:00",
      FA: "2027-03-05T08:00 2027-03-05T16:00",
      FB: "2027-03-01T08:00 2027-03-01T16:00",
    });
  });

  test("a start constraint doesn't move an in-progress activity", () => {
    const activities = `A "Started" 3d\n    constraint start-on-or-after 2027-03-03\n    progress started 2027-02-22 remaining 2d\n`;
    assert.deepEqual(early(activities).A, "2027-03-01T08:00 2027-03-02T16:00");
  });
});

describe("AC 50: the data date", () => {
  test("a not-started activity with no predecessors, or with predecessors finished before the data date, starts at the data date", () => {
    const activities = `A "Alone" 1d\n\nP "Done" 3d\n    progress complete 2027-02-15 2027-02-19\n\nB "After done" 1d\n    preds P FS\n`;
    assert.deepEqual(early(activities), { A: "2027-03-01T08:00 2027-03-01T16:00", P: "none", B: "2027-03-01T08:00 2027-03-01T16:00" });
  });
});

describe("AC 51: Progress Override", () => {
  test("FF into an in-progress activity pushes its early finish, and early start is early finish minus remaining", () => {
    const activities = `P "Unfinished" 3d\n\nS "Started" 4d\n    preds P FF\n    progress started 2027-02-22 remaining 2d\n`;
    assert.deepEqual(early(activities), { P: "2027-03-01T08:00 2027-03-03T16:00", S: "2027-03-02T08:00 2027-03-03T16:00" });
  });

  test("FS into an in-progress activity is moot", () => {
    const activities = `P "Unfinished" 3d\n\nS "Started" 4d\n    preds P FS\n    progress started 2027-02-22 remaining 2d\n`;
    assert.deepEqual(early(activities).S, "2027-03-01T08:00 2027-03-02T16:00");
  });

  test("relationships into a complete activity are moot: it has no early dates", () => {
    const activities = `P "Unfinished" 3d\n\nS "Done" 2d\n    preds P FS\n    progress complete 2027-02-15 2027-02-16\n`;
    assert.equal(early(activities).S, "none");
  });
});

describe("AC 52: SS from an in-progress predecessor", () => {
  test("uses the remaining lag, never below 0", () => {
    const activities = `P "Started" 5d\n    progress started 2027-02-25 remaining 3d\n\nS3 "SS+3d" 1d\n    preds P SS+3d\n\nS1 "SS+1d" 1d\n    preds P SS+1d\n`;
    assert.deepEqual(early(activities), {
      P: "2027-03-01T08:00 2027-03-03T16:00",
      S3: "2027-03-02T08:00 2027-03-02T16:00",
      S1: "2027-03-01T08:00 2027-03-01T16:00",
    });
  });
});

describe("AC 53: complete activities", () => {
  test("successors use the actual dates", () => {
    const activities = `P "Done" 3d\n    progress complete 2027-02-15 2027-02-26\n\nS "After" 1d\n    preds P FS+2d\n`;
    assert.deepEqual(early(activities).S, "2027-03-03T08:00 2027-03-03T16:00");
  });

  test("an actual finish after the data date counts as the data date", () => {
    const activities = `P "Done late" 3d\n    progress complete 2027-02-24 2027-03-03\n\nS "After" 1d\n    preds P FS+1d\n`;
    assert.deepEqual(early(activities).S, "2027-03-02T08:00 2027-03-02T16:00");
  });
});

describe("AC 54: a finish constraint", () => {
  test("pushes the early finish, and the early start moves back by the duration", () => {
    assert.deepEqual(early(`A "Three days" 3d\n    constraint finish-on-or-after 2027-03-10\n`).A, "2027-03-08T08:00 2027-03-10T16:00");
  });
});
