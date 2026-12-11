import { test } from "node:test";
import assert from "node:assert/strict";
import { FIVE_DAY, PROJECT, parse, scheduleOf } from "./helpers/project.ts";

const diagnosticsOf = (files: Record<string, string>) => parse(files).diagnostics.map((d) => [d.code, d.where]);

test("zero project files give B0102", () => {
  const { schedule, diagnostics } = parse({ "calendars/5day.batten": FIVE_DAY, "site.batten": 'A1 "x" 1d' });
  assert.equal(schedule, undefined);
  assert.deepEqual(diagnostics.map((d) => d.code), ["B0102"]);
  assert.deepEqual(parse({}).diagnostics.map((d) => d.code), ["B0102"]);
});

test("two project files give B0103 on the second", () => {
  assert.deepEqual(diagnosticsOf({ "a.batten": PROJECT, "calendars/5day.batten": FIVE_DAY, "b.batten": PROJECT }), [["B0103", { file: "b.batten", line: 1 }]]);
});

test("a calendar file with an activity in it gives B0104", () => {
  assert.deepEqual(diagnosticsOf({ "project.batten": PROJECT, "calendars/5day.batten": `${FIVE_DAY}\nA1 "x" 1d\n` }), [
    ["B0104", { file: "calendars/5day.batten", line: 5 }],
  ]);
});

test("a project file with a wbs line gives B0104", () => {
  assert.deepEqual(diagnosticsOf({ "project.batten": `${PROJECT}wbs SITE "Sitework"\n`, "calendars/5day.batten": FIVE_DAY }), [
    ["B0104", { file: "project.batten", line: 6 }],
  ]);
});

test("the first word decides the kind, never the file's name or folder", () => {
  const schedule = scheduleOf({ "calendars/x.batten": PROJECT, "project.batten": FIVE_DAY, "calendars/y.batten": 'A1 "x" 1d' });
  assert.equal(schedule.project.name, "Clinic");
  assert.deepEqual(schedule.calendars.map((c) => c.id), ["5day"]);
  assert.deepEqual(schedule.activities.map((a) => a.id), ["A1"]);
});

test("an empty file adds nothing", () => {
  const schedule = scheduleOf({ "project.batten": PROJECT, "calendars/5day.batten": FIVE_DAY, "empty.batten": "", "blank.batten": "\n\n" });
  assert.deepEqual(schedule.activities, []);
  assert.deepEqual(schedule.wbs, []);
});
