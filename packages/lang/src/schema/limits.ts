import { z } from "zod";

export const MAX_LENGTH = {
  identifier: 40,
  wbsCode: 40,
  projectName: 100,
  wbsName: 100,
  activityName: 120,
  calendarName: 255,
  codeType: 40,
  codeValue: 60,
  codeDescription: 120,
} as const;

export const HOURS_PER_DAY = { min: 1, max: 24, step: 0.5 } as const;
export const HOURS_PER_DAY_RANGE = `Hours per day is from ${HOURS_PER_DAY.min} to ${HOURS_PER_DAY.max}, in steps of ${HOURS_PER_DAY.step}`;
const outOfRange = { error: HOURS_PER_DAY_RANGE, abort: true };
export const hoursPerDaySchema = z.number().min(HOURS_PER_DAY.min, outOfRange).max(HOURS_PER_DAY.max, outOfRange).multipleOf(HOURS_PER_DAY.step, outOfRange);

export const lengthInP6 = (text: string) => text.length;

export const textUpTo = (maximum: number) =>
  z
    .string()
    .check(({ value, issues }) => {
      if (lengthInP6(value) > maximum) issues.push({ code: "too_big", origin: "string", maximum, inclusive: true, input: value, continue: true });
    })
    .meta({ maxLength: maximum });
