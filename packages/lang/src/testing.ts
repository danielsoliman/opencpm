import { backwardPass } from "./compiler/backward.ts";
import { forwardPass } from "./compiler/forward.ts";
import { buildGraph, type ActivityDates, type Pins } from "./compiler/graph.ts";
import type { ActivityId } from "./schema/ids.ts";
import type { Schedule } from "./schema/schedule.ts";
import { localDateTimeFromMinutes, type LocalDateTime } from "./schema/time.ts";

export { canonical } from "./schema/canonical.ts";
export { calendarFor, momentFrom } from "./compiler/calendar.ts";
export type { Moment, WorkCalendar } from "./compiler/calendar.ts";
export type { ActivityDates, Pin, Pins } from "./compiler/graph.ts";

export function passesWithPins(schedule: Schedule, pins: Pins): { finish?: LocalDateTime; activities: Map<ActivityId, ActivityDates> } {
  const graph = buildGraph(schedule, pins);
  const early = forwardPass(graph);
  const { late, finish } = backwardPass(graph, early);
  const activities = new Map<ActivityId, ActivityDates>();
  graph.nodes.forEach((node, i) => {
    const e = early[i];
    const l = late[i];
    if (!e || !l) return;
    activities.set(node.activity.id, {
      earlyStart: localDateTimeFromMinutes(e.start),
      earlyFinish: localDateTimeFromMinutes(e.finish),
      lateStart: localDateTimeFromMinutes(l.start),
      lateFinish: localDateTimeFromMinutes(l.finish),
    });
  });
  return { ...(finish === undefined ? {} : { finish: localDateTimeFromMinutes(finish) }), activities };
}
