import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ActivityId, ActivityResult, Pin } from "@opencpm/lang";
import { calculate, calculateFromDates } from "../../lang/test/helpers/calculate.ts";
import { pinOf } from "../src/compare/differences.ts";
import { treatmentOf } from "../src/compare/treatment.ts";
import type { P6Read } from "../src/read.ts";
import { REAL_EXPORTS } from "../testkit/matchedDates.ts";
import { readFixture } from "./fixtures.ts";

function datesInP6({ schedule, activities }: P6Read): Map<ActivityId, Pin> {
  return new Map(
    schedule.activities.flatMap((activity): [ActivityId, Pin][] => {
      if (activity.kind === "level-of-effort") return [];
      const treatment = treatmentOf(activity, activities.get(activity.id)!);
      return treatment.kind === "compared" || treatment.kind === "held" ? [[activity.id, pinOf(treatment.dates)]] : [];
    }),
  );
}

const openLevelsOfEffort = ({ schedule }: P6Read) => schedule.activities.filter(({ kind, progress }) => kind === "level-of-effort" && progress.status !== "complete");

function valuesOf(result: ActivityResult | undefined) {
  assert.ok(result?.result === "level-of-effort" && result.status !== "complete", `${result?.id} is ${result?.result}`);
  const { earlyStart, earlyFinish, lateStart, lateFinish, durations } = result;
  return {
    stored: { earlyStart, earlyFinish, lateStart, lateFinish },
    durations: { remaining: Math.round(durations.remainingHours * 60), atCompletion: Math.round(durations.atCompletionHours * 60) },
  };
}

describe("the levels of effort in the real P6 exports, with all other open work at P6's own dates", () => {
  for (const name of REAL_EXPORTS) {
    test(`${name}: every open one has P6's four dates, Remaining and At Completion`, () => {
      const read = readFixture(name);
      const calculated = calculateFromDates(read.schedule, datesInP6(read));
      assert.ok(calculated.calculated);
      const results = new Map(calculated.activities.map((result) => [result.id, result]));
      for (const { id } of openLevelsOfEffort(read)) {
        const { stored, durations } = read.activities.get(id)!;
        assert.deepEqual(valuesOf(results.get(id)), { stored, durations }, id);
      }
    });
  }

  test("there are 63 of them", () => {
    assert.equal(REAL_EXPORTS.flatMap((name) => openLevelsOfEffort(readFixture(name))).length, 63);
  });

  test("two of them span As Late As Possible work, which has P6's early dates here, so they get no C0912", () => {
    const spanning = REAL_EXPORTS.flatMap((name) => {
      const read = readFixture(name);
      const late = new Set(read.schedule.activities.filter(({ constraint, progress }) => constraint?.kind === "as-late-as-possible" && progress.status !== "complete").map(({ id }) => id));
      const { diagnostics } = calculateFromDates(read.schedule, datesInP6(read));
      assert.deepEqual(diagnostics.filter(({ code }) => code === "C0912"), []);
      const levelsOfEffort = openLevelsOfEffort(read);
      const linkedBack = new Set(read.schedule.activities.filter(({ id }) => late.has(id)).flatMap(({ predecessors }) => predecessors.map(({ id }) => id)));
      return levelsOfEffort.filter(({ id, predecessors }) => linkedBack.has(id) || predecessors.some((link) => late.has(link.id)));
    });
    assert.equal(spanning.length, 2);
  });
});

test("AC 16: a real schedule isn't flooded with warnings: 3 of its levels of effort have no relationship to their start, and none is linked to another or started on an unused date", () => {
  const LEVEL_OF_EFFORT_CODES = ["C0608", "C0609", "C0708", "C0912"];
  const given = REAL_EXPORTS.flatMap((name) => {
    const { diagnostics } = calculate(readFixture(name).schedule);
    return diagnostics.filter(({ code }) => LEVEL_OF_EFFORT_CODES.includes(code)).map(({ code, message }) => `${name} ${code} ${message.replace(/^\S+ /, "")}`);
  });
  const NO_START = "C0608 has no relationship to its start, so it starts on the data date and moves with it";
  const NEEDS_LATE_WORK = "C0912 gets no dates yet: it needs the early dates of BD130, which is As Late As Possible";
  assert.deepEqual(given, [`p04 ${NO_START}`, `p05 ${NO_START}`, `p07 ${NO_START}`, `p10 ${NEEDS_LATE_WORK}`, `p11 ${NEEDS_LATE_WORK}`]);
});
