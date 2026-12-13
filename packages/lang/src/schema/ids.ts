import { z } from "zod";
import { RESERVED_WORDS } from "./keywords.ts";
import { MAX_LENGTH } from "./limits.ts";

const notReserved = `(?!(?:${RESERVED_WORDS.join("|")})$)`;

export const activityIdSchema = z
  .string()
  .regex(new RegExp(`^${notReserved}[A-Za-z0-9][A-Za-z0-9._-]*$`))
  .max(MAX_LENGTH.identifier)
  .brand<"ActivityId">();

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

export const wbsCodeSchema = z.string().min(1).max(MAX_LENGTH.wbsCode).brand<"WbsCode">();
export const codeTypeSchema = z.string().min(1).brand<"CodeType">();

export type ActivityId = z.infer<typeof activityIdSchema>;
export type CalendarId = z.infer<typeof calendarIdSchema>;
export type ProjectId = z.infer<typeof projectIdSchema>;
export type WbsCode = z.infer<typeof wbsCodeSchema>;
export type CodeType = z.infer<typeof codeTypeSchema>;
export type WbsPath = WbsCode[];
