import assert from "node:assert/strict";
import { activityIdSchema, durationMinutesSchema, lagMinutesSchema, localDateTimeSchema, type Activity, type Constraint, type DatedConstraintKind, type Durations, type Predecessor, type Schedule } from "@opencpm/lang";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import type { P6Comparison } from "../src/compare/compareWithP6.ts";
import type { RecordedLimitation, StoredDates, StoredDurations } from "../src/read.ts";
import { loadCpm } from "./fixtures.ts";

export type P6Records = ReadonlyMap<string, { limitations: RecordedLimitation[]; stored: StoredDates; durations: StoredDurations }>;

const EARLY = ["earlyStart", "earlyFinish"] as const;
const LATE = ["lateStart", "lateFinish"] as const;

const unconstrained = ({ constraint: _constraint, ...activity }: Activity): Activity => activity;

const withoutAsLateAsPossible = (activity: Activity): Activity => (activity.constraint?.kind === "as-late-as-possible" ? unconstrained(activity) : activity);

const storedDurations = (durations: Pick<Durations, "remainingHours" | "atCompletionHours"> | undefined): StoredDurations =>
  durations === undefined ? {} : { remaining: Math.round(durations.remainingHours * 60), atCompletion: Math.round(durations.atCompletionHours * 60) };

/** What P6 would have stored for a schedule, with OpenCPM's calculation standing in for P6's. An As Late As Possible activity, whose early dates OpenCPM doesn't show, takes the ones the schedule gives without that constraint, and so does a level of effort, which may need them. */
export function p6Dates(schedule: Schedule): P6Records {
  const resultsById = (of: Schedule) => {
    const { calculated, activities, diagnostics } = calculate(of);
    assert.ok(calculated, JSON.stringify(diagnostics));
    return new Map(activities.map((result) => [result.id, result]));
  };
  const late = resultsById(schedule);
  const early = resultsById({ ...schedule, activities: schedule.activities.map(withoutAsLateAsPossible) });
  return new Map(
    schedule.activities.map(({ id, kind }) => {
      const stored: StoredDates = {};
      const earlyResult = early.get(id);
      const lateResult = kind === "level-of-effort" ? earlyResult : late.get(id);
      if (earlyResult && "earlyStart" in earlyResult) for (const date of EARLY) stored[date] = earlyResult[date];
      if (lateResult && "lateStart" in lateResult) for (const date of LATE) stored[date] = lateResult[date];
      return [id, { limitations: [], stored, durations: earlyResult && "durations" in earlyResult ? storedDurations(earlyResult.durations) : {} }];
    }),
  );
}

type ProjectLines = { dataDate?: string; finishBy?: string; outOfSequence?: string; options?: string };

export const madeUp = (activities: string, { dataDate = "2027-01-11", finishBy, outOfSequence = "retained-logic", options }: ProjectLines = {}): Schedule =>
  loadCpm({
    "project.cpm": [
      'project "Made up"',
      "    id MADE-UP",
      "    start 2027-01-04",
      `    data-date ${dataDate}`,
      "    calendar 5day",
      `    out-of-sequence ${outOfSequence}`,
      ...(finishBy === undefined ? [] : [`    finish-by ${finishBy}`]),
      ...(options === undefined ? [] : [`    ${options}`]),
      "",
    ].join("\n"),
    "5day.cpm": 'calendar 5day "Five day"\n    hours-per-day 8\n    mon-fri 08:00-12:00 13:00-17:00\n',
    "activities.cpm": activities,
  });

export function edited(schedule: Schedule, id: string, edit: (activity: Activity) => Activity): Schedule {
  assert.ok(schedule.activities.some((activity) => activity.id === id), `no activity ${id}`);
  return { ...schedule, activities: schedule.activities.map((activity) => (activity.id === id ? edit(activity) : activity)) };
}

const minutes = (days: number) => days * 480;

export const withDuration = (schedule: Schedule, id: string, days: number): Schedule =>
  edited(schedule, id, (activity) => {
    assert.equal(activity.kind, "activity");
    return { ...activity, duration: durationMinutesSchema.parse(minutes(days)) };
  });

export const withRemaining = (schedule: Schedule, id: string, days: number): Schedule =>
  edited(schedule, id, (activity) => {
    assert.ok(activity.kind === "activity" && activity.progress.status === "in-progress");
    const { status, actualStart } = activity.progress;
    return { ...activity, progress: { status, actualStart, remaining: durationMinutesSchema.parse(minutes(days)) } };
  });

export const withPredecessor = (schedule: Schedule, id: string, predecessor: string, type: Predecessor["type"], lagDays = 0): Schedule =>
  edited(schedule, id, (activity) => ({
    ...activity,
    predecessors: [
      ...activity.predecessors.filter((link) => link.id !== predecessor || link.type !== type),
      { id: activityIdSchema.parse(predecessor), type, lag: lagMinutesSchema.parse(minutes(lagDays)) },
    ],
  }));

export const constrained = (schedule: Schedule, id: string, constraint: Constraint): Schedule =>
  edited(schedule, id, (activity) => {
    assert.ok(activity.kind !== "level-of-effort", `${id} is a level of effort, so it can't have a constraint`);
    return { ...activity, constraint };
  });

export const withConstraint = (schedule: Schedule, id: string, kind: DatedConstraintKind, at: string): Schedule =>
  constrained(schedule, id, { kind, at: localDateTimeSchema.parse(at) });

export const withDataDate = (schedule: Schedule, at: string): Schedule => ({ ...schedule, project: { ...schedule.project, dataDate: localDateTimeSchema.parse(at) } });

export const withoutConstraint = (schedule: Schedule, ...ids: string[]): Schedule =>
  ids.reduce((without, id) => edited(without, id, unconstrained), schedule);

export const withStored = (records: P6Records, id: string, dates: Record<string, string>): P6Records =>
  withRecord(records, id, { stored: { ...records.get(id)!.stored, ...Object.fromEntries(Object.entries(dates).map(([name, at]) => [name, localDateTimeSchema.parse(at)])) } });

export function withoutLinksBetweenLevelsOfEffort(schedule: Schedule): Schedule {
  const ids = new Set(schedule.activities.filter(({ kind }) => kind === "level-of-effort").map(({ id }) => id));
  const unlinked = (activity: Activity): Activity => (ids.has(activity.id) ? { ...activity, predecessors: activity.predecessors.filter(({ id }) => !ids.has(id)) } : activity);
  return { ...schedule, activities: schedule.activities.map(unlinked) };
}

export const withRecord = (records: P6Records, id: string, change: { limitations?: RecordedLimitation[]; stored?: StoredDates; durations?: StoredDurations }): P6Records =>
  new Map([...records, [id, { limitations: [], stored: {}, durations: {}, ...records.get(id), ...change }]]);

export const resultsOf = (comparisons: readonly P6Comparison[]): Record<string, P6Comparison["result"]> => Object.fromEntries(comparisons.map(({ id, result }) => [id, result]));

export function resultOf<Result extends P6Comparison["result"]>(comparisons: readonly P6Comparison[], id: string, result: Result): Extract<P6Comparison, { result: Result }> {
  const found = comparisons.find((comparison) => comparison.id === id);
  assert.equal(found?.result, result, id);
  return found as Extract<P6Comparison, { result: Result }>;
}

export function frozen<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const inner of value instanceof Map ? value.values() : Object.values(value)) frozen(inner);
  return Object.freeze(value);
}
