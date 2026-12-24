import assert from "node:assert/strict";
import { calculate as calculateUnchecked } from "../../src/compiler/calculate.ts";
import type { Calculated } from "../../src/schema/calculated.ts";
import type { Schedule } from "../../src/schema/schedule.ts";
import { brokenRules } from "./calculationRules.ts";

export { calculateUnchecked };

export function calculate(schedule: Schedule): Calculated {
  const calculated = calculateUnchecked(schedule);
  if (calculated.calculated) assert.deepEqual(brokenRules(schedule, calculated), []);
  return calculated;
}
