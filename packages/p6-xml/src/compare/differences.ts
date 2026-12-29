import {
  buildGraph,
  calculateWith,
  counts,
  LAST_MINUTE,
  localDateTimeFromMinutes,
  momentFrom,
  type ActivityId,
  type ActivityResult,
  type Calculated,
  type Diagnostic,
  type Graph,
  type LocalDateTime,
  type Pin,
  type Pins,
  type Schedule,
} from "@opencpm/lang";
import type { StoredDates, StoredDurations } from "../read.ts";
import { stopCode, type P6Dates } from "./treatment.ts";

/** One date or one duration that differs: which one, P6's and OpenCPM's. A date also holds the work minutes from P6's to OpenCPM's on the activity's calendar, positive when OpenCPM's is later. The work time is 0 when only the clock time differs, such as 17:00 against 08:00 the next workday. A duration's two values are in work minutes. */
export type P6Difference =
  | {
      date: "earlyStart" | "earlyFinish" | "lateStart" | "lateFinish";
      duration?: never;
      p6: LocalDateTime;
      opencpm: LocalDateTime;
      workMinutes: number;
    }
  | { duration: "remaining" | "atCompletion"; date?: never; p6: number; opencpm: number };

type DateDifference = Extract<P6Difference, { duration?: never }>;
type DurationDifference = Extract<P6Difference, { date?: never }>;

export type ComparedActivities = ReadonlyMap<ActivityId, { dates: P6Dates; stored: StoredDates; durations: StoredDurations }>;

type Unexplained = { differences: P6Difference[]; throwsOff: ActivityId[] };

export type Searched =
  | { kind: "stopped"; code: Diagnostic["code"] }
  | {
      kind: "searched";
      unexplained: ReadonlyMap<ActivityId, Unexplained>;
      thrownOff: ReadonlyMap<ActivityId, P6Difference[]>;
      complete: ReadonlySet<ActivityId>;
    };

export const DATES = { early: ["earlyStart", "earlyFinish"], late: ["lateStart", "lateFinish"] } as const satisfies Record<string, readonly DateDifference["date"][]>;
const PASSES = ["early", "late"] as const;
type Pass = (typeof PASSES)[number];

const differsIn = (pass: Pass, differences: readonly P6Difference[] = []) => differences.some(({ date }) => DATES[pass].some((name) => name === date));

export function pinOf({ early, late }: P6Dates): Pin {
  return {
    earlyStart: localDateTimeFromMinutes(early.start),
    earlyFinish: localDateTimeFromMinutes(Math.min(early.finish, LAST_MINUTE)),
    lateStart: localDateTimeFromMinutes(late.start),
    lateFinish: localDateTimeFromMinutes(late.finish),
  };
}

const resultsById = (calculated: Calculated): ReadonlyMap<ActivityId, ActivityResult> => new Map(calculated.activities.map((result) => [result.id, result]));

function differencesNow(graph: Graph, calculated: Calculated, compared: ComparedActivities, pins: Pins): Map<number, DateDifference[]> {
  const results = resultsById(calculated);
  const found = new Map<number, DateDifference[]>();
  graph.nodes.forEach(({ activity: { id }, calendar }, index) => {
    const stored = compared.get(id)?.stored;
    const result = results.get(id);
    if (!stored || pins.has(id) || !result || !("earlyStart" in result)) return;
    const differences = PASSES.flatMap((pass) => DATES[pass]).flatMap((date): DateDifference[] => {
      const p6 = stored[date];
      const opencpm = result[date];
      return p6 === undefined || p6 === opencpm ? [] : [{ date, p6, opencpm, workMinutes: calendar.workBetween(momentFrom(p6), momentFrom(opencpm)) }];
    });
    if (differences.length > 0) found.set(index, differences);
  });
  return found;
}

const HALF_A_MINUTE = 0.5;

