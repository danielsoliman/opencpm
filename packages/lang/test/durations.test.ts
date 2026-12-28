import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { PROJECT, calculatedOf, withBasics } from "./helpers/project.ts";

const DATA_DATE_MON_MAR_15 = PROJECT.replace("data-date 2027-03-01", "data-date 2027-03-15");
const TEN_HOUR_DAYS = `calendar tens "Four tens"\n    hours-per-day 10\n    mon-thu 07:00-17:00\n`;

function durationsOf(activity: string) {
  const calculated = calculatedOf(withBasics({ "project.cpm": DATA_DATE_MON_MAR_15, "calendars/tens.cpm": TEN_HOUR_DAYS, "activities.cpm": activity }));
  const result = calculated.activities.find(({ id }) => id === "A");
  assert.ok(result && result.result !== "not-calculated");
  return result.durations;
}

describe("criterion 15: durations", () => {
  test("not started: Planned, Remaining and At Completion are the duration on the first line, and nothing is actual or complete", () => {
    assert.deepEqual(durationsOf(`A "Pour" 5d\n`), { plannedHours: 40, remainingHours: 40, actualHours: 0, atCompletionHours: 40, durationPercentComplete: 0 });
  });

  test("in progress: Actual runs from the actual start to the data date, and At Completion is Actual + Remaining", () => {
    assert.deepEqual(durationsOf(`A "Pour" 15d\n    progress started 2027-03-03 remaining 5d\n`), {
      plannedHours: 120,
      remainingHours: 40,
      actualHours: 64,
      atCompletionHours: 104,
      durationPercentComplete: 66.67,
    });
  });

  test("complete: nothing remains, and Actual and At Completion run from the actual start to the actual finish", () => {
    assert.deepEqual(durationsOf(`A "Pour" 5d\n    progress complete 2027-03-01 2027-03-03\n`), {
      plannedHours: 40,
      remainingHours: 0,
      actualHours: 24,
      atCompletionHours: 24,
      durationPercentComplete: 100,
    });
  });

  test("work hours are counted on the activity's own calendar", () => {
    assert.deepEqual(durationsOf(`A "Pour" 5d\n    calendar tens\n    progress started 2027-03-08 remaining 1d\n`), {
      plannedHours: 50,
      remainingHours: 10,
      actualHours: 40,
      atCompletionHours: 50,
      durationPercentComplete: 80,
    });
  });

  test("percent complete rounds halfway up: 78.875 is 78.88", () => {
    assert.equal(durationsOf(`A "Pour" 5d\n    progress started 2027-03-08 remaining 1d27m\n`)?.durationPercentComplete, 78.88);
  });

  test("percent complete is 0 when more remains than was planned", () => {
    assert.equal(durationsOf(`A "Pour" 5d\n    progress started 2027-03-08 remaining 8d\n`)?.durationPercentComplete, 0);
  });

  test("with a planned duration of 0, percent complete is 100 when nothing remains and 0 when something does", () => {
    const planned0 = (remaining: string) => durationsOf(`A "Pour" 0d\n    progress started 2027-03-08 remaining ${remaining}\n`)?.durationPercentComplete;
    assert.deepEqual([planned0("0d"), planned0("2d")], [100, 0]);
  });

  test("an activity that starts after the data date has no Actual yet", () => {
    assert.deepEqual(durationsOf(`A "Pour" 5d\n    progress started 2027-03-17 remaining 4d\n`), {
      plannedHours: 40,
      remainingHours: 32,
      actualHours: 0,
      atCompletionHours: 32,
      durationPercentComplete: 20,
    });
  });

  test("a milestone's durations are 0, and its percent complete is 0, or 100 once complete", () => {
    const none = { plannedHours: 0, remainingHours: 0, actualHours: 0, atCompletionHours: 0 };
    assert.deepEqual(durationsOf(`A "Start" milestone start\n`), { ...none, durationPercentComplete: 0 });
    assert.deepEqual(durationsOf(`A "Start" milestone start\n    progress complete 2027-03-01\n`), { ...none, durationPercentComplete: 100 });
  });

  test("an As Late As Possible activity, which shows late dates only, has its durations", () => {
    const pour = `A "Pour" 15d\n    progress started 2027-03-03 remaining 5d\n`;
    assert.deepEqual(durationsOf(`${pour}    constraint as-late-as-possible\n`), durationsOf(pour));
  });

  test("a level of effort has none, complete or not", () => {
    assert.equal(durationsOf(`A "Supervision" level-of-effort\n    progress complete 2027-03-01 2027-03-05\n`), undefined);
    const { activities } = calculatedOf(withBasics({ "activities.cpm": `A "Supervision" level-of-effort\n` }));
    assert.deepEqual(activities, [{ id: "A", result: "not-calculated" }]);
  });
});
