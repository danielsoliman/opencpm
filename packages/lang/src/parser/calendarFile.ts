import { didYouMean } from "../schema/didYouMean.ts";
import { CALENDAR_PROPERTIES, CALENDAR_SCOPES, WEEKDAYS, type Weekday } from "../schema/keywords.ts";
import { MAX_LENGTH } from "../schema/limits.ts";
import type { Period, ScheduleInput } from "../schema/schedule.ts";
import { periodEndSchema, periodStartSchema } from "../schema/time.ts";
import { bareText, expectEnd, failAt, quotedText, type Fail, type LexedFile, type Line, type Report, type Word } from "./lines.ts";
import { readCalendarId, readChoice, readClock, readDate, checkLength, written } from "./values.ts";

export type ParsedCalendar = ScheduleInput["calendars"][number];
type ParsedException = NonNullable<ParsedCalendar["exceptions"]>[number];

const HOURS_PER_DAY = /^\d+(?:\.\d+)?$/;
const PERIOD_SHAPE = /^[^-]+-[^-]+$/;

function readPeriod(text: string | undefined, fail: Fail): Period | undefined {
  if (text === undefined || !PERIOD_SHAPE.test(text)) return fail("C0202", `${text ?? "A period"} isn't a period: write HH:MM-HH:MM`);
  const [startText, endText] = text.split("-");
  const start = readClock(startText, fail, { canBe24: false });
  const end = start === undefined ? undefined : readClock(endText, fail, { canBe24: true });
  if (start === undefined || end === undefined) return undefined;
  const onTheHalfHour = periodStartSchema.safeParse(start).success && periodEndSchema.safeParse(end).success;
  if (!onTheHalfHour) fail("C0202", `${text}: P6 calendars work in half hours, so a period starts and ends on :00 or :30`);
  return { start, end };
}

const looksLikePeriod = (word: Word) => {
  const text = bareText(word) ?? "";
  return PERIOD_SHAPE.test(text) && text.includes(":");
};

function readPeriods(words: readonly Word[], fail: Fail): Period[] | undefined {
  const periods: Period[] = [];
  for (const word of words) {
    const period = readPeriod(written(word), fail);
    if (period === undefined) return undefined;
    periods.push(period);
  }
  return periods;
}

const weekdayOf = (text: string): Weekday | undefined => WEEKDAYS.find((day) => day === text);

function readDays(text: string): Weekday[] | undefined {
  const [from, to, ...more] = text.split("-");
  if (to !== undefined) {
    const first = WEEKDAYS.findIndex((day) => day === from);
    const last = WEEKDAYS.findIndex((day) => day === to);
    return more.length > 0 || first === -1 || last < first ? undefined : WEEKDAYS.slice(first, last + 1);
  }
  const days = text.split(",").map(weekdayOf);
  const known = days.filter((day) => day !== undefined);
  return known.length === days.length && new Set(known).size === known.length ? known : undefined;
}

function readHoursPerDay(line: Line, report: Report): number | undefined {
  const fail = failAt(report, line);
  const text = written(line.words[1]) ?? "";
  const hours = Number(text);
  if (!HOURS_PER_DAY.test(text) || hours < 0.5 || hours > 24 || !Number.isInteger(hours * 2)) {
    return fail("C0407", `hours-per-day is from 0.5 to 24, in steps of 0.5`);
  }
  return expectEnd(line.words, 2, fail, "C0407") ? hours : undefined;
}

function readScope(line: Line, report: Report): ParsedCalendar["scope"] {
  const fail = failAt(report, line);
  const scope = readChoice(written(line.words[1]), CALENDAR_SCOPES, "calendar scope", fail);
  return scope !== undefined && expectEnd(line.words, 2, fail, "C0302") ? scope : undefined;
}

function splitName(words: readonly Word[]): { values: readonly Word[]; name?: string } {
  const name = quotedText(words[words.length - 1]);
  return name === undefined ? { values: words } : { values: words.slice(0, -1), name };
}

function readException(kind: "holiday" | "work", line: Line, report: Report): ParsedException | undefined {
  const fail = failAt(report, line);
  const { values, name } = splitName(line.words.slice(1));
  const date = readDate(written(values[0]), fail);
  if (date === undefined) return undefined;
  const named = name === undefined ? {} : { name };
  if (kind === "holiday") return expectEnd(values, 1, fail, "C0201") ? { date, kind, ...named } : undefined;
  const periods = readPeriods(values.slice(1), fail);
  if (periods === undefined) return undefined;
  const [first, ...rest] = periods;
  if (first === undefined) return fail("C0202", "A work day needs at least one period, like 07:00-15:00");
  return { date, kind, periods: [first, ...rest], ...named };
}

export function parseCalendarFile(file: LexedFile, report: Report): ParsedCalendar | undefined {
  const [block, ...extra] = file.blocks;
  for (const other of extra) report("C0104", other.header, "A calendar file holds only one calendar");
  if (!block) return undefined;

  const headerFail = failAt(report, block.header);
  const id = readCalendarId(written(block.header.words[1]), headerFail);
  const name = quotedText(block.header.words[2]);
  if (id !== undefined && name === undefined) headerFail("C0108", `Write the calendar's name in quotes: calendar ${id} "Standard 5-Day"`);
  else if (id !== undefined) expectEnd(block.header.words, 3, headerFail, "C0108");
  if (name !== undefined) checkLength(name, MAX_LENGTH.calendarName, "calendar name", headerFail, "C0108");

  let scope: ParsedCalendar["scope"];
  let scopeLine: Line | undefined;
  let hoursPerDay: number | undefined;
  let hoursLine: Line | undefined;
  const week: Partial<Record<Weekday, Period[]>> = {};
  const exceptions: ParsedException[] = [];

  for (const line of block.properties) {
    const fail = failAt(report, line);
    const keyword = written(line.words[0]) ?? "";
    if (keyword === "scope") {
      if (scopeLine) fail("C0106", "scope is written twice");
      else {
        scopeLine = line;
        scope = readScope(line, report);
      }
      continue;
    }
    if (keyword === "hours-per-day") {
      if (hoursLine) fail("C0106", "hours-per-day is written twice");
      else {
        hoursLine = line;
        hoursPerDay = readHoursPerDay(line, report);
      }
      continue;
    }
    if (keyword === "holiday" || keyword === "work") {
      const exception = readException(keyword, line, report);
      if (exception) exceptions.push(exception);
      continue;
    }
    const days = readDays(keyword);
    if (days === undefined) {
      const suggestion = didYouMean(keyword, CALENDAR_PROPERTIES);
      const meantAsWeekday = suggestion === undefined && line.words.length > 1 && line.words.slice(1).every(looksLikePeriod);
      if (meantAsWeekday) fail("C0408", `${keyword} isn't a weekday, a range like mon-fri, or a list like mon,wed,fri`);
      else fail("C0105", `Unknown property ${keyword}`, suggestion);
      continue;
    }
    const periods = readPeriods(line.words.slice(1), fail);
    if (periods === undefined) continue;
    if (periods.length === 0) {
      fail("C0202", `${keyword} needs at least one period, like 08:00-16:00`);
      continue;
    }
    for (const day of days) {
      if (week[day]) fail("C0406", `${day} is on two lines`);
      else week[day] = periods;
    }
  }

  if (!hoursLine) report("C0402", block.header, "The calendar needs an hours-per-day line");
  if (id === undefined || name === undefined || hoursPerDay === undefined) return undefined;
  return { id, name, ...(scope === undefined ? {} : { scope }), hoursPerDay, week, exceptions, source: { file: file.path, line: block.header.line } };
}
