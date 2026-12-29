import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ErrorDiagnostic } from "../src/schema/diagnostic.ts";
import { parseActivityFile } from "../src/parser/activityFile.ts";
import { readLines, reportInto } from "../src/parser/lines.ts";
import { calculate } from "./helpers/calculate.ts";
import { CONSTRAINT_KINDS } from "../src/schema/keywords.ts";
import { calculatedSchema } from "../src/schema/calculated.ts";
import { readSchedule, readShape } from "../src/schema/readSchedule.ts";
import { PROJECT, codesOf, calculatedOf, parse, scheduleOf, withBasics } from "./helpers/project.ts";

function parsed(source: string) {
  const diagnostics: ErrorDiagnostic[] = [];
  const report = reportInto(diagnostics, "a.cpm");
  const file = parseActivityFile(readLines({ path: "a.cpm", source }, report), report, () => 8);
  return { ...file, codes: diagnostics.map((d) => d.code), diagnostics };
}

const one = (header: string, ...properties: string[]) => parsed([header, ...properties.map((p) => `    ${p}`)].join("\n"));

const SPEC_EXAMPLE = `M1000 "Notice to Proceed" milestone start

wbs SITE "Sitework"

A2000 "Mobilize and Set Up Jobsite" 5d
    preds M1000 FS

A2010 "Clear and Grade Building Pad" 10d
    preds A2000 FS
    constraint start-on-or-after 2027-02-01
    codes Phase=Site Area="North Lot"

wbs SITE.UTIL "Site Utilities"

wbs "BLDG A".FDN "Foundations"

A2100 "Install Underground Utilities" 1d4h
    preds A2010 SS+5d, A2000 FS
    calendar 6day
    progress started 2027-02-08 remaining 4h
`;

describe("the spec's activity file", () => {
  const { wbs, activities, codes } = parsed(SPEC_EXAMPLE);

  test("parses with no errors", () => assert.deepEqual(codes, []));

  test("names three WBS nodes, one of them two levels under a quoted code", () => {
    assert.deepEqual(
      wbs.map((node) => [node.path, node.name, node.source.line]),
      [
        [["SITE"], "Sitework", 3],
        [["SITE", "UTIL"], "Site Utilities", 13],
        [["BLDG A", "FDN"], "Foundations", 15],
      ],
    );
  });

  test("activities sit in the WBS in effect, the first at the root", () => {
    assert.deepEqual(
      activities.map((a) => [a.id, a.wbs]),
      [
        ["M1000", []],
        ["A2000", ["SITE"]],
        ["A2010", ["SITE"]],
        ["A2100", ["BLDG A", "FDN"]],
      ],
    );
  });

  test("every property reads", () => {
    assert.deepEqual(activities[3], {
      kind: "activity",
      duration: { days: 1, hours: 4, minutes: 0 },
      progress: { status: "in-progress", actualStart: { date: "2027-02-08" }, remaining: { days: 0, hours: 4, minutes: 0 } },
      id: "A2100",
      name: "Install Underground Utilities",
      wbs: ["BLDG A", "FDN"],
      calendar: "6day",
      predecessors: [
        { id: "A2010", type: "SS", lag: { negative: false, time: { days: 5, hours: 0, minutes: 0 } } },
        { id: "A2000", type: "FS" },
      ],
      codes: [],
      source: { file: "a.cpm", line: 17 },
    });
    assert.deepEqual(activities[2]?.constraint, { kind: "start-on-or-after", at: { date: "2027-02-01" } });
    assert.deepEqual(activities[2]?.codes, [{ type: "Phase", value: "Site" }, { type: "Area", value: "North Lot" }]);
    assert.deepEqual(activities[0]?.kind === "milestone" && activities[0].edge, "start");
  });
});

