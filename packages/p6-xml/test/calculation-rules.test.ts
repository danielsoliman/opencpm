import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Schedule } from "@opencpm/lang";
import { sameCalculated } from "@opencpm/lang/testing";
import { calculateUnchecked } from "../../lang/test/helpers/calculate.ts";
import { brokenRules } from "../../lang/test/helpers/calculationRules.ts";
import { P6_SCHEDULES } from "./fixtures.ts";

const backwards = <T>(items: readonly T[]): T[] => [...items].reverse();

const listedBackwards = (schedule: Schedule): Schedule => ({
  ...schedule,
  calendars: backwards(schedule.calendars),
  activities: backwards(schedule.activities).map((activity) => ({ ...activity, predecessors: backwards(activity.predecessors) })),
});

describe("the calculation's rules, on every P6 schedule", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`${name}: every date is allowed by the logic and held by something, and listing it all backwards changes nothing`, () => {
      const { schedule } = read();
      const calculated = calculateUnchecked(schedule);
      assert.deepEqual(brokenRules(schedule, calculated), []);
      assert.ok(sameCalculated(calculated, calculateUnchecked(listedBackwards(schedule))));
    });
  }
});
