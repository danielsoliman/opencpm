import {
  buildGraph,
  calculateWith,
  counts,
  localDateTimeFromMinutes,
  momentFrom,
  type ActivityId,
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

export type Searched =
  | { kind: "stopped"; code: Diagnostic["code"] }
  | {
      kind: "searched";
      unexplained: ReadonlyMap<ActivityId, { differences: P6Difference[]; throwsOff: ActivityId[] }>;
      thrownOff: ReadonlyMap<ActivityId, P6Difference[]>;
    };

export const DATES = { early: ["earlyStart", "earlyFinish"], late: ["lateStart", "lateFinish"] } as const satisfies Record<string, readonly DateDifference["date"][]>;
const PASSES = ["early", "late"] as const;
type Pass = (typeof PASSES)[number];

const differsIn = (pass: Pass, differences: readonly DateDifference[] = []) => differences.some(({ date }) => DATES[pass].some((name) => name === date));

export function pinOf({ early, late }: P6Dates): Pin {
  return {
    earlyStart: localDateTimeFromMinutes(early.start),
    earlyFinish: localDateTimeFromMinutes(early.finish),
    lateStart: localDateTimeFromMinutes(late.start),
    lateFinish: localDateTimeFromMinutes(late.finish),
  };
}

function differencesNow(graph: Graph, calculated: Calculated, compared: ComparedActivities, pins: Pins): Map<number, DateDifference[]> {
  const results = new Map(calculated.activities.map((result) => [result.id, result]));
  const found = new Map<number, DateDifference[]>();
  graph.nodes.forEach(({ activity: { id }, calendar }, index) => {
    const stored = compared.get(id)?.stored;
    const result = results.get(id);
    if (!stored || pins.has(id) || result?.result !== "scheduled") return;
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
  const results = new Map(calculated.activities.map((result) => [result.id, result]));
  const found = new Map<number, DurationDifference[]>();
  graph.nodes.forEach(({ activity, calendar }, index) => {
    const p6 = compared.get(activity.id);
    const result = results.get(activity.id);
    if (!p6 || activity.kind !== "activity" || result?.result !== "scheduled") return;
    const { remaining, atCompletion } = p6.durations;
    const differs = (opencpm: number, stored: number) => Math.abs(opencpm - stored) > HALF_A_MINUTE;
    const ours = { remaining: Math.round(result.durations.remainingHours * 60), atCompletion: Math.round(result.durations.atCompletionHours * 60) };
    const start = activity.progress.status === "not-started" ? p6.dates.early.start : momentFrom(activity.progress.actualStart);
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

export function searchDifferences(schedule: Schedule, held: Pins, compared: ComparedActivities): Searched {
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
  let durations: ReadonlyMap<number, DurationDifference[]> | undefined;
  for (;;) {
    const calculated = calculateWith(schedule, { pins });
    const code = stopCode(calculated);
    if (code !== undefined) return { kind: "stopped", code };
    durations ??= durationDifferences(graph, calculated, compared);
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
    return [...thrownOff].sort();
  }

  const withDurations = (index: number, differences: readonly DateDifference[]): P6Difference[] => [...differences, ...(durations?.get(index) ?? [])];
  const onlyInDurations = [...(durations?.keys() ?? [])].filter((index) => !firstDifferences.has(index));
  const starts = new Map([...unexplained, ...onlyInDurations.map((index): [number, DateDifference[]] => [index, []])]);

  return {
    kind: "searched",
    unexplained: new Map([...starts].map(([index, differences]) => [idAt(index), { differences: withDurations(index, differences), throwsOff: throwsOff(index, differences) }])),
    thrownOff: new Map([...firstDifferences].filter(([index]) => !starts.has(index)).map(([index, differences]) => [idAt(index), withDurations(index, differences)])),
  };
}
