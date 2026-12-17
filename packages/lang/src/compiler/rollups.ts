import type { ActivityResult, WbsRollup } from "../schema/calculated.ts";
import type { ActivityId, WbsPath } from "../schema/ids.ts";
import type { Activity, Schedule } from "../schema/schedule.ts";
import type { LocalDateTime } from "../schema/time.ts";

type Dated = Omit<WbsRollup, "path" | "activities">;

const UNDATED: Dated = {};

const earlier = (a: LocalDateTime | undefined, b: LocalDateTime | undefined) => (a === undefined ? b : b === undefined || a <= b ? a : b);
const later = (a: LocalDateTime | undefined, b: LocalDateTime | undefined) => (a === undefined ? b : b === undefined || a >= b ? a : b);

function actuals(activity: Activity): { start?: LocalDateTime; finish?: LocalDateTime } {
  const progress = activity.progress;
  if (progress.status === "not-started") return {};
  if ("at" in progress) return { start: progress.at, finish: progress.at };
  return { start: progress.actualStart, ...("actualFinish" in progress ? { finish: progress.actualFinish } : {}) };
}

function datesOf(activity: Activity, result: ActivityResult | undefined): Dated {
  const actual = actuals(activity);
  switch (result?.result) {
    case "scheduled":
      return {
        start: earlier(actual.start, result.earlyStart),
        finish: later(actual.finish, result.earlyFinish),
        lateStart: result.lateStart,
        lateFinish: result.lateFinish,
      };
    case "late-only":
      return { ...actual, lateStart: result.lateStart, lateFinish: result.lateFinish };
    case "complete":
    case "not-calculated":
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

function comparePaths(a: WbsPath, b: WbsPath): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1;
  }
  return a.length - b.length;
}

export function rollups(schedule: Schedule, results: "counts-only" | ReadonlyMap<ActivityId, ActivityResult>): WbsRollup[] {
  const key = (path: WbsPath) => JSON.stringify(path);
  const totals = new Map(schedule.wbs.map((node) => [key(node.path), { path: node.path, activities: 0, dated: UNDATED }]));
  for (const activity of schedule.activities) {
    const dated = results === "counts-only" ? UNDATED : datesOf(activity, results.get(activity.id));
    for (let depth = 1; depth <= activity.wbs.length; depth++) {
      const total = totals.get(key(activity.wbs.slice(0, depth)));
      if (!total) continue;
      total.activities++;
      total.dated = merge(total.dated, dated);
    }
  }
  return [...totals.values()]
    .map((total) => ({ path: total.path, ...withoutEmpty(total.dated), activities: total.activities }))
    .sort((a, b) => comparePaths(a.path, b.path));
}
