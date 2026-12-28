import {
  backwardBound,
  backwardLimits,
  buildGraph,
  counts,
  expectedFinishOf,
  forwardBound,
  forwardBounds,
  localDateTimeFromMinutes,
  momentFrom,
  RELATIONSHIP_TYPES,
  shapeFrom,
  withFixedDuration,
  type Activity,
  type ActivityId,
  type Bound,
  type Constraint,
  type Dates,
  type DurationMinutes,
  type Graph,
  type LagMinutes,
  type Link,
  type LocalDateTime,
  type Moment,
  type Pin,
  type Predecessor,
  type Schedule,
} from "@opencpm/lang";
import type { StoredDurations } from "../read.ts";
import { pinOf } from "./differences.ts";
import type { P6Dates, P6Record, Treatment } from "./treatment.ts";

/** One thing in the file that P6's stored dates don't fit, by `kind`. `duration`: the file's duration and the one P6's late dates span, both remaining durations when the activity is in progress. `expected-finish`: the date the file has now, which isn't where P6 finishes the activity, or is later than where P6 has the milestone. `relationship`: the predecessor and type, always on the successor. `constraint`: the one on the activity now. `data-date`: P6 starts the activity before the file's data date. */
export type P6Conflict =
  | { kind: "duration"; scheduleMinutes: DurationMinutes; p6Minutes: DurationMinutes }
  | { kind: "expected-finish"; expectedFinish: LocalDateTime }
  | { kind: "relationship"; predecessor: ActivityId; type: Predecessor["type"] }
  | { kind: "constraint"; constraint: Constraint }
  | { kind: "data-date" };

type EarlyFinish = "stored" | "worked-out" | "unsure";
type WithP6Dates = { dates: P6Dates; earlyFinish: EarlyFinish; tested: boolean };
type ChangedDuration = Extract<P6Conflict, { kind: "duration" }>;
type MovedExpectedFinish = Extract<P6Conflict, { kind: "expected-finish" }>;
type ChangedWork = ChangedDuration | MovedExpectedFinish;

export type WithoutConflicts = {
  schedule: Schedule;
  held: ReadonlyMap<ActivityId, Pin>;
  conflicts: ReadonlyMap<ActivityId, P6Conflict[]>;
  pastExpectedFinish: ReadonlySet<ActivityId>;
};

const hasP6Dates = (treatment: Treatment) => treatment.kind === "compared" || treatment.kind === "held";
const holdsOf = (treatment: Treatment) => (treatment.kind === "held" ? treatment.holds : []);

function remainingInTheFile(activity: Extract<Activity, { kind: "activity" }>, durations: StoredDurations): DurationMinutes | undefined {
  if (expectedFinishOf(activity) !== undefined) return durations.remaining === undefined ? undefined : (Math.round(durations.remaining) as DurationMinutes);
  return activity.progress.status === "in-progress" ? activity.progress.remaining : activity.duration;
}

function changedDuration(graph: Graph, index: number, treatment: Treatment, durations: StoredDurations): ChangedDuration | undefined {
  const { activity } = graph.nodes[index]!;
  if (activity.kind !== "activity" || activity.progress.status === "complete") return undefined;
  if (!hasP6Dates(treatment) || holdsOf(treatment).includes("held-with-unknown-duration")) return undefined;
  const scheduleMinutes = remainingInTheFile(activity, durations);
  if (scheduleMinutes === undefined) return undefined;
  const p6Minutes = lateSpan(graph, index, treatment.dates);
  return p6Minutes === scheduleMinutes ? undefined : { kind: "duration", scheduleMinutes, p6Minutes };
}

function finishLogicPastExpectedFinish(graph: Graph, index: number, treatment: Treatment, early: readonly (Dates | undefined)[]): ReadonlySet<Predecessor> {
  const { activity, calendar, role, predecessors: links } = graph.nodes[index]!;
  if (!hasP6Dates(treatment) || role.kind !== "scheduled" || role.work.kind !== "until") return new Set();
  const { expectedFinish } = role.work;
  const isPast = (at: Moment) => calendar.workBetween(expectedFinish, at) > 0;
  const needsItLater = (link: Link) => {
    if (!counts(graph, link) || (link.type !== "FF" && link.type !== "SF")) return false;
    if (graph.nodes[link.predecessor]!.role.kind === "carries-logic") return isPast(treatment.dates.early.finish);
    const bound = forwardBound(graph, link, early);
    return bound !== undefined && isPast(bound.at);
  };
  return new Set(activity.predecessors.filter((_, i) => needsItLater(links[i]!)));
}