describe("structure", () => {
  test("an unindented line that isn't wbs or an Activity ID gives C0101", () => {
    assert.deepEqual(parsed('-A1 "x" 1d').codes, ["C0101"]);
    assert.deepEqual(parsed('A1 "x" 1d\npreds A0 FS').codes, ["C0101"]);
  });

  test("pred and predecessors give C0105 suggesting preds", () => {
    for (const keyword of ["pred", "predecessors"]) {
      const { diagnostics } = one('A1 "x" 1d', `${keyword} A0 FS`);
      assert.deepEqual(diagnostics.map((d) => [d.code, d.suggestion]), [["C0105", "preds"]], keyword);
    }
  });

  test("a property written twice gives C0106", () => {
    assert.deepEqual(one('A1 "x" 1d', "calendar 6day", "calendar 5day").codes, ["C0106"]);
  });

  test("an activity's name is quoted", () => {
    assert.deepEqual(parsed("A1 Pour 1d").codes, ["C0108"]);
  });

  test("project and calendar in an activity file are reserved words, not headers", () => {
    assert.deepEqual(parsed('A1 "x" 1d\ncalendar "x" 1d').codes, ["C0204"]);
  });

  test("criterion 9: an activity code \"x\" 1d gives C0204, and CODE \"x\" 1d loads", () => {
    const { diagnostics } = parsed('A1 "x" 1d\ncode "x" 1d');
    assert.deepEqual(diagnostics.map((d) => [d.code, d.message]), [["C0204", "code is reserved and can't be an Activity ID"]]);
    assert.deepEqual(parsed('A1 "x" 1d\nCODE "x" 1d\nCode "y" 1d').activities.map((a) => a.id), ["A1", "CODE", "Code"]);
  });

  test("a wbs line takes no property lines", () => {
    assert.deepEqual(parsed('wbs SITE "Sitework"\n    preds A0 FS').codes, ["C0110"]);
  });

  test("node_modules as a WBS code gives C0204 at any level, bare or quoted", () => {
    for (const path of ["node_modules", '"node_modules"', "SITE.node_modules", "node_modules.SITE"]) {
      const { diagnostics } = parse(withBasics({ "a.cpm": `wbs ${path} "x"\n` }));
      assert.deepEqual(diagnostics.map((d) => [d.code, d.message]), [["C0204", "node_modules is reserved and can't be a WBS code"]], path);
    }
  });

  test("bad WBS paths give C0204", () => {
    for (const path of ["SITE..UTIL", ".SITE", "SITE.", '""', '"A""B"', "SITE/UTIL"]) {
      assert.deepEqual(parsed(`wbs ${path} "x"`).codes, ["C0204"], path);
    }
  });

  test("a quoted WBS code may hold any character; a dot in it is a project check", () => {
    const { wbs, codes } = parsed('wbs "A/B"."A.1" "x"');
    assert.deepEqual(codes, []);
    assert.deepEqual(wbs[0]?.path, ["A/B", "A.1"]);
  });
});

describe("activity types", () => {
  test("milestone without start or finish, or with a duration, gives C0505", () => {
    for (const header of ['M1 "x" milestone', 'M1 "x" milestone 5d', 'M1 "x" 5d milestone start', 'M1 "x" milestone start 1d']) {
      assert.deepEqual(parsed(header).codes, ["C0505"], header);
    }
  });

  test("level of effort and milestone finish", () => {
    const { activities, codes } = parsed('L1 "Supervision" level-of-effort\nM2 "Done" milestone finish');
    assert.deepEqual(codes, []);
    assert.deepEqual(activities.map((a) => a.kind), ["level-of-effort", "milestone"]);
  });

  test("a missing type gives C0203", () => {
    assert.deepEqual(parsed('A1 "x"').codes, ["C0203"]);
  });

  test("2.5d suggests 2d4h on the activity's 8h calendar", () => {
    const { diagnostics } = parsed('A1 "x" 2.5d');
    assert.deepEqual(diagnostics.map((d) => [d.code, d.suggestion]), [["C0203", "2d4h"]]);
  });
});

describe("codes", () => {
  test("a code type given twice on one line gives C0510", () => {
    assert.deepEqual(one('A1 "x" 1d', "codes Phase=A Phase=B").codes, ["C0510"]);
  });

  test("quoted types and values", () => {
    const { activities, codes } = one('A1 "x" 1d', 'codes "Work Area"="North Lot" Phase=Site');
    assert.deepEqual(codes, []);
    assert.deepEqual(activities[0]?.codes, [{ type: "Work Area", value: "North Lot" }, { type: "Phase", value: "Site" }]);
  });

  test("a code that isn't type=value, or isn't a bare word, or has an empty value, gives C0204", () => {
    for (const code of ["", "Phase", "Phase=North Lot", "Phase=a/b", '=x', '""=x', 'Phase=""', "Phase="]) {
      assert.deepEqual(one('A1 "x" 1d', `codes ${code}`).codes, ["C0204"], code);
    }
  });
});

