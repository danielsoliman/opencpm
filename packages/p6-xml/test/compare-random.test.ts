import { test } from "node:test";
import assert from "node:assert/strict";
import { durationMinutesSchema, expectedFinishOf, localDateTimeFromMinutes, momentFrom, type Schedule } from "@opencpm/lang";
import { checkEvery, randomNamedSchedule, textOf } from "../../lang/test/helpers/randomNamedSchedule.ts";
import { compareWithP6, type P6Comparison } from "../src/compare/compareWithP6.ts";
import { randomScheduleWithLevelsOfEffort } from "../../lang/test/helpers/randomSchedule.ts";
import { edited, p6Dates, resultOf, withoutLinksBetweenLevelsOfEffort, withStored } from "./p6Dates.ts";

const SCHEDULES = 2000;
const EIGHT_HOURS = 480;

const calculable = randomNamedSchedule.filter(({ project: { options } }) => options.outOfSequence !== "actual-dates" && options.ssLagFrom === "early-start");

const hasNoExpectedFinish = ({ progress }: Schedule["activities"][number]) => !("expectedFinish" in progress);

const notStartedWithDuration = (schedule: Schedule) =>
  schedule.activities.flatMap((activity) => (activity.kind === "activity" && activity.progress.status === "not-started" && hasNoExpectedFinish(activity) && activity.duration > 0 ? [activity] : []));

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
      const comparisons = compareWithP6({ schedule: longer, activities: p6Dates(schedule) });
      assert.deepEqual(resultOf(comparisons, id, "stale").conflicts, [{ kind: "duration", scheduleMinutes, p6Minutes: duration }], textOf(schedule));
      assert.deepEqual(comparisons.filter((comparison) => comparison.id !== id && comparison.result !== "matches" && comparison.result !== "not-compared"), [], textOf(schedule));
    },
  );
});

const openWithExpectedFinish = (schedule: Schedule) => schedule.activities.flatMap((activity) => (expectedFinishOf(activity) === undefined ? [] : [activity]));

const WEEK = 7 * 1440;

test(`in ${SCHEDULES} more, an expected finish moved a week later after the calculation blames only that activity`, async () => {
  let stale = 0;
  await checkEvery(
    calculable.filter((schedule) => openWithExpectedFinish(schedule).length > 0),
    SCHEDULES,
    (schedule) => {
      const [{ id }] = openWithExpectedFinish(schedule) as [Schedule["activities"][number]];
      const later = edited(schedule, id, (activity) => {
        const date = expectedFinishOf(activity)!;
        return { ...activity, progress: { ...activity.progress, expectedFinish: localDateTimeFromMinutes(momentFrom(date) + WEEK) } } as typeof activity;
      });
      const comparisons = compareWithP6({ schedule: later, activities: p6Dates(schedule) });
      const own = comparisons.find((comparison) => comparison.id === id)!;
      const others = new Set<P6Comparison["result"]>(["matches", "not-compared"]);
      if (own.result === "stale") {
        stale += 1;
        assert.deepEqual(own.conflicts, [{ kind: "expected-finish", expectedFinish: expectedFinishOf(later.activities.find((activity) => activity.id === id)!) }], textOf(schedule));
      }
      if (own.result === "unexplained") others.add("thrown-off");
      assert.deepEqual(comparisons.filter((comparison) => comparison.id !== id && !others.has(comparison.result)), [], textOf(schedule));
    },
  );
  assert.ok(stale > SCHEDULES / 4);
});

const unlinkedLevelsOfEffort = randomScheduleWithLevelsOfEffort.map(withoutLinksBetweenLevelsOfEffort);

const levelsOfEffort = (schedule: Schedule, comparisons: readonly P6Comparison[]) => {
  const ids = new Set(schedule.activities.filter(({ kind }) => kind === "level-of-effort").map(({ id }) => id));
  return { own: comparisons.filter(({ id }) => ids.has(id)), others: comparisons.filter(({ id }) => !ids.has(id)) };
};

const comparedOnes = (comparisons: readonly P6Comparison[]) => comparisons.filter(({ result }) => result !== "not-compared");

test(`in ${SCHEDULES} full of levels of effort, every compared one matches, and still does with a linked activity made 8 hours longer`, async () => {
  let matches = 0;
  let lengthened = 0;
  await checkEvery(unlinkedLevelsOfEffort, SCHEDULES, (schedule) => {
    const records = p6Dates(schedule);
    const { own } = levelsOfEffort(schedule, compareWithP6({ schedule, activities: records }));
    assert.deepEqual(comparedOnes(own).filter(({ result }) => result !== "matches"), [], textOf(schedule));
    matches += comparedOnes(own).length;
    const levelOfEffortIds = new Set<string>(comparedOnes(own).map(({ id }) => id));
    const linked = new Set<string>(schedule.activities.flatMap(({ id, predecessors }) => predecessors.flatMap((link) => (levelOfEffortIds.has(id) ? [link.id] : levelOfEffortIds.has(link.id) ? [id] : []))));
    const changed = notStartedWithDuration(schedule).find(({ id }) => linked.has(id));
    if (!changed) return;
    lengthened += 1;
    const longer = edited(schedule, changed.id, (activity) => ({ ...activity, duration: durationMinutesSchema.parse(changed.duration + EIGHT_HOURS) }));
    assert.deepEqual(levelsOfEffort(schedule, compareWithP6({ schedule: longer, activities: records })).own, own, textOf(schedule));
  });
  assert.ok(matches > SCHEDULES);
  assert.ok(lengthened > SCHEDULES / 8);
});

test(`in ${SCHEDULES} more, wrong P6 dates on every level of effort make each compared one unexplained and change no other activity's result`, async () => {
  const WRONG = { earlyStart: "1999-01-04T08:00", earlyFinish: "2099-01-02T17:00", lateStart: "1999-01-04T08:00", lateFinish: "2099-01-02T17:00" };
  let unexplained = 0;
  await checkEvery(unlinkedLevelsOfEffort, SCHEDULES, (schedule) => {
    const records = p6Dates(schedule);
    const right = levelsOfEffort(schedule, compareWithP6({ schedule, activities: records }));
    const wrong = right.own.reduce((records, { id }) => withStored(records, id, WRONG), records);
    const { own, others } = levelsOfEffort(schedule, compareWithP6({ schedule, activities: wrong }));
    assert.deepEqual(others, right.others, textOf(schedule));
    assert.deepEqual(comparedOnes(own).filter((comparison) => comparison.result !== "unexplained" || comparison.throwsOff.length > 0), [], textOf(schedule));
    unexplained += comparedOnes(own).length;
  });
  assert.ok(unexplained > SCHEDULES);
});