function movedExpectedFinish(graph: Graph, index: number, treatment: Treatment): MovedExpectedFinish | undefined {
  const { activity, calendar, role } = graph.nodes[index]!;
  const date = expectedFinishOf(activity);
  if (date === undefined || treatment.kind !== "compared" || role.kind !== "scheduled") return undefined;
  const { start, finish } = treatment.dates.early;
  const workToTheDate = calendar.workBetween(start, momentFrom(date));
  const fits = activity.kind === "milestone" ? workToTheDate <= 0 : calendar.workBetween(start, finish) === Math.max(0, workToTheDate);
  return fits ? undefined : { kind: "expected-finish", expectedFinish: date };
}

function changedWork(graph: Graph, index: number, treatment: Treatment, durations: StoredDurations, isPastExpectedFinish: boolean): ChangedWork | undefined {
  return changedDuration(graph, index, treatment, durations) ?? (isPastExpectedFinish ? undefined : movedExpectedFinish(graph, index, treatment));
}

const lateSpan = (graph: Graph, index: number, { late }: P6Dates) => graph.nodes[index]!.calendar.workBetween(late.start, late.finish) as DurationMinutes;

function withP6Dates(graph: Graph, index: number, treatment: Treatment, changed: ChangedWork | undefined, isPastExpectedFinish: boolean): WithP6Dates | undefined {
  if (!hasP6Dates(treatment)) return undefined;
  const { dates } = treatment;
  const { early } = dates;
  const tested = treatment.kind === "compared" && (changed !== undefined || !isPastExpectedFinish);
  if (holdsOf(treatment).includes("held-with-unknown-duration")) return { dates, earlyFinish: "unsure", tested };
  const { calendar } = graph.nodes[index]!;
  const p6Minutes = lateSpan(graph, index, dates);
  if (changed === undefined || calendar.workBetween(early.start, early.finish) === p6Minutes) return { dates, earlyFinish: "stored", tested };
  return { dates: { ...dates, early: { start: early.start, finish: calendar.walk(early.start, p6Minutes) } }, earlyFinish: "worked-out", tested };
}

function withP6Work(graph: Graph, index: number, treatment: Treatment, changed: ChangedWork | undefined): Activity {
  const { activity } = graph.nodes[index]!;
  if (changed === undefined || !hasP6Dates(treatment)) return activity;
  if (activity.kind === "activity") return withFixedDuration(activity, lateSpan(graph, index, treatment.dates));
  if (activity.kind === "milestone") return { ...activity, progress: { status: "not-started", expectedFinish: localDateTimeFromMinutes(treatment.dates.early.start) } };
  return activity;
}

function dataDateP6Used(schedule: Schedule, fileDataDate: Moment, p6: readonly (WithP6Dates | undefined)[]): Schedule {
  const earliest = p6.reduce((earliest, activity) => (activity?.tested ? Math.min(earliest, activity.dates.early.start) : earliest), Infinity);
  return earliest < fileDataDate ? { ...schedule, project: { ...schedule.project, dataDate: localDateTimeFromMinutes(earliest) } } : schedule;
}

function possibleDates(graph: Graph, p6: readonly (WithP6Dates | undefined)[]) {
  const early = p6.map((activity) => activity?.dates.early);
  const late = p6.map((activity) => activity?.dates.late);

  function earlyFits(index: number, limit: Bound): boolean {
    const at = p6[index]!.dates.early[limit.side];
    const workedOut = limit.side === "finish" && p6[index]!.earlyFinish === "worked-out";
    return workedOut ? graph.nodes[index]!.calendar.workBetween(at, limit.at) <= 0 : at >= limit.at;
  }
  const lateFits = (index: number, limit: Bound) => p6[index]!.dates.late[limit.side] <= limit.at;

  function relationshipFits(link: Link): boolean {
    if (!counts(graph, link)) return true;
    const fromUnsureFinish = p6[link.predecessor]?.earlyFinish === "unsure" && (link.type === "FS" || link.type === "FF");
    const earliest = p6[link.successor]?.tested && !fromUnsureFinish ? forwardBound(graph, link, early) : undefined;
    const latest = p6[link.predecessor]?.tested ? backwardBound(graph, link, late) : undefined;
    return (earliest === undefined || earlyFits(link.successor, earliest)) && (latest === undefined || lateFits(link.predecessor, latest));
  }

  function constraintFits(index: number): boolean {
    const { role, calendar } = graph.nodes[index]!;
    const own = p6[index];
    if (!own?.tested || role.kind !== "scheduled") return true;
    const shape = shapeFrom(role.work, calendar, own.dates.early.start);
    return (
      forwardBounds(graph, index, shape, early).every((limit) => limit.driver.kind !== "constraint" || earlyFits(index, limit)) &&
      backwardLimits(graph, index, late).every((limit) => limit.from.kind !== "constraint" || lateFits(index, limit))
    );
  }

  return { relationshipFits, constraintFits };
}

