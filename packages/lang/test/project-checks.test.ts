import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readSchedule } from "../src/schema/readSchedule.ts";
import type { ScheduleInput } from "../src/schema/schedule.ts";
import { parse, withBasics, type Files } from "./helpers/project.ts";

const day = [{ start: "08:00", end: "16:00" }];

function base(): ScheduleInput {
  return {
    project: { name: "Clinic", id: "CLINIC", start: "2027-01-04T00:00", dataDate: "2027-03-01T00:00", calendar: "5day", options: { outOfSequence: "progress-override" } },
    calendars: [
      { id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } },
      { id: "6day", name: "Six", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: day } },
    ],
    codes: [
      { name: "Phase", values: [{ value: "Site" }, { value: "A" }, { value: "B" }] },
      { name: "Area", values: [{ value: "North" }] },
      { name: "phase", values: [{ value: "B" }] },
    ],
    wbs: [
      { path: ["SITE"], name: "Sitework" },
      { path: ["SITE", "UTIL"], name: "Utilities" },
      { path: ["BLDG A"], name: "Building A" },
      { path: ["BLDG A", "FDN"], name: "Foundations" },
      { path: ["SITE", "FDN"], name: "Site foundations" },
    ],
    activities: [
      { id: "M1", name: "NTP", kind: "milestone", edge: "start" },
      { id: "A1", name: "Mobilize", kind: "activity", duration: 2400, wbs: ["SITE"], predecessors: [{ id: "M1", type: "FS" }] },
      { id: "A2", name: "Utilities", kind: "activity", duration: 960, wbs: ["SITE", "UTIL"], calendar: "6day", predecessors: [{ id: "A1", type: "FS" }, { id: "A1", type: "SS", lag: 480 }], codes: [{ type: "Phase", value: "Site" }, { type: "Area", value: "North" }] },
      { id: "A3", name: "Footings", kind: "activity", duration: 960, wbs: ["BLDG A", "FDN"], predecessors: [{ id: "A1", type: "FS" }], progress: { status: "complete", actualStart: "2027-02-08T08:00", actualFinish: "2027-02-08T08:00" } },
      { id: "M2", name: "Done", kind: "milestone", edge: "finish", predecessors: [{ id: "A2", type: "FS" }, { id: "A3", type: "FS" }] },
    ],
  };
}

function checked(change: (s: ScheduleInput) => void) {
  const input = base();
  change(input);
  const { schedule, diagnostics } = readSchedule(input);
  assert.equal(schedule === undefined, diagnostics.length > 0);
  return diagnostics;
}

const activity = (s: ScheduleInput, id: string) => {
  const found = s.activities.find((a) => a.id === id);
  assert.ok(found);
  return found;
};

test("the base schedule passes every check", () => {
  assert.deepEqual(checked(() => {}), []);
});

type Probe = { code: string; passes: (s: ScheduleInput) => void; fails: (s: ScheduleInput) => void; path: string };

