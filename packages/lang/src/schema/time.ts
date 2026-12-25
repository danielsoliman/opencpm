import { z } from "zod";
import { WEEKDAYS, type Weekday } from "./keywords.ts";

const YEAR = "\\d{4}";
const MONTH = "(?:0[1-9]|1[0-2])";
const DAY = "(?:0[1-9]|[12]\\d|3[01])";
const CLOCK = "(?:[01]\\d|2[0-3]):[0-5]\\d";
const HALF_HOUR = "(?:[01]\\d|2[0-3]):[03]0";
const ON_THE_HALF_HOUR = "P6 calendars work in half hours: a period starts and ends on :00 or :30";

const MINUTES_PER_DAY = 1440;
const EPOCH_WEEKDAY = WEEKDAYS.indexOf("thu");

const daysInMonth = (year: number, month: number) =>
  month === 2 ? (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;

function isCalendarDate(text: string): boolean {
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  return day <= daysInMonth(year, month);
}

/** The shape of a `LocalDate`. */
export const localDateSchema = z
  .string()
  .regex(new RegExp(`^${YEAR}-${MONTH}-${DAY}$`), { abort: true })
  .refine(isCalendarDate, "not a calendar date")
  .brand<"LocalDate">();

/** The shape of a `LocalDateTime`. */
export const localDateTimeSchema = z
  .string()
  .regex(new RegExp(`^${YEAR}-${MONTH}-${DAY}T${CLOCK}$`), { abort: true })
  .refine(isCalendarDate, "not a calendar date")
  .brand<"LocalDateTime">();

export const periodStartSchema = z.string().regex(new RegExp(`^${HALF_HOUR}$`), ON_THE_HALF_HOUR);
export const periodEndSchema = z.string().regex(new RegExp(`^(?:${HALF_HOUR}|24:00)$`), ON_THE_HALF_HOUR);

/** A calendar date, `YYYY-MM-DD`, with no time zone. */
export type LocalDate = z.infer<typeof localDateSchema>;
/** A date and time, `YYYY-MM-DDTHH:MM`, with no time zone, as P6 stores them. */
export type LocalDateTime = z.infer<typeof localDateTimeSchema>;

function dayNumberOf(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

function civilOf(dayNumber: number): { year: number; month: number; day: number } {
  const z = dayNumber + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

export const FIRST_MINUTE = dayNumberOf(0, 1, 1) * MINUTES_PER_DAY;
export const LAST_MINUTE = dayNumberOf(10000, 1, 1) * MINUTES_PER_DAY - 1;

const pad = (n: number, width: number) => String(n).padStart(width, "0");

export function dayNumber(date: LocalDate): number {
  return dayNumberOf(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10)));
}

export function dateFromDayNumber(n: number): LocalDate {
  const { year, month, day } = civilOf(n);
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}` as LocalDate;
}

export function clockMinutes(clock: string): number {
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
}

export const dateOf = (moment: LocalDateTime) => moment.slice(0, 10) as LocalDate;

export function minutesFromEpoch(moment: LocalDateTime): number {
  return dayNumber(dateOf(moment)) * MINUTES_PER_DAY + clockMinutes(moment.slice(11, 16));
}

export function localDateTimeFromMinutes(minutes: number): LocalDateTime {
  const day = Math.floor(minutes / MINUTES_PER_DAY);
  const ofDay = minutes - day * MINUTES_PER_DAY;
  return `${dateFromDayNumber(day)}T${pad(Math.floor(ofDay / 60), 2)}:${pad(ofDay % 60, 2)}` as LocalDateTime;
}

export function atClock(date: LocalDate, clock: string): LocalDateTime {
  return localDateTimeFromMinutes(dayNumber(date) * MINUTES_PER_DAY + clockMinutes(clock));
}

export function weekday(date: LocalDate): Weekday {
  const index = (((dayNumber(date) + EPOCH_WEEKDAY) % 7) + 7) % 7;
  return WEEKDAYS[index]!;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return dateFromDayNumber(dayNumber(date) + days);
}
