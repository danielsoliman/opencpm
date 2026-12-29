import assert from "node:assert/strict";
import { calculateWith, calculate as calculateUnchecked } from "../../src/compiler/calculate.ts";
import type { Pins } from "../../src/compiler/graph.ts";
import type { Calculated } from "../../src/schema/calculated.ts";
import type { Schedule } from "../../src/schema/schedule.ts";
import { brokenRules } from "./calculationRules.ts";

export { calculateUnchecked };

export const calculateFromDates = (schedule: Schedule, dates: Pins): Calculated => calculateWith(schedule, { pins: dates });

export function calculate(schedule: Schedule): Calculated {
  const calculated = calculateUnchecked(schedule);
  if (calculated.calculated) assert.deepEqual(brokenRules(schedule, calculated), []);
  return calculated;
}