const probes: Record<string, Probe> = {
  "unknown project calendar": {
    code: "C0301",
    passes: (s) => void (s.project.calendar = "6day"),
    fails: (s) => void (s.project.calendar = "7day"),
    path: "project.calendar",
  },
  "duplicate calendar ID": {
    code: "C0401",
    passes: (s) => void s.calendars.push({ ...s.calendars[0]!, id: "5dayB" }),
    fails: (s) => void s.calendars.push({ ...s.calendars[0]! }),
    path: "calendars[2].id",
  },
  "reversed period": {
    code: "C0403",
    passes: (s) => void (s.calendars[0]!.week.mon = [{ start: "08:00", end: "12:00" }, { start: "12:00", end: "16:00" }]),
    fails: (s) => void (s.calendars[0]!.week.mon = [{ start: "08:00", end: "07:00" }]),
    path: "calendars[0].week.mon[0]",
  },
  "overlapping periods": {
    code: "C0403",
    passes: (s) => void (s.calendars[0]!.week.tue = [{ start: "00:00", end: "12:00" }, { start: "13:00", end: "24:00" }]),
    fails: (s) => void (s.calendars[0]!.week.tue = [{ start: "08:00", end: "12:00" }, { start: "11:00", end: "16:00" }]),
    path: "calendars[0].week.tue[1]",
  },
  "periods out of order in a work exception": {
    code: "C0403",
    passes: (s) => void (s.calendars[0]!.exceptions = [{ date: "2027-03-06", kind: "work", periods: [{ start: "07:00", end: "15:00" }] }]),
    fails: (s) =>
      void (s.calendars[0]!.exceptions = [{ date: "2027-03-06", kind: "work", periods: [{ start: "13:00", end: "15:00" }, { start: "07:00", end: "11:00" }] }]),
    path: "calendars[0].exceptions[0].periods[1]",
  },
  "a week with no work": {
    code: "C0404",
    passes: (s) => void (s.calendars[1]!.week = { sun: day }),
    fails: (s) => void (s.calendars[1]!.week = {}),
    path: "calendars[1].week",
  },
  "an exception date given twice": {
    code: "C0405",
    passes: (s) => void (s.calendars[0]!.exceptions = [{ date: "2027-05-31", kind: "holiday" }, { date: "2027-07-05", kind: "holiday" }]),
    fails: (s) =>
      void (s.calendars[0]!.exceptions = [{ date: "2027-05-31", kind: "holiday" }, { date: "2027-05-31", kind: "work", periods: day }]),
    path: "calendars[0].exceptions[1].date",
  },
  "duplicate Activity ID": {
    code: "C0501",
    passes: (s) => void s.activities.push({ id: "A9", name: "Other", kind: "activity", duration: 480, predecessors: [{ id: "A1", type: "FS" }] }),
    fails: (s) => void s.activities.push({ id: "A1", name: "Again", kind: "activity", duration: 480 }),
    path: "activities[5].id",
  },
  "WBS name given twice": {
    code: "C0502",
    passes: (s) => void s.wbs?.push({ path: ["BLDG A", "UTIL"], name: "Building utilities" }),
    fails: (s) => void s.wbs?.push({ path: ["SITE", "UTIL"], name: "Again" }),
    path: "wbs[5].path",
  },
  "WBS path never named": {
    code: "C0503",
    passes: (s) => void (activity(s, "A1").wbs = []),
    fails: (s) => void (activity(s, "A1").wbs = ["SITE", "PAVE"]),
    path: "activities[1].wbs",
  },
  "WBS parent never named": {
    code: "C0504",
    passes: (s) => void s.wbs?.push({ path: ["SITE", "UTIL", "STORM"], name: "Storm" }),
    fails: (s) => void s.wbs?.push({ path: ["ROOF", "MEMBRANE"], name: "Membrane" }),
    path: "wbs[5].path",
  },
  "unknown activity calendar": {
    code: "C0507",
    passes: (s) => void (activity(s, "A1").calendar = "5day"),
    fails: (s) => void (activity(s, "A1").calendar = "4day"),
    path: "activities[1].calendar",
  },
  "WBS code containing a dot": {
    code: "C0509",
    passes: (s) => void s.wbs?.push({ path: ["A-1"], name: "Dash" }),
    fails: (s) => void s.wbs?.push({ path: ["A.1"], name: "Dot" }),
    path: "wbs[5].path[0]",
  },
  "WBS code containing the separator": {
    code: "C0509",
    passes: (s) => void s.wbs?.push({ path: ["A_1"], name: "Underscore" }),
    fails: (s) => {
      s.project.wbsSeparator = "-";
      s.wbs?.push({ path: ["A-1"], name: "Dash" });
    },
    path: "wbs[5].path[0]",
  },
  "code type twice": {
    code: "C0510",
    passes: (s) => void (activity(s, "A1").codes = [{ type: "Phase", value: "A" }, { type: "phase", value: "B" }]),
    fails: (s) => void (activity(s, "A1").codes = [{ type: "Phase", value: "A" }, { type: "Phase", value: "B" }]),
    path: "activities[1].codes[1].type",
  },
  "undeclared code type": {
    code: "C0511",
    passes: (s) => void (activity(s, "A1").codes = [{ type: "phase", value: "B" }]),
    fails: (s) => void (activity(s, "A1").codes = [{ type: "Phaze", value: "Site" }]),
    path: "activities[1].codes[0].type",
  },
  "undeclared code value": {
    code: "C0512",
    passes: (s) => void (activity(s, "A1").codes = [{ type: "Phase", value: "B" }]),
    fails: (s) => void (activity(s, "A1").codes = [{ type: "phase", value: "A" }]),
    path: "activities[1].codes[0].value",
  },
  "code value longer than its max-length": {
    code: "C0513",
    passes: (s) => void s.codes?.push({ name: "Zone", maxLength: 2, values: [{ value: "AB" }] }),
    fails: (s) => void s.codes?.push({ name: "Zone", maxLength: 2, values: [{ value: "AB" }, { value: "ABC" }] }),
    path: "codes[3].values[1].value",
  },
  "code defined twice": {
    code: "C0514",
    passes: (s) => void s.codes?.push({ name: "Zone" }, { name: "zone" }),
    fails: (s) => void s.codes?.push({ name: "Zone" }, { name: "Bay" }, { name: "Zone" }),
    path: "codes[5].name",
  },
  "value defined twice in one code": {
    code: "C0515",
    passes: (s) => void s.codes?.push({ name: "Zone", values: [{ value: "N" }, { value: "n" }] }, { name: "Bay", values: [{ value: "N" }] }),
    fails: (s) => void s.codes?.push({ name: "Zone", values: [{ value: "N" }, { value: "S" }, { value: "N" }] }),
    path: "codes[3].values[2].value",
  },
  "codes mixing sort-order and none": {
    code: "C0516",
    passes: (s) => void (s.codes = s.codes?.map((code, i) => ({ ...code, sortOrder: i }))),
    fails: (s) => void (s.codes = s.codes?.map((code, i) => (i === 1 ? code : { ...code, sortOrder: i }))),
    path: "codes[1]",
  },
  "values mixing sort-order and none": {
    code: "C0516",
    passes: (s) => void s.codes?.push({ name: "Zone", values: [{ value: "N" }, { value: "S" }] }, { name: "Bay", values: [{ value: "1", sortOrder: 10 }] }),
    fails: (s) => void s.codes?.push({ name: "Zone", values: [{ value: "N", sortOrder: 10 }, { value: "S" }] }),
    path: "codes[3].values[1]",
  },
  "unknown predecessor": {
    code: "C0601",
    passes: (s) => void activity(s, "A3").predecessors?.push({ id: "M1", type: "FS" }),
    fails: (s) => void activity(s, "A3").predecessors?.push({ id: "X9", type: "FS" }),
    path: "activities[3].predecessors[1]",
  },
  "own predecessor": {
    code: "C0602",
    passes: (s) => void activity(s, "A3").predecessors?.push({ id: "A2", type: "SS" }),
    fails: (s) => void activity(s, "A3").predecessors?.push({ id: "A3", type: "FS" }),
    path: "activities[3].predecessors[1]",
  },
  "same predecessor and type twice": {
    code: "C0603",
    passes: (s) => void activity(s, "A3").predecessors?.push({ id: "A1", type: "FF" }),
    fails: (s) => void activity(s, "A3").predecessors?.push({ id: "A1", type: "FS", lag: 960 }),
    path: "activities[3].predecessors[1]",
  },
  "logic loop": {
    code: "C0604",
    passes: (s) => void activity(s, "A3").predecessors?.push({ id: "M1", type: "SS" }),
    fails: (s) => void activity(s, "A1").predecessors?.push({ id: "M2", type: "FS" }),
    path: "activities[1]",
  },
  "actual finish before actual start": {
    code: "C0702",
    passes: (s) => void (activity(s, "A3").progress = { status: "complete", actualStart: "2027-02-08T08:00", actualFinish: "2027-02-09T16:00" }),
    fails: (s) => void (activity(s, "A3").progress = { status: "complete", actualStart: "2027-02-08T08:00", actualFinish: "2027-02-07T16:00" }),
    path: "activities[3].progress.actualFinish",
  },
};

