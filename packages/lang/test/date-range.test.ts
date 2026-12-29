import { describe, test } from "node:test";
import assert from "node:assert/strict";
import * as fc from "fast-check";
import { calculatedSchema, type Calculated } from "../src/schema/calculated.ts";
import type { DurationMinutes, LagMinutes } from "../src/schema/workTime.ts";
import type { Activity, Schedule } from "../src/schema/schedule.ts";
import { sameCalculated } from "../testkit/index.ts";
import { calculate } from "./helpers/calculate.ts";
import { calculatedOf, datesOf, PROJECT, withBasics, type Files } from "./helpers/project.ts";
import { randomSchedule, shuffled } from "./helpers/randomSchedule.ts";

const OUT_OF_RANGE = "C0803";
const ROUND_THE_CLOCK = { "calendars/5day.cpm": `calendar 5day "Round the clock"\n    hours-per-day 24\n    mon-sun 00:00-24:00\n` };
const FINISH_BY = { "project.cpm": `${PROJECT}    finish-by 2027-06-01\n` };
const RETAINED_LOGIC = { "project.cpm": PROJECT.replace("progress-override", "retained-logic") };

const calculated = (activities: string, extra: Files = {}) => calculatedOf(withBasics({ ...extra, "activities.cpm": activities }));

const pastLast = (id: string) => `The calculation runs past the year 9999 at ${id}: check its duration, lags, calendar and constraint`;
const beforeFirst = (id: string) => `The calculation runs back before the year 0000 at ${id}: check its duration, its constraint, the lags to its successors and the project's finish-by`;

function assertStopped({ calculated, project, activities, wbs, codes, criticalPath, diagnostics }: Calculated, expected: { line: number; message: string }[]) {
  assert.deepEqual(
    diagnostics,
    expected.map(({ line, message }) => ({ code: OUT_OF_RANGE, where: { file: "activities.cpm", line }, message })),
  );
  assert.deepEqual({ calculated, finish: project.finish, activities, wbs, codes, criticalPath }, { calculated: false, finish: undefined, activities: [], wbs: [], codes: [], criticalPath: [] });
}

describe("dates past the year 9999 stop the calculation, naming the activity that first passes it", () => {
  const cases: [string, string, Files, { line: number; id: string }][] = [
    ["a duration with too many zeros", `A "Long" 2090000d\n\nB "After" 1d\n    preds A FS\n`, {}, { line: 1, id: "A" }],
    ["a lag with too many zeros", `A "Short" 5d\n\nB "Later" 5d\n    preds A FS+2090000d\n\nC "After" 1d\n    preds B FS\n`, {}, { line: 3, id: "B" }],
    ["a constraint in the last days of 9999", `A "Edge" 5d\n    constraint start-on-or-after 9999-12-30\n`, {}, { line: 1, id: "A" }],
    [
      "a holiday on the last day of 9999",
      `A "Edge" 1d\n    constraint start-on-or-after 9999-12-31\n`,
      { "calendars/5day.cpm": `calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    holiday 9999-12-31\n` },
      { line: 1, id: "A" },
    ],
    ["a finish at the last midnight of 9999", `A "Edge" 8h\n    constraint start-on-or-after 9999-12-31 16:00\n`, ROUND_THE_CLOCK, { line: 1, id: "A" }],
    ["an As Late As Possible activity", `A "Alap" 2090000d\n    constraint as-late-as-possible\n`, {}, { line: 1, id: "A" }],
    ["the remaining duration of a started activity", `A "Started" 5d\n    progress started 2027-02-22 remaining 2090000d\n`, {}, { line: 1, id: "A" }],
  ];
  for (const [name, activities, extra, { line, id }] of cases) {
    test(name, () => assertStopped(calculated(activities, extra), [{ line, message: pastLast(id) }]));
  }

  test("two activities that pass it on their own are both named", () => {
    const c = calculated(`A "Long" 2090000d\n\nB "Fine" 1d\n\nC "Also long" 2090000d\n    preds B FS\n\nD "After both" 1d\n    preds A FS, C FS\n`);
    assertStopped(c, [{ line: 1, message: pastLast("A") }, { line: 5, message: pastLast("C") }]);
  });

  test("a chain too long for the calendar to count stops at its first activity", () => {
    const chain = Array.from({ length: 12 }, (_, i) => `A${i} "Endless" 9000000000000000m\n${i === 0 ? "" : `    preds A${i - 1} FS\n`}`).join("\n");
    assertStopped(calculated(chain), [{ line: 1, message: pastLast("A0") }]);
  });

  test("the last minute of 9999 still calculates", () => {
    const c = calculated(`A "Edge" 7h59m\n    constraint start-on-or-after 9999-12-31 16:00\n`, ROUND_THE_CLOCK);
    assert.equal(datesOf(c).A, "9999-12-31T16:00 9999-12-31T23:59 / 9999-12-31T16:00 9999-12-31T23:59");
  });
});