function durationDifferences(graph: Graph, calculated: Calculated, compared: ComparedActivities): Map<number, DurationDifference[]> {
  const results = resultsById(calculated);
  const found = new Map<number, DurationDifference[]>();
  graph.nodes.forEach(({ activity, calendar }, index) => {
    const p6 = compared.get(activity.id);
    const result = results.get(activity.id);
    if (!p6 || activity.kind === "milestone" || !result || !("durations" in result)) return;
    const { remaining, atCompletion } = p6.durations;
    const differs = (opencpm: number, stored: number) => Math.abs(opencpm - stored) > HALF_A_MINUTE;
    const ours = { remaining: Math.round(result.durations.remainingHours * 60), atCompletion: Math.round(result.durations.atCompletionHours * 60) };
    const progress = "status" in result ? result : activity.progress;
    const start = progress.status === "not-started" ? p6.dates.early.start : momentFrom(progress.actualStart);
    const startToFinish = () => calendar.workBetween(start, p6.dates.early.finish);
    const differences: DurationDifference[] = [];
    if (remaining !== undefined && differs(ours.remaining, remaining)) differences.push({ duration: "remaining", p6: remaining, opencpm: ours.remaining });
    if (atCompletion !== undefined && differs(ours.atCompletion, atCompletion) && differs(startToFinish(), atCompletion)) {
      differences.push({ duration: "atCompletion", p6: atCompletion, opencpm: ours.atCompletion });
    }
    if (differences.length > 0) found.set(index, differences);
  });
  return found;
}

const cameFrom = (graph: Graph, index: number, pass: Pass) => (pass === "early" ? before(graph, index) : after(graph, index));
const goesTo = (graph: Graph, index: number, pass: Pass) => (pass === "early" ? after(graph, index) : before(graph, index));
const before = (graph: Graph, index: number) => graph.nodes[index]!.predecessors.filter((link) => counts(graph, link)).map((link) => link.predecessor);
const after = (graph: Graph, index: number) => graph.nodes[index]!.successors.filter((link) => counts(graph, link)).map((link) => link.successor);

function startsOfDifferences(graph: Graph, pass: Pass, differs: (index: number) => boolean, looksThrough: (index: number) => boolean): number[] {
  const order = pass === "early" ? graph.order : [...graph.order].reverse();
  const passesOneOn = new Set<number>();
  return order.filter((index) => {
    const oneIsAhead = cameFrom(graph, index, pass).some((next) => differs(next) || passesOneOn.has(next));
    if (oneIsAhead && looksThrough(index)) passesOneOn.add(index);
    return differs(index) && !oneIsAhead;
  });
}

type JudgedLast = { unexplained: ReadonlyMap<number, P6Difference[]>; thrownOff: ReadonlyMap<number, P6Difference[]>; complete: ReadonlySet<ActivityId> };

function judgeLast(graph: Graph, first: Calculated, last: Calculated, comparedLast: ComparedActivities): JudgedLast {
  const differencesIn = (calculated: Calculated) => {
    const dates = differencesNow(graph, calculated, comparedLast, new Map());
    const durations = durationDifferences(graph, calculated, comparedLast);
    return (index: number): P6Difference[] => [...(dates.get(index) ?? []), ...(durations.get(index) ?? [])];
  };
  const [differencesAtFirst, differencesAtLast] = [differencesIn(first), differencesIn(last)];
  const results = resultsById(last);
  const unexplained = new Map<number, P6Difference[]>();
  const thrownOff = new Map<number, P6Difference[]>();
  const complete = new Set<ActivityId>();
  graph.nodes.forEach(({ activity: { id } }, index) => {
    if (!comparedLast.has(id)) return;
    const [atFirst, atLast] = [differencesAtFirst(index), differencesAtLast(index)];
    if ("actualFinish" in results.get(id)!) complete.add(id);
    else if (atLast.length > 0) unexplained.set(index, atLast);
    else if (atFirst.length > 0) thrownOff.set(index, atFirst);
  });
  return { unexplained, thrownOff, complete };
}

export type InP6 = { pins: Pins; comparedLast: ComparedActivities };

