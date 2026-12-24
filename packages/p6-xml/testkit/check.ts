import {
  RELATIONSHIP_TYPES,
  diagnosticCodes,
  parseProject,
  writeProject,
  type Activity,
  type ActivityId,
  type ActivityResult,
  type Calculated,
  type LocalDateTime,
  type RelationshipType,
  type Schedule,
} from "@opencpm/lang";
import { calendarFor, calculateWithPins, momentFrom, type ActivityDates, type Pin, type WorkCalendar } from "@opencpm/lang/testkit";
import { LIMITATION_ISSUES, type CpmIssue, type P6Read, type RecordedLimitation, type StoredDates } from "../src/read.ts";
import type { Answer } from "./answers.ts";

export type PinCause = "level-of-effort" | "as-late-as-possible" | RecordedLimitation | "no-dates" | "stale";
export type DateField = keyof ActivityDates;
export type Relationship = { predecessor: ActivityId; successor: ActivityId; type: RelationshipType };
export type DroppedByHand = { predecessor: string; successor: string; type: RelationshipType; reason: string };
type CheckedField = Exclude<keyof Answer, "id">;
type CheckedValues = Partial<Omit<Answer, "id">>;
type CheckedValue = LocalDateTime | number | boolean;
export type Difference = { id: ActivityId; field: CheckedField; p6: CheckedValue; computed?: CheckedValue };
type Comparison<Field extends CheckedField> = { compared: Record<Field, number>; differences: Difference[] };

export type CheckCounts = {
  compared: Record<DateField, number>;
  pins: Partial<Record<PinCause, number>>;
  dropped: number;
};

export type CheckResult = {
  calculated: Calculated;
  counts: CheckCounts;
  pins: ReadonlyMap<ActivityId, PinCause>;
  dropped: Relationship[];
  differences: Difference[];
};

const FLOAT_TOLERANCE_HOURS = 1 / 120;

