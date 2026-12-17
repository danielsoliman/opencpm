import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { activityOf, calculatedOf, datesOf, scheduleOf, withBasics } from "./helpers/project.ts";

const projectWith = (lagCalendarLine: string) => `project "Clinic"
    id CLINIC
    start 2027-01-04
    data-date 2027-03-01
    calendar 5day
    out-of-sequence progress-override
${lagCalendarLine}`;

const FILES = {
  "calendars/4x10.cpm": `calendar 4x10 "Four tens"\n    hours-per-day 10\n    mon-thu 07:00-17:00\n`,
  "calendars/6day.cpm": `calendar 6day "Six days"\n    hours-per-day 8\n    mon-sat 09:00-17:00\n`,
  "activities.cpm": `P "On four tens" 1d\n    calendar 4x10\n\nS "On six days" 1d\n    preds P FS+2d\n    calendar 6day\n`,
};

const filesWith = (lagCalendarLine: string) => withBasics({ ...FILES, "project.cpm": projectWith(lagCalendarLine) });
const scheduleWith = (lagCalendarLine: string) => scheduleOf(filesWith(lagCalendarLine));
const datesWith = (lagCalendarLine: string) => datesOf(calculatedOf(filesWith(lagCalendarLine)));

const P_EARLY = "2027-03-01T07:00 2027-03-01T17:00";

const EXPECTED = {
  predecessor: {
    P: `${P_EARLY} / 2027-03-01T09:00 2027-03-02T09:00`,
    S: "2027-03-04T09:00 2027-03-04T17:00 / 2027-03-04T09:00 2027-03-04T17:00",
  },
  successor: {
    P: `${P_EARLY} / 2027-03-01T09:00 2027-03-02T09:00`,
    S: "2027-03-04T13:00 2027-03-05T13:00 / 2027-03-04T13:00 2027-03-05T13:00",
  },
  "24-hour": {
    P: `${P_EARLY} / 2027-03-01T07:00 2027-03-01T17:00`,
    S: "2027-03-02T13:00 2027-03-03T13:00 / 2027-03-02T13:00 2027-03-03T13:00",
  },
  "project-default": {
    P: `${P_EARLY} / 2027-03-01T08:00 2027-03-02T08:00`,
    S: "2027-03-04T12:00 2027-03-05T12:00 / 2027-03-04T12:00 2027-03-05T12:00",
  },
} as const;

describe("AC 47: lag calendars, from a predecessor on four tens finishing Monday 17:00 to a successor on six days", () => {
  for (const [option, expected] of Object.entries(EXPECTED)) {
    test(`lag-calendar ${option}`, () => {
      assert.deepEqual(datesWith(`    lag-calendar ${option}\n`), expected);
    });
  }

  test("with no lag-calendar line, the successor's calendar walks the lag", () => {
    assert.deepEqual(datesWith(""), EXPECTED.successor);
  });

  test("a 2d lag converts on the predecessor's hours-per-day under all four", () => {
    for (const option of Object.keys(EXPECTED)) {
      const lag = activityOf(scheduleWith(`    lag-calendar ${option}\n`), "S").predecessors[0]?.lag;
      assert.equal(lag, 2 * 10 * 60, option);
    }
  });
});
