import assert from "node:assert/strict";
import { backwardPass } from "../../src/compiler/backward.ts";
import { forwardPass } from "../../src/compiler/forward.ts";
import { calculate } from "./calculate.ts";
import { buildGraph } from "../../src/compiler/graph.ts";
import { calculatedSchema, type Calculated } from "../../src/schema/calculated.ts";
import { parseProject } from "../../src/parser/parseProject.ts";
import type { SourceFile } from "../../src/parser/lines.ts";
import type { Schedule } from "../../src/schema/schedule.ts";

export type Files = Record<string, string>;

export const PROJECT = `project "Clinic"
    id CLINIC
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

export const withBasics = (files: Files): Files => ({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, ...files });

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

export function passesOf(files: Files) {
  const schedule = scheduleOf(files);
  calculate(schedule);
  const graph = buildGraph(schedule, new Map());
  const { early, shapes } = forwardPass(graph);
  const { late, finish } = backwardPass(graph, { early, shapes });
  assert.ok(finish !== undefined);
  const indexOf = (id: string) => {
    const index = graph.nodes.findIndex((node) => node.activity.id === id);
    assert.ok(index >= 0, `no activity ${id}`);
    return index;
  };
  return { schedule, graph, early, shapes, late, finish, indexOf };
}

export function calculatedOf(files: Files): Calculated {
  const calculated = calculate(scheduleOf(files));
  assert.ok(calculatedSchema.safeParse(calculated).success, "the calculated JSON doesn't match calculatedSchema");
  return calculated;
}

export function datesOf(calculated: Calculated): Record<string, string> {
  return Object.fromEntries(
    calculated.activities.map((r) => [r.id, r.result === "scheduled" ? `${r.earlyStart} ${r.earlyFinish} / ${r.lateStart} ${r.lateFinish}` : "none"]),
  );
}
