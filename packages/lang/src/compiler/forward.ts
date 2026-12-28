import type { Driver } from "../schema/calculated.ts";
import { LAST_MINUTE } from "../schema/time.ts";
import { momentFrom, type Moment, type WorkCalendar } from "./calendar.ts";
import type { Dates, Graph, Shape } from "./graph.ts";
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

export function forwardBounds(graph: Graph, index: number, shape: Shape, early: readonly (Dates | undefined)[]): DrivingBound[] {
  const node = graph.nodes[index]!;
  const bounds = logicBounds(graph, index, early);
  const { constraint, progress } = node.activity;
  if (progress.status !== "not-started") return bounds;
  const driver: Driver = { kind: "constraint" };
  switch (constraint?.kind) {
    case "start-on":
    case "start-on-or-after":
      bounds.push({ side: "start", at: momentFrom(constraint.at), driver });
      break;
    case "finish-on":
    case "finish-on-or-after": {
      const at = momentFrom(constraint.at);
      bounds.push({ side: "finish", at: shape.kind === "span" ? node.calendar.prevFinish(at) : at, driver });
      break;
    }
  }
  return bounds;
}

function earlyDates(calendar: WorkCalendar, shape: Shape, bounds: readonly Bound[]): Dates {
  if (shape.kind === "point") {
    const at = forwardSnap(calendar, shape, "start")(latest(bounds));
    return { start: at, finish: at };
  }
  const start = calendar.nextStart(latest(bounds.filter((b) => b.side === "start")));
  const finish = calendar.walk(start, shape.minutes);
  const finishBounds = bounds.filter((b) => b.side === "finish");
  if (finishBounds.length === 0) return { start, finish };
  const pushed = calendar.nextFinish(latest(finishBounds));
  return pushed > finish ? { start: calendar.walk(pushed, -shape.minutes), finish: pushed } : { start, finish };
}

function earlyDatesAt(graph: Graph, index: number, early: readonly (Dates | undefined)[]): Dates | undefined {
  const { role, calendar } = graph.nodes[index]!;
  switch (role.kind) {
    case "pinned":
      return role.early;
    case "carries-logic": {
      const at = latest(logicBounds(graph, index, early));
      return { start: at, finish: at };
    }
    case "scheduled":
      return earlyDates(calendar, role.shape, forwardBounds(graph, index, role.shape, early));
    case "complete":
    case "no-dates":
      return undefined;
  }
}

export function forwardPass(graph: Graph): { early: (Dates | undefined)[]; pastLastMinute: number[] } {
  const early: (Dates | undefined)[] = new Array(graph.nodes.length);
  const pastLastMinute: number[] = [];
  const stopped = new Set<number>();
  for (const index of graph.order) {
    if (graph.nodes[index]!.predecessors.some((link) => stopped.has(link.predecessor) && counts(graph, link))) {
      stopped.add(index);
      continue;
    }
    const dates = earlyDatesAt(graph, index, early);
    if (dates && dates.finish > LAST_MINUTE) {
      pastLastMinute.push(index);
      stopped.add(index);
    } else early[index] = dates;
  }
  return { early, pastLastMinute };
}
