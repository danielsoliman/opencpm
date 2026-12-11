import type { CalendarId } from "../schema/ids.ts";
import { WEEKDAYS } from "../schema/keywords.ts";
import type { Calendar, Period, Schedule } from "../schema/schedule.ts";
import {
  clockMinutes,
  dateFromDayNumber,
  dayNumber,
  minutesFromEpoch,
  weekday,
  type LocalDateTime,
} from "../schema/time.ts";

declare const momentBrand: unique symbol;
export type Moment = number & { readonly [momentBrand]: "Moment" };

export const momentFrom = (dateTime: LocalDateTime) => minutesFromEpoch(dateTime) as Moment;

export type WorkCalendar = {
  nextStart(t: Moment): Moment;
  nextFinish(t: Moment): Moment;
  prevFinish(t: Moment): Moment;
  prevStart(t: Moment): Moment;
  walk(t: Moment, workMinutes: number): Moment;
  workBetween(from: Moment, to: Moment): number;
};

type Span = { start: number; end: number };
type WorkPattern = Pick<Calendar, "week" | "exceptions">;

const DAY = 1440;
const WEEK = 7;
const WEEKDAY_OF_DAY_ZERO = WEEKDAYS.indexOf(weekday(dateFromDayNumber(0)));

const spansOf = (periods: readonly Period[]): Span[] => periods.map((p) => ({ start: clockMinutes(p.start), end: clockMinutes(p.end) }));
const workIn = (spans: readonly Span[]) => spans.reduce((sum, s) => sum + s.end - s.start, 0);

function firstAtOrAfter(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid]! < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function workCalendar(pattern: WorkPattern): WorkCalendar {
  const weekSpans = WEEKDAYS.map((day) => spansOf(pattern.week[day]));
  const weekMinutes = workIn(weekSpans.flat());
  if (weekMinutes === 0) throw new Error("A calendar with no work in its week can't be walked");

  const exceptions = new Map(pattern.exceptions.map((e) => [dayNumber(e.date), spansOf(e.kind === "work" ? e.periods : [])]));
  const exceptionDays = [...exceptions.keys()].sort((a, b) => a - b);

  const spansOn = (day: number) => exceptions.get(day) ?? weekSpans[(((day + WEEKDAY_OF_DAY_ZERO) % WEEK) + WEEK) % WEEK]!;
  const plainDaysFrom = (day: number) => (exceptionDays[firstAtOrAfter(exceptionDays, day)] ?? Infinity) - day;
  const plainDaysUpTo = (day: number) => day - (exceptionDays[firstAtOrAfter(exceptionDays, day + 1) - 1] ?? -Infinity);
  const wholeWeeks = (plainDays: number, workLeft: number) => Math.min(Math.floor(plainDays / WEEK), Math.floor((workLeft - 1) / weekMinutes));

  function firstSpanAfter(t: number, accepts: (span: Span) => boolean): Span {
    for (let day = Math.floor(t / DAY) - 1; ; day++) {
      for (const span of spansOn(day)) {
        const at = { start: day * DAY + span.start, end: day * DAY + span.end };
        if (accepts(at)) return at;
      }
    }
  }

  function lastSpanBefore(t: number, accepts: (span: Span) => boolean): Span {
    for (let day = Math.floor(t / DAY); ; day--) {
      const spans = spansOn(day);
      for (let i = spans.length - 1; i >= 0; i--) {
        const at = { start: day * DAY + spans[i]!.start, end: day * DAY + spans[i]!.end };
        if (accepts(at)) return at;
      }
    }
  }

  function walkForward(t: number, workLeft: number): number {
    let day = Math.floor(t / DAY);
    let from = t - day * DAY;
    for (;;) {
      for (const { start, end } of spansOn(day)) {
        if (end <= from) continue;
        const begin = Math.max(start, from);
        if (workLeft <= end - begin) return day * DAY + begin + workLeft;
        workLeft -= end - begin;
      }
      day++;
      from = 0;
      const weeks = wholeWeeks(plainDaysFrom(day), workLeft);
      day += weeks * WEEK;
      workLeft -= weeks * weekMinutes;
    }
  }

  function walkBack(t: number, workLeft: number): number {
    let day = Math.floor(t / DAY);
    let to = t - day * DAY;
    for (;;) {
      const spans = spansOn(day);
      for (let i = spans.length - 1; i >= 0; i--) {
        const { start, end } = spans[i]!;
        if (start >= to) continue;
        const finish = Math.min(end, to);
        if (workLeft <= finish - start) return day * DAY + finish - workLeft;
        workLeft -= finish - start;
      }
      day--;
      to = DAY;
      const weeks = wholeWeeks(plainDaysUpTo(day), workLeft);
      day -= weeks * WEEK;
      workLeft -= weeks * weekMinutes;
    }
  }

  function workFrom(from: number, to: number): number {
    const lastDay = Math.floor(to / DAY);
    let day = Math.floor(from / DAY);
    let fromInDay = from - day * DAY;
    let total = 0;
    for (;;) {
      const toInDay = day === lastDay ? to - day * DAY : DAY;
      for (const { start, end } of spansOn(day)) total += Math.max(0, Math.min(end, toInDay) - Math.max(start, fromInDay));
      if (day === lastDay) return total;
      day++;
      fromInDay = 0;
      const weeks = Math.min(Math.floor((lastDay - day) / WEEK), Math.floor(plainDaysFrom(day) / WEEK));
      day += weeks * WEEK;
      total += weeks * weekMinutes;
    }
  }

  return {
    nextStart(t) {
      const span = firstSpanAfter(t, (s) => s.end > t);
      return (span.start <= t ? t : span.start) as Moment;
    },
    nextFinish(t) {
      const span = firstSpanAfter(t, (s) => s.end >= t);
      return (span.start <= t ? t : span.start) as Moment;
    },
    prevFinish(t) {
      const span = lastSpanBefore(t, (s) => s.start < t);
      return (span.end >= t ? t : span.end) as Moment;
    },
    prevStart(t) {
      const span = lastSpanBefore(t, (s) => s.start <= t);
      return (span.end >= t ? t : span.end) as Moment;
    },
    walk(t, workMinutes) {
      if (workMinutes === 0) return t;
      return (workMinutes > 0 ? walkForward(t, workMinutes) : walkBack(t, -workMinutes)) as Moment;
    },
    workBetween(from, to) {
      return to >= from ? workFrom(from, to) : 0 - workFrom(to, from);
    },
  };
}

const ALL_DAY: Period[] = [{ start: "00:00", end: "24:00" }];

export const twentyFourHourCalendar = () =>
  workCalendar({ week: { mon: ALL_DAY, tue: ALL_DAY, wed: ALL_DAY, thu: ALL_DAY, fri: ALL_DAY, sat: ALL_DAY, sun: ALL_DAY }, exceptions: [] });

export function calendarFor(schedule: Schedule, calendarId: CalendarId): WorkCalendar {
  const calendar = schedule.calendars.find((c) => c.id === calendarId);
  if (!calendar) throw new Error(`The schedule has no calendar ${calendarId}`);
  return workCalendar(calendar);
}
