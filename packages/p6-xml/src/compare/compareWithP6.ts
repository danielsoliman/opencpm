import { calculateWith, describeValue, linkedLevelsOfEffort, localDateTimeSchema, requireSchedule, type ActivityId, type LocalDateTime, type Schedule } from "@opencpm/lang";
import type { RecordedLimitation, StoredDates, StoredDurations } from "../read.ts";
import { undoConflicts, type P6Conflict } from "./conflicts.ts";
import { DATES, searchDifferences, type ComparedActivities, type P6Difference } from "./differences.ts";
import { isRecordedLimitation, stopCode, treatmentOf, type NotComparedReason, type P6Record, type Treatment } from "./treatment.ts";

export type { P6Conflict } from "./conflicts.ts";
export type { P6Difference } from "./differences.ts";
export type { NotComparedReason } from "./treatment.ts";

/** One activity's result from `compareWithP6`, by `result`. `matches`: every date P6 stored is OpenCPM's, to the minute, and so are its Remaining and At Completion durations. `stale`: P6's dates aren't possible with what the file says now, and `conflicts` says what doesn't fit; most likely someone changed the file and didn't schedule the project again. `not-compared`: `reason` says why. `unexplained`: a date or a duration differs, nothing explains it, and the difference starts here; `throwsOff` names the activities it may have thrown off, none when only a duration differs. `thrown-off`: a date or a duration differs, and an unexplained activity ahead of it in the logic, or behind it for late dates, may be why. A level of effort is judged last, with every other open activity on P6's dates: when it matches there and didn't before, it's `thrown-off`, and it never throws off another activity. */
export type P6Comparison =
  | { id: ActivityId; result: "matches" }
  | { id: ActivityId; result: "stale"; conflicts: P6Conflict[] }
  | { id: ActivityId; result: "not-compared"; reason: NotComparedReason }
  | { id: ActivityId; result: "unexplained"; differences: P6Difference[]; throwsOff: ActivityId[] }
  | { id: ActivityId; result: "thrown-off"; differences: P6Difference[] };

const DATES_OUT_OF_RANGE = "C0803";

function refuse(wrong: string): never {
  throw new TypeError(`compareWithP6 needs the read importP6Xml returns: ${wrong}`);
}

const isObject = (value: unknown): value is Record<string, unknown> => Object.prototype.toString.call(value) === "[object Object]";
const isMap = (value: unknown): value is ReadonlyMap<unknown, unknown> => Object.prototype.toString.call(value) === "[object Map]";
const isStoredDate = (name: string): name is keyof StoredDates => [...DATES.early, ...DATES.late].some((date) => date === name);
const isStoredDuration = (name: string): name is keyof StoredDurations => name === "remaining" || name === "atCompletion";

function requireDate(id: ActivityId, name: string, value: unknown): LocalDateTime {
  const { data } = localDateTimeSchema.safeParse(value);
  return data ?? refuse(`${id}'s ${name} is ${describeValue(value)}, not a date and time such as "2027-03-01T08:00"`);
}

function requireDurations(id: ActivityId, durations: unknown): StoredDurations {
  if (!isObject(durations)) refuse(`${id}'s durations are ${describeValue(durations)}, not an object`);
  const kept: StoredDurations = {};
  for (const [name, minutes] of Object.entries(durations)) {
    if (!isStoredDuration(name)) refuse(`${id}'s durations hold ${name}, which isn't remaining or atCompletion`);
    if (minutes === undefined) continue;
    if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) refuse(`${id}'s ${name} is ${describeValue(minutes)}, not a number of work minutes`);
    kept[name] = minutes;
  }
  return kept;
}

function requireRecord(id: ActivityId, record: unknown): P6Record {
  if (!isObject(record)) refuse(record === undefined ? `activities has no entry for ${id}` : `the entry for ${id} is ${describeValue(record)}`);
  const { limitations, stored, durations = {} } = record;
  if (!Array.isArray(limitations)) refuse(`${id} has no list of limitations`);
  if (!isObject(stored)) refuse(`${id} has no stored dates; an activity P6 has no dates for needs an empty object`);
  const known = limitations.map((limitation: unknown): RecordedLimitation =>
    isRecordedLimitation(limitation) ? limitation : refuse(`${id} has the limitation ${describeValue(limitation)}, which OpenCPM doesn't know`),
  );
  const dates: StoredDates = {};
  for (const [name, value] of Object.entries(stored)) {
    if (!isStoredDate(name)) refuse(`${id} stores ${name}, which isn't an early or late date`);
    if (value !== undefined) dates[name] = requireDate(id, name, value);
  }
  return { limitations: known, stored: dates, durations: requireDurations(id, durations) };
}

