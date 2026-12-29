import { actualsOf } from "../schema/actuals.ts";
import type { FinishSetBy, LevelOfEffortResult, StartSetBy } from "../schema/calculated.ts";
import { whereOf, type Diagnostic } from "../schema/diagnostic.ts";
import type { ActivityId } from "../schema/ids.ts";
import { RELATIONSHIP_TYPES, type RelationshipType } from "../schema/keywords.ts";
import { FIRST_MINUTE, LAST_MINUTE, localDateTimeFromMinutes, type LocalDateTime } from "../schema/time.ts";
import type { backwardPass } from "./backward.ts";
import { momentFrom, type Moment } from "./calendar.ts";
import { levelOfEffortDurations } from "./durations.ts";
import { totalFloat } from "./float.ts";
import type { Dates, Graph, Link, Node } from "./graph.ts";
import { showsLateDatesOnly } from "./notCalculated.ts";
import { lagCalendar, type Side } from "./relationships.ts";

const PREDECESSOR_END = { FS: "finish", SS: "start", FF: "finish", SF: "start" } as const satisfies Record<RelationshipType, Side>;
const SUCCESSOR_END = { FS: "start", SS: "start", FF: "finish", SF: "finish" } as const satisfies Record<RelationshipType, Side>;

type LinkedEnd = { link: Link; as: "predecessor" | "successor"; other: number; otherEnd: Side; sets: Side };
type LinkedDate = LinkedEnd & { at: Moment };

type CompleteLevelOfEffort = { status: "complete"; actualStart: Moment; actualFinish: Moment };
type Placed =
  | { status: "not-started"; early: Dates }
  | { status: "in-progress"; actualStart: Moment; early: Dates }
  | CompleteLevelOfEffort;
type SetBy = { startSetBy: StartSetBy[]; finishSetBy: FinishSetBy[] };

const isLevelOfEffort = ({ activity }: Node) => activity.kind === "level-of-effort";
const isTypedComplete = ({ activity }: Node) => activity.progress.status === "complete";
const earliest = (dates: readonly Moment[]) => dates.reduce((a, b) => (b < a ? b : a));
const latest = (dates: readonly Moment[]) => dates.reduce((a, b) => (b > a ? b : a));

function linkedEnds({ predecessors, successors }: Node): LinkedEnd[] {
  return [
    ...predecessors.map((link): LinkedEnd => ({ link, as: "predecessor", other: link.predecessor, otherEnd: PREDECESSOR_END[link.type], sets: SUCCESSOR_END[link.type] })),
    ...successors.map((link): LinkedEnd => ({ link, as: "successor", other: link.successor, otherEnd: SUCCESSOR_END[link.type], sets: PREDECESSOR_END[link.type] })),
  ];
}

function linkedDates(graph: Graph, index: number, dateOf: (end: LinkedEnd) => Moment | undefined): Record<Side, LinkedDate[]> {
  const found: Record<Side, LinkedDate[]> = { start: [], finish: [] };
  for (const end of linkedEnds(graph.nodes[index]!)) {
    const date = dateOf(end);
    if (date === undefined) continue;
    const { link, as } = end;
    found[end.sets].push({ ...end, at: lagCalendar(graph, link).walk(date, as === "predecessor" ? link.lag : -link.lag) });
  }
  return found;
}

function actualDateOf({ activity }: Node, end: Side): Moment | undefined {
  const actuals = actualsOf(activity);
  if (actuals.status === "not-started" || (actuals.status === "in-progress" && end === "finish")) return undefined;
  return momentFrom(actuals.status === "complete" ? actuals[end] : actuals.start);
}

function earlyDateOf(placed: Placed, end: Side): Moment {
  if (placed.status === "complete") return end === "start" ? placed.actualStart : placed.actualFinish;
  return placed.status === "in-progress" && end === "start" ? placed.actualStart : placed.early[end];
}