const DATE_FIELDS = ["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const satisfies readonly DateField[];
const ANSWER_FIELDS = [...DATE_FIELDS, "totalFloatHours", "freeFloatHours", "critical"] as const satisfies readonly CheckedField[];

const PIN_CAUSES = [
  "level-of-effort",
  "as-late-as-possible",
  "resource-dependent",
  "expected-finish",
  "suspend-resume",
  "no-dates",
  "stale",
] as const satisfies readonly PinCause[];

export const PIN_CAUSE_ISSUES: Record<PinCause, CpmIssue | undefined> = {
  "level-of-effort": diagnosticCodes.C0910.issue,
  "as-late-as-possible": diagnosticCodes.C0911.issue,
  ...LIMITATION_ISSUES,
  "no-dates": undefined,
  stale: undefined,
};

function writtenAndParsed(schedule: Schedule): Schedule {
  const { schedule: parsed, diagnostics } = parseProject(writeProject(schedule));
  if (!parsed) throw new Error(`The written fixture doesn't parse: ${diagnostics.map((d) => `${d.code} ${d.message}`).join("; ")}`);
  return parsed;
}

const isTaskDependent = (activity: Activity, limitations: readonly RecordedLimitation[]) =>
  activity.kind === "activity" && !limitations.includes("resource-dependent");

function storedOf(read: P6Read, id: ActivityId) {
  const record = read.activities.get(id);
  if (!record) throw new Error(`No P6 record for ${id}`);
  return record;
}

function calendars(schedule: Schedule): (activity: Activity) => WorkCalendar {
  const cache = new Map<string, WorkCalendar>();
  return (activity) => {
    const id = activity.calendar ?? schedule.project.calendar;
    let calendar = cache.get(id);
    if (!calendar) {
      calendar = calendarFor(schedule, id);
      cache.set(id, calendar);
    }
    return calendar;
  };
}

function staleByDuration(activity: Activity, stored: StoredDates, calendar: WorkCalendar): boolean {
  if (activity.kind !== "activity" || activity.progress.status !== "not-started" || activity.duration === 0) return false;
  if (stored.earlyStart === undefined || stored.earlyFinish === undefined) return false;
  return calendar.workBetween(momentFrom(stored.earlyStart), momentFrom(stored.earlyFinish)) !== activity.duration;
}

function addedAfterCalculation(schedule: Schedule, read: P6Read, calendarOf: (activity: Activity) => WorkCalendar): Relationship[] {
  const byId = new Map(schedule.activities.map((activity) => [activity.id, activity]));
  return schedule.activities.flatMap((successor) => {
    const successorRecord = storedOf(read, successor.id);
    if (successor.progress.status !== "not-started" || !isTaskDependent(successor, successorRecord.limitations)) return [];
    const successorStart = successorRecord.stored.earlyStart;
    if (successorStart === undefined) return [];
    return successor.predecessors.flatMap((link) => {
      const predecessor = byId.get(link.id);
      if (!predecessor || link.type !== "FS" || predecessor.progress.status !== "not-started") return [];
      const record = storedOf(read, predecessor.id);
      const finish = record.stored.earlyFinish;
      if (!isTaskDependent(predecessor, record.limitations) || record.limitations.includes("expected-finish")) return [];
      if (predecessor.constraint?.kind === "as-late-as-possible" || finish === undefined) return [];
      const earliestStart = calendarOf(predecessor).walk(momentFrom(finish), link.lag);
      return momentFrom(successorStart) < earliestStart ? [{ predecessor: predecessor.id, successor: successor.id, type: link.type }] : [];
    });
  });
}

function completedAfterCalculation(schedule: Schedule, read: P6Read): ActivityId[] {
  const dataDate = momentFrom(schedule.project.dataDate);
  const completedLate = new Set(
    schedule.activities
      .filter((activity) => {
        const earlyStart = storedOf(read, activity.id).stored.earlyStart;
        return activity.progress.status === "complete" && earlyStart !== undefined && momentFrom(earlyStart) > dataDate;
      })
      .map((activity) => activity.id),
  );
  return schedule.activities.flatMap((activity) => [
    ...(completedLate.has(activity.id) ? activity.predecessors.map((link) => link.id) : []),
    ...(activity.predecessors.some((link) => completedLate.has(link.id)) ? [activity.id] : []),
  ]);
}

function pinCause(activity: Activity, record: ReturnType<typeof storedOf>, stale: boolean): PinCause | undefined {
  if (activity.progress.status === "complete") return undefined;
  if (activity.kind === "level-of-effort") return "level-of-effort";
  if (activity.constraint?.kind === "as-late-as-possible") return "as-late-as-possible";
  const limitation = (["resource-dependent", "expected-finish", "suspend-resume"] as const).find((l) => record.limitations.includes(l));
  if (limitation) return limitation;
  if (record.stored.earlyStart === undefined && record.stored.earlyFinish === undefined) return "no-dates";
  return stale ? "stale" : undefined;
}

function pinOf(id: ActivityId, stored: StoredDates): Pin {
  const earlyStart = stored.earlyStart ?? stored.earlyFinish;
  const earlyFinish = stored.earlyFinish ?? stored.earlyStart;
  const lateStart = stored.lateStart ?? stored.lateFinish;
  const lateFinish = stored.lateFinish ?? stored.lateStart;
  if (earlyStart === undefined && lateFinish === undefined) return "no-dates";
  if (!earlyStart || !earlyFinish || !lateStart || !lateFinish) throw new Error(`${id} is pinned with only some of its P6 dates`);
  return { earlyStart, earlyFinish, lateStart, lateFinish };
}

const sameRelationship = (a: Relationship, b: Relationship) => a.predecessor === b.predecessor && a.successor === b.successor && a.type === b.type;

function withoutRelationships(schedule: Schedule, dropped: readonly Relationship[]): Schedule {
  return {
    ...schedule,
    activities: schedule.activities.map((activity) => ({
      ...activity,
      predecessors: activity.predecessors.filter((link) => !dropped.some((d) => sameRelationship(d, { predecessor: link.id, successor: activity.id, type: link.type }))),
    })),
  };
}

function listedRelationship(schedule: Schedule, entry: DroppedByHand): Relationship {
  const successor = schedule.activities.find((a) => a.id === entry.successor);
  const link = successor?.predecessors.find((l) => l.id === entry.predecessor && l.type === entry.type);
  if (!successor || !link) throw new Error(`dropped.json names ${entry.predecessor} ${entry.type} ${entry.successor}, which the fixture doesn't have`);
  return { predecessor: link.id, successor: successor.id, type: link.type };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isRelationshipType = (value: unknown): value is RelationshipType => RELATIONSHIP_TYPES.some((type) => type === value);

function droppedEntry(value: unknown, where: string): DroppedByHand {
  if (!isRecord(value)) throw new Error(`${where} isn't an object`);
  const { predecessor, successor, type, reason } = value;
  if (typeof predecessor !== "string" || typeof successor !== "string" || !isRelationshipType(type) || typeof reason !== "string" || reason === "") {
    throw new Error(`${where} needs a predecessor, a successor, a relationship type and a reason`);
  }
  return { predecessor, successor, type, reason };
}

export function droppedByHandFrom(json: unknown): ReadonlyMap<string, DroppedByHand[]> {
  if (!isRecord(json)) throw new Error("dropped.json isn't an object of fixtures");
  return new Map(
    Object.entries(json).map(([fixture, entries]) => {
      if (!Array.isArray(entries)) throw new Error(`dropped.json's ${fixture} isn't a list`);
      return [fixture, entries.map((entry, i) => droppedEntry(entry, `dropped.json's ${fixture}[${i}]`))];
    }),
  );
}

function valuesIn(result: ActivityResult | undefined): CheckedValues {
  switch (result?.result) {
    case "scheduled":
    case "late-only":
      return result;
    case "complete":
    case "not-calculated":
    case undefined:
      return {};
  }
}

const sameValue = (p6: CheckedValue, computed: CheckedValue | undefined) =>
  typeof p6 === "number" && typeof computed === "number" ? Math.abs(p6 - computed) < FLOAT_TOLERANCE_HOURS : p6 === computed;

function compare<Field extends CheckedField>(
  fields: readonly Field[],
  calculated: Calculated,
  p6Values: readonly (readonly [ActivityId, CheckedValues])[],
): Comparison<Field> {
  const results = new Map(calculated.activities.map((result) => [result.id, result]));
  const compared = Object.fromEntries(fields.map((field) => [field, 0])) as Record<Field, number>;
  const differences: Difference[] = [];
  for (const [id, values] of p6Values) {
    const ours = valuesIn(results.get(id));
    for (const field of fields) {
      const p6 = values[field];
      if (p6 === undefined) continue;
      compared[field]++;
      const computed = ours[field];
      if (!sameValue(p6, computed)) differences.push({ id, field, p6, ...(computed === undefined ? {} : { computed }) });
    }
  }
  return { compared, differences };
}

const datesPrimaveraCloudLeavesBlank = (activity: Activity): readonly DateField[] =>
  activity.kind !== "milestone" ? [] : activity.edge === "start" ? ["earlyFinish", "lateFinish"] : ["earlyStart", "lateStart"];

export function checkAgainstAnswers(schedule: Schedule, calculated: Calculated, answers: readonly Answer[]): Difference[] {
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  const answered = schedule.activities.map((activity) => {
    const answer = byId.get(activity.id);
    if (!answer) throw new Error(`Primavera Cloud has no answer for ${activity.id}`);
    byId.delete(activity.id);
    const blank = datesPrimaveraCloudLeavesBlank(activity);
    const missing = DATE_FIELDS.find((field) => answer[field] === undefined && !blank.includes(field));
    if (missing) throw new Error(`Primavera Cloud's answer for ${activity.id} has no ${missing}`);
    return [activity.id, answer] as const;
  });
  if (byId.size > 0) throw new Error(`The schedule doesn't have ${[...byId.keys()].join(", ")}, which Primavera Cloud answered`);
  return compare(ANSWER_FIELDS, calculated, answered).differences;
}

export function checkAgainstP6(read: P6Read, droppedByHand: readonly DroppedByHand[]): CheckResult {
  const schedule = writtenAndParsed(read.schedule);
  const calendarOf = calendars(schedule);
  const byStaleRule = addedAfterCalculation(schedule, read, calendarOf);
  const staleIds = new Set<ActivityId>([...byStaleRule.map((r) => r.successor), ...completedAfterCalculation(schedule, read)]);
  for (const activity of schedule.activities) {
    if (staleByDuration(activity, storedOf(read, activity.id).stored, calendarOf(activity))) staleIds.add(activity.id);
  }

  const pins = new Map<ActivityId, PinCause>();
  const pinDates = new Map<ActivityId, Pin>();
  for (const activity of schedule.activities) {
    const record = storedOf(read, activity.id);
    const cause = pinCause(activity, record, staleIds.has(activity.id));
    if (!cause) continue;
    pins.set(activity.id, cause);
    pinDates.set(activity.id, cause === "no-dates" ? "no-dates" : pinOf(activity.id, record.stored));
  }

  const dropped = [...byStaleRule, ...droppedByHand.map((entry) => listedRelationship(schedule, entry))];
  const calculated = calculateWithPins(withoutRelationships(schedule, dropped), { pins: pinDates });
  const stored = schedule.activities
    .filter((activity) => activity.progress.status !== "complete" && !pins.has(activity.id))
    .map((activity) => [activity.id, storedOf(read, activity.id).stored] as const);
  const { compared, differences } = compare(DATE_FIELDS, calculated, stored);

  const pinCounts: Partial<Record<PinCause, number>> = {};
  for (const cause of pins.values()) pinCounts[cause] = (pinCounts[cause] ?? 0) + 1;
  return { calculated, counts: { compared, pins: pinCounts, dropped: dropped.length }, pins, dropped, differences };
}

export function summary(name: string, result: CheckResult): string {
  const { compared, pins } = result.counts;
  const total = DATE_FIELDS.reduce((sum, field) => sum + compared[field], 0);
  const matched = total - result.differences.length;
  const lines = [
    `${name}: ${matched} of ${total} P6 dates match (${DATE_FIELDS.map((field) => `${field} ${compared[field]}`).join(", ")})`,
    ...PIN_CAUSES.flatMap((cause) => {
      const count = pins[cause];
      const issue = PIN_CAUSE_ISSUES[cause];
      return count ? [`  pinned ${cause}: ${count}${issue ? ` (${issue})` : ""}`] : [];
    }),
    ...result.dropped.map((r) => `  dropped ${r.predecessor} ${r.type} ${r.successor}`),
  ];
  return lines.join("\n");
}