function requireRead(read: unknown): { schedule: Schedule; records: ReadonlyMap<ActivityId, P6Record> } {
  if (!isObject(read)) refuse(`it got ${describeValue(read)}`);
  const schedule = requireSchedule(read["schedule"], "compareWithP6");
  const { activities } = read;
  if (!isMap(activities)) refuse(`activities is ${describeValue(activities)}, not a Map`);
  return { schedule, records: new Map(schedule.activities.map(({ id }) => [id, requireRecord(id, activities.get(id))])) };
}

const byId = (a: P6Comparison, b: P6Comparison) => (a.id < b.id ? -1 : 1);

const notCompared = (id: ActivityId, reason: NotComparedReason): P6Comparison => ({ id, result: "not-compared", reason });

/** Calculates the schedule a P6 XML file holds and compares its early and late dates, and its Remaining and At Completion durations, with the ones P6 stored the last time it scheduled the project: one result per activity, sorted by Activity ID. At Completion also matches when it's the work time from start to finish, which is what P6 Professional stores. Takes the `read` that `importP6Xml` returns, or any object with a `schedule` and, for each activity by ID, its `limitations`, its `stored` dates and, to have them compared, its `durations`. Changes nothing it's given. Throws only when given something else, naming the activity and the problem. */
export function compareWithP6(read: {
  schedule: Schedule;
  activities: ReadonlyMap<string, { limitations: readonly RecordedLimitation[]; stored: StoredDates; durations?: StoredDurations }>;
}): P6Comparison[] {
  const { schedule, records } = requireRead(read);
  const linked = linkedLevelsOfEffort(schedule);
  const treatments = new Map(schedule.activities.map((activity) => [activity.id, treatmentOf(activity, records.get(activity.id)!, linked.get(activity.id))]));

  const stop = stopCode(calculateWith(schedule, { pins: new Map() }));
  if (stop !== undefined && stop !== DATES_OUT_OF_RANGE) {
    return schedule.activities
      .map(({ id, progress }) => notCompared(id, progress.status === "complete" ? { kind: "complete" } : { kind: "not-calculated", code: stop }))
      .sort(byId);
  }

  const leftOut = new Set([...treatments].flatMap(([id, { kind }]) => (kind === "left-out" ? [id] : [])));
  const calculable: Schedule = {
    ...schedule,
    activities: schedule.activities
      .filter(({ id }) => !leftOut.has(id))
      .map((activity) => ({ ...activity, predecessors: activity.predecessors.filter(({ id }) => !leftOut.has(id)) })),
  };
  const { schedule: asP6HadIt, held, inP6, conflicts, pastExpectedFinish } = undoConflicts(calculable, treatments, records);
  const treatedAs = (kind: "compared" | "compared-last"): ComparedActivities =>
    new Map(
      [...treatments].flatMap(([id, treatment]) => {
        if (treatment.kind !== kind || conflicts.has(id) || pastExpectedFinish.has(id)) return [];
        const { stored, durations } = records.get(id)!;
        return [[id, { dates: treatment.dates, stored, durations }] as const];
      }),
    );
  const searched = searchDifferences(asP6HadIt, held, treatedAs("compared"), { pins: inP6, comparedLast: treatedAs("compared-last") });

  const comparisonOf = (id: ActivityId, treatment: Treatment): P6Comparison => {
    if (treatment.kind === "complete") return notCompared(id, { kind: "complete" });
    const found = conflicts.get(id);
    if (found) return { id, result: "stale", conflicts: found };
    if (searched.kind === "stopped") return notCompared(id, { kind: "not-calculated", code: searched.code });
    if ("reason" in treatment) return notCompared(id, treatment.reason);
    if (pastExpectedFinish.has(id)) return notCompared(id, { kind: "logic-past-expected-finish" });
    if (searched.complete.has(id)) return notCompared(id, { kind: "complete" });
    const unexplained = searched.unexplained.get(id);
    if (unexplained) return { id, result: "unexplained", ...unexplained };
    const differences = searched.thrownOff.get(id);
    return differences ? { id, result: "thrown-off", differences } : { id, result: "matches" };
  };
  return [...treatments].map(([id, treatment]) => comparisonOf(id, treatment)).sort(byId);
}