function relationshipsSetting(graph: Graph, dates: readonly LinkedDate[], givesTheDateUsed: (at: Moment) => boolean) {
  const inOrder = (a: LinkedDate, b: LinkedDate) => {
    if (a.as !== b.as) return a.as === "predecessor" ? -1 : 1;
    const [idOfA, idOfB] = [graph.nodes[a.other]!.activity.id, graph.nodes[b.other]!.activity.id];
    if (idOfA !== idOfB) return idOfA < idOfB ? -1 : 1;
    return RELATIONSHIP_TYPES.indexOf(a.link.type) - RELATIONSHIP_TYPES.indexOf(b.link.type);
  };
  return dates
    .filter(({ at }) => givesTheDateUsed(at))
    .sort(inOrder)
    .map(({ as, other, link }) => ({ kind: as, activity: graph.nodes[other]!.activity.id, type: link.type }));
}

const orElse = <SetByOne>(found: SetByOne[], otherwise: SetByOne): SetByOne[] => (found.length > 0 ? found : [otherwise]);

function typedComplete({ activity }: Node): (CompleteLevelOfEffort & SetBy) | undefined {
  const typed = actualsOf(activity);
  if (typed.status !== "complete") return undefined;
  return { status: "complete", actualStart: momentFrom(typed.start), actualFinish: momentFrom(typed.finish), startSetBy: [{ kind: "typed" }], finishSetBy: [{ kind: "typed" }] };
}

function place(graph: Graph, index: number, dates: Record<Side, LinkedDate[]>): Placed & SetBy {
  const node = graph.nodes[index]!;
  const complete = typedComplete(node);
  if (complete) return complete;
  const { calendar } = node;
  const { dataDate } = graph;
  const typedStart = actualDateOf(node, "start");
  const start = dates.start.length > 0 ? earliest(dates.start.map(({ at }) => at)) : (typedStart ?? dataDate);
  const finish = dates.finish.length > 0 ? latest(dates.finish.map(({ at }) => at)) : undefined;
  const started = start < dataDate;
  const begins = started ? start : calendar.nextStart(start);
  const startSetBy = orElse<StartSetBy>(
    relationshipsSetting(graph, dates.start, (at) => (started ? at : calendar.nextStart(at)) === begins),
    typedStart === undefined ? { kind: "data-date" } : { kind: "typed" },
  );
  const finishSetBy = (used: Moment, movedToWork: (at: Moment) => Moment) =>
    orElse<FinishSetBy>(relationshipsSetting(graph, dates.finish, (at) => at === used || movedToWork(at) === used), { kind: "own-start" });

  const nothingSetsTheStart = dates.start.length === 0 && typedStart === undefined;
  if (finish !== undefined && finish < dataDate && (started || nothingSetsTheStart)) {
    const actualFinish = latest([finish, begins]);
    return { status: "complete", actualStart: begins, actualFinish, startSetBy, finishSetBy: finishSetBy(actualFinish, (at) => at) };
  }
  const earlyStart = started ? calendar.nextStart(dataDate) : begins;
  const early = { start: earlyStart, finish: finish === undefined ? earlyStart : latest([calendar.prevFinish(finish), earlyStart]) };
  const setBy = { startSetBy, finishSetBy: finishSetBy(early.finish, calendar.prevFinish) };
  return started ? { status: "in-progress", actualStart: start, early, ...setBy } : { status: "not-started", early, ...setBy };
}

export type WhyNotCalculated = { kind: "needs-early-dates" | "linked-to"; activity: ActivityId };

function asLateAsPossibleWork(graph: Graph, node: Node): ActivityId[] {
  const needed = linkedEnds(node).flatMap(({ other, otherEnd }) => {
    const linked = graph.nodes[other]!;
    const earlyDatesArentPlaced = linked.role.kind === "scheduled" && showsLateDatesOnly(linked.activity);
    return earlyDatesArentPlaced && actualDateOf(linked, otherEnd) === undefined ? [linked.activity.id] : [];
  });
  return [...new Set(needed)].sort();
}

