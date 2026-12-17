import { z } from "zod";
import { describeValue } from "./requireInput.ts";

/** The shape of a `DurationMinutes`: a whole number of work minutes, zero or more. */
export const durationMinutesSchema = z.number().int().nonnegative().brand<"DurationMinutes">();
/** The shape of a `LagMinutes`: a whole number of work minutes, negative for a lead. */
export const lagMinutesSchema = z.number().int().brand<"LagMinutes">();

/** A duration in work minutes on the activity's calendar. `.cpm` writes it in `d`, `h` and `m`, a `d` being the calendar's `hours-per-day`. */
export type DurationMinutes = z.infer<typeof durationMinutesSchema>;
/** A lag in work minutes on the lag calendar, negative for a lead. `.cpm` writes it in `d`, `h` and `m`. */
export type LagMinutes = z.infer<typeof lagMinutesSchema>;

export type WorkTimeParts = { days: number; hours: number; minutes: number };

const WORK_TIME = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?$/;

export function parseWorkTime(text: string): WorkTimeParts | undefined {
  const match = WORK_TIME.exec(text);
  if (!match || text === "") return undefined;
  const [, days = "0", hours = "0", minutes = "0"] = match;
  return { days: Number(days), hours: Number(hours), minutes: Number(minutes) };
}

export function partsToMinutes(parts: WorkTimeParts, hoursPerDay: number): number {
  return Math.round(parts.days * hoursPerDay * 60) + parts.hours * 60 + parts.minutes;
}

export function minutesToParts(minutes: number, hoursPerDay: number): WorkTimeParts {
  const minutesPerDay = Math.round(hoursPerDay * 60);
  const days = Math.floor(minutes / minutesPerDay);
  const rest = minutes - days * minutesPerDay;
  return { days, hours: Math.floor(rest / 60), minutes: rest % 60 };
}

/** Spells work minutes the way `.cpm` writes them, such as `2d4h30m`, a `d` being `hoursPerDay` hours. Zero is `0d`; negative minutes, such as negative float, get a leading `-`. Throws when `minutes` isn't a whole number or `hoursPerDay` isn't a number above 0: `.cpm` has no part minutes, so round hours × 60 first. */
export function formatWorkTime(minutes: number, hoursPerDay: number): string {
  if (!Number.isInteger(minutes)) throw new TypeError(`formatWorkTime needs whole minutes, not ${describeValue(minutes)}`);
  if (!(Number.isFinite(hoursPerDay) && hoursPerDay > 0)) throw new TypeError(`formatWorkTime needs hours per day above 0, not ${describeValue(hoursPerDay)}`);
  const { days, hours, minutes: rest } = minutesToParts(Math.abs(minutes), hoursPerDay);
  const spelled = `${days > 0 ? `${days}d` : ""}${hours > 0 ? `${hours}h` : ""}${rest > 0 ? `${rest}m` : ""}`;
  return spelled === "" ? "0d" : `${minutes < 0 ? "-" : ""}${spelled}`;
}
