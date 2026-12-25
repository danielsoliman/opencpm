import { activityIdSchema, calendarIdSchema, type ActivityId, type CalendarId } from "../schema/ids.ts";
import type { ErrorCode } from "../schema/codes.ts";
import { RESERVED_WORDS, type Weekday } from "../schema/keywords.ts";
import { MAX_LENGTH, lengthInP6 } from "../schema/limits.ts";
import type { Period } from "../schema/schedule.ts";
import { atClock, localDateSchema, weekday, type LocalDate, type LocalDateTime } from "../schema/time.ts";
import { formatWorkTime, parseWorkTime, type WorkTimeParts } from "../schema/workTime.ts";
import { bareText, type Fail, type Word } from "./lines.ts";

export type TextMoment = { date: LocalDate; clock?: string };

const LAST_DATE = "9999-12-31";
const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const TIME_SHAPE = /^\d+:\d+$/;
const BARE_WORD = /^[A-Za-z0-9_-]+$/;
const DECIMAL_WORK_TIME = /^(\d*\.\d+)([dhm])$/;

export const written = (word: Word | undefined): string | undefined => bareText(word) ?? word?.raw;

export const isBareWord = (text: string) => BARE_WORD.test(text);

const isReserved = (text: string) => RESERVED_WORDS.some((reserved) => reserved === text);

function identifierProblem(text: string, what: "Activity ID" | "calendar ID"): string {
  if (isReserved(text)) return `${text} is reserved and can't be an ${what}`;
  if (lengthInP6(text) > MAX_LENGTH.identifier) return `${text} is longer than ${MAX_LENGTH.identifier} characters`;
  const allowed = what === "Activity ID" ? "letters, digits, ., _ and -" : "letters, digits, _ and -";
  return `${text} isn't an ${what}: use ${allowed}, starting with a letter or digit, and no spaces or quotes`;
}

export function checkLength(text: string, max: number, what: string, fail: Fail, code: ErrorCode): string {
  if (lengthInP6(text) > max) fail(code, `The ${what} is ${lengthInP6(text)} characters long; P6 holds at most ${max}`);
  return text;
}

export function readActivityId(text: string | undefined, fail: Fail): ActivityId | undefined {
  if (text === undefined) return fail("C0204", "An Activity ID is missing");
  const parsed = activityIdSchema.safeParse(text);
  return parsed.success ? parsed.data : fail("C0204", identifierProblem(text, "Activity ID"));
}

export function readCalendarId(text: string | undefined, fail: Fail): CalendarId | undefined {
  if (text === undefined) return fail("C0204", "A calendar ID is missing");
  const parsed = calendarIdSchema.safeParse(text);
  return parsed.success ? parsed.data : fail("C0204", identifierProblem(text, "calendar ID"));
}

export function readDate(text: string | undefined, fail: Fail): LocalDate | undefined {
  if (text === undefined) return fail("C0201", "A date is missing: write YYYY-MM-DD");
  const parsed = localDateSchema.safeParse(text);
  return parsed.success ? parsed.data : fail("C0201", `${text} isn't a date: write YYYY-MM-DD`);
}

export function readClock(text: string | undefined, fail: Fail, { canBe24 }: { canBe24: boolean }): string | undefined {
  if (text !== undefined && (CLOCK.test(text) || (canBe24 && text === "24:00"))) return text;
  if (text === "24:00") return fail("C0202", "24:00 can only end a period");
  return fail("C0202", `${text ?? "A time"} isn't a time: write HH:MM, from 00:00 to 23:59`);
}

export function readMoment(words: readonly Word[], at: number, fail: Fail): { moment: TextMoment; next: number } | undefined {
  const date = readDate(written(words[at]), fail);
  if (date === undefined) return undefined;
  const time = bareText(words[at + 1]);
  if (time === undefined || !TIME_SHAPE.test(time)) return { moment: { date }, next: at + 1 };
  const clock = readClock(time, fail, { canBe24: true });
  return clock === undefined ? undefined : { moment: { date, clock }, next: at + 2 };
}

function decimalSuggestion(text: string, hoursPerDay: number | undefined): string | undefined {
  const decimal = DECIMAL_WORK_TIME.exec(text);
  if (!decimal || hoursPerDay === undefined) return undefined;
  const perUnit = decimal[2] === "d" ? hoursPerDay * 60 : decimal[2] === "h" ? 60 : 1;
  const minutes = Number(decimal[1]) * perUnit;
  const whole = Math.round(minutes);
  return Math.abs(minutes - whole) < 1e-9 ? formatWorkTime(whole, hoursPerDay) : undefined;
}

export function readWorkTime(text: string | undefined, fail: Fail, hoursPerDay?: number): WorkTimeParts | undefined {
  const parts = text === undefined ? undefined : parseWorkTime(text);
  if (parts) return parts;
  const message = `${text ?? "A work time"} isn't a work time: write whole days, hours and minutes in that order, like 1d4h30m`;
  return fail("C0203", message, text === undefined ? undefined : decimalSuggestion(text, hoursPerDay));
}

export function readChoice<const T extends readonly string[]>(text: string | undefined, choices: T, what: string, fail: Fail): T[number] | undefined {
  const found = choices.find((choice) => choice === text);
  return found ?? fail("C0302", `${text ?? "Nothing"} isn't a ${what}: write one of ${choices.join(", ")}`);
}

type Workday = Partial<Record<Weekday, readonly Period[]>>;
type DatedPeriods = { date: string } & ({ kind: "holiday" } | { kind: "work"; periods: readonly Period[] });
export type PeriodsOn = (date: LocalDate) => readonly Period[];

export function periodsOn(calendar: { week: Workday; exceptions?: readonly DatedPeriods[] | undefined }): PeriodsOn {
  const exceptions = new Map((calendar.exceptions ?? []).map((exception) => [exception.date, exception.kind === "work" ? exception.periods : []]));
  return (date) => exceptions.get(date) ?? calendar.week[weekday(date)] ?? [];
}

export type DateEdge = "start" | "finish" | "midnight";

export function defaultClock(edge: DateEdge, periods: readonly Period[]): string {
  if (edge === "start") return periods[0]?.start ?? "00:00";
  if (edge === "finish") return periods[periods.length - 1]?.end ?? "24:00";
  return "00:00";
}

export function momentOf({ date, clock }: TextMoment, edge: DateEdge, periods: PeriodsOn, fail: Fail): LocalDateTime {
  const time = clock ?? defaultClock(edge, periods(date));
  if (date === LAST_DATE && time === "24:00") fail("C0201", `date ${date} means 24:00, which falls past the year 9999: write an earlier date or time`);
  return atClock(date, time);
}