export function levelsOfEffortNotCalculated(graph: Graph): ReadonlyMap<number, WhyNotCalculated[]> {
  const { nodes } = graph;
  const found = new Map<number, WhyNotCalculated[]>();
  nodes.forEach((node, index) => {
    if (!isLevelOfEffort(node) || isTypedComplete(node)) return;
    const needed = asLateAsPossibleWork(graph, node);
    if (needed.length > 0) found.set(index, needed.map((activity) => ({ kind: "needs-early-dates", activity })));
  });
  const byId = (a: number, b: number) => (nodes[a]!.activity.id < nodes[b]!.activity.id ? -1 : 1);
  for (let reached = [...found.keys()].sort(byId); reached.length > 0; ) {
    const next: number[] = [];
    for (const from of reached) {
      for (const { other } of linkedEnds(nodes[from]!)) {
        if (found.has(other) || !isLevelOfEffort(nodes[other]!) || isTypedComplete(nodes[other]!)) continue;
        found.set(other, [{ kind: "linked-to", activity: nodes[from]!.activity.id }]);
        next.push(other);
      }
    }
    reached = next.sort(byId);
  }
  return found;
}

function lagLeft(graph: Graph, link: Link, began: Moment): number {
  const usedUp = lagCalendar(graph, link).workBetween(began, graph.dataDate);
  return Math.max(0, link.lag - Math.max(0, usedUp));
}

function latestThroughCompleteWork(graph: Graph, late: readonly (Dates | undefined)[], projectFinish: Moment): (Moment | undefined)[] {
  const through: (Moment | undefined)[] = new Array(graph.nodes.length);
  for (const index of [...graph.order].reverse()) {
    const node = graph.nodes[index]!;
    if (isLevelOfEffort(node) || !isTypedComplete(node)) continue;
    const allowed = node.successors.flatMap((link) => {
      const successor = graph.nodes[link.successor]!;
      if (isLevelOfEffort(successor)) return [];
      const at = isTypedComplete(successor) ? through[link.successor] : late[link.successor]?.[SUCCESSOR_END[link.type]];
      const began = actualDateOf(node, PREDECESSOR_END[link.type]);
      return at === undefined || began === undefined ? [] : [lagCalendar(graph, link).walk(at, -lagLeft(graph, link, began))];
    });
    through[index] = earliest([projectFinish, ...allowed]);
  }
  return through;
}

type LinkedLate = (end: LinkedEnd) => Moment | undefined;

function lateDates(graph: Graph, index: number, projectFinish: Moment, linkedLate: LinkedLate): Dates {
  const { calendar } = graph.nodes[index]!;
  const dates = linkedDates(graph, index, linkedLate);
  const finish = calendar.prevFinish(dates.finish.length > 0 ? earliest([projectFinish, latest(dates.finish.map(({ at }) => at))]) : projectFinish);
  const start = dates.start.length > 0 ? earliest([calendar.nextStart(earliest(dates.start.map(({ at }) => at))), finish]) : finish;
  return { start, finish };
}

const shown = localDateTimeFromMinutes;

function completeResult({ activity, calendar }: Node, { actualStart, actualFinish, startSetBy, finishSetBy }: CompleteLevelOfEffort & SetBy): LevelOfEffortResult {
  return {
    id: activity.id,
    result: "level-of-effort",
    status: "complete",
    actualStart: shown(actualStart),
    actualFinish: shown(actualFinish),
    durations: levelOfEffortDurations({ remaining: 0, actual: calendar.workBetween(actualStart, actualFinish) }),
    startSetBy,
    finishSetBy,
  };
}

export function typedCompleteResult(node: Node): LevelOfEffortResult | undefined {
  const complete = typedComplete(node);
  return complete && completeResult(node, complete);
}

