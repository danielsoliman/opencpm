import { actualsOf } from "../schema/actuals.ts";
import type { ActivityResult, WbsRollup } from "../schema/calculated.ts";
import { wbsInDisplayOrder } from "../schema/displayOrder.ts";
import type { ActivityId, WbsPath } from "../schema/ids.ts";
import type { Activity, Schedule } from "../schema/schedule.ts";
import type { LocalDateTime } from "../schema/time.ts";

type Dated = Omit<WbsRollup, "path" | "activities">;

const UNDATED: Dated = {};

const earlier = (a: LocalDateTime | undefined, b: LocalDateTime | undefined) => (a === undefined ? b : b === undefined || a <= b ? a : b);
const later = (a: LocalDateTime | undefined, b: LocalDateTime | undefined) => (a === undefined ? b : b === undefined || a >= b ? a : b);

function actualDates(activity: Activity): { start?: LocalDateTime; finish?: LocalDateTime } {
  const actuals = actualsOf(activity);
  switch (actuals.status) {
    case "not-started":
      return {};
    case "in-progress":
      return { start: actuals.start };
    case "complete":
      return { start: actuals.start, finish: actuals.finish };
  }
}

function datesOf(activity: Activity, result: ActivityResult | undefined): Dated {
  const actual = actualDates(activity);
  switch (result?.result) {
    case "scheduled":
      return {
        start: earlier(actual.start, result.earlyStart),
        finish: later(actual.finish, result.earlyFinish),
        lateStart: result.lateStart,
        lateFinish: result.lateFinish,
      };
    case "level-of-effort":
      return result.status === "complete"
        ? { start: result.actualStart, finish: result.actualFinish }
        : { start: result.status === "in-progress" ? result.actualStart : result.earlyStart, finish: result.earlyFinish, lateStart: result.lateStart, lateFinish: result.lateFinish };
    case "late-only":
      return { ...actual, lateStart: result.lateStart, lateFinish: result.lateFinish };
    case "complete":
      return actual;
    case "not-calculated":
      return activity.kind === "level-of-effort" ? UNDATED : actual;
    case undefined:
      return actual;
  }
}

function merge(into: Dated, from: Dated): Dated {
  return {
    start: earlier(into.start, from.start),
    finish: later(into.finish, from.finish),
    lateStart: earlier(into.lateStart, from.lateStart),
    lateFinish: later(into.lateFinish, from.lateFinish),
  };
}

const withoutEmpty = (dated: Dated): Dated => Object.fromEntries(Object.entries(dated).filter(([, value]) => value !== undefined));

export function rollups(schedule: Schedule, results: "counts-only" | ReadonlyMap<ActivityId, ActivityResult>): WbsRollup[] {
  const key = (path: WbsPath) => JSON.stringify(path);
  const totals = new Map(wbsInDisplayOrder(schedule.wbs).map((node) => [key(node.path), { path: node.path, activities: 0, dated: UNDATED }]));
  for (const activity of schedule.activities) {
    const dated = results === "counts-only" ? UNDATED : datesOf(activity, results.get(activity.id));
    for (let depth = 1; depth <= activity.wbs.length; depth++) {
      const total = totals.get(key(activity.wbs.slice(0, depth)));
      if (!total) continue;
      total.activities++;
      total.dated = merge(total.dated, dated);
    }
  }
  return [...totals.values()].map((total) => ({ path: total.path, ...withoutEmpty(total.dated), activities: total.activities }));
}