describe("one positive and one negative probe per code", () => {
  for (const [name, probe] of Object.entries(probes)) {
    test(`${probe.code} ${name}: accepted near the edge`, () => assert.deepEqual(checked(probe.passes), []));
    test(`${probe.code} ${name}: rejected with its exact code and path`, () => {
      assert.deepEqual(
        checked(probe.fails).map((d) => [d.code, d.where]),
        [[probe.code, { path: probe.path }]],
      );
    });
  }
});

test("a loop names every activity in it", () => {
  const diagnostics = checked((s) => {
    s.activities.push(
      { id: "L3", name: "c", kind: "activity", duration: 480, predecessors: [{ id: "L2", type: "FS" }] },
      { id: "L1", name: "a", kind: "activity", duration: 480, predecessors: [{ id: "L3", type: "FS" }] },
      { id: "L2", name: "b", kind: "activity", duration: 480, predecessors: [{ id: "L1", type: "FS" }] },
    );
  });
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0]?.code, "C0604");
  assert.deepEqual(diagnostics[0]?.where, { path: "activities[5]" });
  assert.match(diagnostics[0]?.message ?? "", /L1, L2, L3/);
});

test("two separate loops give two diagnostics", () => {
  const diagnostics = checked((s) => {
    activity(s, "A1").predecessors?.push({ id: "A2", type: "FS" });
    s.activities.push(
      { id: "X1", name: "x", kind: "activity", duration: 480, predecessors: [{ id: "X2", type: "SS" }] },
      { id: "X2", name: "y", kind: "activity", duration: 480, predecessors: [{ id: "X1", type: "SS" }] },
    );
  });
  assert.deepEqual(
    diagnostics.map((d) => [d.code, d.where]),
    [
      ["C0604", { path: "activities[1]" }],
      ["C0604", { path: "activities[5]" }],
    ],
  );
});

test("a WBS code holding the key delimiter can't stand in for a two-level path", () => {
  const diagnostics = checked((s) => {
    s.wbs = [...(s.wbs ?? []).filter((n) => n.path.join(".") !== "SITE.UTIL"), { path: ["SITE\u0000UTIL"], name: "One code" }];
  });
  assert.deepEqual(
    diagnostics.map((d) => [d.code, d.where]),
    [["C0503", { path: "activities[2].wbs" }]],
  );
});

