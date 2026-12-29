import { actualsOf } from "../schema/actuals.ts";
import type { ActivityResult, Calculated } from "../schema/calculated.ts";
import { sortDiagnostics, whereOf, type Diagnostic } from "../schema/diagnostic.ts";
import type { ActivityId } from "../schema/ids.ts";
import { codesInDisplayOrder } from "../schema/displayOrder.ts";
import { projectChecks } from "../schema/projectChecks.ts";
import { requireSchedule } from "../schema/readSchedule.ts";
import type { Activity, Schedule } from "../schema/schedule.ts";
import { localDateTimeFromMinutes, type LocalDateTime } from "../schema/time.ts";
import { backwardPass } from "./backward.ts";
import { drivenBy } from "./driving.ts";
import { durationsOf, type ActivityWithDurations } from "./durations.ts";
import { missedExpectedFinishWarnings, notStartedExpectedFinishWarnings, passedExpectedFinishWarnings } from "./expectedFinish.ts";
import { criticalPath, freeFloat, isCritical, totalFloat } from "./float.ts";
import { forwardPass } from "./forward.ts";
import { buildGraph, type Graph, type Node, type Pins } from "./graph.ts";
import { levelOfEffortWarnings, levelsOfEffort, levelsOfEffortNotCalculated, linkedLevelsOfEffortWarnings, typedCompleteResult, type WhyNotCalculated } from "./levelOfEffort.ts";
import { showsLateDatesOnly } from "./notCalculated.ts";
import { OUT_OF_SEQUENCE_RULES } from "./relationships.ts";
import { rollups } from "./rollups.ts";
import { VERSION } from "../version.ts";

const FORMAT = "opencpm-calculated/0";
const shown = localDateTimeFromMinutes;

function actualDates(activity: Activity): LocalDateTime[] {
  const actuals = actualsOf(activity);
  switch (actuals.status) {
    case "not-started":
      return [];
    case "in-progress":
      return [actuals.start];
    case "complete":
      return [actuals.start, actuals.finish];
  }
}

function warnings(schedule: Schedule): Diagnostic[] {
  const { project } = schedule;
  const found: Diagnostic[] = [];
  if (project.dataDate < project.start) {
    found.push({ code: "C0303", severity: "warning", where: whereOf(project.source, "project.dataDate"), message: `Data date ${project.dataDate} is before the start ${project.start}` });
  }
  const withSuccessors = new Set(schedule.activities.flatMap((activity) => activity.predecessors.map((p) => p.id)));
  schedule.activities.forEach((activity, i) => {
    const where = whereOf(activity.source, `activities[${i}]`);
    if (activity.kind === "activity" && activity.duration === 0) {
      found.push({ code: "C0508", severity: "warning", where, message: `${activity.id} has a zero duration`, suggestion: "milestone start or milestone finish" });
    }
    const canBeOpenEnded = activity.kind !== "level-of-effort";
    if (canBeOpenEnded && activity.predecessors.length === 0) found.push({ code: "C0605", severity: "warning", where, message: `${activity.id} has no predecessors` });
    if (canBeOpenEnded && !withSuccessors.has(activity.id)) found.push({ code: "C0606", severity: "warning", where, message: `${activity.id} has no successors` });
    const late = actualDates(activity).find((date) => date > project.dataDate);
    if (late) {
      found.push({ code: "C0703", severity: "warning", where, message: `${activity.id} has an actual date ${late} after the data date; its successors use the data date` });
    }
  });
  return [...found, ...passedExpectedFinishWarnings(schedule), ...notStartedExpectedFinishWarnings(schedule)];
}

type OutOfSequenceRow = (typeof OUT_OF_SEQUENCE_RULES)[keyof typeof OUT_OF_SEQUENCE_RULES];
type NotCalculated = Extract<OutOfSequenceRow, { kind: "not-calculated" }>;

const NOT_CALCULATED_MESSAGES: Record<NotCalculated["limitation"], string> = {
  C0915: "Actual Dates isn't calculated yet; no dates are calculated",
};

const notCalculated = Object.values(OUT_OF_SEQUENCE_RULES).filter((rule): rule is NotCalculated => rule.kind === "not-calculated");

const NO_DATES_YET_MESSAGES: Record<WhyNotCalculated["kind"], (id: ActivityId, activity: ActivityId) => string> = {
  "needs-early-dates": (id, activity) => `${id} gets no dates yet: it needs the early dates of ${activity}, which is As Late As Possible`,
  "linked-to": (id, activity) => `${id} gets no dates yet: it's linked to ${activity}, which gets none`,
};