describe("code lengths on the codes line", () => {
  test("a code type of 40 characters and a value of 60 load; 41 and 61 give C0204", () => {
    assert.deepEqual(one('A1 "x" 1d', `codes ${"T".repeat(40)}=${"V".repeat(60)}`).codes, []);
    assert.deepEqual(one('A1 "x" 1d', `codes ${"T".repeat(41)}=V`).codes, ["C0204"]);
    assert.deepEqual(one('A1 "x" 1d', `codes T=${"V".repeat(61)}`).codes, ["C0204"]);
  });
});

describe("constraints", () => {
  test("start-on-or-after without a date, or as-late-as-possible with one, gives C0506", () => {
    assert.deepEqual(one('A1 "x" 1d', "constraint start-on-or-after").codes, ["C0506"]);
    assert.deepEqual(one('A1 "x" 1d', "constraint as-late-as-possible 2027-01-01").codes, ["C0506"]);
  });

  test("as-late-as-possible and a dated finish constraint with a time", () => {
    assert.deepEqual(one('A1 "x" 1d', "constraint as-late-as-possible").activities[0]?.constraint, { kind: "as-late-as-possible" });
    assert.deepEqual(one('A1 "x" 1d', "constraint finish-on 2027-03-05 12:00").activities[0]?.constraint, {
      kind: "finish-on",
      at: { date: "2027-03-05", clock: "12:00" },
    });
  });

  test("an unknown constraint kind gives C0302 listing the kinds", () => {
    const { diagnostics } = one('A1 "x" 1d', "constraint start-no-later-than 2027-01-01");
    assert.deepEqual(diagnostics.map((d) => d.code), ["C0302"]);
    assert.match(diagnostics[0]!.message, /start-on-or-before/);
  });

  const refused = {
    code: "C0517",
    message: "L1000 is a level of effort, so it can't have a constraint: its dates come from its relationships. Remove its constraint line.",
  };
  const written = [
    ...CONSTRAINT_KINDS.map((kind) => (kind === "as-late-as-possible" ? kind : `${kind} 2027-03-05`)),
    "mandatory-start 2027-03-05",
    "mandatory-finish 2027-03-05",
    "start-on-or-after",
  ];
  for (const constraint of written) {
    test(`AC 1: ${constraint} on a level of effort gives C0517 alone, on its line, and no schedule`, () => {
      const line = `constraint ${constraint}`;
      const { schedule, diagnostics } = parse(withBasics({ "a.cpm": `A1 "Foundations" 10d\n\nL1000 "Tower crane" level-of-effort\n    preds A1 SS\n    ${line}\n` }));
      assert.equal(schedule, undefined);
      assert.deepEqual(diagnostics, [{ ...refused, where: { file: "a.cpm", line: 5 }, text: line }]);
    });
  }
});

describe("relationships", () => {
  test("preds A1 with no type gives C0607", () => {
    assert.deepEqual(one('A2 "x" 1d', "preds A1").codes, ["C0607"]);
  });

  test("a bad type, a lag after a space, or an empty item gives C0607", () => {
    for (const preds of ["", "A1 XX", "A1 fs", "A1 SS +5d", "A1 FS,", "A1 FS5d"]) {
      assert.deepEqual(one('A2 "x" 1d', `preds ${preds}`).codes, ["C0607"], preds);
    }
  });

  test("a bad lag gives C0203", () => {
    assert.deepEqual(one('A2 "x" 1d', "preds A1 SS+5x").codes, ["C0203"]);
  });

  test("lags carry a sign; commas need no space", () => {
    const { activities, codes } = one('A2 "x" 1d', "preds A1 FF-4h,A0 SF+0d");
    assert.deepEqual(codes, []);
    assert.deepEqual(activities[0]?.predecessors, [
      { id: "A1", type: "FF", lag: { negative: true, time: { days: 0, hours: 4, minutes: 0 } } },
      { id: "A0", type: "SF", lag: { negative: false, time: { days: 0, hours: 0, minutes: 0 } } },
    ]);
  });
});

