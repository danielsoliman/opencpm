import {
  activityIdSchema,
  calendarNameSchema,
  codeDescriptionSchema,
  codeMaxLengthSchema,
  codeTypeSchema,
  codeValueSchema,
  colorSchema,
  durationMinutesSchema,
  holdsSeparator,
  HOURS_PER_DAY,
  hoursPerDaySchema,
  lagMinutesSchema,
  lengthInP6,
  localDateSchema,
  localDateTimeSchema,
  MAX_LENGTH,
  periodEndSchema,
  periodStartSchema,
  projectIdSchema,
  RESERVED_WBS_CODE,
  RESERVED_WORDS,
  sortOrderSchema,
  wbsCodeSchema,
  wbsSeparatorSchema,
} from "@opencpm/lang";
import { quoted } from "./items.ts";

type Rule = { readonly safeParse: (value: unknown) => { readonly success: boolean } };

const allows = (rule: Rule, value: unknown) => rule.safeParse(value).success;

const canBeNegative = (rule: Rule) => allows(rule, -1);

const notANumber = (name: string, text: string) => `${name} ${quoted(text)} isn't a number`;

const numberProblem = (rule: Rule) => (name: string, text: string, value: number): string | undefined => {
  if (allows(rule, value)) return undefined;
  if (!Number.isFinite(value)) return notANumber(name, text);
  const given = `${name} ${quoted(text)}`;
  if (value < 0 && !canBeNegative(rule)) return `${given} can't be negative`;
  if (!Number.isInteger(value)) return `${given} isn't a whole number`;
  return `${given} isn't a value OpenCPM can hold`;
};

export const durationProblem = numberProblem(durationMinutesSchema);

export const lagProblem = numberProblem(lagMinutesSchema);

export const sequenceNumberProblem = numberProblem(sortOrderSchema);

export const notADateInP6 = (name: string, text: string) => `${name} ${quoted(text)} isn't a date as P6 writes it`;

const dateProblem = (rule: Rule) => (name: string, text: string, value: string): string | undefined => (allows(rule, value) ? undefined : `${name} ${quoted(text)} isn't a real date`);

export const dateTimeProblem = dateProblem(localDateTimeSchema);

export const dayProblem = dateProblem(localDateSchema);

export const notATimeInP6 = (name: string, text: string) => `the ${name} ${quoted(text)} isn't a time as P6 writes it`;

export const periodStartProblem = (name: string, text: string, value: string): string | undefined =>
  allows(periodStartSchema, value) ? undefined : `the ${name} ${quoted(text)} has to be on the hour or half hour, such as 08:00:00 or 08:30:00`;

export const periodFinishProblem = (name: string, text: string, end: string): string | undefined =>
  allows(periodEndSchema, end) ? undefined : `the ${name} ${quoted(text)} has to be one minute before the hour or half hour, such as 15:59:00 or 16:29:00`;

export function hoursPerDayProblem(name: string, text: string, value: number): string | undefined {
  if (allows(hoursPerDaySchema, value)) return undefined;
  if (!Number.isFinite(value)) return notANumber(name, text);
  return `${name} ${quoted(text)} has to be from ${HOURS_PER_DAY.min} to ${HOURS_PER_DAY.max}, in steps of ${HOURS_PER_DAY.step}`;
}

const withArticle = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;

const lengthProblem = (rule: Rule, longest: number) => (name: string, text: string): string | undefined =>
  allows(rule, text) ? undefined : `${withArticle(name)} can have up to ${longest} characters, and this one has ${lengthInP6(text)}`;

export const calendarNameProblem = lengthProblem(calendarNameSchema, MAX_LENGTH.calendarName);
export const activityCodeNameProblem = lengthProblem(codeTypeSchema, MAX_LENGTH.codeType);
export const codeValueProblem = lengthProblem(codeValueSchema, MAX_LENGTH.codeValue);
export const descriptionProblem = lengthProblem(codeDescriptionSchema, MAX_LENGTH.codeDescription);

export const maximumLengthProblem = (name: string, text: string, value: number): string | undefined =>
  allows(codeMaxLengthSchema, value) ? undefined : `the ${name} ${quoted(text)} has to be a whole number from 1 to ${MAX_LENGTH.codeValue}`;

export const colorProblem = (name: string, text: string, color: string): string | undefined =>
  allows(colorSchema, color) ? undefined : `the ${name} ${quoted(text)} isn't six hex digits, such as #FF0000`;

export const projectIdProblem = (id: string): string | undefined => (allows(projectIdSchema, id) ? undefined : `a Project ID has to be 1 to ${MAX_LENGTH.identifier} characters on one line`);

export const separatorProblem = (name: string, separator: string): string | undefined =>
  allows(wbsSeparatorSchema, separator) ? undefined : `the ${name} ${quoted(separator)} has to be one character, and not a letter, a digit, a space or a double quote`;

export function separatorInWbsCode(code: string, separator: string): string | undefined {
  if (!holdsSeparator(code, separator)) return undefined;
  return code.includes(".") ? `the WBS code ${quoted(code)} can't have a "." in it` : `the WBS code ${quoted(code)} can't have the project's WBS code separator ${quoted(separator)} in it`;
}

export function wbsCodeProblem(code: string): string | undefined {
  if (allows(wbsCodeSchema, code)) return undefined;
  if (code === RESERVED_WBS_CODE) return `OpenCPM reserves the WBS code ${quoted(code)}`;
  return `a WBS code can have up to ${MAX_LENGTH.wbsCode} characters, and ${quoted(code)} has ${lengthInP6(code)}`;
}

const activityIdLengthProblem = lengthProblem(activityIdSchema, MAX_LENGTH.identifier);

export function activityIdProblem(name: string, id: string): string | undefined {
  if (allows(activityIdSchema, id)) return undefined;
  const anActivityId = withArticle(name);
  if (id.includes(" ")) return `${anActivityId} can't have a space`;
  const refused = [...id].find((character) => !allows(activityIdSchema, `0${character}`));
  if (refused !== undefined) return `${anActivityId} can't have ${quoted(refused)} in OpenCPM`;
  if (!allows(activityIdSchema, `${id.charAt(0)}0`)) return `${anActivityId} has to start with a letter or a digit`;
  if (RESERVED_WORDS.some((word) => word === id)) return `OpenCPM reserves the word ${quoted(id)}, so it can't be ${anActivityId}`;
  return activityIdLengthProblem(name, id);
}
