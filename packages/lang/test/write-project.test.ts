import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { canonical } from "../testkit/canonical.ts";
import { readSchedule, readShape } from "../src/schema/readSchedule.ts";
import type { Schedule, ScheduleInput } from "../src/schema/schedule.ts";
import { writeProject } from "../src/writer/writeProject.ts";
import { FIVE_DAY, PROJECT, parse, scheduleOf, type Files } from "./helpers/project.ts";

const written = (schedule: Schedule): Files => Object.fromEntries(writeProject(schedule).map((file) => [file.path, file.source]));
const writtenFrom = (files: Files) => written(scheduleOf(files));
const EARLY = 'calendar early "Early"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n';
const basics = { "project.cpm": PROJECT, "calendars/5day.cpm": FIVE_DAY };

function activityFile(before: string, more: Files = {}): string | undefined {
  return writtenFrom({ ...basics, ...more, "a.cpm": before })["a.cpm"];
}

function fromData(input: ScheduleInput, read = readSchedule): Schedule {
  const { schedule, diagnostics } = read(input);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

const day = [{ start: "08:00", end: "16:00" }];
const dataProject = { name: "Clinic", id: "CLINIC", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } } as const;
const dataCalendar = { id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } };

type DataNode = NonNullable<ScheduleInput["wbs"]>[number];

const wbsFiles = (wbs: DataNode[], read = readSchedule) =>
  Object.keys(written(fromData({ project: dataProject, calendars: [dataCalendar], wbs, activities: [] }, read))).filter((path) => path.startsWith("activities/"));

const defaultNodes = (): DataNode[] => [
  { path: ["SITE"], name: "Sitework" },
  { path: ["SITE", "UTIL"], name: "Site Utilities" },
  { path: ["SITE", "UTIL", "STM"], name: "Storm" },
];