describe("progress", () => {
  const allowed: [string, string][] = [
    ['A1 "x" 5d', "progress started 2027-02-08 remaining 2d"],
    ['A1 "x" 5d', "progress started 2027-02-08 expected-finish 2027-02-12"],
    ['A1 "x" 5d', "progress started 2027-02-08 07:30 expected-finish 2027-02-12 09:00"],
    ['A1 "x" 5d', "progress complete 2027-02-08 2027-02-12 15:00"],
    ['M1 "x" milestone start', "progress complete 2027-02-08"],
    ['M1 "x" milestone finish', "progress complete 2027-02-08 16:00"],
    ['L1 "x" level-of-effort', "progress started 2027-02-08"],
    ['L1 "x" level-of-effort', "progress complete 2027-02-08 2027-02-12"],
  ];
  for (const [header, line] of allowed) {
    test(`${header.split('"x" ')[1]}: ${line}`, () => assert.deepEqual(one(header, line).codes, []));
  }

  const refused: [string, string][] = [
    ['A1 "x" 5d', "progress started 2027-02-08"],
    ['A1 "x" 5d', "progress complete 2027-02-08"],
    ['A1 "x" 5d', "progress complete 2027-02-08 2027-02-10 2027-02-12"],
    ['A1 "x" 5d', "progress started 2027-02-08 remaining 2d 1d"],
    ['M1 "x" milestone start', "progress started 2027-02-08"],
    ['M1 "x" milestone finish', "progress complete 2027-02-08 2027-02-09"],
    ['L1 "x" level-of-effort', "progress started 2027-02-08 remaining 2d"],
    ['L1 "x" level-of-effort', "progress complete 2027-02-08"],
    ['A1 "x" 5d', "progress done 2027-02-08"],
    ['A1 "x" 5d', "progress"],
    ['A1 "x" 5d', "progress complete 2027-02-08 remaining 2d"],
    ['A1 "x" 5d', "progress complete 2027-02-08 2027-02-10 expected-finish 2027-02-12"],
    ['A1 "x" 5d', "progress started expected-finish 2027-02-12"],
    ['A1 "x" 5d', "progress started 2027-02-08 expected-finish 2027-02-12 2027-02-15"],
    ['M1 "x" milestone finish', "progress complete 2027-02-08 expected-finish 2027-02-12"],
    ['A1 "x" 5d', "progress started 2027-02-08 2d"],
    ['M1 "x" milestone start', "progress started 2027-02-08 remaining bad"],
    ['L1 "x" level-of-effort', "progress started 2027-02-08 remaining bad"],
  ];
  for (const [header, line] of refused) {
    test(`C0701: ${header.split('"x" ')[1]}: ${line}`, () => assert.deepEqual(one(header, line).codes, ["C0701"]));
  }

  test("the in-progress activity's parts", () => {
    assert.deepEqual(one('A1 "x" 5d', "progress started 2027-02-08 07:30 remaining 2d").activities[0]?.progress, {
      status: "in-progress",
      actualStart: { date: "2027-02-08", clock: "07:30" },
      remaining: { days: 2, hours: 0, minutes: 0 },
    });
  });

  test("an expected finish takes the remaining duration's place", () => {
    assert.deepEqual(one('A1 "x" 5d', "progress started 2027-02-08 07:30 expected-finish 2027-02-12 09:00").activities[0]?.progress, {
      status: "in-progress",
      actualStart: { date: "2027-02-08", clock: "07:30" },
      expectedFinish: { date: "2027-02-12", clock: "09:00" },
    });
  });

  test("an expected finish needs a date", () => {
    assert.deepEqual(one('A1 "x" 5d', "progress started 2027-02-08 expected-finish").codes, ["C0201"]);
    assert.deepEqual(one('A1 "x" 5d', "progress started 2027-02-08 expected-finish 2d").codes, ["C0201"]);
  });

  const saying = (header: string, line: string) => one(header, line).diagnostics.map(({ code, message, where }) => ({ code, message, where }));
  const where = { file: "a.cpm", line: 2 };

  test("a remaining duration and an expected finish together, in either order", () => {
    const expected = [{ code: "C0701", message: "A2100 has a remaining duration and an expected finish. Keep one.", where }];
    assert.deepEqual(saying('A2100 "x" 5d', "progress started 2027-02-22 remaining 3d expected-finish 2027-03-12"), expected);
    assert.deepEqual(saying('A2100 "x" 5d', "progress started 2027-02-22 expected-finish 2027-03-12 remaining 3d"), expected);
  });

  test("a started activity with neither shows every way to write it", () => {
    const message =
      "Progress on an activity is written progress started <date> remaining <work time>, progress started <date> expected-finish <date>, or progress complete <start> <finish>";
    assert.deepEqual(saying('A2100 "x" 5d', "progress started 2027-02-22"), [{ code: "C0701", message, where }]);
  });

  test("a started level of effort with a remaining duration shows every way to write it", () => {
    const message = "Progress on a level-of-effort is written progress started <date>, or progress complete <start> <finish>";
    assert.deepEqual(saying('L1 "x" level-of-effort', "progress started 2027-02-22 remaining 3d"), [{ code: "C0701", message, where }]);
  });

  test("an as-late-as-possible activity can't have an expected finish, in either order of its lines", () => {
    const [progress, constraint] = ["progress started 2027-02-22 expected-finish 2027-03-12", "constraint as-late-as-possible"];
    const problem = (line: number) => [{ code: "C0704", message: "A1 is as late as possible, so it can't have an expected finish: P6 ignores it. Write its remaining duration.", where: { ...where, line } }];
    assert.deepEqual(saying('A1 "x" 5d', `${progress}\n    ${constraint}`), problem(where.line));
    assert.deepEqual(saying('A1 "x" 5d', `${constraint}\n    ${progress}`), problem(where.line + 1));
  });

  describe("the expected-finish line", () => {
    const expectedFinish = "expected-finish 2027-03-26";

    test("an activity that hasn't started and either milestone take one", () => {
      for (const header of ['A2200 "x" 10d', 'M1 "x" milestone start', 'M1 "x" milestone finish']) {
        const { activities, codes } = one(header, `${expectedFinish} 09:00`);
        assert.deepEqual(codes, [], header);
        assert.deepEqual(activities[0]?.progress, { status: "not-started", expectedFinish: { date: "2027-03-26", clock: "09:00" } }, header);
      }
    });

    test("it needs a date, and nothing after it", () => {
      assert.deepEqual(one('A1 "x" 5d', "expected-finish").codes, ["C0201"]);
      assert.deepEqual(one('A1 "x" 5d', "expected-finish 2d").codes, ["C0201"]);
      assert.deepEqual(one('A1 "x" 5d', `${expectedFinish} 2027-03-27`).codes, ["C0202"]);
    });

    const refused: [string, string, string, string][] = [
      ["an activity in progress", 'A2100 "x" 5d', "progress started 2027-02-22 remaining 3d", "A2100 has started: write its expected finish on the progress line"],
      ["an activity in progress that already has one there", 'A2100 "x" 5d', "progress started 2027-02-22 expected-finish 2027-03-12", "A2100 has started: write its expected finish on the progress line"],
      ["a complete activity", 'A2100 "x" 5d', "progress complete 2027-02-22 2027-02-26", "A2100 is complete: remove its expected-finish line"],
      ["a complete milestone", 'M2100 "x" milestone finish', "progress complete 2027-02-22", "M2100 is complete: remove its expected-finish line"],
      ["a level of effort", 'L1 "x" level-of-effort', "calendar 5day", "A level of effort can't have an expected finish"],
      ["a level of effort in progress", 'L1 "x" level-of-effort', "progress started 2027-02-22", "A level of effort can't have an expected finish"],
      ["an as-late-as-possible activity", 'A2100 "x" 5d', "constraint as-late-as-possible", "A2100 is as late as possible, so it can't have an expected finish: P6 ignores it. Remove its expected-finish line."],
      ["an as-late-as-possible milestone", 'M2100 "x" milestone start', "constraint as-late-as-possible", "M2100 is as late as possible, so it can't have an expected finish: P6 ignores it. Remove its expected-finish line."],
    ];
    for (const [what, header, line, message] of refused) {
      test(`C0704 on ${what}, at the expected-finish line, above or below the other`, () => {
        const problem = (at: number) => [{ code: "C0704", message, where: { ...where, line: at } }];
        assert.deepEqual(saying(header, `${line}\n    ${expectedFinish}`), problem(where.line + 1));
        assert.deepEqual(saying(header, `${expectedFinish}\n    ${line}`), problem(where.line));
      });
    }

    test("a progress line that can't be read is the only problem reported", () => {
      assert.deepEqual(one('A1 "x" 5d', `progress started 2027-02-22\n    ${expectedFinish}`).codes, ["C0701"]);
    });
  });

  test("a level of effort's progress line can't have an expected finish", () => {
    const expected = [{ code: "C0704", message: "A level of effort can't have an expected finish", where }];
    assert.deepEqual(saying('L1 "x" level-of-effort', "progress started 2027-02-22 expected-finish 2027-03-12"), expected);
    assert.deepEqual(saying('L1 "x" level-of-effort', "progress complete 2027-02-22 2027-03-10 expected-finish 2027-03-12"), expected);
  });
});

