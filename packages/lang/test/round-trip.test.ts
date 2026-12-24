import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { canonical } from "../src/schema/canonical.ts";
import { MAX_LENGTH } from "../src/schema/limits.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import type { Schedule, ScheduleInput } from "../src/schema/schedule.ts";
import { writeProject } from "../src/writer/writeProject.ts";
import { FIVE_DAY, PROJECT, parse, scheduleOf } from "./helpers/project.ts";
import { checkEvery, randomNamedSchedule, randomScheduleMaybeBroken, textOf } from "./helpers/randomNamedSchedule.ts";

function fromData(input: ScheduleInput): Schedule {
  const { schedule, diagnostics } = readSchedule(input);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

const parseWritten = (schedule: Schedule) => parse(Object.fromEntries(writeProject(schedule).map((file) => [file.path, file.source])));

function reparsed(schedule: Schedule): Schedule {
  const { schedule: again, diagnostics } = parseWritten(schedule);
  assert.deepEqual(diagnostics, []);
  assert.ok(again);
  return again;
}

const SPEC_ACTIVITIES = `M1000 "Notice to Proceed" milestone start

wbs SITE "Sitework"

A2000 "Mobilize and Set Up Jobsite" 5d
    preds M1000 FS

A2010 "Clear and Grade Building Pad" 10d
    preds A2000 FS
    constraint start-on-or-after 2027-02-01
    codes Phase=Site Area="North Lot"

wbs SITE.UTIL "Site Utilities"

wbs "BLDG A" "Building A"
wbs "BLDG A".FDN "Foundations"

A2100 "Install Underground Utilities" 1d4h
    preds A2010 SS+5d, A2000 FS
    calendar 6day
    progress started 2027-02-08 remaining 4h
`;

const language = readFileSync(join(import.meta.dirname, "..", "..", "..", "LANGUAGE.md"), "utf8");
const languageSamples = [...language.matchAll(/^```cpm\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");

const day = [{ start: "08:00", end: "16:00" }];
const shifts = [{ start: "07:00", end: "11:00" }, { start: "11:30", end: "15:00" }];
const allDay = [{ start: "00:00", end: "24:00" }];
const project = { name: "Clinic", id: "CLINIC", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } } as const;
const fiveDay = { id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } };

const edgeCases: ScheduleInput = {
  project: {
    name: 'Clinic "North" \\ Phase\n2',
    id: "July 17, 2026",
    start: "2027-01-04T07:30",
    dataDate: "2027-03-01T17:00",
    calendar: "5day",
    finishBy: "2028-06-30T12:00",
    options: { outOfSequence: "actual-dates", lagCalendar: "project-default", ssLagFrom: "actual-start", totalFloat: "start", critical: { kind: "float-at-most", threshold: 4800 }, openEndsCritical: true },
    wbsSeparator: "+",
  },
  calendars: [
    {
      ...fiveDay,
      exceptions: [
        { date: "2027-05-31", kind: "holiday", name: "Memorial Day" },
        { date: "2027-03-06", kind: "work", periods: [{ start: "07:00", end: "15:00" }] },
        { date: "2027-03-08", kind: "holiday" },
        { date: "2027-03-13", kind: "work", periods: [{ start: "06:00", end: "24:00" }], name: "Pour\tnight" },
      ],
    },
    { id: "short", name: "Seven and a half", scope: "global", hoursPerDay: 7.5, week: { mon: shifts, wed: shifts, fri: shifts, sat: [{ start: "08:00", end: "12:00" }] } },
    { id: "always", name: "24 hours", hoursPerDay: 24, week: { mon: allDay, tue: allDay, wed: allDay, thu: allDay, fri: allDay, sat: allDay, sun: allDay } },
  ],
  codes: [
    { name: "Phase", scope: "eps", secure: true, maxLength: 4, values: [{ value: "Site", description: 'Site "work"', color: "00ff00" }] },
    { name: "Work Area", scope: "global", values: [{ value: 'North "Lot"' }, { value: "Unused", description: "Nobody uses it" }] },
  ],
  wbs: [
    { path: ["SITE"], name: "Sitework" },
    { path: ["SITE", "A B"], name: "Spaced", sortOrder: 20 },
    { path: ["SITE", "a b"], name: "Spaced, lower case", sortOrder: -5 },
    { path: ["x/y"], name: "Slashed" },
    { path: [" lead "], name: "Spaced at both ends" },
    { path: ["EMPTY"], name: "" },
  ],
  activities: [
    { id: "M1", name: "Start", kind: "milestone", edge: "start", progress: { status: "complete", at: "2027-01-04T07:00" } },
    { id: "M2", name: "Finish", kind: "milestone", edge: "finish", wbs: ["SITE"], progress: { status: "complete", at: "2027-03-02T00:00" }, predecessors: [{ id: "M1", type: "FS" }] },
    { id: "A1", name: "Seven and a half", kind: "activity", duration: 1125, calendar: "short", wbs: ["SITE", "A B"], predecessors: [{ id: "M1", type: "SS", lag: 450 }, { id: "M1", type: "FS", lag: -30 }] },
    {
      id: "A2",
      name: "In progress",
      kind: "activity",
      duration: 4800,
      calendar: "always",
      wbs: ["SITE", "a b"],
      predecessors: [{ id: "A1", type: "FF", lag: 1 }, { id: "A1", type: "SF", lag: -1440 }],
      constraint: { kind: "finish-on-or-before", at: "2027-03-08T00:00" },
      progress: { status: "in-progress", actualStart: "2027-02-26T13:15", remaining: 1441 },
      codes: [{ type: "Phase", value: "Site" }, { type: "Work Area", value: 'North "Lot"' }],
    },
    { id: "A3", name: "Done", kind: "activity", duration: 0, wbs: ["x/y"], progress: { status: "complete", actualStart: "2027-02-08T08:00", actualFinish: "2027-02-08T08:00" }, calendar: "5day" },
    { id: "A4", name: "Done late", kind: "activity", duration: 960, wbs: ["x/y"], progress: { status: "complete", actualStart: "2027-03-06T07:00", actualFinish: "2027-03-09T00:00" } },
    { id: "A5", name: "Sunday start", kind: "activity", duration: 480, wbs: [" lead "], constraint: { kind: "start-on-or-after", at: "2027-03-07T00:00" } },
    { id: "A6", name: "Finish on", kind: "activity", duration: 480, constraint: { kind: "finish-on", at: "2027-03-05T12:00" } },
    { id: "A7", name: "Start on", kind: "activity", duration: 480, constraint: { kind: "start-on", at: "2027-03-01T08:00" } },
    { id: "A8", name: "Start on or before", kind: "activity", duration: 480, constraint: { kind: "start-on-or-before", at: "2027-03-01T09:00" } },
    { id: "A9", name: "Finish on or after", kind: "activity", duration: 480, constraint: { kind: "finish-on-or-after", at: "2027-03-14T00:00" }, calendar: "short" },
    { id: "AL", name: "Late", kind: "activity", duration: 480, constraint: { kind: "as-late-as-possible" } },
    { id: "L1", name: "Supervision", kind: "level-of-effort", progress: { status: "in-progress", actualStart: "2027-01-04T08:00" } },
    { id: "L2", name: "Old supervision", kind: "level-of-effort", progress: { status: "complete", actualStart: "2027-01-04T08:00", actualFinish: "2027-01-08T16:00" } },
    { id: "L3", name: "Future supervision", kind: "level-of-effort", predecessors: [{ id: "A6", type: "SS" }] },
  ],
};

const mixedSources: ScheduleInput = {
  project: { ...project, source: { file: "settings.cpm", line: 1 } },
  calendars: [{ ...fiveDay, source: { file: "settings.cpm", line: 1 } }],
  wbs: [
    { path: ["SITE"], name: "Sitework", source: { file: "site.cpm", line: 1 } },
    { path: ["BLDG"], name: "Building" },
  ],
  activities: [
    { id: "S1", name: "Site", kind: "activity", duration: 480, wbs: ["SITE"], source: { file: "site.cpm", line: 3 } },
    { id: "R1", name: "Root, written after a wbs line", kind: "activity", duration: 480, source: { file: "site.cpm", line: 5 } },
    { id: "B1", name: "In an unsourced node", kind: "activity", duration: 480, wbs: ["BLDG"], source: { file: "site.cpm", line: 7 } },
    { id: "B2", name: "Unsourced", kind: "activity", duration: 480, wbs: ["BLDG"] },
    { id: "P1", name: "Pointed at the project's file", kind: "activity", duration: 480, source: { file: "settings.cpm", line: 9 } },
  ],
};

const WORK_AREA = `code "Work Area"
    scope global
    max-length 10
    secure yes
    sort-order 2
    value N "North Lot" sort-order 10 color 9999FF
    value "S 1" "South Lot" sort-order 20
    value X sort-order 30
`;

const codeBasics = { "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY };

const clinicFolder = join(import.meta.dirname, "..", "..", "..", "examples", "clinic");

const textBuilt: Record<string, () => Schedule> = {
  "criterion 1's code": () => scheduleOf({ ...codeBasics, "codes/Work Area.cpm": WORK_AREA }),
  "criterion 11's codes and values": () =>
    scheduleOf({
      ...codeBasics,
      "zone.cpm": "code Zone\n    value Z\n    value A\n",
      "area.cpm": "code Area\n    value C sort-order 20\n    value B sort-order 10\n    value A sort-order 10\n",
    }),
  "the clinic": () =>
    scheduleOf(Object.fromEntries(readdirSync(clinicFolder, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".cpm")).map((path) => [path, readFileSync(join(clinicFolder, path), "utf8")]))),
  "the spec's activity file": () =>
    scheduleOf({
      "project.cpm": PROJECT,
      "calendars/5day.cpm": FIVE_DAY,
      "calendars/6day.cpm": FIVE_DAY.replaceAll("5day", "6day"),
      "codes/Phase.cpm": "code Phase\n    value Site\n",
      "codes/Area.cpm": 'code Area\n    value "North Lot"\n',
      "site.cpm": SPEC_ACTIVITIES,
    }),
  "LANGUAGE.md's samples": () => scheduleOf(Object.fromEntries(languageSamples.map((sample, i) => [`language-${i}.cpm`, sample]))),
};

const dataBuilt: Record<string, () => Schedule> = {
  "edge cases, with no sources": () => fromData(edgeCases),
  "items with and without sources": () => fromData(mixedSources),
  "the canonical test's schedule": () =>
    fromData({
      project,
      calendars: [fiveDay, { id: "6day", name: "Six", hoursPerDay: 8, week: { mon: day, sat: day } }],
      wbs: [{ path: ["SITE"], name: "Sitework" }, { path: ["SITE", "UTIL"], name: "Utilities" }],
      activities: [
        { id: "M1", name: "NTP", kind: "milestone", edge: "start", calendar: "5day" },
        { id: "A1", name: "Mobilize", kind: "activity", duration: 2400, wbs: ["SITE"], predecessors: [{ id: "M1", type: "FS" }] },
        { id: "A2", name: "Pipe", kind: "activity", duration: 960, wbs: ["SITE", "UTIL"], calendar: "6day", predecessors: [{ id: "M1", type: "SS" }, { id: "A1", type: "FS" }, { id: "M1", type: "FS", lag: 480 }] },
      ],
    }),
};

const everySchedule = { ...textBuilt, ...dataBuilt };

describe("canonical(parse(writeProject(s))) equals canonical(s)", () => {
  for (const [name, build] of Object.entries(everySchedule)) {
    test(name, () => {
      const schedule = build();
      assert.deepEqual(canonical(reparsed(schedule)), canonical(schedule));
    });
  }
});

describe("writeProject is idempotent", () => {
  for (const [name, build] of Object.entries(everySchedule)) {
    test(name, () => {
      const once = writeProject(build());
      assert.deepEqual(writeProject(reparsed(build())), once);
    });
  }
});

test("moving a WBS naming line to another file still compares equal under canonical()", () => {
  const basics = { "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY };
  const naming = 'wbs SITE "Sitework" sort-order 20\nwbs BLDG "Building" sort-order 10\n';
  const activities = 'wbs SITE\n\nS1 "Site" 1d\n\nwbs BLDG\n\nB1 "Building" 1d\n';
  const together = scheduleOf({ ...basics, "a.cpm": `${naming}\n${activities}` });
  const apart = scheduleOf({ ...basics, "names.cpm": naming, "a.cpm": activities });
  assert.deepEqual(canonical(apart), canonical(together));
  assert.notDeepEqual(canonical(scheduleOf({ ...basics, "a.cpm": `${naming.replace("20", "30")}\n${activities}` })), canonical(together));
});

test("a calendar whose scope changes between two reads isn't equal under canonical()", () => {
  const schedule = fromData(edgeCases);
  const flipped = { ...schedule, calendars: schedule.calendars.map((calendar) => ({ ...calendar, scope: calendar.scope === "global" ? "project" : "global" }) as const) };
  assert.notDeepEqual(canonical(reparsed(flipped)), canonical(schedule));
  assert.deepEqual(
    reparsed(schedule).calendars.map((calendar) => calendar.scope),
    ["project", "global", "project"],
  );
});

test("the mixed schedule puts each item where it can go", () => {
  const files = Object.fromEntries(writeProject(fromData(mixedSources)).map((file) => [file.path, file.source]));
  assert.deepEqual(Object.keys(files), ["settings.cpm", "calendars/5day.cpm", "site.cpm", "activities/BLDG/Building.cpm", "activities/activities.cpm"]);
  assert.equal(files["site.cpm"], 'R1 "Root, written after a wbs line" 1d\n\nwbs SITE "Sitework"\n\nS1 "Site" 1d\n\nwbs BLDG\n\nB1 "In an unsourced node" 1d\n');
  assert.equal(files["activities/BLDG/Building.cpm"], 'wbs BLDG "Building"\n\nB2 "Unsourced" 1d\n');
  assert.equal(files["activities/activities.cpm"], 'P1 "Pointed at the project\'s file" 1d\n');
});

test("canonical sorts code types by name, drops their sources and keeps unnumbered values in the order written", () => {
  const schedule = scheduleOf({ "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY });
  const withCodes = (codes: ScheduleInput["codes"]) => fromData({ ...schedule, codes });
  const zone = { name: "Zone", values: [{ value: "Z" }, { value: "A" }], source: { file: "z.cpm", line: 1 } };
  const area = { name: "Area", source: { file: "a.cpm", line: 1 } };
  const sorted = canonical(withCodes([zone, area])).codes;
  assert.deepEqual(sorted.map((code) => code.name), ["Area", "Zone"]);
  assert.deepEqual(sorted[1]?.values.map((value) => value.value), ["Z", "A"]);
  assert.ok(sorted.every((code) => !("source" in code)));
  assert.deepEqual(canonical(withCodes([zone, area])), canonical(withCodes([area, { ...zone, source: { file: "other.cpm", line: 9 } }])));
  assert.notDeepEqual(canonical(withCodes([zone])), canonical(withCodes([{ ...zone, values: [{ value: "A" }, { value: "Z" }] }])));
});

test("criterion 13: swapping two unnumbered value lines fails the comparison; swapping numbered ones doesn't", () => {
  const unnumbered = (values: string) => canonical(scheduleOf({ ...codeBasics, "zone.cpm": `code Zone\n${values}` }));
  assert.notDeepEqual(unnumbered("    value Z\n    value A\n"), unnumbered("    value A\n    value Z\n"));
  assert.deepEqual(unnumbered("    value Z sort-order 1\n    value A sort-order 2\n"), unnumbered("    value A sort-order 2\n    value Z sort-order 1\n"));
});

test("a code read from a file goes back to that file", () => {
  const files = Object.fromEntries(writeProject(scheduleOf({ ...codeBasics, "dictionary/area.cpm": "code Area\n    value N\n" })).map((file) => [file.path, file.source]));
  assert.equal(files["dictionary/area.cpm"], "code Area\n    value N\n");
});

describe("readSchedule refuses data that wouldn't come back from text the same (CPM-60)", () => {
  const pour = { id: "A1", name: "Pour", kind: "activity", duration: 480 } as const;

  test("an activity in a WBS node nobody named", () => {
    assert.deepEqual(readSchedule({ project, calendars: [fiveDay], activities: [{ ...pour, wbs: ["X", "Y"] }] }), {
      diagnostics: [{ code: "C0503", where: { path: "activities[0].wbs" }, message: "WBS X.Y is never named" }],
    });
  });

  test("a WBS node named twice, whose second name the text would lose", () => {
    const { schedule, diagnostics } = readSchedule({ project, calendars: [fiveDay], wbs: [{ path: ["X"], name: "Slab" }, { path: ["X"], name: "Footings" }], activities: [pour] });
    assert.equal(schedule, undefined);
    assert.deepEqual(diagnostics.map((d) => [d.code, d.where]), [["C0502", { path: "wbs[1].path" }]]);
  });
});

const namesAWbsNodeTwiceCpm172 = ({ wbs }: Schedule) => new Set(wbs.map(({ path }) => JSON.stringify(path))).size < wbs.length;
const countsAnEmojiTwiceCpm175 = ({ project, wbs }: Schedule) => project.name.length > MAX_LENGTH.projectName || wbs.some(({ name }) => name.length > MAX_LENGTH.wbsName);

describe("random schedules with odd names, WBS and codes", () => {
  test("the text written from a schedule reads back the same", async () => {
    await checkEvery(randomNamedSchedule, 1000, (schedule) => {
      assert.deepEqual(canonical(reparsed(schedule)), canonical(schedule), textOf(schedule));
    });
  });

  test("readSchedule accepts a schedule exactly when parseProject accepts the text written from it", async () => {
    await checkEvery(randomScheduleMaybeBroken.filter((schedule) => !namesAWbsNodeTwiceCpm172(schedule) && !countsAnEmojiTwiceCpm175(schedule)), 1000, (schedule) => {
      const fromData = readSchedule(schedule).diagnostics;
      const fromText = parseWritten(schedule).diagnostics;
      assert.equal(fromData.length === 0, fromText.length === 0, `data: ${JSON.stringify(fromData)}\ntext: ${JSON.stringify(fromText)}\n\n${textOf(schedule)}`);
    });
  });
});