function limitations(schedule: Schedule, withoutDates: ReadonlyMap<number, WhyNotCalculated[]>): Diagnostic[] {
  const { options, source } = schedule.project;
  const found: Diagnostic[] = [];
  schedule.activities.forEach((activity, i) => {
    const where = whereOf(activity.source, `activities[${i}]`);
    if (showsLateDatesOnly(activity)) found.push({ code: "C0911", severity: "limitation", where, message: `${activity.id} is As Late As Possible; it shows late dates only` });
    for (const why of withoutDates.get(i) ?? []) {
      found.push({ code: "C0912", severity: "limitation", where, message: NO_DATES_YET_MESSAGES[why.kind](activity.id, why.activity) });
    }
  });
  if (options.critical.kind === "longest-path") {
    found.push({ code: "C0913", severity: "limitation", where: whereOf(source, "project.options.critical"), message: "Longest Path critical activities aren't calculated yet" });
  }
  const outOfSequence = OUT_OF_SEQUENCE_RULES[options.outOfSequence];
  if (outOfSequence.kind === "not-calculated") {
    const code = outOfSequence.limitation;
    found.push({ code, severity: "limitation", where: whereOf(source, "project.options.outOfSequence"), message: NOT_CALCULATED_MESSAGES[code] });
  }
  if (options.ssLagFrom === "actual-start") {
    found.push({ code: "C0916", severity: "limitation", where: whereOf(source, "project.options.ssLagFrom"), message: "SS lag from the actual start isn't calculated yet; no dates are calculated" });
  }
  return found;
}

const SCHEDULE_WIDE = new Set<Diagnostic["code"]>([...notCalculated.map((rule) => rule.limitation), "C0916"]);

function completeResult(activity: ActivityWithDurations, { calendar }: Node, { dataDate }: Graph): ActivityResult | undefined {
  const actuals = actualsOf(activity);
  if (actuals.status !== "complete") return undefined;
  return { id: activity.id, result: "complete", actualStart: actuals.start, actualFinish: actuals.finish, durations: durationsOf(activity, calendar, dataDate, 0) };
}

function resultWithoutCalculating(node: Node, graph: Graph): ActivityResult {
  const { activity } = node;
  const complete = activity.kind === "level-of-effort" ? typedCompleteResult(node) : completeResult(activity, node, graph);
  return complete ?? { id: activity.id, result: "not-calculated" };
}

const codesOf = (schedule: Schedule): Calculated["codes"] =>
  codesInDisplayOrder(schedule.codes).map(({ name, values }) => ({
    name,
    values: values.map(({ value, description, color }) => ({ value, description, ...(color === undefined ? {} : { color }) })),
  }));