describe("not in v0", () => {
  const cases: [string, string, string][] = [
    ['note "Permit expected"', "C0903", "CPM-30"],
    ["secondary-constraint finish-on-or-before 2027-06-01", "C0901", "CPM-22"],
    ["constraint mandatory-start 2027-06-01", "C0902", "CPM-22"],
    ["constraint mandatory-finish 2027-06-01", "C0902", "CPM-22"],
  ];
  for (const [line, code, issue] of cases) {
    test(`${line.split(" ").slice(0, 2).join(" ")} gives ${code}, naming ${issue}`, () => {
      const { diagnostics } = one('A1 "x" 1d', line);
      assert.deepEqual(diagnostics.map((d) => d.code), [code]);
      assert.match(diagnostics[0]!.message, new RegExp(issue));
    });
  }
});

const diagnosticsOf = (files: Record<string, string>) => parse(withBasics(files)).diagnostics;

describe("across files", () => {
  test("duplicate Activity IDs in two files give C0501, naming both places", () => {
    const diagnostics = diagnosticsOf({ "a.cpm": 'A1 "x" 1d', "b.cpm": '\nA1 "y" 2d' });
    assert.deepEqual(diagnostics.map((d) => [d.code, d.where]), [["C0501", { file: "b.cpm", line: 2 }]]);
    assert.match(diagnostics[0]!.message, /a\.cpm:1/);
  });

  test("an unknown activity calendar gives C0507", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'A1 "x" 1d\n    calendar 7day' }), ["C0507"]);
  });

  test("a predecessor in another file resolves", () => {
    const schedule = scheduleOf(withBasics({ "a.cpm": 'A1 "x" 1d', "b.cpm": 'A2 "y" 1d\n    preds A1 FS+1d' }));
    assert.deepEqual(schedule.activities[1]?.predecessors, [{ id: "A1", type: "FS", lag: 480 }]);
  });
});

