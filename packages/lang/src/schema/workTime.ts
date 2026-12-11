import { z } from "zod";

export const durationMinutesSchema = z.number().int().nonnegative().brand<"DurationMinutes">();
export const lagMinutesSchema = z.number().int().brand<"LagMinutes">();

export type DurationMinutes = z.infer<typeof durationMinutesSchema>;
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

export function formatWorkTime(minutes: number, hoursPerDay: number): string {
  const { days, hours, minutes: rest } = minutesToParts(minutes, hoursPerDay);
  const spelled = `${days > 0 ? `${days}d` : ""}${hours > 0 ? `${hours}h` : ""}${rest > 0 ? `${rest}m` : ""}`;
  return spelled === "" ? "0d" : spelled;
}