const byId = (a: { id: ActivityId }, b: { id: ActivityId }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const LEVEL_OF_EFFORT_OUT_OF_RANGE_MESSAGES = {
  past: (id: ActivityId) => `The calculation runs past the year 9999 at ${id}: check the lags on its relationships`,
  before: (id: ActivityId) => `The calculation runs back before the year 0000 at ${id}: check the lags on its relationships and the project's finish-by`,
};

const OUT_OF_RANGE_MESSAGES = {
  past: (id: ActivityId) => `The calculation runs past the year 9999 at ${id}: check its duration, lags, calendar and constraint`,
  before: (id: ActivityId) => `The calculation runs back before the year 0000 at ${id}: check its duration, its constraint, the lags to its successors and the project's finish-by`,
};

function outOfRange(schedule: Schedule, indexes: readonly number[], direction: keyof typeof OUT_OF_RANGE_MESSAGES): Diagnostic[] {
  return sortDiagnostics(
    indexes.map((i) => {
      const { id, kind, source } = schedule.activities[i]!;
      const messages = kind === "level-of-effort" ? LEVEL_OF_EFFORT_OUT_OF_RANGE_MESSAGES : OUT_OF_RANGE_MESSAGES;
      return { code: "C0803", where: whereOf(source, `activities[${i}]`), message: messages[direction](id) };
    }),
  );
}

export function calculateWith(schedule: Schedule, { pins }: { pins: Pins }): Calculated {
  const { name, dataDate, finishBy } = schedule.project;
  const project = { name, dataDate, ...(finishBy === undefined ? {} : { finishBy }) };
  const stoppedBy = (errors: Diagnostic[]): Calculated => ({ format: FORMAT, opencpm: VERSION, calculated: false, project, activities: [], wbs: [], codes: [], criticalPath: [], diagnostics: errors });
  const problems = projectChecks(schedule);
  if (problems.length > 0) return stoppedBy(problems);

  const graph = buildGraph(schedule, pins);
  const withoutDates = levelsOfEffortNotCalculated(graph);
  const diagnostics = sortDiagnostics([...warnings(schedule), ...linkedLevelsOfEffortWarnings(graph), ...limitations(schedule, withoutDates)]);
  if (diagnostics.some((d) => SCHEDULE_WIDE.has(d.code))) {
    const activities = graph.nodes.map((node) => resultWithoutCalculating(node, graph));
    return { format: FORMAT, opencpm: VERSION, calculated: false, project, activities: activities.sort(byId), wbs: rollups(schedule, "counts-only"), codes: codesOf(schedule), diagnostics };
  }

  const { early, shapes, pastLastMinute } = forwardPass(graph);
  if (pastLastMinute.length > 0) return stoppedBy(outOfRange(schedule, pastLastMinute, "past"));
  const { late, beforeFirstMinute, finish } = backwardPass(graph, { early, shapes });
  if (beforeFirstMinute.length > 0) return stoppedBy(outOfRange(schedule, beforeFirstMinute, "before"));
  const linked = levelsOfEffort(graph, { early, late, ...(finish === undefined ? {} : { finish }) }, withoutDates);
  if (linked.pastLastMinute.length > 0) return stoppedBy(outOfRange(schedule, linked.pastLastMinute, "past"));
  if (linked.beforeFirstMinute.length > 0) return stoppedBy(outOfRange(schedule, linked.beforeFirstMinute, "before"));
  const { totalFloat: floatKind, critical } = schedule.project.options;
  const onPath: { id: ActivityId; early: NonNullable<(typeof early)[number]> }[] = [];

  const activities = graph.nodes.map((node, i): ActivityResult => {
    const { activity, role } = node;
    const id = activity.id;
    if (activity.kind === "level-of-effort") return linked.results.get(i) ?? { id, result: "not-calculated" };
    const complete = completeResult(activity, node, graph);
    if (complete) return complete;
    const e = early[i];
    const l = late[i];
    const shape = shapes[i];
    const durations = shape && durationsOf(activity, node.calendar, graph.dataDate, shape.kind === "span" ? shape.minutes : 0);
    if (!durations || !e || !l || finish === undefined) return { id, result: "not-calculated" };
    if (showsLateDatesOnly(activity)) return { id, result: "late-only", lateStart: shown(l.start), lateFinish: shown(l.finish), durations };
    const totalFloatMinutes = totalFloat(node.calendar, e, l, floatKind);
    const isOnPath = isCritical(totalFloatMinutes, critical);
    if (isOnPath) onPath.push({ id, early: e });
    return {
      id,
      result: "scheduled",
      earlyStart: shown(e.start),
      earlyFinish: shown(e.finish),
      lateStart: shown(l.start),
      lateFinish: shown(l.finish),
      totalFloatHours: totalFloatMinutes / 60,
      freeFloatHours: freeFloat(graph, i, early, finish) / 60,
      ...(isOnPath === undefined ? {} : { critical: isOnPath }),
      durations,
      drivenBy: role.kind === "scheduled" ? drivenBy(graph, i, shape, early) : [],
    };
  });

  return {
    format: FORMAT,
    opencpm: VERSION,
    calculated: true,
    project: { ...project, ...(finish === undefined ? {} : { finish: shown(finish) }) },
    activities: [...activities].sort(byId),
    wbs: rollups(schedule, new Map(activities.map((result) => [result.id, result]))),
    codes: codesOf(schedule),
    ...(critical.kind === "float-at-most" ? { criticalPath: criticalPath(onPath) } : {}),
    diagnostics: sortDiagnostics([...diagnostics, ...missedExpectedFinishWarnings(graph, early), ...levelOfEffortWarnings(graph, linked.results)]),
  };
}

/** Calculates a schedule, as P6's F9 does: early and late dates, total and free float, the critical path, each activity's durations, what drives each activity, and a rollup for every WBS node. Never changes the `Schedule`. Throws only when given something that isn't a `Schedule`, naming the path and the problem as `readSchedule` would; a schedule's own problems come back as `diagnostics`. `calculated` is `false` when a project-wide error or a limitation stops the calculation, and `diagnostics` says which: a project-wide error, or dates outside the years 0000 to 9999, leaves `activities`, `wbs` and `codes` empty, and a limitation keeps complete activities' actual dates and marks the rest `not-calculated`. */
export const calculate = (schedule: Schedule): Calculated => calculateWith(requireSchedule(schedule, "calculate"), { pins: new Map() });