describe("WBS", () => {
  test("a name given twice gives C0502", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'wbs SITE "Sitework"', "b.cpm": 'wbs SITE "Site"' }), ["C0502"]);
  });

  test("a path never named gives C0503", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'wbs SITE\n\nA1 "x" 1d' }), ["C0503"]);
  });

  test("a wbs line with nothing after it still has to name a node that exists", () => {
    assert.deepEqual(diagnosticsOf({ "a.cpm": 'A1 "x" 1d\n\nwbs UNNAMED' }).map((d) => [d.code, d.where]), [["C0503", { file: "a.cpm", line: 3 }]]);
    assert.deepEqual(codesOf({ "a.cpm": 'wbs SITE.UTL\nwbs SITE "Sitework"' }), ["C0503"]);
    assert.deepEqual(codesOf({ "a.cpm": 'wbs SITE "Sitework"', "b.cpm": "wbs SITE" }), []);
  });

  test("SITE.UTIL without SITE named gives C0504", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'wbs SITE.UTIL "Utilities"\n\nA1 "x" 1d' }), ["C0504"]);
  });

  test('wbs "BLDG A".FDN is two levels, and FDN under two parents is accepted', () => {
    const schedule = scheduleOf(
      withBasics({
        "a.cpm": 'wbs "BLDG A" "Building A"\nwbs "BLDG A".FDN "Foundations"\n\nA1 "x" 1d',
        "b.cpm": 'wbs SITE "Sitework"\nwbs SITE.FDN "Site foundations"\n\nA2 "y" 1d',
      }),
    );
    assert.deepEqual(schedule.activities.map((a) => a.wbs), [["BLDG A", "FDN"], ["SITE", "FDN"]]);
  });

  test('a code "A.1" gives C0509, and so does "A-1" with wbs-separator -', () => {
    assert.deepEqual(codesOf({ "a.cpm": 'wbs "A.1" "x"' }), ["C0509"]);
    assert.deepEqual(codesOf({ "project.cpm": `${PROJECT}    wbs-separator -\n`, "a.cpm": 'wbs "A-1" "x"' }), ["C0509"]);
  });

  test("a later file writes the path alone to add activities to a node", () => {
    const schedule = scheduleOf(withBasics({ "a.cpm": 'wbs SITE "Sitework"', "b.cpm": 'wbs SITE\n\nA1 "x" 1d' }));
    assert.deepEqual(schedule.wbs.map((node) => [node.path, node.name]), [[["SITE"], "Sitework"]]);
    assert.deepEqual(schedule.activities[0]?.wbs, ["SITE"]);
  });

  test("activities before the first wbs line in a file sit at the root, whatever the file before it did", () => {
    const schedule = scheduleOf(withBasics({ "a.cpm": 'wbs SITE "Sitework"\n\nA1 "x" 1d', "b.cpm": 'A2 "y" 1d\n\nwbs SITE\n\nA3 "z" 1d' }));
    assert.deepEqual(schedule.activities.map((a) => [a.id, a.wbs]), [["A1", ["SITE"]], ["A2", []], ["A3", ["SITE"]]]);
  });
});