const defaultLayout = () =>
  fromData({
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

describe("files", () => {
  test("each item goes back to its own file, in line order, and the project to its own file", () => {
    const files = {
      "settings.cpm": PROJECT,
      "5day.cpm": FIVE_DAY,
      "site.cpm": 'wbs SITE "Sitework"\n\nB2 "Second" 1d\n\nA1 "First" 1d\n',
      "building.cpm": 'Z9 "Root" 1d\n\nwbs BLDG "Building"\n\nC3 "Third" 1d\n',
    };
    const out = writeProject(scheduleOf(files));
    assert.deepEqual(
      out.map((file) => file.path),
      ["settings.cpm", "5day.cpm", "site.cpm", "building.cpm"],
    );
    assert.deepEqual(Object.fromEntries(out.map((file) => [file.path, file.source])), files);
  });

  test("a wbs line is written before an activity whose node differs from the one in effect, and only then", () => {
    const before = 'wbs SITE "Sitework"\nwbs BLDG "Building"\n\nwbs SITE\n\nA1 "x" 1d\n\nwbs SITE\n\nA2 "y" 1d\n\nwbs BLDG\nA3 "z" 1d\n';
    const after = 'wbs SITE "Sitework"\n\nwbs BLDG "Building"\n\nwbs SITE\n\nA1 "x" 1d\n\nA2 "y" 1d\n\nwbs BLDG\n\nA3 "z" 1d\n';
    assert.equal(activityFile(before), after);
  });

  test("a node's name stays on its own line; other files write the path alone", () => {
    const out = writtenFrom({ ...basics, "names.cpm": 'wbs SITE "Sitework"\n', "a.cpm": 'wbs SITE\n\nA1 "x" 1d\n' });
    assert.equal(out["names.cpm"], 'wbs SITE "Sitework"\n');
    assert.equal(out["a.cpm"], 'wbs SITE\n\nA1 "x" 1d\n');
  });

  test("a schedule with no sources is written in the default layout: a folder per WBS node named by its code, its file inside named by its name", () => {
    assert.deepEqual(written(defaultLayout()), {
      "project.cpm": 'project "Clinic"\n    id CLINIC\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence progress-override\n',
      "calendars/5day.cpm": 'calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n',
      "activities/activities.cpm": 'R1 "Root one" 1d\n\nR2 "Root two" 1d\n',
      "activities/BLDG A/Fdn/Footings.cpm": 'wbs "BLDG A".Fdn "Footings"\n\nF1 "Fdn one" 1d\n\nF2 "Fdn two" 1d\n',
      "activities/BLDG A/FDN-2/Foundations.cpm": 'wbs "BLDG A".FDN "Foundations"\n\nU1 "Upper" 1d\n',
      "activities/A-B/Slashed.cpm": 'wbs "A/B" "Slashed"\n\nS1 "Slash" milestone finish\n',
      "activities/BLDG A/Building A.cpm": 'wbs "BLDG A" "Building A"\n',
      "activities/EMPTY/Nothing here.cpm": 'wbs EMPTY "Nothing here"\n',
    });
  });

  test("a WBS node with no children still gets its own folder", () => {
    assert.deepEqual(wbsFiles(defaultNodes()), ["activities/SITE/Sitework.cpm", "activities/SITE/UTIL/Site Utilities.cpm", "activities/SITE/UTIL/STM/Storm.cpm"]);
  });

  test("the default layout's paths come back unchanged through parseProject and writeProject", () => {
    for (const schedule of [defaultLayout(), fromData({ project: dataProject, calendars: [dataCalendar], wbs: defaultNodes(), activities: [] })]) {
      const once = written(schedule);
      assert.deepEqual(Object.entries(written(scheduleOf(once))), Object.entries(once));
    }
  });

  test("characters a file name can't hold in a WBS name, and a leading or trailing space or dot, become -", () => {
    const nodes = [
      { path: ["A"], name: "Final Inspections / Turnover" },
      { path: ["B"], name: "Relocate ??? to PBX" },
      { path: ["C"], name: " lead" },
      { path: ["D"], name: "trail." },
    ];
    assert.deepEqual(wbsFiles(nodes), ["activities/A/Final Inspections - Turnover.cpm", "activities/B/Relocate --- to PBX.cpm", "activities/C/-lead.cpm", "activities/D/trail-.cpm"]);
  });

  test("characters a folder name can't hold in a WBS code, and a leading or trailing space or dot, become -", () => {
    const nodes = [{ path: ['a\\b:c*d?e"f<g>h|i'], name: "x" }, { path: [" lead"], name: "y" }, { path: ["trail."], name: "z" }, { path: ["tab\there"], name: "t" }];
    assert.deepEqual(wbsFiles(nodes, readShape), ["activities/a-b-c-d-e-f-g-h-i/x.cpm", "activities/-lead/y.cpm", "activities/trail-/z.cpm", "activities/tab-here/t.cpm"]);
  });

  test("a schedule with a WBS code of node_modules is refused, so no folder gets a name the folder reader skips", () => {
    const schedule = defaultLayout();
    Object.assign(schedule.wbs[0]!, { path: ["node_modules"] });
    assert.throws(() => writeProject(schedule), { message: "writeProject needs a Schedule: wbs[0].path[0]: node_modules is reserved and can't be a WBS code" });
  });

  test("folder names that collide ignoring case get -2, -3 in schedule order", () => {
    const nodes = [{ path: ["Fdn"], name: "a" }, { path: ["FDN"], name: "b" }, { path: ["fdn-2"], name: "c" }];
    assert.deepEqual(wbsFiles(nodes), ["activities/Fdn/a.cpm", "activities/FDN-2/b.cpm", "activities/fdn-2-2/c.cpm"]);
  });

  for (const [first, second] of [
    ["\u00e9", "e\u0301"],
    ["\u00df", "ss"],
    ["\u00df", "\u1e9e"],
    ["\ufb01", "fi"],
    ["\u03c3", "\u03c2"],
    ["\u0390", "\u0399\u0308\u0301"],
    ["\u03b1\u0345\u0301", "\u03ac\u0345"],
  ] as const) {
    const points = (name: string) => [...name].map((character) => character.codePointAt(0)!.toString(16)).join("+");

    test(`names a Mac's disk treats as one, ${points(first)} and ${points(second)}, get their own folder and code file`, () => {
      const schedule = fromData({
        project: dataProject,
        calendars: [dataCalendar],
        codes: [first, second].map((name) => ({ name, values: [{ value: "1", description: "One" }] })),
        wbs: [first, second].map((code) => ({ path: [code], name: "Slab" })),
        activities: [],
      });
      assert.deepEqual(
        writeProject(schedule).map(({ path }) => path),
        ["project.cpm", "calendars/5day.cpm", `codes/${first}.cpm`, `codes/${second}-2.cpm`, `activities/${first}/Slab.cpm`, `activities/${second}-2/Slab.cpm`],
      );
    });
  }

  test("an activity never goes back to a calendar's file when only the accent is stored differently", () => {
    const schedule = fromData({
      project: dataProject,
      calendars: [{ ...dataCalendar, source: { file: "\u00e9.cpm", line: 1 } }],
      activities: [{ id: "A1", name: "x", kind: "activity", duration: 480, source: { file: "e\u0301.cpm", line: 1 } }],
    });
    assert.deepEqual(Object.keys(written(schedule)), ["project.cpm", "\u00e9.cpm", "activities/activities.cpm"]);
  });

  for (const [difference, first, second, renamed] of [
    ["capitals", "Slab.cpm", "slab.cpm", "slab-3.cpm"],
    ["how an accent is stored", "\u00e9.cpm", "e\u0301.cpm", "e\u0301-3.cpm"],
  ] as const) {
    test(`activities from two files whose names differ only in ${difference} stay in two files (CPM-185)`, () => {
      const taken = second.replace(".cpm", "-2.cpm");
      const files: Files = {
        ...basics,
        [first]: 'wbs SITE "Sitework"\n\nA1 "Form" 1d\n\nA2 "Strip" 1d\n',
        [second]: 'wbs BLDG "Building"\n\nB1 "Pour" 1d\n\nB2 "Cure" 1d\n',
        [taken]: 'C1 "Backfill" 1d\n',
      };
      assert.deepEqual(writtenFrom(files), { ...basics, [first]: files[first], [renamed]: files[second], [taken]: files[taken] });
    });
  }

  test("a WBS node with no usable name names its file by its last code", () => {
    const nodes = [
      { path: ["E"], name: "" },
      { path: ["W"], name: "   " },
      { path: ["Q"], name: "???" },
    ];
    assert.deepEqual(wbsFiles(nodes), ["activities/E/E.cpm", "activities/W/W.cpm", "activities/Q/---.cpm"]);
    const unnamed = fromData({ project: dataProject, calendars: [dataCalendar], activities: [{ id: "A1", name: "x", kind: "activity", duration: 480, wbs: ["X", "Y"] }] }, readShape);
    assert.deepEqual(
      Object.keys(written(unnamed)).filter((path) => path.startsWith("activities/")),
      ["activities/X/Y/Y.cpm"],
    );
  });

  test("a WBS name is cut, whole characters at a time, so its file name fits in 255 bytes", () => {
    const nodes = [
      { path: ["A"], name: "東".repeat(100) },
      { path: ["B"], name: `${"東".repeat(83)}😀` },
      { path: ["C"], name: `${"東".repeat(83)} 東` },
    ];
    assert.deepEqual(wbsFiles(nodes), [`activities/A/${"東".repeat(83)}.cpm`, `activities/B/${"東".repeat(83)}.cpm`, `activities/C/${"東".repeat(83)}-.cpm`]);
  });

  test("a file name pushed past 255 bytes by -2 is cut to fit", () => {
    const name = `${"東".repeat(83)}ab`;
    const schedule = fromData({
      project: dataProject,
      calendars: [dataCalendar],
      wbs: [{ path: ["SITE"], name }],
      activities: [{ id: "A1", name: "x", kind: "activity", duration: 480, source: { file: `activities/SITE/${name}.cpm`, line: 1 } }],
    });
    assert.deepEqual(
      Object.keys(written(schedule)).filter((path) => path.startsWith("activities/")),
      [`activities/SITE/${name}.cpm`, `activities/SITE/${"東".repeat(83)}-2.cpm`],
    );
  });

  test("a WBS node named twice keeps both names in the text, which reads back as C0502 (CPM-172)", () => {
    const schedule = fromData(
      {
        project: dataProject,
        calendars: [dataCalendar],
        wbs: [{ path: ["X"], name: "Slab" }, { path: ["X"], name: "Footings" }],
        activities: [{ id: "A1", name: "Pour", wbs: ["X"], kind: "activity", duration: 480 }],
      },
      readShape,
    );
    const files = written(schedule);
    assert.equal(files["activities/X/Slab.cpm"], 'wbs X "Slab"\n\nwbs X "Footings"\n\nA1 "Pour" 1d\n');
    assert.deepEqual(parse(files).diagnostics, [
      { code: "C0502", where: { file: "activities/X/Slab.cpm", line: 3 }, message: 'WBS X is named "Footings" here and "Slab" at activities/X/Slab.cpm:1' },
    ]);
  });

  test("a node named in a written file names the default file that holds its new activities", () => {
    const schedule = fromData({
      project: dataProject,
      calendars: [dataCalendar],
      wbs: [{ path: ["SITE"], name: "Sitework", source: { file: "names.cpm", line: 1 } }],
      activities: [{ id: "A1", name: "x", kind: "activity", duration: 480, wbs: ["SITE"] }],
    });
    const out = written(schedule);
    assert.equal(out["names.cpm"], 'wbs SITE "Sitework"\n');
    assert.equal(out["activities/SITE/Sitework.cpm"], 'wbs SITE\n\nA1 "x" 1d\n');
  });

  test("a default WBS file never takes a written file's path", () => {
    const schedule = fromData({
      project: dataProject,
      calendars: [dataCalendar],
      wbs: [{ path: ["SITE"], name: "Sitework" }],
      activities: [{ id: "A1", name: "x", kind: "activity", duration: 480, source: { file: "activities/SITE/Sitework.cpm", line: 1 } }],
    });
    assert.deepEqual(
      Object.keys(written(schedule)).filter((path) => path.startsWith("activities/")),
      ["activities/SITE/Sitework.cpm", "activities/SITE/Sitework-2.cpm"],
    );
  });

  test("a default file never takes a written file's name", () => {
    const schedule = fromData({
      project: { ...dataProject, source: { file: "activities/activities.cpm", line: 1 } },
      calendars: [dataCalendar],
      activities: [{ id: "A1", name: "x", kind: "activity", duration: 480 }],
    });
    assert.deepEqual(Object.keys(written(schedule)), ["activities/activities.cpm", "calendars/5day.cpm", "activities/activities-2.cpm"]);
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
    assert.equal(activityFile(before, { "calendars/6day.cpm": FIVE_DAY.replaceAll("5day", "6day"), "phase.cpm": "code Phase\n    value One\n" }), after);
  });

  test("predecessors and codes stay on one line each, in schedule order", () => {
    const before = 'A0 "a" 1d\n\nB0 "b" 1d\n\nA1 "x" 1d\n    preds B0 FS,A0   SS\n    codes Zone=Z   Area=A\n';
    const after = 'A0 "a" 1d\n\nB0 "b" 1d\n\nA1 "x" 1d\n    preds B0 FS, A0 SS\n    codes Zone=Z Area=A\n';
    assert.equal(activityFile(before, { "zone.cpm": "code Zone\n    value Z\n", "area.cpm": "code Area\n    value A\n" }), after);
  });

  test("each file ends with a single newline", () => {
    assert.equal(activityFile('A1 "x" 1d'), 'A1 "x" 1d\n');
    assert.equal(activityFile('A1 "x" 1d\n\n\n'), 'A1 "x" 1d\n');
  });

  test("weekdays with the same hours share a line: a range when they run on, a list when they don't", () => {
    const before = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon,tue 08:00-16:00\n    wed-fri 08:00-16:00\n    sat,sun 09:00-12:00\n    holiday 2027-05-31\n';
    const after = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    sat-sun 09:00-12:00\n    holiday 2027-05-31\n';
    assert.equal(writtenFrom({ ...basics, "calendars/5day.cpm": before })["calendars/5day.cpm"], after);
    const listed = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon,wed,fri 08:00-16:00\n';
    assert.equal(writtenFrom({ ...basics, "calendars/5day.cpm": listed })["calendars/5day.cpm"], listed);
  });

  test("scope global is the calendar's first property line; scope project is never written", () => {
    const global = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    holiday 2027-05-31\n    scope global\n';
    const after = 'calendar 5day "Standard"\n    scope global\n    hours-per-day 8\n    mon-fri 08:00-16:00\n    holiday 2027-05-31\n';
    assert.equal(writtenFrom({ ...basics, "calendars/5day.cpm": global })["calendars/5day.cpm"], after);
    const project = 'calendar 5day "Standard"\n    scope project\n    hours-per-day 8\n    mon-fri 08:00-16:00\n';
    assert.equal(writtenFrom({ ...basics, "calendars/5day.cpm": project })["calendars/5day.cpm"], FIVE_DAY);
  });
});

describe("spellings", () => {
  test("work time uses the largest units first on the activity's calendar, and 0 is 0d", () => {
    const before = 'A1 "a" 30h\n\nA2 "b" 2d12h\n\nA3 "c" 0h\n\nA4 "d" 60m\n\nA5 "e" 1d4h\n    calendar 10h\n';
    const after = 'A1 "a" 3d6h\n\nA2 "b" 3d4h\n\nA3 "c" 0d\n\nA4 "d" 1h\n\nA5 "e" 1d4h\n    calendar 10h\n';
    assert.equal(activityFile(before, { "calendars/10h.cpm": 'calendar 10h "Tens"\n    hours-per-day 10\n    mon-thu 07:00-17:00\n' }), after);
  });

  test("a lag carries a sign only when it isn't zero, and is spelled on the predecessor's calendar", () => {
    const before = 'A0 "a" 1d\n    calendar 10h\n\nA1 "x" 1d\n    preds A0 FS+0d, A0 SS+10h, A0 FF-4h\n';
    const after = 'A0 "a" 1d\n    calendar 10h\n\nA1 "x" 1d\n    preds A0 FS, A0 SS+1d, A0 FF-4h\n';
    assert.equal(activityFile(before, { "calendars/10h.cpm": 'calendar 10h "Tens"\n    hours-per-day 10\n    mon-thu 07:00-17:00\n' }), after);
  });

  test("times are written only when they differ from the default", () => {
    const before = 'A1 "x" 5d\n    calendar early\n    progress complete 2027-02-08 07:00 2027-02-12 16:00\n\nA2 "y" 5d\n    calendar early\n    progress started 2027-02-08 12:00 remaining 2d\n';
    const after = 'A1 "x" 5d\n    calendar early\n    progress complete 2027-02-08 2027-02-12\n\nA2 "y" 5d\n    calendar early\n    progress started 2027-02-08 12:00 remaining 2d\n';
    assert.equal(activityFile(before, { "calendars/early.cpm": EARLY }), after);
  });

  test("an expected finish takes the remaining duration's place on the progress line", () => {
    const sample = 'A2100 "Install Underground Utilities" 15d\n    preds A2010 SS+5d\n    progress started 2027-02-22 expected-finish 2027-03-12\n';
    const before = `A2010 "Clear and Grade Building Pad" 10d\n\n${sample}`;
    assert.equal(activityFile(before), before);
  });

  test("an expected finish leaves out the time at the end of that day's work, and keeps any other", () => {
    const line = (expectedFinish: string) => `A1 "x" 5d\n    calendar early\n    progress started 2027-02-22 expected-finish ${expectedFinish}\n`;
    assert.equal(activityFile(line("2027-03-12 16:00"), { "calendars/early.cpm": EARLY }), line("2027-03-12"));
    assert.equal(activityFile(line("2027-03-12 09:00"), { "calendars/early.cpm": EARLY }), line("2027-03-12 09:00"));
  });

  test("an expected finish on an activity that hasn't started, or a milestone, has a line of its own between calendar and codes", () => {
    const sample = `A2200 "Install Storm Drain" 10d
    calendar early
    expected-finish 2027-03-26
    codes Phase=Site

M2900 "Utilities Complete" milestone finish
    preds A2200 FS
    expected-finish 2027-03-31
`;
    const files = { "calendars/early.cpm": EARLY, "codes/Phase.cpm": 'code Phase\n    value Site\n' };
    assert.equal(activityFile(sample, files), sample);
  });

  test("on a milestone, an expected finish leaves out the time at its own end of that day's work, and keeps any other", () => {
    const line = (edge: string, expectedFinish: string) => `M1 "x" milestone ${edge}\n    calendar early\n    expected-finish ${expectedFinish}\n`;
    for (const [edge, own, other] of [["start", "07:00", "16:00"], ["finish", "16:00", "07:00"]] as const) {
      assert.equal(activityFile(line(edge, `2027-03-26 ${own}`), { "calendars/early.cpm": EARLY }), line(edge, "2027-03-26"), edge);
      assert.equal(activityFile(line(edge, `2027-03-26 ${other}`), { "calendars/early.cpm": EARLY }), line(edge, `2027-03-26 ${other}`), edge);
    }
  });

  test("a finish at 00:00 is written as the day before when that day's default finish is 24:00", () => {
    const sundayOff = 'calendar 5day "Standard"\n    hours-per-day 8\n    mon-sat 08:00-16:00\n';
    const always = 'calendar 5day "Always"\n    hours-per-day 24\n    mon-sun 00:00-24:00\n';
    const line = 'A1 "x" 1d\n    constraint finish-on-or-before 2027-03-07\n';
    for (const calendar of [sundayOff, always]) {
      assert.equal(writtenFrom({ ...basics, "calendars/5day.cpm": calendar, "a.cpm": line })["a.cpm"], line);
    }
    const tuesday = 'A1 "x" 1d\n    constraint finish-on-or-before 2027-03-09 00:00\n';
    assert.equal(writtenFrom({ ...basics, "a.cpm": tuesday })["a.cpm"], tuesday);
  });

  describe("a finish at 0000-01-01 00:00 is written in full and reads back the same (CPM-190)", () => {
    const always = 'calendar 5day "Always"\n    hours-per-day 24\n    mon-sun 00:00-24:00\n';
    const fridayOff = 'calendar 5day "Fridays off"\n    hours-per-day 8\n    mon-thu 08:00-16:00\n';
    const cases: [string, Files][] = [
      ["a finish constraint on a round-the-clock calendar", { "calendars/5day.cpm": always, "a.cpm": 'A1 "x" 1d\n    constraint finish-on 0000-01-01 00:00\n' }],
      ["a finish constraint when the day before is off", { "calendars/5day.cpm": fridayOff, "a.cpm": 'A1 "x" 1d\n    constraint finish-on 0000-01-01 00:00\n' }],
      ["an actual finish", { "calendars/5day.cpm": always, "a.cpm": 'A1 "x" 0d\n    progress complete 0000-01-01 0000-01-01 00:00\n' }],
      ["a complete finish milestone", { "calendars/5day.cpm": always, "a.cpm": 'M1 "x" milestone finish\n    progress complete 0000-01-01 00:00\n' }],
      ["finish-by", { "calendars/5day.cpm": always, "project.cpm": PROJECT.replace("    out-of-sequence", "    finish-by 0000-01-01 00:00\n    out-of-sequence") }],
    ];
    for (const [name, files] of cases) {
      test(name, () => {
        const before: Files = { ...basics, ...files };
        const after = writtenFrom(before);
        for (const path of Object.keys(files)) assert.equal(after[path], before[path]);
        assert.deepEqual(scheduleOf(after), scheduleOf(before));
      });
    }
  });

  test("a 00:00 data date is written with no time, and 17:00 comes back unchanged", () => {
    assert.match(writtenFrom(basics)["project.cpm"] ?? "", /\n {4}data-date 2027-03-01\n/);
    const timed = PROJECT.replace("data-date 2027-03-01", "data-date 2027-03-01 17:00");
    assert.equal(writtenFrom({ ...basics, "project.cpm": timed })["project.cpm"], timed);
  });

  test("the project ID is the first line under the header, bare when it can be and quoted otherwise", () => {
    for (const [line, id] of [["id CLINIC", "CLINIC"], ['id "July 17, 2026"', "July 17, 2026"]] as const) {
      const text = PROJECT.replace("id CLINIC", line);
      assert.equal(scheduleOf({ ...basics, "project.cpm": text }).project.id, id);
      assert.equal(writtenFrom({ ...basics, "project.cpm": text })["project.cpm"], text);
      assert.equal(written(fromData({ project: { ...dataProject, id }, calendars: [dataCalendar], activities: [] }))["project.cpm"]?.split("\n")[1], `    ${line}`);
    }
  });

  test("default options are left out; others are written in the table's order", () => {
    const allDefaults = `${PROJECT}    lag-calendar successor\n    ss-lag-from early-start\n    total-float finish\n    critical float-at-most 0d\n    open-ends-critical no\n`;
    assert.equal(writtenFrom({ ...basics, "project.cpm": allDefaults })["project.cpm"], PROJECT);
    const others = `project "Clinic"\n    id CLINIC\n    start 2027-01-04 07:00\n    data-date 2027-03-01\n    calendar 5day\n    finish-by 2028-06-30\n    out-of-sequence retained-logic\n    lag-calendar 24-hour\n    ss-lag-from actual-start\n    total-float smallest\n    critical float-at-most 1d2h\n    open-ends-critical yes\n    wbs-separator "/"\n`;
    assert.equal(writtenFrom({ ...basics, "project.cpm": others })["project.cpm"], others);
    const longest = `${PROJECT}    critical longest-path\n    wbs-separator -\n`;
    assert.equal(writtenFrom({ ...basics, "project.cpm": longest })["project.cpm"], longest);
  });

  test("WBS codes, code types and code values are quoted only when they aren't bare words", () => {
    const before = 'wbs "SITE" "Sitework"\nwbs "SITE"."A B" "Spaced"\n\nA1 "x" 1d\n    codes "Phase"="Site" "Work Area"="North Lot"\n';
    const after = 'wbs SITE "Sitework"\n\nwbs SITE."A B" "Spaced"\n\nA1 "x" 1d\n    codes Phase=Site "Work Area"="North Lot"\n';
    const codes = { "phase.cpm": "code Phase\n    value Site\n", "area.cpm": 'code "Work Area"\n    value "North Lot"\n' };
    assert.equal(activityFile(before, codes), after);
    assert.equal(writtenFrom({ ...basics, ...codes, "a.cpm": before })["area.cpm"], codes["area.cpm"]);
  });

  test("everything quoted is escaped, and a name with a line break is written as \\n and reads back", () => {
    const before = 'A1 "say \\"hi\\" \\\\ there\\nnext\\tline" 1d\n';
    assert.equal(activityFile(before), before);
    const schedule = scheduleOf({ ...basics, "a.cpm": before });
    assert.equal(schedule.activities[0]?.name, 'say "hi" \\ there\nnext\tline');
  });

  test("an actual start of 2027-02-08 and of 2027-02-08 12:00 on a 07:00 calendar come back as written", () => {
    const early = 'calendar 5day "Early"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n';
    const before = 'A1 "x" 5d\n    progress started 2027-02-08 remaining 2d\n\nA2 "y" 5d\n    progress started 2027-02-08 12:00 remaining 2d\n';
    assert.equal(writtenFrom({ ...basics, "calendars/5day.cpm": early, "a.cpm": before })["a.cpm"], before);
  });

  test("a work day and a holiday keep their names", () => {
    const calendar = `${FIVE_DAY}    work 2027-03-06 07:00-15:00 "Concrete pour"\n    holiday 2027-03-08 "Founders Day"\n`;
    assert.equal(writtenFrom({ ...basics, "calendars/5day.cpm": calendar })["calendars/5day.cpm"], calendar);
  });

  test("a WBS node's sort-order follows its name on the line that names it, and nowhere else", () => {
    const before = 'wbs SITE "Sitework" sort-order 30\n\nwbs SITE.UTIL "Utilities" sort-order -5\n\nwbs SITE\n\nA1 "x" 1d\n';
    assert.equal(activityFile(before), before);
    const out = written(fromData({ project: dataProject, calendars: [dataCalendar], wbs: [{ path: ["SITE"], name: "Sitework", sortOrder: 30 }], activities: [] }));
    assert.equal(out["activities/SITE/Sitework.cpm"], 'wbs SITE "Sitework" sort-order 30\n');
  });

  test("a named WBS node with no activities survives writeProject and parse", () => {
    const schedule = scheduleOf({ ...basics, "a.cpm": 'wbs EMPTY "Nothing here"\n' });
    const again = scheduleOf(written(schedule));
    assert.deepEqual(canonical(again).wbs, [{ path: ["EMPTY"], name: "Nothing here" }]);
  });
});

describe("criterion 12: code files", () => {
  const WORK_AREA = `code "Work Area"
    scope global
    max-length 10
    secure yes
    sort-order 2
    value N "North Lot" sort-order 10 color 9999FF
    value "S 1" "South Lot" sort-order 20
    value X sort-order 30
`;
  const fromCode = (codes: ScheduleInput["codes"]) => written(fromData({ project: dataProject, calendars: [dataCalendar], codes, activities: [] }));

  test("criterion 1's code built in code is written to codes/Work Area.cpm byte for byte", () => {
    const files = fromCode([
      {
        name: "Work Area",
        scope: "global",
        maxLength: 10,
        secure: true,
        sortOrder: 2,
        values: [
          { value: "N", description: "North Lot", sortOrder: 10, color: "9999FF" },
          { value: "S 1", description: "South Lot", sortOrder: 20 },
          { value: "X", sortOrder: 30 },
        ],
      },
    ]);
    assert.equal(files["codes/Work Area.cpm"], WORK_AREA);
  });

  test("code Phase with every default is the single line code Phase", () => {
    assert.equal(fromCode([{ name: "Phase" }])["codes/Phase.cpm"], "code Phase\n");
  });

  test("files come out project, calendars, codes, activities; code file names are claimed like any other", () => {
    const schedule = fromData({
      project: dataProject,
      calendars: [dataCalendar],
      codes: [{ name: "Phase" }, { name: "a/b" }, { name: "PHASE" }],
      activities: [{ id: "A1", name: "x", kind: "activity", duration: 480 }],
    });
    assert.deepEqual(Object.keys(written(schedule)), ["project.cpm", "calendars/5day.cpm", "codes/Phase.cpm", "codes/a-b.cpm", "codes/PHASE-2.cpm", "activities/activities.cpm"]);
  });

  test("numbered values are written in display order; unnumbered ones as listed", () => {
    const numbered = fromCode([{ name: "Area", values: [{ value: "C", sortOrder: 20 }, { value: "B", sortOrder: 10 }, { value: "A", sortOrder: 10 }] }]);
    assert.equal(numbered["codes/Area.cpm"], "code Area\n    value A sort-order 10\n    value B sort-order 10\n    value C sort-order 20\n");
    const unnumbered = fromCode([{ name: "Zone", values: [{ value: "Z" }, { value: "A", description: 'say "hi"' }] }]);
    assert.equal(unnumbered["codes/Zone.cpm"], 'code Zone\n    value Z\n    value A "say \\"hi\\""\n');
  });
});
