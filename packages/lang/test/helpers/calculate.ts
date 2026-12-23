import assert from "node:assert/strict";
import { calculate as calculateUnchecked } from "../../src/compiler/calculate.ts";
import type { Calculated } from "../../src/schema/calculated.ts";
import type { Schedule } from "../../src/schema/schedule.ts";
import { brokenRules } from "./calculationRules.ts";

export { calculateUnchecked };

function checkCalculated(schedule: Schedule, calculated: Calculated): void {
  if (calculated.calculated) assert.deepEqual(brokenRules(schedule, calculated), [], "The calculation breaks its own rules");
}

export function calculate(schedule: Schedule): Calculated {
  const calculated = calculateUnchecked(schedule);
  checkCalculated(schedule, calculated);
  return calculated;
}
