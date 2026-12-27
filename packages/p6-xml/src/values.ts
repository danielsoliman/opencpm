import { durationMinutesSchema, localDateTimeSchema, MAX_LENGTH, projectIdSchema, wbsSeparatorSchema } from "@opencpm/lang";
import { quoted } from "./items.ts";

type Rule = { readonly safeParse: (value: unknown) => { readonly success: boolean } };

const allows = (rule: Rule, value: unknown) => rule.safeParse(value).success;

const canBeNegative = (rule: Rule) => allows(rule, -1);

const numberProblem = (rule: Rule) => (name: string, text: string, value: number): string | undefined => {
  if (allows(rule, value)) return undefined;
  const given = `${name} ${quoted(text)}`;
  if (!Number.isFinite(value)) return `${given} isn't a number`;
  if (value < 0 && !canBeNegative(rule)) return `${given} can't be negative`;
  return `${given} isn't a value OpenCPM can hold`;
};

export const durationProblem = numberProblem(durationMinutesSchema);

export const notADateInP6 = (name: string, text: string) => `${name} ${quoted(text)} isn't a date as P6 writes it`;

const dateProblem = (rule: Rule) => (name: string, text: string, value: string): string | undefined => (allows(rule, value) ? undefined : `${name} ${quoted(text)} isn't a real date`);

export const dateTimeProblem = dateProblem(localDateTimeSchema);

export const projectIdProblem = (id: string): string | undefined => (allows(projectIdSchema, id) ? undefined : `a Project ID has to be 1 to ${MAX_LENGTH.identifier} characters on one line`);

export const separatorProblem = (name: string, separator: string): string | undefined =>
  allows(wbsSeparatorSchema, separator) ? undefined : `the ${name} ${quoted(separator)} has to be one character, and not a letter, a digit, a space or a double quote`;
