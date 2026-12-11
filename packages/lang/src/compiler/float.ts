import type { ActivityId } from "../schema/ids.ts";
import type { Options } from "../schema/schedule.ts";
import type { Moment, WorkCalendar } from "./calendar.ts";
import { forwardSnap } from "./forward.ts";
import { shapeOf, type Dates, type Graph } from "./graph.ts";
import { counts, forwardBound } from "./relationships.ts";

export function totalFloat(calendar: WorkCalendar, early: Dates, late: Dates, kind: Options["totalFloat"]): number {
  const start = calendar.workBetween(early.start, late.start);
  const finish = calendar.workBetween(early.finish, late.finish);
  switch (kind) {
    case "start":
      return start;
    case "finish":
      return finish;
    case "smallest":
      return Math.min(start, finish);
  }
}

export function freeFloat(graph: Graph, index: number, early: readonly (Dates | undefined)[], projectFinish: Moment): number {
  const node = graph.nodes[index]!;
  const own = early[index];
  if (!own) throw new Error(`${node.activity.id} has no early dates`);
  const gaps = node.successors.flatMap((link) => {
    const successor = graph.nodes[link.successor]!;
    const successorEarly = early[link.successor];
    if (!counts(graph, link) || !successorEarly || successor.activity.kind === "level-of-effort") return [];
    const bound = forwardBound(graph, link, early);
    if (!bound) return [];
    const snapped = forwardSnap(successor.calendar, shapeOf(successor.activity), bound.side)(bound.at);
    return [node.calendar.workBetween(snapped, successorEarly[bound.side])];
  });
  return gaps.length > 0 ? Math.min(...gaps) : node.calendar.workBetween(own.finish, projectFinish);
}

export function isCritical(totalFloatMinutes: number, critical: Options["critical"]): boolean | undefined {
  return critical.kind === "float-at-most" ? totalFloatMinutes <= critical.threshold : undefined;
}

export function criticalPath(critical: readonly { id: ActivityId; early: Dates }[]): ActivityId[] {
  return [...critical]
    .sort((a, b) => a.early.start - b.early.start || a.early.finish - b.early.finish || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((entry) => entry.id);
}
