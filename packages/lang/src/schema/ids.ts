import { z } from "zod";
import { RESERVED_WORDS } from "./keywords.ts";
import { MAX_LENGTH } from "./limits.ts";

const notReserved = `(?!(?:${RESERVED_WORDS.join("|")})$)`;

/** The shape of an `ActivityId`. */
export const activityIdSchema = z
  .string()
  .regex(new RegExp(`^${notReserved}[A-Za-z0-9][A-Za-z0-9._-]*$`))
  .max(MAX_LENGTH.identifier)
  .brand<"ActivityId">();

/** The shape of a `CalendarId`. */
export const calendarIdSchema = z
  .string()
  .regex(new RegExp(`^${notReserved}[A-Za-z0-9][A-Za-z0-9_-]*$`))
  .max(MAX_LENGTH.identifier)
  .brand<"CalendarId">();

export const projectIdSchema = z
  .string()
  .min(1)
  .max(MAX_LENGTH.identifier)
  .regex(/^\S(?:[^\r\n]*\S)?$/)
  .brand<"ProjectId">();

/** The shape of a `WbsCode`. */
export const wbsCodeSchema = z.string().min(1).max(MAX_LENGTH.wbsCode).brand<"WbsCode">();
export const codeTypeSchema = z.string().min(1).max(MAX_LENGTH.codeType).brand<"CodeType">();
export const codeValueSchema = z.string().min(1).max(MAX_LENGTH.codeValue).brand<"CodeValue">();

/** An Activity ID, as P6 shows it: a letter or digit, then letters, digits, `.`, `_` or `-`, and not a word `.cpm` reserves. Activities link by it. */
export type ActivityId = z.infer<typeof activityIdSchema>;
/** A calendar's ID, as written in its `.cpm` file: a letter or digit, then letters, digits, `_` or `-`, and not a reserved word. */
export type CalendarId = z.infer<typeof calendarIdSchema>;
export type ProjectId = z.infer<typeof projectIdSchema>;
/** One level's code in a WBS path, as P6 shows it. */
export type WbsCode = z.infer<typeof wbsCodeSchema>;
export type CodeType = z.infer<typeof codeTypeSchema>;
/** An activity code value, as P6 shows it: 1 to 60 characters. */
export type CodeValue = z.infer<typeof codeValueSchema>;
export type WbsPath = WbsCode[];
