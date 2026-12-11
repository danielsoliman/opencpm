import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { canonical } from "../src/schema/canonical.ts";
import { readSchedule } from "../src/schema/readSchedule.ts";
import type { Schedule, ScheduleInput } from "../src/schema/schedule.ts";
import { toBatten } from "../src/toBatten/toBatten.ts";
import { FIVE_DAY, PROJECT, scheduleOf, type Files } from "./helpers/project.ts";

const printed = (schedule: Schedule): Files => Object.fromEntries(toBatten(schedule).map((file) => [file.path, file.source]));
const printedFrom = (files: Files) => printed(scheduleOf(files));
const basics = { "project.batten": PROJECT, "calendars/5day.batten": FIVE_DAY };

function activityFile(before: string, more: Files = {}): string | undefined {
  return printedFrom({ ...basics, ...more, "a.batten": before })["a.batten"];
}

function fromData(input: ScheduleInput): Schedule {
  const { schedule, diagnostics } = readSchedule(input);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

const day = [{ start: "08:00", end: "16:00" }];
const dataProject = { name: "Clinic", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } } as const;
const dataCalendar = { id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } };

describe("files", () => {
  test("each item goes back to its own file, in line order, and the project to its own file", () => {
    const files = {
      "settings.batten": PROJECT,
      "5day.batten": FIVE_DAY,
      "site.batten": 'wbs SITE "Sitework"\n\nB2 "Second" 1d\n\nA1 "First" 1d\n',
      "building.batten": 'Z9 "Root" 1d\n\nwbs BLDG "Building"\n\nC3 "Third" 1d\n',
    };
    const out = toBatten(scheduleOf(files));
    assert.deepEqual(
      out.map((file) => file.path),
      ["settings.batten", "5day.batten", "site.batten", "building.batten"],
    );
    assert.deepEqual(Object.fromEntries(out.map((file) => [file.path, file.source])), files);
  });

  test("a wbs line is written before an activity whose node differs from the one in effect, and only then", () => {
    const before = 'wbs SITE "Sitework"\nwbs BLDG "Building"\n\nwbs SITE\n\nA1 "x" 1d\n\nwbs SITE\n\nA2 "y" 1d\n\nwbs BLDG\nA3 "z" 1d\n';
    const after = 'wbs SITE "Sitework"\n\nwbs BLDG "Building"\n\nwbs SITE\n\nA1 "x" 1d\n\nA2 "y" 1d\n\nwbs BLDG\n\nA3 "z" 1d\n';
    assert.equal(activityFile(before), after);
  });

  test("a node's name stays on its own line; other files write the path alone", () => {
    const out = printedFrom({ ...basics, "names.batten": 'wbs SITE "Sitework"\n', "a.batten": 'wbs SITE\n\nA1 "x" 1d\n' });
    assert.equal(out["names.batten"], 'wbs SITE "Sitework"\n');
    assert.equal(out["a.batten"], 'wbs SITE\n\nA1 "x" 1d\n');
  });

  test("a schedule with no sources prints to the default layout, one file per WBS node", () => {
    const schedule = fromData({
      project: dataProject,
      calendars: [dataCalendar],
      wbs: [
        { path: ["BLDG A"], name: "Building A" },
        { path: ["BLDG A", "Fdn"], name: "Footings" },
        { path: ["BLDG A", "FDN"], name: "Foundations" },
        { path: ["A/B"], name: "Slashed" },
        { path: ["EMPTY"], name: "Nothing here" },
      ],
      activities: [
        { id: "R2", name: "Root two", kind: "activity", duration: 480 },
        { id: "R1", name: "Root one", kind: "activity", duration: 480 },
        { id: "F2", name: "Fdn two", kind: "activity", duration: 480, wbs: ["BLDG A", "Fdn"] },
        { id: "F1", name: "Fdn one", kind: "activity", duration: 480, wbs: ["BLDG A", "Fdn"] },
        { id: "U1", name: "Upper", kind: "activity", duration: 480, wbs: ["BLDG A", "FDN"] },
        { id: "S1", name: "Slash", kind: "milestone", edge: "finish", wbs: ["A/B"] },
      ],
    });
    assert.deepEqual(printed(schedule), {
      "project.batten": 'project "Clinic"\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence progress-override\n',
      "calendars/5day.batten": 'calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n',
      "activities.batten": 'R1 "Root one" 1d\n\nR2 "Root two" 1d\n',
      "wbs/BLDG A/Fdn.batten": 'wbs "BLDG A".Fdn "Footings"\n\nF1 "Fdn one" 1d\n\nF2 "Fdn two" 1d\n',
      "wbs/BLDG A/FDN-2.batten": 'wbs "BLDG A".FDN "Foundations"\n\nU1 "Upper" 1d\n',
      "wbs/A-B.batten": 'wbs "A/B" "Slashed"\n\nS1 "Slash" milestone finish\n',
      "wbs/BLDG A.batten": 'wbs "BLDG A" "Building A"\n',
      "wbs/EMPTY.batten": 'wbs EMPTY "Nothing here"\n',
    });
  });

  test("characters a file name can't hold, and a leading or trailing space or dot, become -", () => {
    const schedule = fromData({
      project: dataProject,
      calendars: [dataCalendar],
      wbs: [{ path: ['a\\b:c*d?e"f<g>h|i'], name: "x" }, { path: [" lead"], name: "y" }, { path: ["trail."], name: "z" }, { path: ["tab\there"], name: "t" }],
      activities: [],
    });
    assert.deepEqual(
      Object.keys(printed(schedule)).filter((path) => path.startsWith("wbs/")),
      ["wbs/a-b-c-d-e-f-g-h-i.batten", "wbs/-lead.batten", "wbs/trail-.batten", "wbs/tab-here.batten"],
    );
  });

  test("names that collide ignoring case get -2, -3 in schedule order", () => {
    const schedule = fromData({
      project: dataProject,
      calendars: [dataCalendar],
      wbs: [{ path: ["Fdn"], name: "a" }, { path: ["FDN"], name: "b" }, { path: ["fdn-2"], name: "c" }],
      activities: [],
    });
    assert.deepEqual(
      Object.keys(printed(schedule)).filter((path) => path.startsWith("wbs/")),
      ["wbs/Fdn.batten", "wbs/FDN-2.batten", "wbs/fdn-2-2.batten"],
    );
  });

  test("a default file never takes a written file's name", () => {
    const schedule = fromData({
      project: { ...dataProject, source: { file: "activities.batten", line: 1 } },
      calendars: [dataCalendar],
      activities: [{ id: "A1", name: "x", kind: "activity", duration: 480 }],
    });
    assert.deepEqual(Object.keys(printed(schedule)), ["activities.batten", "calendars/5day.batten", "activities-2.batten"]);
  });

  test("names are always quoted", () => {
    assert.equal(activityFile('A1 "Pour" 1d'), 'A1 "Pour" 1d\n');
  });
});

