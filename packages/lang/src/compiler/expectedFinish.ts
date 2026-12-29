import { expectedFinishOf } from "../schema/actuals.ts";
import { whereOf, type Diagnostic } from "../schema/diagnostic.ts";
import type { Activity, Constraint, Schedule } from "../schema/schedule.ts";
import { localDateTimeFromMinutes, type LocalDateTime } from "../schema/time.ts";
import type { DurationMinutes } from "../schema/workTime.ts";
import { momentFrom, type Moment, type WorkCalendar } from "./calendar.ts";
import type { Dates, Graph } from "./graph.ts";

export type ExpectedFinish = { activity: Activity; index: number; expectedFinish: LocalDateTime };

const spoken = (at: LocalDateTime) => at.replace("T", " ");

const byDateThenId = (a: ExpectedFinish, b: ExpectedFinish) =>
  a.expectedFinish === b.expectedFinish ? (a.activity.id < b.activity.id ? -1 : 1) : a.expectedFinish < b.expectedFinish ? -1 : 1;

export function expectedFinishes({ activities }: Schedule): ExpectedFinish[] {
  const found = activities.flatMap((activity, index) => {
    const expectedFinish = expectedFinishOf(activity);
    return expectedFinish === undefined ? [] : [{ activity, index, expectedFinish }];
  });
  return found.sort(byDateThenId);
}

export const passedExpectedFinishes = (schedule: Schedule): ExpectedFinish[] =>
  expectedFinishes(schedule).filter(({ expectedFinish }) => expectedFinish <= schedule.project.dataDate);

export const passedExpectedFinishWarnings = (schedule: Schedule): Diagnostic[] =>
  passedExpectedFinishes(schedule).map(({ activity, index, expectedFinish }) => ({
    code: "C0705",
    severity: "warning",
    where: whereOf(activity.source, `activities[${index}]`),
    message: `${activity.id} isn't complete, and its expected finish, ${spoken(expectedFinish)}, isn't after the data date`,
  }));

export const notStartedExpectedFinishWarnings = (schedule: Schedule): Diagnostic[] =>
  expectedFinishes(schedule)
    .filter(({ activity }) => activity.kind === "activity" && activity.progress.status === "not-started")
    .map(({ activity, index, expectedFinish }) => ({
      code: "C0707",
      severity: "warning",
      where: whereOf(activity.source, `activities[${index}]`),
      message: `${activity.id} hasn't started, so its expected finish, ${spoken(expectedFinish)}, sets its duration: if an FS or SS predecessor delays its start, it gets shorter instead of finishing later`,
    }));

function whatAnExpectedFinishLeavesOf(constraint: Constraint | undefined): Constraint | undefined {
  switch (constraint?.kind) {
    case "finish-on":
      return { kind: "finish-on-or-before", at: constraint.at };
    case "finish-on-or-after":
      return undefined;
    default:
      return constraint;
  }
}

export function withFixedDuration(activity: Extract<Activity, { kind: "activity" }>, minutes: DurationMinutes): Activity {
  const { progress } = activity;
  if (progress.status === "in-progress") return { ...activity, progress: { status: progress.status, actualStart: progress.actualStart, remaining: minutes } };
  if (expectedFinishOf(activity) === undefined) return { ...activity, duration: minutes };
  const { constraint, ...unconstrained } = activity;
  const left = whatAnExpectedFinishLeavesOf(constraint);
  return { ...unconstrained, ...(left && { constraint: left }), duration: minutes, progress: { status: "not-started" } };
}

function isMet(activity: Activity, calendar: WorkCalendar, own: Dates, date: Moment): boolean {
  return activity.kind === "milestone" ? calendar.workBetween(date, own.finish) <= 0 : own.start < date && own.finish <= date;
}

export function missedExpectedFinishWarnings({ schedule, nodes }: Graph, early: readonly (Dates | undefined)[]): Diagnostic[] {
  return expectedFinishes(schedule).flatMap(({ activity, index, expectedFinish }): Diagnostic[] => {
    const own = early[index];
    if (!own || expectedFinish <= schedule.project.dataDate || isMet(activity, nodes[index]!.calendar, own, momentFrom(expectedFinish))) return [];
    return [
      {
        code: "C0706",
        severity: "warning",
        where: whereOf(activity.source, `activities[${index}]`),
        message: `${activity.id} can't finish by its expected finish, ${spoken(expectedFinish)}: logic or a start constraint holds it to ${spoken(localDateTimeFromMinutes(own.finish))}`,
      },
    ];
  });
}
