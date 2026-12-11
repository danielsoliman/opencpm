import { test } from "node:test";
import assert from "node:assert/strict";
import { canonical } from "../src/schema/canonical.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import type { ScheduleInput } from "../src/schema/schedule.ts";

const day = [{ start: "08:00", end: "16:00" }];

function read(input: ScheduleInput) {
  const result = readSchedule(input);
  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.schedule);
  return result.schedule;
}

const project = { name: "Clinic", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } } as const;
const fiveDay = { id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } };
const sixDay = { id: "6day", name: "Six", hoursPerDay: 8, week: { mon: day, sat: day } };
const memorial = { date: "2027-05-31", kind: "holiday" } as const;
const july = { date: "2027-07-05", kind: "holiday" } as const;

const written: ScheduleInput = {
  project: { ...project, source: { file: "project.batten", line: 1 } },
  calendars: [
    { ...fiveDay, exceptions: [memorial, july], source: { file: "calendars/5day.batten", line: 1 } },
    { ...sixDay, source: { file: "calendars/6day.batten", line: 1 } },
  ],
  wbs: [
    { path: ["SITE"], name: "Sitework", source: { file: "site.batten", line: 1 } },
    { path: ["SITE", "UTIL"], name: "Utilities", source: { file: "site.batten", line: 9 } },
  ],
  activities: [
    { id: "M1", name: "NTP", kind: "milestone", edge: "start", calendar: "5day", source: { file: "site.batten", line: 3 } },
    {
      id: "A2",
      name: "Pipe",
      kind: "activity",
      duration: 960,
      wbs: ["SITE", "UTIL"],
      calendar: "6day",
      predecessors: [{ id: "M1", type: "SS" }, { id: "A1", type: "FS" }, { id: "M1", type: "FS", lag: 480 }],
      codes: [{ type: "Phase", value: "Site" }, { type: "Area", value: "North" }],
      source: { file: "site.batten", line: 11 },
    },
    { id: "A1", name: "Mobilize", kind: "activity", duration: 2400, wbs: ["SITE"], predecessors: [{ id: "M1", type: "FS" }], source: { file: "site.batten", line: 5 } },
  ],
};

const reordered: ScheduleInput = {
  project,
  calendars: [sixDay, { ...fiveDay, exceptions: [july, memorial] }],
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
