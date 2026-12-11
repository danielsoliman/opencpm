import assert from "node:assert/strict";
import { parseProject } from "../../src/parser/parseProject.ts";
import type { SourceFile } from "../../src/parser/lines.ts";
import type { Schedule } from "../../src/schema/schedule.ts";

export type Files = Record<string, string>;

export const PROJECT = `project "Clinic"
    start 2027-01-04
    data-date 2027-03-01
    calendar 5day
    out-of-sequence progress-override
`;

export const FIVE_DAY = `calendar 5day "Standard"
    hours-per-day 8
    mon-fri 08:00-16:00
`;

export const sourceFiles = (files: Files): SourceFile[] => Object.entries(files).map(([path, source]) => ({ path, source }));

export const parse = (files: Files) => parseProject(sourceFiles(files));

export const withBasics = (files: Files): Files => ({ "project.batten": PROJECT, "calendars/5day.batten": FIVE_DAY, ...files });

export const codesOf = (files: Files) => parse(withBasics(files)).diagnostics.map((d) => d.code);

export function scheduleOf(files: Files): Schedule {
  const { schedule, diagnostics } = parse(files);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

export function activityOf(schedule: Schedule, id: string) {
  const activity = schedule.activities.find((a) => a.id === id);
  assert.ok(activity, `no activity ${id}`);
  return activity;
}