export function searchDifferences(schedule: Schedule, held: Pins, compared: ComparedActivities, inP6: InP6): Searched {
  const graph = buildGraph(schedule, held);
  const idAt = (index: number) => graph.nodes[index]!.activity.id;
  const looksThrough = (index: number) => {
    const { activity, role } = graph.nodes[index]!;
    return role.kind === "carries-logic" || (role.kind === "scheduled" && !compared.has(activity.id));
  };

  const pins = new Map(held);
  const firstDifferences = new Map<number, DateDifference[]>();
  const everDiffered: Record<Pass, Set<number>> = { early: new Set(), late: new Set() };
  const unexplained = new Map<number, DateDifference[]>();
  const first = calculateWith(schedule, { pins: held });
  const durations = durationDifferences(graph, first, compared);
  for (let calculated = first; ; calculated = calculateWith(schedule, { pins })) {
    const code = stopCode(calculated);
    if (code !== undefined) return { kind: "stopped", code };
    const found = differencesNow(graph, calculated, compared, pins);
    if (found.size === 0) break;
    for (const [index, differences] of found) {
      if (!firstDifferences.has(index)) firstDifferences.set(index, differences);
      for (const pass of PASSES) if (differsIn(pass, differences)) everDiffered[pass].add(index);
    }
    const pass = [...found.values()].some((differences) => differsIn("early", differences)) ? "early" : "late";
    for (const index of startsOfDifferences(graph, pass, (at) => differsIn(pass, found.get(at)), looksThrough)) {
      unexplained.set(index, found.get(index)!);
      pins.set(idAt(index), pinOf(compared.get(idAt(index))!.dates));
    }
  }

  function throwsOff(start: number, differences: readonly DateDifference[]): ActivityId[] {
    const thrownOff = new Set<ActivityId>();
    for (const pass of PASSES.filter((pass) => differsIn(pass, differences))) {
      const reached = new Set([start]);
      for (const index of reached) {
        for (const next of goesTo(graph, index, pass)) {
          if (differsIn(pass, unexplained.get(next))) continue;
          if (everDiffered[pass].has(next) || looksThrough(next)) reached.add(next);
          if (everDiffered[pass].has(next) && !unexplained.has(next)) thrownOff.add(idAt(next));
        }
      }
    }
    return [...thrownOff];
  }

  const withDurations = (index: number, differences: readonly DateDifference[]): P6Difference[] => [...differences, ...(durations.get(index) ?? [])];
  const onlyInDurations = [...durations.keys()].filter((index) => !firstDifferences.has(index));
  const starts = new Map([...unexplained, ...onlyInDurations.map((index): [number, DateDifference[]] => [index, []])]);

  const last = inP6.comparedLast.size > 0 ? calculateWith(schedule, { pins: inP6.pins }) : first;
  const lastCode = stopCode(last);
  if (lastCode !== undefined) return { kind: "stopped", code: lastCode };
  const judged = judgeLast(graph, first, last, inP6.comparedLast);

  function throwsOffLast(start: number, differences: readonly DateDifference[]): ActivityId[] {
    const { predecessors, successors } = graph.nodes[start]!;
    const linked = new Set([...predecessors.map((link) => link.predecessor), ...successors.map((link) => link.successor)]);
    const followsFrom = (pass: Pass, thrownOff: readonly P6Difference[] = []) => differsIn(pass, thrownOff) || (pass === "early" && thrownOff.some(({ duration }) => duration));
    return [...linked].filter((index) => PASSES.some((pass) => differsIn(pass, differences) && followsFrom(pass, judged.thrownOff.get(index)))).map(idAt);
  }

  const startsHere = [...starts].map(([index, differences]): [ActivityId, Unexplained] => [
    idAt(index),
    { differences: withDurations(index, differences), throwsOff: [...throwsOff(index, differences), ...throwsOffLast(index, differences)].sort() },
  ]);
  const unexplainedLast = [...judged.unexplained].map(([index, differences]): [ActivityId, Unexplained] => [idAt(index), { differences, throwsOff: [] }]);
  const thrownOff = [...firstDifferences].filter(([index]) => !starts.has(index)).map(([index, differences]) => [index, withDurations(index, differences)] as const);

  return {
    kind: "searched",
    unexplained: new Map([...startsHere, ...unexplainedLast]),
    thrownOff: new Map([...thrownOff, ...judged.thrownOff].map(([index, differences]) => [idAt(index), differences])),
    complete: judged.complete,
  };
}
