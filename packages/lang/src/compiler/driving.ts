import type { Driver } from "../schema/calculated.ts";
import { RELATIONSHIP_TYPES } from "../schema/keywords.ts";
import { forwardBounds, forwardSnap } from "./forward.ts";
import type { Dates, Graph, Shape } from "./graph.ts";

const KIND_ORDER: Record<Driver["kind"], number> = { relationship: 0, constraint: 1, "expected-finish": 2, "data-date": 3 };

function compareDrivers(a: Driver, b: Driver): number {
  if (a.kind === "relationship" && b.kind === "relationship") {
    if (a.predecessor !== b.predecessor) return a.predecessor < b.predecessor ? -1 : 1;
    return RELATIONSHIP_TYPES.indexOf(a.type) - RELATIONSHIP_TYPES.indexOf(b.type);
  }
  return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
}

export function drivenBy(graph: Graph, index: number, shape: Shape, early: readonly (Dates | undefined)[]): Driver[] {
  const own = early[index];
  if (!own) throw new Error(`${graph.nodes[index]!.activity.id} has no early dates`);
  const calendar = graph.nodes[index]!.calendar;
  return forwardBounds(graph, index, shape, early)
    .filter((bound) => forwardSnap(calendar, shape, bound.side)(bound.at) === own[bound.side])
    .map((bound) => bound.driver)
    .sort(compareDrivers);
}
