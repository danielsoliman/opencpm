import type { Driver } from "../schema/calculated.ts";
import { LAST_MINUTE } from "../schema/time.ts";
import { momentFrom, type Moment, type WorkCalendar } from "./calendar.ts";
import { shapeFrom, type Dates, type Graph, type Shape } from "./graph.ts";
import { counts, forwardBound, type Bound, type Side } from "./relationships.ts";

export type DrivingBound = Bound & { driver: Driver };

const latest = (bounds: readonly Bound[]) => Math.max(...bounds.map((b) => b.at)) as Moment;

export function forwardSnap(calendar: WorkCalendar, shape: Shape, side: Side): (t: Moment) => Moment {
  const finishLike = shape.kind === "span" ? side === "finish" : shape.edge === "finish";
  return finishLike ? calendar.nextFinish : calendar.nextStart;
}

function logicBounds(graph: Graph, index: number, early: readonly (Dates | undefined)[]): DrivingBound[] {
  const bounds: DrivingBound[] = [{ side: "start", at: graph.dataDate, driver: { kind: "data-date" } }];
  for (const link of graph.nodes[index]!.predecessors) {
    if (!counts(graph, link)) continue;
    const bound = forwardBound(graph, link, early);
    if (bound) bounds.push({ ...bound, driver: { kind: "relationship", predecessor: graph.nodes[link.predecessor]!.activity.id, type: link.type } });
  }
  return bounds;
}

const CONSTRAINT: Driver = { kind: "constraint" };
const EXPECTED_FINISH: Driver = { kind: "expected-finish" };

function boundsBeforeDuration(graph: Graph, index: number, early: readonly (Dates | undefined)[]): DrivingBound[] {
  const bounds = logicBounds(graph, index, early);
  const { constraint, progress } = graph.nodes[index]!.activity;
  if (progress.status === "not-started" && (constraint?.kind === "start-on" || constraint?.kind === "start-on-or-after")) {
    bounds.push({ side: "start", at: momentFrom(constraint.at), driver: CONSTRAINT });
  }
  return bounds;
}

function boundsAfterDuration(graph: Graph, index: number, shape: Shape): DrivingBound[] {
  const { activity, calendar, role } = graph.nodes[index]!;
  if (role.kind === "scheduled" && role.work.kind === "until") {
    return shape.kind === "span" ? [{ side: "finish", at: calendar.prevFinish(role.work.expectedFinish), driver: EXPECTED_FINISH }] : [];
  }
  if (role.kind === "scheduled" && role.work.kind === "milestone-until") return [{ side: role.work.edge, at: role.work.expectedFinish, driver: EXPECTED_FINISH }];
  const { constraint, progress } = activity;
  if (progress.status !== "not-started" || (constraint?.kind !== "finish-on" && constraint?.kind !== "finish-on-or-after")) return [];
  const at = momentFrom(constraint.at);
  return [{ side: "finish", at: shape.kind === "span" ? calendar.prevFinish(at) : at, driver: CONSTRAINT }];
}

export const forwardBounds = (graph: Graph, index: number, shape: Shape, early: readonly (Dates | undefined)[]): DrivingBound[] => [
  ...boundsBeforeDuration(graph, index, early),
  ...boundsAfterDuration(graph, index, shape),
];

const earliestStart = (calendar: WorkCalendar, bounds: readonly Bound[]) => calendar.nextStart(latest(bounds.filter((b) => b.side === "start")));

function earlyDates(calendar: WorkCalendar, shape: Shape, bounds: readonly Bound[]): Dates {
  if (shape.kind === "point") {
    const at = forwardSnap(calendar, shape, "start")(latest(bounds));
    return { start: at, finish: at };
  }
  const start = earliestStart(calendar, bounds);
  const finish = calendar.walk(start, shape.minutes);
  const finishBounds = bounds.filter((b) => b.side === "finish");
  if (finishBounds.length === 0) return { start, finish };
  const pushed = calendar.nextFinish(latest(finishBounds));
  return pushed > finish ? { start: calendar.walk(pushed, -shape.minutes), finish: pushed } : { start, finish };
}

type Placed = { dates: Dates; shape?: Shape };

function placedAt(graph: Graph, index: number, early: readonly (Dates | undefined)[]): Placed | undefined {
  const { role, calendar } = graph.nodes[index]!;
  switch (role.kind) {
    case "pinned":
      return { dates: role.early, ...(role.work && { shape: shapeFrom(role.work, calendar, role.early.start) }) };
    case "carries-logic": {
      const at = latest(logicBounds(graph, index, early));
      return { dates: { start: at, finish: at } };
    }
    case "scheduled": {
      const before = boundsBeforeDuration(graph, index, early);
      const shape = shapeFrom(role.work, calendar, earliestStart(calendar, before));
      return { dates: earlyDates(calendar, shape, [...before, ...boundsAfterDuration(graph, index, shape)]), shape };
    }
    case "complete":
    case "no-dates":
      return undefined;
  }
}

export type ForwardPass = { early: (Dates | undefined)[]; shapes: (Shape | undefined)[]; pastLastMinute: number[] };

export function forwardPass(graph: Graph): ForwardPass {
  const early: ForwardPass["early"] = new Array(graph.nodes.length);
  const shapes: ForwardPass["shapes"] = new Array(graph.nodes.length);
  const pastLastMinute: number[] = [];
  const stopped = new Set<number>();
  for (const index of graph.order) {
    if (graph.nodes[index]!.predecessors.some((link) => stopped.has(link.predecessor) && counts(graph, link))) {
      stopped.add(index);
      continue;
    }
    const placed = placedAt(graph, index, early);
    if (placed && placed.dates.finish > LAST_MINUTE) {
      pastLastMinute.push(index);
      stopped.add(index);
    } else {
      early[index] = placed?.dates;
      shapes[index] = placed?.shape;
    }
  }
  return { early, shapes, pastLastMinute };
}