describe("layout", () => {
  test("headers aren't indented, properties are indented 4 spaces, one blank line between blocks", () => {
    const before = '\n\nA1 "x" 1d\n\n\n    calendar 5day\n\n    constraint start-on 2027-03-01\nwbs SITE "Sitework"\nA2 "y" 1d\nA3 "z" 1d\n\n\n';
    const after = 'A1 "x" 1d\n    constraint start-on 2027-03-01\n\nwbs SITE "Sitework"\n\nA2 "y" 1d\n\nA3 "z" 1d\n';
    assert.equal(activityFile(before), after);
  });

  test("property order: preds, constraint, calendar, progress, codes", () => {
    const before = 'A0 "a" 1d\n\nA1 "x" 1d\n    codes Phase=One\n    progress complete 2027-02-08 2027-02-08\n    calendar 6day\n    constraint start-on 2027-02-08\n    preds A0 FS\n';
    const after =
      'A0 "a" 1d\n\nA1 "x" 1d\n    preds A0 FS\n    constraint start-on 2027-02-08\n    calendar 6day\n    progress complete 2027-02-08 2027-02-08\n    codes Phase=One\n';
    assert.equal(activityFile(before, { "calendars/6day.batten": FIVE_DAY.replaceAll("5day", "6day") }), after);
  });

  test("predecessors and codes stay on one line each, in schedule order", () => {
    const before = 'A0 "a" 1d\n\nB0 "b" 1d\n\nA1 "x" 1d\n    preds B0 FS,A0   SS\n    codes Zone=Z   Area=A\n';
    const after = 'A0 "a" 1d\n\nB0 "b" 1d\n\nA1 "x" 1d\n    preds B0 FS, A0 SS\n    codes Zone=Z Area=A\n';
    assert.equal(activityFile(before), after);
  });

  test("each file ends with a single newline", () => {
    assert.equal(activityFile('A1 "x" 1d'), 'A1 "x" 1d\n');
    assert.equal(activityFile('A1 "x" 1d\n\n\n'), 'A1 "x" 1d\n');
  });

  test("weekdays with the same hours share a line: a range when they run on, a list when they don't", () => {
    const before = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon,tue 08:00-16:00\n    wed-fri 08:00-16:00\n    sat,sun 09:00-12:00\n    holiday 2027-05-31\n';
    const after = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    sat-sun 09:00-12:00\n    holiday 2027-05-31\n';
    assert.equal(printedFrom({ ...basics, "calendars/5day.batten": before })["calendars/5day.batten"], after);
    const listed = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon,wed,fri 08:00-16:00\n';
    assert.equal(printedFrom({ ...basics, "calendars/5day.batten": listed })["calendars/5day.batten"], listed);
  });
});