function openResult({ schedule, dataDate }: Graph, { activity, calendar }: Node, placed: Exclude<Placed, CompleteLevelOfEffort> & SetBy, late: Dates): LevelOfEffortResult {
  const { early, startSetBy, finishSetBy } = placed;
  const dates = { earlyStart: shown(early.start), earlyFinish: shown(early.finish), lateStart: shown(late.start), lateFinish: shown(late.finish) };
  const totalFloatHours = totalFloat(calendar, early, late, schedule.project.options.totalFloat) / 60;
  const own = { id: activity.id, result: "level-of-effort", ...dates, totalFloatHours, startSetBy, finishSetBy } as const;
  const remaining = calendar.workBetween(early.start, early.finish);
  if (placed.status === "not-started") return { ...own, status: "not-started", durations: levelOfEffortDurations({ remaining, actual: 0 }) };
  const actual = calendar.workBetween(placed.actualStart, dataDate);
  return { ...own, status: "in-progress", actualStart: shown(placed.actualStart), durations: levelOfEffortDurations({ remaining, actual }) };
}

export type LevelsOfEffort = { results: ReadonlyMap<number, LevelOfEffortResult>; pastLastMinute: number[]; beforeFirstMinute: number[] };

type Passes = { early: readonly (Dates | undefined)[] } & Pick<ReturnType<typeof backwardPass>, "late" | "finish">;

export function levelsOfEffort(graph: Graph, { early, late, finish }: Passes, notCalculated: ReadonlyMap<number, unknown>): LevelsOfEffort {
  const { nodes, schedule } = graph;
  const { finishBy, options } = schedule.project;
  const inOrder = graph.order.filter((index) => isLevelOfEffort(nodes[index]!) && !notCalculated.has(index));
  const pastLastMinute: number[] = [];
  const beforeFirstMinute: number[] = [];
  const placed = new Map<number, Placed & SetBy>();
  const stopped = new Set<number>();

  for (const index of inOrder) {
    if (nodes[index]!.predecessors.some((link) => stopped.has(link.predecessor))) {
      stopped.add(index);
      continue;
    }
    const dates = linkedDates(graph, index, ({ as, other, otherEnd }) => {
      const linked = nodes[other]!;
      if (!isLevelOfEffort(linked)) return actualDateOf(linked, otherEnd) ?? early[other]?.[otherEnd];
      const linkedLevelOfEffort = as === "predecessor" ? placed.get(other) : undefined;
      return linkedLevelOfEffort && earlyDateOf(linkedLevelOfEffort, otherEnd);
    });
    const own = place(graph, index, dates);
    if (own.status !== "complete" && own.early.finish > LAST_MINUTE) pastLastMinute.push(index);
    else if (own.status !== "not-started" && own.actualStart < FIRST_MINUTE) beforeFirstMinute.push(index);
    else {
      placed.set(index, own);
      continue;
    }
    stopped.add(index);
  }
  if (stopped.size > 0) return { results: new Map(), pastLastMinute, beforeFirstMinute };

  const projectFinish = finishBy === undefined ? (finish ?? graph.dataDate) : momentFrom(finishBy);
  const retainedLogic = options.outOfSequence === "retained-logic";
  const throughCompleteWork = retainedLogic ? latestThroughCompleteWork(graph, late, projectFinish) : [];
  const ownLate = new Map<number, Dates>();
  const results = new Map<number, LevelOfEffortResult>();

  function lateDateOfLevelOfEffort(other: number, end: Side): Moment | undefined {
    const successor = placed.get(other);
    if (successor?.status === "complete") return retainedLogic ? undefined : earlyDateOf(successor, end);
    return successor?.status === "in-progress" && end === "start" ? successor.actualStart : ownLate.get(other)?.[end];
  }

  const linkedLate: LinkedLate = ({ as, other, otherEnd }) => {
    const linked = nodes[other]!;
    if (isLevelOfEffort(linked)) return as === "successor" ? lateDateOfLevelOfEffort(other, otherEnd) : undefined;
    const actual = actualDateOf(linked, otherEnd);
    if (actual === undefined) return late[other]?.[otherEnd];
    if (otherEnd === "finish" || !retainedLogic) return actual;
    return isTypedComplete(linked) ? throughCompleteWork[other] : late[other]?.start;
  };

  for (const index of inOrder.reverse()) {
    const node = nodes[index]!;
    const own = placed.get(index)!;
    if (own.status === "complete") {
      results.set(index, completeResult(node, own));
      continue;
    }
    if (node.successors.some((link) => stopped.has(link.successor))) {
      stopped.add(index);
      continue;
    }
    const dates = lateDates(graph, index, projectFinish, linkedLate);
    if (dates.start < FIRST_MINUTE) {
      beforeFirstMinute.push(index);
      stopped.add(index);
      continue;
    }
    ownLate.set(index, dates);
    results.set(index, openResult(graph, node, own, dates));
  }
  return { results, pastLastMinute, beforeFirstMinute };
}

