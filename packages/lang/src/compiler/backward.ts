import { FIRST_MINUTE } from "../schema/time.ts";
import { momentFrom, type Moment, type WorkCalendar } from "./calendar.ts";
import type { Dates, Graph, Shape } from "./graph.ts";
import { backwardBound, counts, type Bound } from "./relationships.ts";

const earliest = (bounds: readonly Bound[]) => Math.min(...bounds.map((b) => b.at)) as Moment;

function projectFinish(graph: Graph, early: readonly (Dates | undefined)[]): Moment | undefined {
  let finish: Moment | undefined;
  early.forEach((dates, index) => {
    if (dates && graph.nodes[index]!.role.kind !== "carries-logic" && (finish === undefined || dates.finish > finish)) finish = dates.finish;
  });
  return finish;
}

function backwardBounds(graph: Graph, index: number, anchor: Moment, early: Dates, late: readonly (Dates | undefined)[]): Bound[] {
  const node = graph.nodes[index]!;
  const bounds: Bound[] = [{ side: "finish", at: anchor }];
  if (node.successors.length === 0 && graph.schedule.project.options.openEndsCritical) bounds.push({ side: "finish", at: early.finish });
  for (const link of node.successors) {
    if (!counts(graph, link)) continue;
    const bound = backwardBound(graph, link, late);
    if (bound) bounds.push(bound);
  }
  const constraint = node.activity.constraint;
  switch (constraint?.kind) {
    case "finish-on":
    case "finish-on-or-before":
      bounds.push({ side: "finish", at: momentFrom(constraint.at) });
      break;
    case "start-on":
    case "start-on-or-before":
      if (node.activity.progress.status === "not-started") bounds.push({ side: "start", at: momentFrom(constraint.at) });
      break;
  }
  return bounds;
}

function carriedLate(graph: Graph, index: number, anchor: Moment, late: readonly (Dates | undefined)[]): Dates {
  const limits = graph.nodes[index]!.successors.flatMap((link) => (counts(graph, link) ? (backwardBound(graph, link, late)?.at ?? []) : []));
  const at = Math.min(anchor, ...limits) as Moment;
  return { start: at, finish: at };
}

function lateDates(calendar: WorkCalendar, shape: Shape, bounds: readonly Bound[]): Dates {
  if (shape.kind === "point") {
    const snap = shape.edge === "start" ? calendar.prevStart : calendar.prevFinish;
    const at = snap(earliest(bounds));
    return { start: at, finish: at };
  }
  const finish = calendar.prevFinish(earliest(bounds.filter((b) => b.side === "finish")));
  const start = calendar.walk(finish, -shape.minutes);
  const startBounds = bounds.filter((b) => b.side === "start");
  if (startBounds.length === 0) return { start, finish };
  const held = calendar.prevStart(earliest(startBounds));
  return held < start ? { start: held, finish: calendar.walk(held, shape.minutes) } : { start, finish };
}

function lateDatesAt(graph: Graph, index: number, anchor: Moment, early: readonly (Dates | undefined)[], late: readonly (Dates | undefined)[]): Dates | undefined {
  const { role, calendar } = graph.nodes[index]!;
  const own = early[index];
  switch (role.kind) {
    case "pinned":
      return role.late;
    case "carries-logic":
      return carriedLate(graph, index, anchor, late);
    case "scheduled":
      return own && lateDates(calendar, role.shape, backwardBounds(graph, index, anchor, own, late));
    case "complete":
    case "no-dates":
      return undefined;
  }
}

export function backwardPass(graph: Graph, early: readonly (Dates | undefined)[]): { late: (Dates | undefined)[]; beforeFirstMinute: number[]; finish?: Moment } {
  const late: (Dates | undefined)[] = new Array(graph.nodes.length);
  const beforeFirstMinute: number[] = [];
  const finish = projectFinish(graph, early);
  if (finish === undefined) return { late, beforeFirstMinute };
  const finishBy = graph.schedule.project.finishBy;
  const anchor = finishBy === undefined ? finish : momentFrom(finishBy);
  const stopped = new Set<number>();
  for (let i = graph.order.length - 1; i >= 0; i--) {
    const index = graph.order[i]!;
    if (graph.nodes[index]!.successors.some((link) => stopped.has(link.successor) && counts(graph, link))) {
      stopped.add(index);
      continue;
    }
    const dates = lateDatesAt(graph, index, anchor, early, late);
    if (dates && dates.start < FIRST_MINUTE) {
      beforeFirstMinute.push(index);
      stopped.add(index);
    } else late[index] = dates;
  }
  return { late, beforeFirstMinute, finish };
}
