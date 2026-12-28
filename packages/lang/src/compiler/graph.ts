import { actualsOf } from "../schema/actuals.ts";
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
export type Work = Shape | { kind: "until"; expectedFinish: Moment };

export type Role =
  | { kind: "complete"; actualStart: Moment; actualFinish: Moment }
  | { kind: "carries-logic" }
  | { kind: "no-dates" }
  | { kind: "pinned"; early: Dates; late: Dates; work: Work | undefined }
  | { kind: "scheduled"; work: Work };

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

const lasting = (minutes: number): Shape => (minutes === 0 ? { kind: "point", edge: "zero" } : { kind: "span", minutes });

function workOf(activity: Activity): Work | undefined {
  switch (activity.kind) {
    case "milestone":
      return { kind: "point", edge: activity.edge };
    case "level-of-effort":
      return undefined;
    case "activity": {
      const { progress } = activity;
      if (progress.status !== "in-progress") return lasting(activity.duration);
      return progress.expectedFinish === undefined ? lasting(progress.remaining) : { kind: "until", expectedFinish: momentFrom(progress.expectedFinish) };
    }
  }
}

export const shapeFrom = (work: Work, calendar: WorkCalendar, start: Moment): Shape =>
  work.kind === "until" ? lasting(Math.max(0, calendar.workBetween(start, work.expectedFinish))) : work;

function roleOf(activity: Activity, pin: Pin | undefined): Role {
  const actuals = actualsOf(activity);
  if (actuals.status === "complete") return { kind: "complete", actualStart: momentFrom(actuals.start), actualFinish: momentFrom(actuals.finish) };
  if (pin === "no-dates") return { kind: "no-dates" };
  const work = workOf(activity);
  if (pin) {
    return {
      kind: "pinned",
      early: { start: momentFrom(pin.earlyStart), finish: momentFrom(pin.earlyFinish) },
      late: { start: momentFrom(pin.lateStart), finish: momentFrom(pin.lateFinish) },
      work,
    };
  }
  return work ? { kind: "scheduled", work } : { kind: "no-dates" };
}

function passesLogicOn(predecessor: Node): boolean {
  if (predecessor.activity.kind === "level-of-effort") return false;
  return predecessor.role.kind === "scheduled" || predecessor.role.kind === "pinned" || predecessor.role.kind === "carries-logic";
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
  const order = logicOrder(nodes);
  if (schedule.project.options.outOfSequence === "retained-logic") {
    for (const index of order) {
      const node = nodes[index]!;
      if (node.role.kind === "complete" && node.activity.kind !== "level-of-effort" && node.predecessors.some((link) => passesLogicOn(nodes[link.predecessor]!))) node.role = { kind: "carries-logic" };
    }
  }
  return {
    schedule,
    nodes,
    order,
    dataDate: momentFrom(schedule.project.dataDate),
    projectCalendar: calendarOf(schedule.project.calendar),
    twentyFourHour: twentyFourHourCalendar(),
  };
}