describe("logic", () => {
  test("an unknown predecessor gives C0601", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'A2 "x" 1d\n    preds A1 FS' }), ["C0601"]);
  });

  test("a self-link gives C0602", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'A1 "x" 1d\n    preds A1 FS' }), ["C0602"]);
  });

  test("A1 FS, A1 FS+2d gives C0603, while A1 FS, A1 SS is accepted", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'A1 "x" 1d\n\nA2 "y" 1d\n    preds A1 FS, A1 FS+2d' }), ["C0603"]);
    assert.deepEqual(codesOf({ "a.cpm": 'A1 "x" 1d\n\nA2 "y" 1d\n    preds A1 FS, A1 SS' }), []);
  });

  test("a three-activity loop gives C0604 listing all three IDs", () => {
    const diagnostics = diagnosticsOf({ "a.cpm": 'A1 "x" 1d\n    preds A3 FS\n\nA2 "y" 1d\n    preds A1 FS', "b.cpm": 'A3 "z" 1d\n    preds A2 SS' });
    assert.deepEqual(diagnostics.map((d) => d.code), ["C0604"]);
    assert.match(diagnostics[0]!.message, /A1, A2, A3/);
  });
});

describe("progress order", () => {
  test("an actual finish before the actual start gives C0702", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'A1 "x" 5d\n    progress complete 2027-02-12 2027-02-08' }), ["C0702"]);
  });

  test("a finish on the same day as the start is accepted", () => {
    assert.deepEqual(codesOf({ "a.cpm": 'A1 "x" 1d\n    progress complete 2027-02-08 2027-02-08' }), []);
  });
});

describe("AC 28: a logic loop stops the calculate", () => {
  test("calculate returns calculated: false with empty activities, wbs and critical path", () => {
    const base = scheduleOf(withBasics({}));
    const { schedule } = readShape({
      ...base,
      activities: [
        { id: "A1", name: "x", kind: "activity", duration: 480, predecessors: [{ id: "A3", type: "FS" }] },
        { id: "A2", name: "y", kind: "activity", duration: 480, predecessors: [{ id: "A1", type: "FS" }] },
        { id: "A3", name: "z", kind: "activity", duration: 480, predecessors: [{ id: "A2", type: "SS" }] },
      ],
    });
    assert.ok(schedule);
    const calculated = calculate(schedule);
    assert.ok(calculatedSchema.safeParse(calculated).success);
    assert.deepEqual(
      { calculated: calculated.calculated, activities: calculated.activities, wbs: calculated.wbs, criticalPath: calculated.criticalPath, codes: calculated.diagnostics.map((d) => d.code) },
      { calculated: false, activities: [], wbs: [], criticalPath: [], codes: ["C0604"] },
    );
  });
});