describe("AC 17: a level of effort outside the years 0000 to 9999 stops the calculation", () => {
  const pastLastByLags = (id: string) => `The calculation runs past the year 9999 at ${id}: check the lags on its relationships`;
  const beforeFirstByLags = (id: string) => `The calculation runs back before the year 0000 at ${id}: check the lags on its relationships and the project's finish-by`;

  test("pushed past the year 9999 by a lag, on either end, it's named, and one linked after it isn't", () => {
    for (const relationship of ["A FF+2090000d", "A SS+2090000d"]) {
      const c = calculated(`A "Work" 5d\n\nL "Crane" level-of-effort\n    preds ${relationship}\n\nM "After it" level-of-effort\n    preds L SS, L FF, A SS\n`);
      assertStopped(c, [{ line: 3, message: pastLastByLags("L") }]);
    }
  });

  test("complete, with no work time left in 9999 after the data date", () => {
    const project = PROJECT.replace("data-date 2027-03-01", "data-date 9999-12-31 17:00");
    const activities = `D "Done" 1d\n    progress complete 2027-02-15 2027-02-15\n\nL "Crane" level-of-effort\n    preds D FF\n`;
    assertStopped(calculated(activities, { "project.cpm": project }), [{ line: 4, message: pastLastByLags("L") }]);
  });

  test("an actual start before the year 0000", () => {
    assertStopped(calculated(`A "Work" 5d\n\nL "Crane" level-of-effort\n    preds A SS-2090000d, A FF\n`), [{ line: 3, message: beforeFirstByLags("L") }]);
    assertStopped(calculated(`D "Done" 1d\n    progress complete 2027-02-15 2027-02-15\n\nL "Crane" level-of-effort\n    preds D SS-2090000d, D FF\n`), [{ line: 4, message: beforeFirstByLags("L") }]);
  });

  test("a late start before the year 0000, named without the two levels of effort before it", () => {
    const activities = `A "Work" 5d\n    preds L FF+30000d\n\nB "More" 5d\n\nJ "First" level-of-effort\n    preds B SS\n\nK "Before it" level-of-effort\n    preds J FF, B SS\n\nL "Crane" level-of-effort\n    preds K FF, B SS\n`;
    assert.equal(calculated(activities).calculated, true);
    assertStopped(calculated(activities, { "project.cpm": `${PROJECT}    finish-by 0100-06-01\n` }), [{ line: 12, message: beforeFirstByLags("L") }]);
  });

  test("the last minute of 9999 and the first minute of 0000 still calculate", () => {
    const crane = (activities: string) => {
      const c = calculated(`${activities}\nL "Crane" level-of-effort\n    preds A SS, A FF\n`, ROUND_THE_CLOCK);
      const result = c.activities.find(({ id }) => id === "L");
      assert.ok(result?.result === "level-of-effort" && result.status !== "complete");
      return result;
    };
    assert.equal(crane(`A "Edge" 7h59m\n    constraint start-on-or-after 9999-12-31 16:00\n`).earlyFinish, "9999-12-31T23:59");
    assert.equal(crane(`A "Edge" 8h\n    constraint finish-on-or-before 0000-01-01 08:00\n`).lateStart, "0000-01-01T00:00");
    const started = crane(`A "Edge" 8h\n    progress started 0000-01-01 00:00 remaining 8h\n`);
    assert.equal(started.status === "in-progress" && started.actualStart, "0000-01-01T00:00");
  });
});

