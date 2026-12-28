import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import { calculate, calculateUnchecked } from "./helpers/calculate.ts";
import { buildGraph } from "../src/compiler/graph.ts";
import type { Calculated } from "../src/schema/calculated.ts";
import { projectChecks } from "../src/schema/projectChecks.ts";
import type { Activity, Schedule } from "../src/schema/schedule.ts";
import { localDateTimeFromMinutes, minutesFromEpoch } from "../src/schema/time.ts";
import { sameCalculated } from "../testkit/index.ts";
import { writeProject } from "../src/writer/writeProject.ts";
import { brokenRules } from "./helpers/calculationRules.ts";
import { randomSchedule, randomScheduleWithExpectedFinishes, randomScheduleWithLoops, shuffled } from "./helpers/randomSchedule.ts";

const SCHEDULES = { numRuns: 2000 };

const textOf = (schedule: Schedule) =>
  writeProject(schedule)
    .map(({ path, source }) => `${path}\n${source}`)
    .join("\n");

const RANDOM_LOGIC = [
  ["random logic", randomSchedule],
  ["random logic with expected finishes", randomScheduleWithExpectedFinishes],
] as const;

for (const [logic, schedules] of RANDOM_LOGIC) {
  describe(`the calculation's rules, on ${logic}`, () => {
    test("every date is allowed by the logic and held by something, so early dates are the earliest possible and late dates the latest", async () => {
      await fc.assert(
        fc.property(schedules, (schedule) => {
          const broken = brokenRules(schedule, calculateUnchecked(schedule));
          assert.deepEqual(broken, [], `${broken.join("\n")}\n\n${textOf(schedule)}`);
        }),
        SCHEDULES,
      );
    });

    test("the order activities, calendars and predecessors are listed in doesn't change the result", async () => {
      await fc.assert(
        fc.property(schedules.chain((schedule) => fc.tuple(fc.constant(schedule), shuffled(schedule))), ([schedule, reordered]) => {
          assert.ok(sameCalculated(calculate(schedule), calculate(reordered)), textOf(schedule));
        }),
        SCHEDULES,
      );
    });
  });
}

test("the random expected finishes include, for each kind of activity, some that leave nothing remaining, some that are met, and some that logic holds past the date", async () => {
  const seen = {
    "in-progress": { usedUp: 0, onTheDate: 0, pushedPast: 0 },
    "not-started": { usedUp: 0, onTheDate: 0, pushedPast: 0 },
    milestone: { onTheDate: 0, pushedPast: 0 },
  };
  for (const schedule of await fc.sample(randomScheduleWithExpectedFinishes, { numRuns: 1000, seed: 25 })) {
    const results = new Map(calculate(schedule).activities.map((result) => [result.id, result]));
    for (const { id, kind, progress } of schedule.activities) {
      const result = results.get(id);
      if (progress.status === "complete" || !("expectedFinish" in progress) || result?.result !== "scheduled") continue;
      const outcome = result.drivenBy.some((driver) => driver.kind === "expected-finish") ? "onTheDate" : "pushedPast";
      if (kind === "milestone") seen.milestone[outcome] += 1;
      else seen[progress.status][result.durations.remainingHours === 0 ? "usedUp" : outcome] += 1;
    }
  }
  assert.ok(Object.values(seen).every((counts) => Object.values(counts).every((count) => count >= 10)), JSON.stringify(seen));
});

const DATE_FIELDS = ["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const;

type Move = { activity: number; field: (typeof DATE_FIELDS)[number]; minutes: number };

const move: fc.Arbitrary<Move> = fc.record({ activity: fc.nat(), field: fc.constantFrom(...DATE_FIELDS), minutes: fc.constantFrom(-7 * 1440, -1440, -30, 30, 1440, 7 * 1440) });

function withOneDateMoved(calculated: Calculated, { activity, field, minutes }: Move): Calculated {
  const scheduled = calculated.activities.filter((result) => result.result === "scheduled");
  fc.pre(scheduled.length > 0);
  const chosen = scheduled[activity % scheduled.length]!;
  const moved = { ...chosen, [field]: localDateTimeFromMinutes(minutesFromEpoch(chosen[field]) + minutes) };
  return { ...calculated, activities: calculated.activities.map((result) => (result === chosen ? moved : result)) };
}

for (const [logic, schedules] of RANDOM_LOGIC) {
  test(`moving any one early or late date breaks a rule, on ${logic}`, async () => {
    await fc.assert(
      fc.property(schedules, move, (schedule, move) => {
        const moved = withOneDateMoved(calculate(schedule), move);
        assert.notDeepEqual(brokenRules(schedule, moved), [], `${JSON.stringify(moved.activities, null, 1)}\n\n${textOf(schedule)}`);
      }),
      SCHEDULES,
    );
  });
}

const LOGIC_LOOP = "C0604";

function loopsNamed(schedule: Schedule): string[][] {
  return projectChecks(schedule)
    .filter(({ code }) => code === LOGIC_LOOP)
    .map(({ message }) => message.replace("Logic loop through ", "").split(", "));
}

function onlyActivities(schedule: Schedule, keep: (activity: Activity) => boolean): Schedule {
  const activities = schedule.activities.filter(keep);
  const kept = new Set(activities.map(({ id }) => id));
  return { ...schedule, activities: activities.map((activity) => ({ ...activity, predecessors: activity.predecessors.filter(({ id }) => kept.has(id)) })) };
}

function everythingBefore(schedule: Schedule, id: string): ReadonlySet<string> {
  const predecessorsOf = new Map<string, string[]>(schedule.activities.map((activity) => [activity.id, activity.predecessors.map((link) => link.id)]));
  const before = new Set<string>(predecessorsOf.get(id));
  for (const earlier of before) for (const predecessor of predecessorsOf.get(earlier)!) before.add(predecessor);
  return before;
}

const putInLogicOrder = (schedule: Schedule) => buildGraph(schedule, new Map());

describe("the two logic-loop finders agree, on random logic", () => {
  test("the forward pass's order fails on each loop the project check names, and on nothing else", async () => {
    await fc.assert(
      fc.property(randomScheduleWithLoops, (schedule) => {
        const loops = loopsNamed(schedule);
        const onALoop = new Set(loops.flat());
        for (const loop of loops) {
          assert.throws(() => putInLogicOrder(onlyActivities(schedule, ({ id }) => loop.includes(id))), /logic loop/, textOf(schedule));
          for (const id of loop) assert.deepEqual(loop.filter((other) => !everythingBefore(schedule, id).has(other)), [], textOf(schedule));
        }
        assert.doesNotThrow(() => putInLogicOrder(onlyActivities(schedule, ({ id }) => !onALoop.has(id))), textOf(schedule));
      }),
      SCHEDULES,
    );
  });

  test("logic without a loop is a loop to neither", async () => {
    await fc.assert(
      fc.property(randomSchedule, (schedule) => {
        assert.deepEqual(loopsNamed(schedule), []);
        assert.doesNotThrow(() => putInLogicOrder(schedule), textOf(schedule));
      }),
      SCHEDULES,
    );
  });
});
