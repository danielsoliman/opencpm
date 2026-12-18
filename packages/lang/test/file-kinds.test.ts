import { test } from "node:test";
import assert from "node:assert/strict";
import { FIVE_DAY, PROJECT, parse, scheduleOf } from "./helpers/project.ts";

const diagnosticsOf = (files: Record<string, string>) => parse(files).diagnostics.map((d) => [d.code, d.where]);

test("zero project files give C0102", () => {
  const { schedule, diagnostics } = parse({ "calendars/5day.cpm": FIVE_DAY, "site.cpm": 'A1 "x" 1d' });
  assert.equal(schedule, undefined);
  assert.deepEqual(diagnostics.map((d) => d.code), ["C0102"]);
  assert.deepEqual(parse({}).diagnostics.map((d) => d.code), ["C0102"]);
});

test("two project files give C0103 on the second", () => {
  assert.deepEqual(diagnosticsOf({ "a.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, "b.cpm": PROJECT }), [["C0103", { file: "b.cpm", line: 1 }]]);
});

test("a calendar file with an activity in it gives C0104", () => {
  assert.deepEqual(diagnosticsOf({ "project.cpm": PROJECT, "calendars/5day.cpm": `${FIVE_DAY}\nA1 "x" 1d\n` }), [
    ["C0104", { file: "calendars/5day.cpm", line: 5 }],
  ]);
});

test("a project file with a wbs line gives C0104", () => {
  assert.deepEqual(diagnosticsOf({ "project.cpm": `${PROJECT}wbs SITE "Sitework"\n`, "calendars/5day.cpm": FIVE_DAY }), [
    ["C0104", { file: "project.cpm", line: 7 }],
  ]);
});

test("the first word decides the kind, never the file's name or folder", () => {
  const schedule = scheduleOf({ "calendars/x.cpm": PROJECT, "project.cpm": FIVE_DAY, "calendars/y.cpm": 'A1 "x" 1d' });
  assert.equal(schedule.project.name, "Clinic");
  assert.deepEqual(schedule.calendars.map((c) => c.id), ["5day"]);
  assert.deepEqual(schedule.activities.map((a) => a.id), ["A1"]);
});

test("criterion 3: a file named calendars/x.cpm that starts with code is a code file", () => {
  const schedule = scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, "calendars/x.cpm": "code Phase\n    value Site\n" });
  assert.deepEqual(schedule.codes.map((code) => code.name), ["Phase"]);
  assert.deepEqual(schedule.calendars.map((c) => c.id), ["5day"]);
});

test("an empty file adds nothing", () => {
  const schedule = scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, "empty.cpm": "", "blank.cpm": "\n\n" });
  assert.deepEqual(schedule.activities, []);
  assert.deepEqual(schedule.wbs, []);
});