test("a duplicate ID names both places", () => {
  const diagnostics = checked((s) => {
    activity(s, "A1").source = { file: "site.cpm", line: 4 };
    s.activities.push({ id: "A1", name: "Again", kind: "activity", duration: 480, source: { file: "building.cpm", line: 9 } });
  });
  assert.equal(diagnostics.length, 1);
  assert.deepEqual(diagnostics[0]?.where, { file: "building.cpm", line: 9 });
  assert.match(diagnostics[0]?.message ?? "", /site\.cpm:4/);
});

describe("the words for activity codes and WBS that clash, in data and in .cpm text", () => {
  type Clash = { data: Partial<ScheduleInput>; inData: object; text: Files; inText: object };
  const clashes: Record<string, Clash> = {
    "two codes with one name": {
      data: { codes: [{ name: "Area" }, { name: "Area" }] },
      inData: { code: "C0514", where: { path: "codes[1].name" }, message: "Code Area is also defined at codes[0].name" },
      text: { "codes/a.cpm": "code Area\n", "codes/b.cpm": "code Area\n" },
      inText: { code: "C0514", where: { file: "codes/b.cpm", line: 1 }, message: "Code Area is also defined at codes/a.cpm:1" },
    },
    "two values alike": {
      data: { codes: [{ name: "Area", values: [{ value: "N" }, { value: "N" }] }] },
      inData: { code: "C0515", where: { path: "codes[0].values[1].value" }, message: "Value N of code Area is also defined at codes[0].values[0].value" },
      text: { "codes/a.cpm": "code Area\n    value N\n    value N\n" },
      inText: { code: "C0515", where: { file: "codes/a.cpm", line: 3 }, message: "Value N of code Area is also defined at codes/a.cpm:2" },
    },
    "a value longer than its code allows": {
      data: { codes: [{ name: "Area", maxLength: 2, values: [{ value: "ABC" }] }] },
      inData: { code: "C0513", where: { path: "codes[0].values[0].value" }, message: "Value ABC is 3 characters long; code Area has max-length 2" },
      text: { "codes/a.cpm": "code Area\n    max-length 2\n    value ABC\n" },
      inText: { code: "C0513", where: { file: "codes/a.cpm", line: 3 }, message: "Value ABC is 3 characters long; code Area has max-length 2" },
    },
    "values with and without a sort-order": {
      data: { codes: [{ name: "Area", values: [{ value: "N", sortOrder: 10 }, { value: "S" }] }] },
      inData: { code: "C0516", where: { path: "codes[0].values[1]" }, message: "Value S of code Area has no sort-order, but N has one: siblings all have one or none do" },
      text: { "codes/a.cpm": "code Area\n    value N sort-order 10\n    value S\n" },
      inText: { code: "C0516", where: { file: "codes/a.cpm", line: 3 }, message: "Value S of code Area has no sort-order, but N has one: siblings all have one or none do" },
    },
    "codes with and without a sort-order": {
      data: { codes: [{ name: "Area", sortOrder: 1 }, { name: "Zone" }] },
      inData: { code: "C0516", where: { path: "codes[1]" }, message: "Code Zone has no sort-order, but code Area has one: siblings all have one or none do" },
      text: { "codes/a.cpm": "code Area\n    sort-order 1\n", "codes/b.cpm": "code Zone\n" },
      inText: { code: "C0516", where: { file: "codes/b.cpm", line: 1 }, message: "Code Zone has no sort-order, but code Area has one: siblings all have one or none do" },
    },
    "WBS with and without a sort-order": {
      data: { wbs: [{ path: ["SITE"], name: "Sitework", sortOrder: 10 }, { path: ["BLDG"], name: "Building" }] },
      inData: { code: "C0516", where: { path: "wbs[1]" }, message: "WBS BLDG has no sort-order, but SITE beside it has one: siblings all have one or none do" },
      text: { "a.cpm": 'wbs SITE "Sitework" sort-order 10\nwbs BLDG "Building"\n' },
      inText: { code: "C0516", where: { file: "a.cpm", line: 2 }, message: "WBS BLDG has no sort-order, but SITE beside it has one: siblings all have one or none do" },
    },
  };

  for (const [what, { data, inData, text, inText }] of Object.entries(clashes)) {
    test(`${what}, in data`, () => {
      const diagnostics = checked((s) => {
        Object.assign(s, data);
        for (const each of s.activities) Object.assign(each, { codes: [], wbs: [] });
      });
      assert.deepEqual(diagnostics, [inData]);
    });
    test(`${what}, in .cpm text`, () => assert.deepEqual(parse(withBasics(text)).diagnostics, [inText]));
  }
});