const TEN_THOUSAND_YEARS = 10_000 * 366 * 1440;

function longestLagThatFits(link: Link, fits: (link: Link) => boolean): LagMinutes | undefined {
  const fitsWith = (lag: number) => fits({ ...link, lag });
  let tooLong = link.lag;
  let shorterBy = 1;
  while (!fitsWith(link.lag - shorterBy)) {
    if (shorterBy > TEN_THOUSAND_YEARS) return undefined;
    tooLong = link.lag - shorterBy;
    shorterBy *= 2;
  }
  let longest = link.lag - shorterBy;
  while (tooLong - longest > 1) {
    const middle = Math.floor((longest + tooLong) / 2);
    if (fitsWith(middle)) longest = middle;
    else tooLong = middle;
  }
  return longest as LagMinutes;
}

const inReportedOrder = (a: Predecessor, b: Predecessor) => (a.id === b.id ? RELATIONSHIP_TYPES.indexOf(a.type) - RELATIONSHIP_TYPES.indexOf(b.type) : a.id < b.id ? -1 : 1);

export function undoConflicts(schedule: Schedule, treatments: ReadonlyMap<ActivityId, Treatment>, records: ReadonlyMap<ActivityId, P6Record>): WithoutConflicts {
  const fileGraph = buildGraph(schedule, new Map());
  const treatmentAt = (index: number) => treatments.get(schedule.activities[index]!.id)!;
  const finishLogicPast: ReadonlySet<Predecessor>[] = new Array(schedule.activities.length);
  const changes: (ChangedWork | undefined)[] = new Array(schedule.activities.length);
  const p6: (WithP6Dates | undefined)[] = new Array(schedule.activities.length);
  const p6Early: (Dates | undefined)[] = new Array(schedule.activities.length);
  const isPast = (index: number) => finishLogicPast[index]!.size > 0;
  for (const index of fileGraph.order) {
    const treatment = treatmentAt(index);
    finishLogicPast[index] = finishLogicPastExpectedFinish(fileGraph, index, treatment, p6Early);
    changes[index] = changedWork(fileGraph, index, treatment, records.get(schedule.activities[index]!.id)!.durations, isPast(index));
    p6[index] = withP6Dates(fileGraph, index, treatment, changes[index], isPast(index));
    p6Early[index] = p6[index]?.dates.early;
  }
  const beforeTheDataDate = (index: number) => p6[index]?.tested === true && p6[index].dates.early.start < fileGraph.dataDate;

  const asP6HadIt = dataDateP6Used({ ...schedule, activities: schedule.activities.map((_, index) => withP6Work(fileGraph, index, treatmentAt(index), changes[index])) }, fileGraph.dataDate, p6);
  const graph = buildGraph(asP6HadIt, new Map());
  const { relationshipFits, constraintFits } = possibleDates(graph, p6);

  const held = new Map<ActivityId, Pin>();
  const conflicts = new Map<ActivityId, P6Conflict[]>();
  const activities = graph.nodes.map(({ activity, predecessors: links }, index): Activity => {
    const { id } = activity;
    const { constraint } = schedule.activities[index]!;
    const broken = new Set(links.filter((link) => !relationshipFits(link)));
    const constraintIsBroken = !constraintFits(index);
    if (p6[index] && (constraintIsBroken || !p6[index].tested)) held.set(id, pinOf(p6[index].dates));

    const changed = changes[index];
    const isReported = (predecessor: Predecessor, i: number) => broken.has(links[i]!) && !finishLogicPast[index]!.has(predecessor);
    const found: P6Conflict[] = [
      ...(changed ? [changed] : []),
      ...activity.predecessors.filter(isReported).sort(inReportedOrder).map((link) => ({ kind: "relationship" as const, predecessor: link.id, type: link.type })),
      ...(constraint && constraintIsBroken ? [{ kind: "constraint" as const, constraint }] : []),
      ...(beforeTheDataDate(index) ? [{ kind: "data-date" as const }] : []),
    ];
    if (found.length > 0) conflicts.set(id, found);

    return {
      ...activity,
      predecessors: activity.predecessors.flatMap((predecessor, i) => {
        const link = links[i]!;
        if (!broken.has(link)) return [predecessor];
        const lag = longestLagThatFits(link, relationshipFits);
        return lag === undefined ? [] : [{ ...predecessor, lag }];
      }),
    };
  });
  const pastExpectedFinish = new Set(schedule.activities.flatMap(({ id }, index) => (isPast(index) && changes[index] === undefined ? [id] : [])));
  return { schedule: { ...asP6HadIt, activities }, held, conflicts, pastExpectedFinish };
}