export function linkedLevelsOfEffortWarnings({ nodes }: Graph): Diagnostic[] {
  return nodes.flatMap((node, index) => {
    if (!isLevelOfEffort(node)) return [];
    const { id, source } = node.activity;
    const linked = node.predecessors.map((link) => nodes[link.predecessor]!).filter((predecessor) => isLevelOfEffort(predecessor) && !(isTypedComplete(node) && isTypedComplete(predecessor)));
    return linked.map(({ activity }): Diagnostic => ({
      code: "C0609",
      severity: "warning",
      where: whereOf(source, `activities[${index}]`),
      message: `${id} is linked to ${activity.id}, another level of effort: P6 can change their dates from one F9 to the next`,
    }));
  });
}

const spoken = (at: LocalDateTime) => at.replace("T", " ");

function typedStartMessage({ activity }: Node, result: LevelOfEffortResult, hasStarted: (id: ActivityId) => boolean): string | undefined {
  const { id, progress } = activity;
  if (progress.status !== "in-progress") return undefined;
  const setters = result.startSetBy.flatMap((entry) => ("activity" in entry ? [entry.activity] : []));
  if (setters.length === 0) return undefined;
  const typed = `${id} is typed as started ${spoken(progress.actualStart)}, but`;
  if (result.status === "not-started" && !setters.some(hasStarted)) return `${typed} the work that sets its start hasn't started, so it hasn't either`;
  const used = result.status === "not-started" ? result.earlyStart : result.actualStart;
  return used === progress.actualStart ? undefined : `${typed} its relationships start it ${spoken(used)}, which is the date used`;
}

export function levelOfEffortWarnings(graph: Graph, results: LevelsOfEffort["results"]): Diagnostic[] {
  const { nodes } = graph;
  const started = new Set(nodes.flatMap(({ activity }, index) => ((results.get(index) ?? activity.progress).status === "not-started" ? [] : [activity.id])));
  const givesAnEarlyDate = ({ as, other }: LinkedEnd) => as === "predecessor" || !isLevelOfEffort(nodes[other]!);
  return [...results].flatMap(([index, result]): Diagnostic[] => {
    const node = nodes[index]!;
    const { id, source } = node.activity;
    const warning = { severity: "warning", where: whereOf(source, `activities[${index}]`) } as const;
    const open = result.status !== "complete";
    const startsOnTheDataDate = open && result.startSetBy.some(({ kind }) => kind === "data-date");
    const finishesWhenItStarts = open && !linkedEnds(node).some((end) => end.sets === "finish" && givesAnEarlyDate(end));
    const typedStart = typedStartMessage(node, result, (activity) => started.has(activity));
    return [
      ...(startsOnTheDataDate ? [{ ...warning, code: "C0608", message: `${id} has no relationship to its start, so it starts on the data date and moves with it` } as const] : []),
      ...(finishesWhenItStarts ? [{ ...warning, code: "C0608", message: `${id} has no relationship to its finish, so it finishes when it starts` } as const] : []),
      ...(typedStart === undefined ? [] : [{ ...warning, code: "C0708", message: typedStart } as const]),
    ];
  });
}
