import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../src/compiler/calculate.ts";
import { canonical } from "../src/schema/canonical.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import type { ScheduleInput } from "../src/schema/schedule.ts";
import { sameCalculated } from "../src/testing.ts";
import { FIVE_DAY, PROJECT, scheduleOf } from "./helpers/project.ts";

const day = [{ start: "08:00", end: "16:00" }];

function read(input: ScheduleInput) {
  const result = readSchedule(input);
  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.schedule);
  return result.schedule;
}

const project = { name: "Clinic", id: "CLINIC", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } } as const;
const fiveDay = { id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } };
const sixDay = { id: "6day", name: "Six", hoursPerDay: 8, week: { mon: day, sat: day } };
const memorial = { date: "2027-05-31", kind: "holiday" } as const;
const july = { date: "2027-07-05", kind: "holiday" } as const;

const written: ScheduleInput = {
  project: { ...project, source: { file: "project.cpm", line: 1 } },
  calendars: [
    { ...fiveDay, exceptions: [memorial, july], source: { file: "calendars/5day.cpm", line: 1 } },
    { ...sixDay, source: { file: "calendars/6day.cpm", line: 1 } },
  ],
  codes: [
    { name: "Phase", values: [{ value: "Site", source: { file: "codes/phase.cpm", line: 2 } }], source: { file: "codes/phase.cpm", line: 1 } },
    { name: "Area", values: [{ value: "North" }] },
  ],
  wbs: [
    { path: ["SITE"], name: "Sitework", source: { file: "site.cpm", line: 1 } },
    { path: ["SITE", "UTIL"], name: "Utilities", source: { file: "site.cpm", line: 9 } },
  ],
  activities: [
    { id: "M1", name: "NTP", kind: "milestone", edge: "start", calendar: "5day", source: { file: "site.cpm", line: 3 } },
    {
      id: "A2",
      name: "Pipe",
      kind: "activity",
      duration: 960,
      wbs: ["SITE", "UTIL"],
      calendar: "6day",
      predecessors: [{ id: "M1", type: "SS" }, { id: "A1", type: "FS" }, { id: "M1", type: "FS", lag: 480 }],
      codes: [{ type: "Phase", value: "Site" }, { type: "Area", value: "North" }],
      source: { file: "site.cpm", line: 11 },
    },
    { id: "A1", name: "Mobilize", kind: "activity", duration: 2400, wbs: ["SITE"], predecessors: [{ id: "M1", type: "FS" }], source: { file: "site.cpm", line: 5 } },
  ],
};

const reordered: ScheduleInput = {
  project,
  calendars: [sixDay, { ...fiveDay, exceptions: [july, memorial] }],
  codes: [{ name: "Area", values: [{ value: "North" }] }, { name: "Phase", values: [{ value: "Site" }] }],
  wbs: [
    { path: ["SITE", "UTIL"], name: "Utilities" },
    { path: ["SITE"], name: "Sitework" },
  ],
  activities: [
    { id: "A1", name: "Mobilize", kind: "activity", duration: 2400, wbs: ["SITE"], predecessors: [{ id: "M1", type: "FS" }] },
    {
      id: "A2",
      name: "Pipe",
      kind: "activity",
      duration: 960,
      wbs: ["SITE", "UTIL"],
      calendar: "6day",
      predecessors: [{ id: "A1", type: "FS" }, { id: "M1", type: "FS", lag: 480 }, { id: "M1", type: "SS" }],
      codes: [{ type: "Area", value: "North" }, { type: "Phase", value: "Site" }],
    },
    { id: "M1", name: "NTP", kind: "milestone", edge: "start" },
  ],
};

test("canonical ignores sources, order, and a calendar equal to the project's", () => {
  assert.deepEqual(canonical(read(written)), canonical(read(reordered)));
});

test("canonical sorts predecessors by ID, then type", () => {
  const a2 = canonical(read(written)).activities.find((a) => a.id === "A2");
  assert.deepEqual(
    a2?.predecessors.map((p) => `${p.id} ${p.type}`),
    ["A1 FS", "M1 FS", "M1 SS"],
  );
});

test("canonical keeps a calendar that differs from the project's", () => {
  const a2 = canonical(read(written)).activities.find((a) => a.id === "A2");
  assert.equal(a2?.calendar, "6day");
});

test("canonical still tells different schedules apart", () => {
  const changed: ScheduleInput = {
    ...reordered,
    activities: reordered.activities.map((a) => (a.id === "A1" ? { ...a, predecessors: [{ id: "M1", type: "FS", lag: 480 }] } : a)),
  };
  assert.notDeepEqual(canonical(read(written)), canonical(read(changed)));
});

const SITE = `M1 "NTP" milestone start

wbs SITE "Sitework"

A1 "Mobilize" 5d
    preds M1 FS
`;

const PHASE = `code Phase
    value Fdn "Foundations"
`;

const BUILDING = `wbs "BLDG A" "Building A"
wbs "BLDG A".FDN "Foundations"

A2 "Footings" 1d4h
    preds A1 FS, M1 SS+2d
    codes Phase=Fdn
`;

test("renaming or moving any file leaves canonical(schedule) identical", () => {
  const original = scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, "codes/Phase.cpm": PHASE, "site.cpm": SITE, "building.cpm": BUILDING });
  const moved = scheduleOf({ "z/b.cpm": BUILDING, "settings.cpm": PROJECT, "deep/er/a.cpm": SITE, "phase-code.cpm": PHASE, "5day.cpm": FIVE_DAY });
  assert.deepEqual(canonical(moved), canonical(original));
  assert.notDeepEqual(moved.activities[0]?.source, original.activities[0]?.source);
});

test("renaming or moving any file leaves the calculated JSON identical, apart from diagnostic locations and order", () => {
  const original = calculate(scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY, "codes/Phase.cpm": PHASE, "site.cpm": SITE, "building.cpm": BUILDING }));
  const moved = calculate(scheduleOf({ "z/b.cpm": BUILDING, "settings.cpm": PROJECT, "deep/er/a.cpm": SITE, "phase-code.cpm": PHASE, "5day.cpm": FIVE_DAY }));
  assert.equal(original.calculated, true);
  assert.notDeepEqual(moved.diagnostics, original.diagnostics);
  assert.ok(sameCalculated(moved, original));
});
