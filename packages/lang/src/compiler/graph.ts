import type { ActivityId, CalendarId } from "../schema/ids.ts";
import type { RelationshipType } from "../schema/keywords.ts";
import type { Activity, Schedule } from "../schema/schedule.ts";
import type { LocalDateTime } from "../schema/time.ts";
import { momentFrom, twentyFourHourCalendar, workCalendar, type Moment, type WorkCalendar } from "./calendar.ts";

export type ActivityDates = { earlyStart: LocalDateTime; earlyFinish: LocalDateTime; lateStart: LocalDateTime; lateFinish: LocalDateTime };
export type Pin = ActivityDates | "no-dates";
export type Pins = ReadonlyMap<ActivityId, Pin>;

export type Dates = { start: Moment; finish: Moment };

export type Shape = { kind: "span"; minutes: number } | { kind: "point"; edge: "start" | "finish" | "zero" };

export type Role =
  | { kind: "complete"; actualStart: Moment; actualFinish: Moment }
  | { kind: "no-dates" }
  | { kind: "pinned"; early: Dates; late: Dates }
  | { kind: "scheduled"; shape: Shape };

export type Link = { predecessor: number; successor: number; type: RelationshipType; lag: number };

export type Node = {
  activity: Activity;
  calendar: WorkCalendar;
  role: Role;
  predecessors: Link[];
  successors: Link[];
};

export type Graph = {
  schedule: Schedule;
  nodes: Node[];
  order: number[];
  dataDate: Moment;
  projectCalendar: WorkCalendar;
  twentyFourHour: WorkCalendar;
};

export function shapeOf(activity: Extract<Activity, { kind: "activity" | "milestone" }>): Shape {
  if (activity.kind === "milestone") return { kind: "point", edge: activity.edge };
  const minutes = activity.progress.status === "in-progress" ? activity.progress.remaining : activity.duration;
  return minutes === 0 ? { kind: "point", edge: "zero" } : { kind: "span", minutes };
}

function roleOf(activity: Activity, pin: Pin | undefined): Role {
  const progress = activity.progress;
  if (progress.status === "complete") {
    return "at" in progress
      ? { kind: "complete", actualStart: momentFrom(progress.at), actualFinish: momentFrom(progress.at) }
      : { kind: "complete", actualStart: momentFrom(progress.actualStart), actualFinish: momentFrom(progress.actualFinish) };
  }
  if (pin === "no-dates") return { kind: "no-dates" };
  if (pin) {
    return {
      kind: "pinned",
      early: { start: momentFrom(pin.earlyStart), finish: momentFrom(pin.earlyFinish) },
      late: { start: momentFrom(pin.lateStart), finish: momentFrom(pin.lateFinish) },
    };
  }
  if (activity.kind === "level-of-effort") return { kind: "no-dates" };
  return { kind: "scheduled", shape: shapeOf(activity) };
}

function logicOrder(nodes: readonly Node[]): number[] {
  const waiting = nodes.map((node) => node.predecessors.length);
  const ready = nodes.flatMap((_, i) => (waiting[i] === 0 ? [i] : []));
  for (let next = 0; next < ready.length; next++) {
    for (const link of nodes[ready[next]!]!.successors) {
      waiting[link.successor]!--;
      if (waiting[link.successor] === 0) ready.push(link.successor);
    }
  }
  if (ready.length !== nodes.length) throw new Error("The schedule has a logic loop; run the project checks first");
  return ready;
}

export function buildGraph(schedule: Schedule, pins: Pins): Graph {
  const calendars = new Map<CalendarId, WorkCalendar>(schedule.calendars.map((calendar) => [calendar.id, workCalendar(calendar)]));
  const calendarOf = (id: CalendarId) => {
    const calendar = calendars.get(id);
    if (!calendar) throw new Error(`Unknown calendar ${id}; run the project checks first`);
    return calendar;
  };
  const indexOf = new Map(schedule.activities.map((activity, i) => [activity.id, i]));
  const nodes: Node[] = schedule.activities.map((activity) => ({
    activity,
    calendar: calendarOf(activity.calendar ?? schedule.project.calendar),
    role: roleOf(activity, pins.get(activity.id)),
    predecessors: [],
    successors: [],
  }));
  nodes.forEach((node, successor) => {
    for (const { id, type, lag } of node.activity.predecessors) {
      const predecessor = indexOf.get(id);
      if (predecessor === undefined) throw new Error(`Unknown predecessor ${id}; run the project checks first`);
      const link = { predecessor, successor, type, lag };
      node.predecessors.push(link);
      nodes[predecessor]!.successors.push(link);
    }
  });
  return {
    schedule,
    nodes,
    order: logicOrder(nodes),
    dataDate: momentFrom(schedule.project.dataDate),
    projectCalendar: calendarOf(schedule.project.calendar),
    twentyFourHour: twentyFourHourCalendar(),
  };
}
