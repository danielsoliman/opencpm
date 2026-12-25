import { actualsOf } from "../schema/actuals.ts";
import type { LimitationCode } from "../schema/codes.ts";
import type { OUT_OF_SEQUENCE, RelationshipType } from "../schema/keywords.ts";
import { momentFrom, type Moment, type WorkCalendar } from "./calendar.ts";
import type { Dates, Graph, Link } from "./graph.ts";

export type Side = "start" | "finish";
export type Bound = { side: Side; at: Moment };

type OutOfSequenceRule =
  | { kind: "calculated"; remainingDurationFollows: readonly RelationshipType[] }
  | { kind: "not-calculated"; limitation: LimitationCode };

export const OUT_OF_SEQUENCE_RULES = {
  "progress-override": { kind: "calculated", remainingDurationFollows: ["FF", "SF"] },
  "retained-logic": { kind: "calculated", remainingDurationFollows: ["FS", "SS", "FF", "SF"] },
  "actual-dates": { kind: "not-calculated", limitation: "C0915" },
} as const satisfies Record<(typeof OUT_OF_SEQUENCE)[number], OutOfSequenceRule>;

export function counts(graph: Graph, link: Link): boolean {
  const predecessor = graph.nodes[link.predecessor]!;
  const successor = graph.nodes[link.successor]!;
  if (predecessor.role.kind === "no-dates" || successor.role.kind === "no-dates") return false;
  if (predecessor.activity.kind === "level-of-effort" || successor.activity.kind === "level-of-effort") return false;
  switch (actualsOf(successor.activity).status) {
    case "not-started":
      return true;
    case "in-progress": {
      const rule: OutOfSequenceRule = OUT_OF_SEQUENCE_RULES[graph.schedule.project.options.outOfSequence];
      return rule.kind === "calculated" && rule.remainingDurationFollows.includes(link.type);
    }
    case "complete":
      return successor.role.kind === "carries-logic";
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

function lagBeganAt(graph: Graph, link: Link): Moment | undefined {
  const actuals = actualsOf(graph.nodes[link.predecessor]!.activity);
  const end = predecessorEnd(link);
  switch (actuals.status) {
    case "not-started":
      return undefined;
    case "in-progress":
      return end === "start" ? momentFrom(actuals.start) : undefined;
    case "complete":
      return momentFrom(actuals[end]);
  }
}

export function lagInUse(graph: Graph, link: Link): number {
  const beganAt = lagBeganAt(graph, link);
  const countsFromActualDate = graph.nodes[link.predecessor]!.role.kind === "complete";
  if (beganAt === undefined || countsFromActualDate) return link.lag;
  const usedUp = Math.max(0, lagCalendar(graph, link).workBetween(beganAt, graph.dataDate));
  return Math.max(0, link.lag - usedUp);
}

function forwardLag(graph: Graph, link: Link): number {
  const intoComplete = graph.nodes[link.successor]!.role.kind === "carries-logic";
  return intoComplete && lagBeganAt(graph, link) !== undefined ? 0 : lagInUse(graph, link);
}

export function predecessorDates(graph: Graph, index: number, early: readonly (Dates | undefined)[]): Dates | undefined {
  const role = graph.nodes[index]!.role;
  switch (role.kind) {
    case "complete":
      return { start: Math.min(role.actualStart, graph.dataDate) as Moment, finish: Math.min(role.actualFinish, graph.dataDate) as Moment };
    case "pinned":
      return role.early;
    case "scheduled":
    case "carries-logic":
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
    case "carries-logic":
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
  return { side: successorEnd(link), at: lagCalendar(graph, link).walk(dates[predecessorEnd(link)], forwardLag(graph, link)) };
}

export function backwardBound(graph: Graph, link: Link, late: readonly (Dates | undefined)[]): Bound | undefined {
  const dates = successorDates(graph, link.successor, late);
  if (!dates) return undefined;
  return { side: predecessorEnd(link), at: lagCalendar(graph, link).walk(dates[successorEnd(link)], -lagInUse(graph, link)) };
}
