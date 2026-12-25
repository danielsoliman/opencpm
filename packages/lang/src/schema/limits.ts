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

export const lengthInP6 = (text: string) => text.length;

export const textUpTo = (maximum: number) =>
  z
    .string()
    .check(({ value, issues }) => {
      if (lengthInP6(value) > maximum) issues.push({ code: "too_big", origin: "string", maximum, inclusive: true, input: value, continue: true });
    })
    .meta({ maxLength: maximum });
