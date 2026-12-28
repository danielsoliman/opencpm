import { test } from "node:test";
import assert from "node:assert/strict";
import { durationMinutesSchema, type Schedule } from "@opencpm/lang";
import { checkEvery, randomNamedSchedule, textOf } from "../../lang/test/helpers/randomNamedSchedule.ts";
import { compareWithP6 } from "../src/compare/compareWithP6.ts";
import { edited, p6Dates, resultOf } from "./p6Dates.ts";

const SCHEDULES = 2000;
const EIGHT_HOURS = 480;

const calculable = randomNamedSchedule.filter(({ project: { options } }) => options.outOfSequence !== "actual-dates" && options.ssLagFrom === "early-start");

const notStartedWithDuration = (schedule: Schedule) =>
  schedule.activities.flatMap((activity) => (activity.kind === "activity" && activity.progress.status === "not-started" && activity.duration > 0 ? [activity] : []));

test(`${SCHEDULES} random schedules, calculated and left alone, give only matches and not-compared`, async () => {
  let matches = 0;
  await checkEvery(calculable, SCHEDULES, (schedule) => {
    const comparisons = compareWithP6({ schedule, activities: p6Dates(schedule) });
    assert.deepEqual(comparisons.filter(({ result }) => result !== "matches" && result !== "not-compared"), [], textOf(schedule));
    matches += comparisons.filter(({ result }) => result === "matches").length;
  });
  assert.ok(matches > SCHEDULES);
});

test(`in ${SCHEDULES} more, an activity made 8 hours longer after the calculation is stale, with both durations right`, async () => {
  await checkEvery(
    calculable.filter((schedule) => notStartedWithDuration(schedule).length > 0),
    SCHEDULES,
    (schedule) => {
      const [{ id, duration }] = notStartedWithDuration(schedule) as [ReturnType<typeof notStartedWithDuration>[number]];
      const scheduleMinutes = durationMinutesSchema.parse(duration + EIGHT_HOURS);
      const longer = edited(schedule, id, (activity) => ({ ...activity, duration: scheduleMinutes }));
      const { conflicts } = resultOf(compareWithP6({ schedule: longer, activities: p6Dates(schedule) }), id, "stale");
      assert.deepEqual(conflicts.filter(({ kind }) => kind === "duration"), [{ kind: "duration", scheduleMinutes, p6Minutes: duration }], textOf(schedule));
    },
  );
});
