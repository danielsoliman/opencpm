import { z } from "zod";
import { RESERVED_WORDS } from "./keywords.ts";

const MAX_IDENTIFIER_LENGTH = 40;
const notReserved = `(?!(?:${RESERVED_WORDS.join("|")})$)`;

export const activityIdSchema = z
  .string()
  .regex(new RegExp(`^${notReserved}[A-Za-z0-9][A-Za-z0-9._-]*$`))
  .max(MAX_IDENTIFIER_LENGTH)
  .brand<"ActivityId">();

export const calendarIdSchema = z
  .string()
  .regex(new RegExp(`^${notReserved}[A-Za-z0-9][A-Za-z0-9_-]*$`))
  .max(MAX_IDENTIFIER_LENGTH)
  .brand<"CalendarId">();

export const wbsCodeSchema = z.string().min(1).brand<"WbsCode">();
export const codeTypeSchema = z.string().min(1).brand<"CodeType">();

export type ActivityId = z.infer<typeof activityIdSchema>;
export type CalendarId = z.infer<typeof calendarIdSchema>;
export type WbsCode = z.infer<typeof wbsCodeSchema>;
export type CodeType = z.infer<typeof codeTypeSchema>;
export type WbsPath = WbsCode[];