describe("AC 29 and AC 30: warnings still calculate", () => {
  test("no predecessors gives C0605, no successors C0606, and a zero duration C0508", () => {
    const calculated = calculatedOf(withBasics({ "a.cpm": 'A1 "x" 1d\n\nA2 "y" 0d\n    preds A1 FS' }));
    assert.equal(calculated.calculated, true);
    assert.deepEqual(
      calculated.diagnostics.map((d) => [d.code, d.severity, d.where]),
      [
        ["C0508", "warning", { file: "a.cpm", line: 3 }],
        ["C0605", "warning", { file: "a.cpm", line: 1 }],
        ["C0606", "warning", { file: "a.cpm", line: 3 }],
      ],
    );
  });

  test("an actual date after the data date gives C0703", () => {
    const calculated = calculatedOf(withBasics({ "a.cpm": 'A0 "x" 1d\n\nA1 "y" 5d\n    preds A0 FS\n    progress started 2027-03-03 remaining 2d\n\nA2 "z" 1d\n    preds A1 FS' }));
    assert.equal(calculated.calculated, true);
    assert.deepEqual(
      calculated.diagnostics.filter((d) => d.code !== "C0605" && d.code !== "C0606").map((d) => [d.code, d.severity, d.where]),
      [["C0703", "warning", { file: "a.cpm", line: 3 }]],
    );
  });

  test("a complete activity whose actual finish is after the data date gives C0703", () => {
    const calculated = calculatedOf(withBasics({ "a.cpm": 'A1 "y" 5d\n    progress complete 2027-02-24 2027-03-03\n' }));
    assert.deepEqual(
      calculated.diagnostics.filter((d) => d.code === "C0703").map((d) => d.message),
      ["A1 has an actual date 2027-03-03T16:00 after the data date; its successors use the data date"],
    );
  });

  test("actual dates on or before the data date, and a data date on the start, give no warning", () => {
    const project = `project "Clinic"\n    id CLINIC\n    start 2027-03-01 08:00\n    data-date 2027-03-01 08:00\n    calendar 5day\n    out-of-sequence progress-override\n`;
    const activities = 'A1 "x" 1d\n    progress complete 2027-02-15 2027-02-16\n\nA2 "y" 5d\n    preds A1 FS\n    progress started 2027-03-01 08:00 remaining 2d\n';
    assert.deepEqual(
      calculatedOf(withBasics({ "project.cpm": project, "a.cpm": activities })).diagnostics.map((d) => d.code),
      ["C0605", "C0606"],
    );
  });

  test("every warning and limitation says what is wrong and where, by its place in the data when there is no file", () => {
    const day = [{ start: "08:00", end: "16:00" }];
    const { schedule, diagnostics } = readSchedule({
      project: {
        name: "Clinic",
        id: "CLINIC",
        start: "2027-03-15T08:00",
        dataDate: "2027-03-01T08:00",
        calendar: "5day",
        options: { outOfSequence: "actual-dates", ssLagFrom: "actual-start", critical: { kind: "longest-path" } },
      },
      calendars: [{ id: "5day", name: "Standard", hoursPerDay: 8, week: { mon: day, tue: day, wed: day, thu: day, fri: day } }],
      activities: [
        { id: "A", name: "Zero", kind: "activity", duration: 0 },
        { id: "L", name: "Supervision", kind: "level-of-effort", predecessors: [{ id: "A", type: "SS", lag: 0 }] },
        { id: "X", name: "Late", kind: "activity", duration: 480, predecessors: [{ id: "L", type: "FS", lag: 0 }], constraint: { kind: "as-late-as-possible" } },
        {
          id: "D",
          name: "Done",
          kind: "activity",
          duration: 480,
          predecessors: [{ id: "X", type: "FS", lag: 0 }],
          progress: { status: "complete", actualStart: "2027-03-02T08:00", actualFinish: "2027-03-02T16:00" },
        },
      ],
    });
    assert.deepEqual(diagnostics, []);
    assert.ok(schedule);
    const warning = "warning";
    const limitation = "limitation";
    assert.deepEqual(calculate(schedule).diagnostics, [
      { code: "C0303", severity: warning, where: { path: "project.dataDate" }, message: "Data date 2027-03-01T08:00 is before the start 2027-03-15T08:00" },
      { code: "C0508", severity: warning, where: { path: "activities[0]" }, message: "A has a zero duration", suggestion: "milestone start or milestone finish" },
      { code: "C0605", severity: warning, where: { path: "activities[0]" }, message: "A has no predecessors" },
      { code: "C0606", severity: warning, where: { path: "activities[3]" }, message: "D has no successors" },
      { code: "C0703", severity: warning, where: { path: "activities[3]" }, message: "D has an actual date 2027-03-02T08:00 after the data date; its successors use the data date" },
      { code: "C0911", severity: limitation, where: { path: "activities[2]" }, message: "X is As Late As Possible; it shows late dates only" },
      { code: "C0912", severity: limitation, where: { path: "activities[1]" }, message: "L gets no dates yet: it needs the early dates of X, which is As Late As Possible" },
      { code: "C0913", severity: limitation, where: { path: "project.options.critical" }, message: "Longest Path critical activities aren't calculated yet" },
      { code: "C0915", severity: limitation, where: { path: "project.options.outOfSequence" }, message: "Actual Dates isn't calculated yet; no dates are calculated" },
      { code: "C0916", severity: limitation, where: { path: "project.options.ssLagFrom" }, message: "SS lag from the actual start isn't calculated yet; no dates are calculated" },
    ]);
  });
});
