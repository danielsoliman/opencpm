import assert from "node:assert/strict";
import { backwardPass } from "../../src/compiler/backward.ts";
import { forwardPass } from "../../src/compiler/forward.ts";
import { compile } from "../../src/compiler/compile.ts";
import { buildGraph } from "../../src/compiler/graph.ts";
import { compiledSchema, type Compiled } from "../../src/schema/compiled.ts";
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
  const graph = buildGraph(schedule, new Map());
  const early = forwardPass(graph);
  const { late, finish } = backwardPass(graph, early);
  assert.ok(finish !== undefined);
  const indexOf = (id: string) => {
    const index = graph.nodes.findIndex((node) => node.activity.id === id);
    assert.ok(index >= 0, `no activity ${id}`);
    return index;
  };
  return { schedule, graph, early, late, finish, indexOf };
}

export function compiledOf(files: Files): Compiled {
  const compiled = compile(scheduleOf(files));
  assert.ok(compiledSchema.safeParse(compiled).success, "the compiled JSON doesn't match compiledSchema");
  return compiled;
}

export function datesOf(compiled: Compiled): Record<string, string> {
  return Object.fromEntries(
    compiled.activities.map((r) => [r.id, r.result === "scheduled" ? `${r.earlyStart} ${r.earlyFinish} / ${r.lateStart} ${r.lateFinish}` : "none"]),
  );
}
