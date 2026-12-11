import { momentFrom, type Moment, type WorkCalendar } from "./calendar.ts";
import type { Dates, Graph, Link } from "./graph.ts";

export type Side = "start" | "finish";
export type Bound = { side: Side; at: Moment };

export function counts(graph: Graph, link: Link): boolean {
  const predecessor = graph.nodes[link.predecessor]!;
  const successor = graph.nodes[link.successor]!;
  if (predecessor.role.kind === "no-dates" || successor.role.kind === "no-dates") return false;
  if (predecessor.activity.kind === "level-of-effort" || successor.activity.kind === "level-of-effort") return false;
  switch (successor.activity.progress.status) {
    case "not-started":
      return true;
    case "in-progress":
      return link.type === "FF";
    case "complete":
      return false;
  }
}

export function lagCalendar(graph: Graph, link: Link): WorkCalendar {
  switch (graph.schedule.project.options.lagCalendar) {
    case "predecessor":
      return graph.nodes[link.predecessor]!.calendar;
    case "successor":
      return graph.nodes[link.successor]!.calendar;
    case "24-hour":
      return graph.twentyFourHour;
    case "project-default":
      return graph.projectCalendar;
  }
}

export function lagInUse(graph: Graph, link: Link): number {
  const predecessor = graph.nodes[link.predecessor]!;
  const progress = predecessor.activity.progress;
  if (link.type !== "SS" || progress.status !== "in-progress" || link.lag <= 0) return link.lag;
  const expired = Math.max(0, predecessor.calendar.workBetween(momentFrom(progress.actualStart), graph.dataDate));
  return Math.max(0, link.lag - expired);
}

export function predecessorDates(graph: Graph, index: number, early: readonly (Dates | undefined)[]): Dates | undefined {
  const role = graph.nodes[index]!.role;
  switch (role.kind) {
    case "complete":
      return { start: Math.min(role.actualStart, graph.dataDate) as Moment, finish: Math.min(role.actualFinish, graph.dataDate) as Moment };
    case "pinned":
      return role.early;
    case "scheduled":
      return early[index];
    case "no-dates":
      return undefined;
  }
}

export function successorDates(graph: Graph, index: number, late: readonly (Dates | undefined)[]): Dates | undefined {
  const role = graph.nodes[index]!.role;
  switch (role.kind) {
    case "pinned":
      return role.late;
    case "scheduled":
      return late[index];
    case "complete":
    case "no-dates":
      return undefined;
  }
}

const predecessorEnd = (link: Link): Side => (link.type === "SS" || link.type === "SF" ? "start" : "finish");
const successorEnd = (link: Link): Side => (link.type === "FS" || link.type === "SS" ? "start" : "finish");

export function forwardBound(graph: Graph, link: Link, early: readonly (Dates | undefined)[]): Bound | undefined {
  const dates = predecessorDates(graph, link.predecessor, early);
  if (!dates) return undefined;
  return { side: successorEnd(link), at: lagCalendar(graph, link).walk(dates[predecessorEnd(link)], lagInUse(graph, link)) };
}

export function backwardBound(graph: Graph, link: Link, late: readonly (Dates | undefined)[]): Bound | undefined {
  const dates = successorDates(graph, link.successor, late);
  if (!dates) return undefined;
  return { side: predecessorEnd(link), at: lagCalendar(graph, link).walk(dates[successorEnd(link)], -lagInUse(graph, link)) };
}
