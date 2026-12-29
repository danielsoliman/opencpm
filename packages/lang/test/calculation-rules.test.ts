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
import { PROJECT, calculatedOf, withBasics } from "./helpers/project.ts";
import { randomSchedule, randomScheduleWithExpectedFinishes, randomScheduleWithLevelsOfEffort, randomScheduleWithLoops, shuffled } from "./helpers/randomSchedule.ts";

const SCHEDULES = { numRuns: 2000 };

const textOf = (schedule: Schedule) =>
  writeProject(schedule)
    .map(({ path, source }) => `${path}\n${source}`)
    .join("\n");

const RANDOM_LOGIC = [
  ["random logic", randomSchedule],
  ["random logic with expected finishes", randomScheduleWithExpectedFinishes],
  ["random logic with many levels of effort", randomScheduleWithLevelsOfEffort],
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

const inSample = (count: number) => fc.sample(randomScheduleWithLevelsOfEffort, { numRuns: count, seed: 223 });

test("the random levels of effort include every status, everything that can set an end, and ones linked to each other, in both out-of-sequence settings", async () => {
  const seen = new Map<string, number>();
  const expected = ["progress-override", "retained-logic"].flatMap((setting) => [
    ...["not-started", "in-progress", "complete", "not-calculated", "linked to another"].map((kind) => `${setting} ${kind}`),
    ...["predecessor", "successor", "typed", "data-date"].map((kind) => `${setting} start set by ${kind}`),
    ...["predecessor", "successor", "typed", "own-start"].map((kind) => `${setting} finish set by ${kind}`),
  ]);
  const count = (name: string) => seen.set(name, (seen.get(name) ?? 0) + 1);
  for (const schedule of await inSample(500)) {
    const setting = schedule.project.options.outOfSequence;
    const results = new Map(calculate(schedule).activities.map((result) => [result.id, result]));
    for (const { id, kind, predecessors } of schedule.activities) {
      const result = results.get(id)!;
      if (kind !== "level-of-effort") continue;
      if (result.result !== "level-of-effort") {
        count(`${setting} ${result.result}`);
        continue;
      }
      count(`${setting} ${result.status}`);
      if (predecessors.some((link) => results.get(link.id)!.result === "level-of-effort")) count(`${setting} linked to another`);
      for (const setBy of new Set(result.startSetBy.map((entry) => entry.kind))) count(`${setting} start set by ${setBy}`);
      for (const setBy of new Set(result.finishSetBy.map((entry) => entry.kind))) count(`${setting} finish set by ${setBy}`);
    }
  }
  assert.deepEqual(expected.filter((name) => (seen.get(name) ?? 0) < 10), [], JSON.stringify([...seen]));
});

const withoutLevelsOfEffort = (schedule: Schedule) => onlyActivities(schedule, ({ kind }) => kind !== "level-of-effort");

function becomesAnOpenEnd({ activities, project }: Schedule): boolean {
  const levelsOfEffort = new Set<string>(activities.flatMap(({ id, kind }) => (kind === "level-of-effort" ? [id] : [])));
  const linksFrom = (from: (id: string) => boolean) => new Set<string>(activities.filter(({ id }) => from(id)).flatMap(({ predecessors }) => predecessors.map(({ id }) => id)));
  const beforeWork = linksFrom((id) => !levelsOfEffort.has(id));
  const beforeLevelsOfEffort = linksFrom((id) => levelsOfEffort.has(id));
  return project.options.openEndsCritical && activities.some(({ id, kind }) => kind !== "level-of-effort" && beforeLevelsOfEffort.has(id) && !beforeWork.has(id));
}

const ofOtherWork = ({ activities, project, criticalPath }: Calculated, schedule: Schedule) => {
  const kinds = new Map(schedule.activities.map(({ id, kind }) => [id, kind]));
  return { activities: activities.filter(({ id }) => kinds.get(id) !== "level-of-effort"), project, criticalPath };
};

test("AC 11: removing every level of effort changes no other activity's result, and neither the project finish nor the critical path", async () => {
  await fc.assert(
    fc.property(randomScheduleWithLevelsOfEffort, (schedule) => {
      fc.pre(!becomesAnOpenEnd(schedule));
      const without = withoutLevelsOfEffort(schedule);
      assert.deepEqual(ofOtherWork(calculate(schedule), schedule), ofOtherWork(calculate(without), without), textOf(schedule));
    }),
    SCHEDULES,
  );
});

test("AC 11: with open-ends-critical yes, an activity whose only successor is a level of effort isn't an open end, and becomes one without it", () => {
  const open = (levelOfEffort: string) => {
    const project = `${PROJECT}    open-ends-critical yes\n`;
    const { activities } = calculatedOf(withBasics({ "project.cpm": project, "a.cpm": `A "Short" 5d\n\nZ "Long" 20d\n${levelOfEffort}` }));
    const result = activities.find(({ id }) => id === "A");
    assert.ok(result?.result === "scheduled");
    return [result.lateFinish, result.critical];
  };
  assert.deepEqual(open(`\nL "Crane" level-of-effort\n    preds A SS, A FF\n`), ["2027-03-26T16:00", false]);
  assert.deepEqual(open(""), ["2027-03-05T16:00", true]);
});

const DATE_FIELDS = ["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const;

type Move = { activity: number; field: (typeof DATE_FIELDS)[number]; minutes: number };

const move: fc.Arbitrary<Move> = fc.record({ activity: fc.nat(), field: fc.constantFrom(...DATE_FIELDS), minutes: fc.constantFrom(-7 * 1440, -1440, -30, 30, 1440, 7 * 1440) });

function withOneDateMoved(calculated: Calculated, { activity, field, minutes }: Move): Calculated {
  const withDates = calculated.activities.filter((result) => "earlyStart" in result);
  fc.pre(withDates.length > 0);
  const chosen = withDates[activity % withDates.length]!;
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
