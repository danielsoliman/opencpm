import type { Durations } from "../schema/calculated.ts";
import type { Activity } from "../schema/schedule.ts";
import { momentFrom, type Moment, type WorkCalendar } from "./calendar.ts";

type WorkMinutes = { planned: number; remaining: number; actual: number; percentComplete: number };

function percentComplete(planned: number, remaining: number): number {
  if (planned === 0) return remaining === 0 ? 100 : 0;
  return Math.max(0, Math.round(((planned - remaining) * 10_000) / planned) / 100);
}

function workMinutes({ duration: planned, progress }: Extract<Activity, { kind: "activity" }>, calendar: WorkCalendar, dataDate: Moment, remaining: number): WorkMinutes {
  switch (progress.status) {
    case "not-started":
      return { planned: remaining, remaining, actual: 0, percentComplete: 0 };
    case "in-progress": {
      const actual = Math.max(0, calendar.workBetween(momentFrom(progress.actualStart), dataDate));
      return { planned, remaining, actual, percentComplete: percentComplete(planned, remaining) };
    }
    case "complete":
      return { planned, remaining: 0, actual: calendar.workBetween(momentFrom(progress.actualStart), momentFrom(progress.actualFinish)), percentComplete: 100 };
  }
}

const inHours = ({ planned, remaining, actual, percentComplete: durationPercentComplete }: WorkMinutes): Durations => ({
  plannedHours: planned / 60,
  remainingHours: remaining / 60,
  actualHours: actual / 60,
  atCompletionHours: (actual + remaining) / 60,
  durationPercentComplete,
});

export function durationsOf(activity: Activity, calendar: WorkCalendar, dataDate: Moment, remaining: number): Durations | undefined {
  switch (activity.kind) {
    case "activity":
      return inHours(workMinutes(activity, calendar, dataDate, remaining));
    case "milestone":
      return inHours({ planned: 0, remaining: 0, actual: 0, percentComplete: activity.progress.status === "complete" ? 100 : 0 });
    case "level-of-effort":
      return undefined;
  }
}