describe("spellings", () => {
  test("work time uses the largest units first on the activity's calendar, and 0 is 0d", () => {
    const before = 'A1 "a" 30h\n\nA2 "b" 2d12h\n\nA3 "c" 0h\n\nA4 "d" 60m\n\nA5 "e" 1d4h\n    calendar 10h\n';
    const after = 'A1 "a" 3d6h\n\nA2 "b" 3d4h\n\nA3 "c" 0d\n\nA4 "d" 1h\n\nA5 "e" 1d4h\n    calendar 10h\n';
    assert.equal(activityFile(before, { "calendars/10h.batten": 'calendar 10h "Tens"\n    hours-per-day 10\n    mon-thu 07:00-17:00\n' }), after);
  });

  test("a lag carries a sign only when it isn't zero, and is spelled on the predecessor's calendar", () => {
    const before = 'A0 "a" 1d\n    calendar 10h\n\nA1 "x" 1d\n    preds A0 FS+0d, A0 SS+10h, A0 FF-4h\n';
    const after = 'A0 "a" 1d\n    calendar 10h\n\nA1 "x" 1d\n    preds A0 FS, A0 SS+1d, A0 FF-4h\n';
    assert.equal(activityFile(before, { "calendars/10h.batten": 'calendar 10h "Tens"\n    hours-per-day 10\n    mon-thu 07:00-17:00\n' }), after);
  });

  test("times are written only when they differ from the default", () => {
    const early = 'calendar early "Early"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n';
    const before = 'A1 "x" 5d\n    calendar early\n    progress complete 2027-02-08 07:00 2027-02-12 16:00\n\nA2 "y" 5d\n    calendar early\n    progress started 2027-02-08 12:00 remaining 2d\n';
    const after = 'A1 "x" 5d\n    calendar early\n    progress complete 2027-02-08 2027-02-12\n\nA2 "y" 5d\n    calendar early\n    progress started 2027-02-08 12:00 remaining 2d\n';
    assert.equal(activityFile(before, { "calendars/early.batten": early }), after);
  });

  test("a finish at 00:00 prints as the day before when that day's default finish is 24:00", () => {
    const sundayOff = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon-sat 08:00-16:00\n';
    const always = 'calendar 5day "Always"\n    hours-per-day 24\n    mon-sun 00:00-24:00\n';
    const line = 'A1 "x" 1d\n    constraint finish-on-or-before 2027-03-07\n';
    for (const calendar of [sundayOff, always]) {
      assert.equal(printedFrom({ ...basics, "calendars/5day.batten": calendar, "a.batten": line })["a.batten"], line);
    }
    const tuesday = 'A1 "x" 1d\n    constraint finish-on-or-before 2027-03-09 00:00\n';
    assert.equal(printedFrom({ ...basics, "a.batten": tuesday })["a.batten"], tuesday);
  });

  test("a 00:00 data date prints with no time, and 17:00 prints back unchanged", () => {
    assert.match(printedFrom(basics)["project.batten"] ?? "", /\n {4}data-date 2027-03-01\n/);
    const timed = PROJECT.replace("data-date 2027-03-01", "data-date 2027-03-01 17:00");
    assert.equal(printedFrom({ ...basics, "project.batten": timed })["project.batten"], timed);
  });

  test("default options are left out; others are written in the table's order", () => {
    const allDefaults = `${PROJECT}    lag-calendar successor\n    ss-lag-from early-start\n    total-float finish\n    critical float-at-most 0d\n    open-ends-critical no\n`;
    assert.equal(printedFrom({ ...basics, "project.batten": allDefaults })["project.batten"], PROJECT);
    const others = `project "Clinic"\n    start 2027-01-04 07:00\n    data-date 2027-03-01\n    calendar 5day\n    finish-by 2028-06-30\n    out-of-sequence retained-logic\n    lag-calendar 24-hour\n    ss-lag-from actual-start\n    total-float smallest\n    critical float-at-most 1d2h\n    open-ends-critical yes\n    wbs-separator "/"\n`;
    assert.equal(printedFrom({ ...basics, "project.batten": others })["project.batten"], others);
    const longest = `${PROJECT}    critical longest-path\n    wbs-separator -\n`;
    assert.equal(printedFrom({ ...basics, "project.batten": longest })["project.batten"], longest);
  });

  test("WBS codes, code types and code values are quoted only when they aren't bare words", () => {
    const before = 'wbs "SITE" "Sitework"\nwbs "SITE"."A B" "Spaced"\n\nA1 "x" 1d\n    codes "Phase"="Site" "Work Area"="North Lot" Empty=""\n';
    const after = 'wbs SITE "Sitework"\n\nwbs SITE."A B" "Spaced"\n\nA1 "x" 1d\n    codes Phase=Site "Work Area"="North Lot" Empty=""\n';
    assert.equal(activityFile(before), after);
  });

  test("everything quoted is escaped, and a name with a line break prints as \\n and reads back", () => {
    const before = 'A1 "say \\"hi\\" \\\\ there\\nnext\\tline" 1d\n';
    assert.equal(activityFile(before), before);
    const schedule = scheduleOf({ ...basics, "a.batten": before });
    assert.equal(schedule.activities[0]?.name, 'say "hi" \\ there\nnext\tline');
  });

  test("an actual start of 2027-02-08 and of 2027-02-08 12:00 on a 07:00 calendar print back as written", () => {
    const early = 'calendar 5day "Early"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n';
    const before = 'A1 "x" 5d\n    progress started 2027-02-08 remaining 2d\n\nA2 "y" 5d\n    progress started 2027-02-08 12:00 remaining 2d\n';
    assert.equal(printedFrom({ ...basics, "calendars/5day.batten": early, "a.batten": before })["a.batten"], before);
  });

  test("a work day and a holiday keep their names", () => {
    const calendar = `${FIVE_DAY}    work 2027-03-06 07:00-15:00 "Concrete pour"\n    holiday 2027-03-08 "Founders Day"\n`;
    assert.equal(printedFrom({ ...basics, "calendars/5day.batten": calendar })["calendars/5day.batten"], calendar);
  });

  test("a named WBS node with no activities survives toBatten and parse", () => {
    const schedule = scheduleOf({ ...basics, "a.batten": 'wbs EMPTY "Nothing here"\n' });
    const again = scheduleOf(printed(schedule));
    assert.deepEqual(canonical(again).wbs, [{ path: ["EMPTY"], name: "Nothing here" }]);
  });
});