describe("late dates before the year 0000 stop the calculation, naming the activity that first passes it", () => {
  test("a finish-by far earlier than a long duration allows", () => {
    assertStopped(calculated(`A "Before" 1d\n\nB "Long" 1300000d\n    preds A FS\n`, FINISH_BY), [{ line: 3, message: beforeFirst("B") }]);
  });

  test("a finish-by far earlier than a long lag allows", () => {
    assertStopped(calculated(`A "Before" 1d\n\nB "After" 1d\n    preds A FS+800000d\n`, FINISH_BY), [{ line: 1, message: beforeFirst("A") }]);
  });

  test("a constraint far earlier than the work allows", () => {
    assertStopped(calculated(`A "Early" 5d\n    constraint finish-on-or-before 0000-01-04\n`), [{ line: 1, message: beforeFirst("A") }]);
  });

  test("a chain of complete activities too long for the calendar to count back through stops at the last lag", () => {
    const complete = Array.from({ length: 12 }, (_, i) => `C${i} "Done" 1d\n    preds ${i === 0 ? "A FF" : `C${i - 1} FF+9000000000000000m`}\n    progress complete 2027-02-15 2027-02-15\n`);
    const c = calculated([`A "Open" 1d\n`, ...complete].join("\n"), RETAINED_LOGIC);
    assertStopped(c, [{ line: 43, message: beforeFirst("C10") }]);
  });

  test("the first minute of the year 0000 still calculates", () => {
    const c = calculated(`A "Edge" 8h\n    constraint finish-on-or-before 0000-01-01 08:00\n`, ROUND_THE_CLOCK);
    assert.equal(datesOf(c).A, "2027-03-01T00:00 2027-03-01T08:00 / 0000-01-01T00:00 0000-01-01T08:00");
  });
});

function stretch(activity: Activity, by: number): Activity {
  const predecessors = activity.predecessors.map((predecessor) => ({ ...predecessor, lag: (predecessor.lag * by) as LagMinutes }));
  if (activity.kind !== "activity") return { ...activity, predecessors };
  const { progress } = activity;
  return {
    ...activity,
    predecessors,
    duration: (activity.duration * by) as DurationMinutes,
    progress: progress.status === "in-progress" && progress.remaining !== undefined ? { ...progress, remaining: (progress.remaining * by) as DurationMinutes } : progress,
  };
}

const stretched = fc
  .tuple(randomSchedule, fc.constantFrom(100_000, 1_000_000, 10_000_000))
  .map(([schedule, by]): Schedule => ({ ...schedule, activities: schedule.activities.map((activity) => stretch(activity, by)) }));

test("on random logic stretched over thousands of years, every date fits the published schema or the calculation stops, whatever order the activities are listed in", async () => {
  const outcomes = new Set<boolean>();
  await fc.assert(
    fc.property(stretched.chain((schedule) => fc.tuple(fc.constant(schedule), shuffled(schedule))), ([schedule, reordered]) => {
      const c = calculate(schedule);
      calculatedSchema.parse(c);
      assert.equal(c.calculated, !c.diagnostics.some(({ severity }) => severity === undefined));
      assert.ok(sameCalculated(c, calculate(reordered)));
      outcomes.add(c.calculated);
    }),
    { numRuns: 1000 },
  );
  assert.deepEqual([...outcomes].sort(), [false, true]);
});
