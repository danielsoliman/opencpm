import { valuesInDisplayOrder } from "../src/schema/displayOrder.ts";
import type { Activity, Schedule } from "../src/schema/schedule.ts";

const byKey =
  <T>(key: (item: T) => string) =>
  (a: T, b: T) => {
    const left = key(a);
    const right = key(b);
    return left === right ? 0 : left < right ? -1 : 1;
  };

function compareWbsPaths(a: readonly string[], b: readonly string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1;
  }
  return a.length - b.length;
}

function canonicalActivity(activity: Activity, projectCalendar: Schedule["project"]["calendar"]): Activity {
  const { source: _source, calendar, ...rest } = activity;
  return {
    ...rest,
    ...(calendar !== undefined && calendar !== projectCalendar ? { calendar } : {}),
    predecessors: [...rest.predecessors].sort(byKey((p) => `${p.id}\u0000${p.type}`)),
    codes: [...rest.codes].sort(byKey((c) => c.type)),
  };
}

export function canonical(schedule: Schedule): Schedule {
  const { source: _projectSource, ...project } = schedule.project;
  return {
    project,
    calendars: schedule.calendars
      .map(({ source: _source, ...calendar }) => ({
        ...calendar,
        exceptions: [...calendar.exceptions].sort(byKey((e) => e.date)),
      }))
      .sort(byKey((c) => c.id)),
    codes: schedule.codes
      .map(({ source: _source, ...code }) => ({ ...code, values: valuesInDisplayOrder(code.values).map(({ source: _valueSource, ...value }) => value) }))
      .sort(byKey((c) => c.name)),
    wbs: schedule.wbs.map(({ source: _source, ...node }) => node).sort((a, b) => compareWbsPaths(a.path, b.path)),
    activities: schedule.activities
      .map((activity) => canonicalActivity(activity, schedule.project.calendar))
      .sort(byKey((a) => a.id)),
  };
}
