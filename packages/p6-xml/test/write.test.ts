import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readSchedule, readShape, type Schedule } from "@opencpm/lang";
import { ORDER, type RecordKind } from "../src/order.ts";
import { parseXml, importP6Xml, type XmlElement } from "../src/read.ts";
import { exportP6Xml } from "./p6Schema.ts";
import { loadCpm, readFixture, languageSchedule } from "./fixtures.ts";

const PROJECT = `project "Test"
    id T1
    start 2027-01-04
    data-date 2027-03-01
    calendar std
    out-of-sequence progress-override
`;

const STANDARD = `calendar std "Standard"
    hours-per-day 8
    mon-fri 07:00-11:00 12:00-16:00
`;

const load = (activities: string, files: Readonly<Record<string, string>> = {}) =>
  loadCpm({ "project.cpm": PROJECT, "std.cpm": STANDARD, "activities.cpm": activities, ...files });

function exported(schedule: Schedule): string {
  const { xml, diagnostics } = exportP6Xml(schedule);
  assert.ok(xml);
  assert.deepEqual(
    diagnostics.filter((diagnostic) => diagnostic.code !== "C1002"),
    [],
  );
  return xml;
}

const compact = (element: XmlElement): string =>
  element.children.length > 0
    ? `<${element.name}>${element.children.map(compact).join("")}</${element.name}>`
    : element.text === ""
      ? `<${element.name}/>`
      : `<${element.name}>${element.text}</${element.name}>`;

function at(element: XmlElement, path: string): XmlElement[] {
  const [first, ...rest] = path.split("/");
  const found = element.children.filter((child) => child.name === first);
  return rest.length === 0 ? found : found.flatMap((child) => at(child, rest.join("/")));
}

const records = (xml: string, path: string) => at(parseXml(xml), path).map(compact);

function activity(xml: string, id: string): string {
  const found = at(parseXml(xml), "Project/Activity").find((element) => element.children.some((child) => child.name === "Id" && child.text === id));
  assert.ok(found, id);
  return compact(found);
}

const field = (record: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(record)?.[1];

function readBack(xml: string): Schedule {
  const { read, diagnostics } = importP6Xml(xml);
  assert.deepEqual(diagnostics, []);
  assert.ok(read);
  return read.schedule;
}

test("the same schedule exports to the same text twice", () => {
  const schedule = languageSchedule();
  assert.equal(exported(schedule), exported(schedule));
});

test("the file starts with the XML declaration", () => {
  assert.ok(exported(languageSchedule()).startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<APIBusinessObjects '));
});

test("WBS nodes and codes whose names run together the same, such as 1.11 and 11.1, stay apart", () => {
  const schedule = load(
    `wbs 1 "One"\n\nwbs 1.11 "One, eleven"\n\nA "Pour" 1d\n    codes P=11\n\nwbs 11 "Eleven"\n\nwbs 11.1 "Eleven, one"\n\nB "Strip" 1d\n    codes P1=1\n`,
    { "P.cpm": "code P\n    value 11\n", "P1.cpm": "code P1\n    value 1\n" },
  );
  const again = readBack(exported(schedule));
  assert.deepEqual(
    again.activities.map(({ id, wbs, codes }) => ({ id, wbs, codes })),
    [
      { id: "A", wbs: ["1", "11"], codes: [{ type: "P", value: "11" }] },
      { id: "B", wbs: ["11", "1"], codes: [{ type: "P1", value: "1" }] },
    ],
  );
});

test("a Longest Path project writes no critical float limit", () => {
  const [project] = records(exported(load('A "Pour" 1d\n', { "project.cpm": `${PROJECT}    critical longest-path\n` })), "Project");
  assert.ok(project);
  assert.equal(field(project, "CriticalActivityPathType"), "Longest Path");
  assert.equal(field(project, "CriticalActivityFloatLimit"), undefined);
});

describe("field order", () => {
  const KIND_AT: Readonly<Record<string, RecordKind>> = {
    "ProjectList/Project": "projectListEntry",
    ActivityCodeType: "codeType",
    ActivityCode: "codeValue",
    Calendar: "calendar",
    "Calendar/StandardWorkWeek": "standardWorkWeek",
    "Calendar/StandardWorkWeek/StandardWorkHours": "standardWorkHours",
    "Calendar/StandardWorkWeek/StandardWorkHours/WorkTime": "workTime",
    "Calendar/HolidayOrExceptions": "holidayOrExceptions",
    "Calendar/HolidayOrExceptions/HolidayOrException": "holidayOrException",
    "Calendar/HolidayOrExceptions/HolidayOrException/WorkTime": "workTime",
    Project: "project",
    "Project/Calendar": "calendar",
    "Project/Calendar/StandardWorkWeek": "standardWorkWeek",
    "Project/Calendar/StandardWorkWeek/StandardWorkHours": "standardWorkHours",
    "Project/Calendar/StandardWorkWeek/StandardWorkHours/WorkTime": "workTime",
    "Project/Calendar/HolidayOrExceptions": "holidayOrExceptions",
    "Project/Calendar/HolidayOrExceptions/HolidayOrException": "holidayOrException",
    "Project/Calendar/HolidayOrExceptions/HolidayOrException/WorkTime": "workTime",
    "Project/WBS": "wbs",
    "Project/ActivityCodeType": "codeType",
    "Project/ActivityCode": "codeValue",
    "Project/Activity": "activity",
    "Project/Activity/Code": "code",
    "Project/Relationship": "relationship",
  };

  const UNORDERED = new Set(["", "ProjectList"]);

  function misordered(element: XmlElement, path: string): string[] {
    const kind = KIND_AT[path];
    const own = kind === undefined ? [] : outOfOrder(element.children.map((child) => child.name), ORDER[kind].fields, path);
    const unknown = kind === undefined && element.children.length > 0 && !UNORDERED.has(path) ? [`${path} has no order list`] : [];
    return [...own, ...unknown, ...element.children.flatMap((child) => misordered(child, path === "" ? child.name : `${path}/${child.name}`))];
  }

  function outOfOrder(names: readonly string[], fields: readonly string[], path: string): string[] {
    const positions = names.map((name) => fields.indexOf(name));
    return names.flatMap((name, i) => {
      const position = positions[i] ?? -1;
      if (position === -1) return [`${path}/${name} isn't in its order list`];
      return i > 0 && position < (positions[i - 1] ?? -1) ? [`${path}/${name} comes after ${names[i - 1]}`] : [];
    });
  }

  const runs = (names: readonly string[]) => names.filter((name, i) => name !== names[i - 1]);

  for (const [name, load, top] of [
    ["p01", () => readFixture("p01").schedule, ["ProjectList", "Calendar", "ActivityCodeType", "ActivityCode", "Project"]],
    ["LANGUAGE.md's samples", languageSchedule, ["ProjectList", "Calendar", "Project"]],
  ] as const) {
    test(`every record in ${name}'s export writes its fields in its order list's order`, () => {
      const root = parseXml(exported(load()));
      assert.deepEqual(runs(root.children.map((child) => child.name)), top);
      assert.deepEqual(misordered(root, ""), []);
    });
  }

  test("a calendar period writes Start before Finish", () => {
    assert.deepEqual(ORDER.workTime.fields, ["Start", "Finish"]);
  });

  test("every order list names the part of P6's schema it copies", () => {
    for (const [kind, order] of Object.entries(ORDER)) assert.match(order.schema, /^p6apibo\.xsd:\d+(-\d+)?, \w+Type$/, kind);
  });
});

test("the project list's Project has ObjectId 1, and the project's ID and name", () => {
  const xml = exported(load(`A1 "One" 1d\n`));
  assert.ok(xml.includes(`  <ProjectList>\n    <Project ObjectId="1">\n      <Id>T1</Id>\n      <Name>Test</Name>\n    </Project>\n  </ProjectList>\n`));
});

describe("calendars", () => {
  const xml = exported(
    load(`A1 "One" 1d\n`, {
      "std.cpm": `calendar std "Standard"
    hours-per-day 8
    mon-fri 07:00-11:00 12:00-16:00
    sat 18:00-24:00
    work 2027-03-06 07:00-12:00 12:30-16:30
    holiday 2027-01-18 "MLK Day"
`,
    }),
  );
  const [calendar] = records(xml, "Project/Calendar");

  test("a period ending 16:00 is written 15:59:00, and one ending 24:00 is written 23:59:00", () => {
    assert.ok(calendar?.includes("<WorkTime><Start>12:00:00</Start><Finish>15:59:00</Finish></WorkTime>"));
    assert.ok(calendar?.includes("<StandardWorkHours><DayOfWeek>Saturday</DayOfWeek><WorkTime><Start>18:00:00</Start><Finish>23:59:00</Finish></WorkTime></StandardWorkHours>"));
  });

  test("a day off has a WorkTime marked nil, as P6 Professional writes it: Primavera Cloud reads an empty one as an hour of work", () => {
    assert.match(xml, /^<APIBusinessObjects [^>]*xmlns:xsi="http:\/\/www\.w3\.org\/2001\/XMLSchema-instance"/m);
    assert.match(xml, /<StandardWorkHours>\s*<DayOfWeek>Sunday<\/DayOfWeek>\s*<WorkTime xsi:nil="true"\/>\s*<\/StandardWorkHours>/);
  });

  test("a holiday has an empty WorkTime, a work exception one WorkTime per period, in date order", () => {
    assert.ok(
      calendar?.includes(
        "<HolidayOrExceptions>" +
          "<HolidayOrException><Date>2027-01-18T00:00:00</Date><WorkTime/></HolidayOrException>" +
          "<HolidayOrException><Date>2027-03-06T00:00:00</Date>" +
          "<WorkTime><Start>07:00:00</Start><Finish>11:59:00</Finish></WorkTime>" +
          "<WorkTime><Start>12:30:00</Start><Finish>16:29:00</Finish></WorkTime>" +
          "</HolidayOrException></HolidayOrExceptions>",
      ),
    );
  });

  const head = (record: string) => record.replace(/<StandardWorkWeek>.*$/, "");

  test("a Global calendar is written at the top, between the project list and the project, with Type Global, no ProjectObjectId, and the two flags P6 Professional needs", () => {
    const xml = exported(languageSchedule());
    assert.deepEqual(
      parseXml(xml).children.map((child) => child.name),
      ["ProjectList", "Calendar", "Project"],
    );
    assert.deepEqual(records(xml, "Calendar").map(head), [
      "<Calendar><HoursPerDay>8</HoursPerDay><IsDefault>0</IsDefault><IsPersonal>0</IsPersonal><Name>Standard 5-Day</Name><ObjectId>2</ObjectId><Type>Global</Type>",
    ]);
  });

  test("a project calendar is written inside the project with Type Project and its ProjectObjectId", () => {
    const xml = exported(languageSchedule());
    assert.deepEqual(records(xml, "Project/Calendar").map(head), [
      "<Calendar><HoursPerDay>10</HoursPerDay><Name>Six-Day Sitework</Name><ObjectId>3</ObjectId><ProjectObjectId>1</ProjectObjectId><Type>Project</Type>",
    ]);
  });

  test("calendar ObjectIds follow the schedule's order, not their place in the file", () => {
    const schedule = loadCpm({
      "project.cpm": PROJECT,
      "six.cpm": `calendar six "Six Day"\n    hours-per-day 8\n    mon-sat 07:00-11:00 12:00-16:00\n`,
      "std.cpm": STANDARD.replace("    hours-per-day", "    scope global\n    hours-per-day"),
      "activities.cpm": `A1 "On the default" 1d\n\nA2 "On six" 1d\n    calendar six\n`,
    });
    assert.deepEqual(
      schedule.calendars.map(({ id, scope }) => [id, scope]),
      [
        ["six", "project"],
        ["std", "global"],
      ],
    );
    const xml = exported(schedule);
    assert.deepEqual(records(xml, "Project/Calendar").map((record) => field(record, "ObjectId")), ["2"]);
    assert.deepEqual(records(xml, "Calendar").map((record) => field(record, "ObjectId")), ["3"]);
    assert.equal(field(activity(xml, "A1"), "CalendarObjectId"), "3");
    assert.equal(field(activity(xml, "A2"), "CalendarObjectId"), "2");
  });
});

describe("activities", () => {
  const xml = exported(
    load(`M1 "Start" milestone start
    progress complete 2027-01-04

A1 "Not started" 5d

A2 "In progress" 5d
    progress started 2027-02-22 remaining 6d

A3 "Complete" 5d
    progress complete 2027-01-05 2027-01-11

L1 "Level of effort" level-of-effort
    progress started 2027-01-05

M9 "End" milestone finish
    progress complete 2027-02-26
`),
  );
  const durations = (id: string) => [field(activity(xml, id), "PlannedDuration"), field(activity(xml, id), "RemainingDuration")];

  test("original and remaining durations follow the five rows of the spec's table", () => {
    assert.deepEqual(durations("A1"), ["40", "40"]);
    assert.deepEqual(durations("A2"), ["40", "48"]);
    assert.deepEqual(durations("A3"), ["40", "0"]);
    assert.deepEqual(durations("M1"), ["0", "0"]);
    assert.deepEqual(durations("L1"), [undefined, undefined]);
  });

  test("a complete start milestone writes only its actual start, a complete finish milestone only its actual finish", () => {
    assert.deepEqual([field(activity(xml, "M1"), "ActualStartDate"), field(activity(xml, "M1"), "ActualFinishDate")], ["2027-01-04T07:00:00", undefined]);
    assert.deepEqual([field(activity(xml, "M9"), "ActualStartDate"), field(activity(xml, "M9"), "ActualFinishDate")], [undefined, "2027-02-26T16:00:00"]);
  });

  test("an activity with every field writes each in order", () => {
    const schedule = load(
      `wbs SITE "Site"

A1 "One" 1d

A2 "Two" 1d4h
    preds A1 SS+1m
    constraint start-on-or-after 2027-02-01
    progress complete 2027-01-05 2027-01-11
    codes Phase=Site
`,
      { "phase.cpm": "code Phase\n    value Site\n" },
    );
    assert.equal(
      activity(exported(schedule), "A2"),
      "<Activity>" +
        "<ActualFinishDate>2027-01-11T16:00:00</ActualFinishDate><ActualStartDate>2027-01-05T07:00:00</ActualStartDate>" +
        "<CalendarObjectId>2</CalendarObjectId><Id>A2</Id><Name>Two</Name><ObjectId>7</ObjectId>" +
        "<PlannedDuration>12</PlannedDuration>" +
        "<PrimaryConstraintDate>2027-02-01T07:00:00</PrimaryConstraintDate><PrimaryConstraintType>Start On or After</PrimaryConstraintType>" +
        "<ProjectObjectId>1</ProjectObjectId><RemainingDuration>0</RemainingDuration>" +
        "<Status>Completed</Status><Type>Task Dependent</Type><WBSObjectId>3</WBSObjectId>" +
        "<Code><TypeObjectId>4</TypeObjectId><ValueObjectId>5</ValueObjectId></Code>" +
        "</Activity>",
    );
    assert.deepEqual(records(exported(schedule), "Project/Relationship"), [
      "<Relationship><Lag>0.016666666666666666</Lag><ObjectId>8</ObjectId>" +
        "<PredecessorActivityObjectId>6</PredecessorActivityObjectId><PredecessorProjectObjectId>1</PredecessorProjectObjectId>" +
        "<SuccessorActivityObjectId>7</SuccessorActivityObjectId><SuccessorProjectObjectId>1</SuccessorProjectObjectId>" +
        "<Type>Start to Start</Type></Relationship>",
    ]);
  });

  test("an activity in progress with an expected finish writes it before its ID, with no remaining duration, and turns P6's option on", () => {
    const xml = exported(load('A1 "One" 5d\n    progress started 2027-02-22 expected-finish 2027-03-12\n\nA2 "Two" 5d\n'));
    assert.equal(
      activity(xml, "A1"),
      "<Activity><ActualStartDate>2027-02-22T07:00:00</ActualStartDate><CalendarObjectId>2</CalendarObjectId><ExpectedFinishDate>2027-03-12T16:00:00</ExpectedFinishDate>" +
        "<Id>A1</Id><Name>One</Name><ObjectId>3</ObjectId><PlannedDuration>40</PlannedDuration><ProjectObjectId>1</ProjectObjectId>" +
        "<Status>In Progress</Status><Type>Task Dependent</Type></Activity>",
    );
    assert.equal(field(activity(xml, "A2"), "RemainingDuration"), "40");
    assert.match(xml, /<UseExpectedFinishDates>1<\/UseExpectedFinishDates>\s*<WBSCodeSeparator>/);
  });

  test("an activity that hasn't started with an expected finish keeps its typed duration as the planned one, and has no remaining duration", () => {
    const xml = exported(load('A1 "One" 5d\n    expected-finish 2027-03-26\n'));
    assert.equal(
      activity(xml, "A1"),
      "<Activity><CalendarObjectId>2</CalendarObjectId><ExpectedFinishDate>2027-03-26T16:00:00</ExpectedFinishDate><Id>A1</Id><Name>One</Name><ObjectId>3</ObjectId>" +
        "<PlannedDuration>40</PlannedDuration><ProjectObjectId>1</ProjectObjectId><Status>Not Started</Status><Type>Task Dependent</Type></Activity>",
    );
    assert.match(xml, /<UseExpectedFinishDates>1<\/UseExpectedFinishDates>/);
  });

  test("a milestone's expected finish is written at its own end of the day", () => {
    const xml = exported(load('M1 "Start" milestone start\n    expected-finish 2027-03-26\n\nM2 "Finish" milestone finish\n    expected-finish 2027-03-26\n'));
    assert.deepEqual(["M1", "M2"].map((id) => field(activity(xml, id), "ExpectedFinishDate")), ["2027-03-26T07:00:00", "2027-03-26T16:00:00"]);
    assert.match(xml, /<UseExpectedFinishDates>1<\/UseExpectedFinishDates>/);
  });

  test("without an expected finish, the option isn't written", () => {
    assert.doesNotMatch(xml, /ExpectedFinish/);
  });

  test("an activity name of 120 characters exports in full and reads back unchanged", () => {
    const name = "N".repeat(120);
    const again = readBack(exported(load(`A1 "${name}" 1d\n`)));
    assert.equal(again.activities[0]?.name, name);
  });
});

test("a WBS node never comes before its parent, each level in the schedule's order; unnumbered siblings are numbered by code", () => {
  const xml = exported(
    load(`wbs B "Bee"
wbs B.X "Bee X"
wbs A "Ay"
wbs A.Y "Ay Y"
wbs A.Y.Z "Ay Y Z"

A1 "One" 1d
`),
  );
  assert.deepEqual(records(xml, "Project/WBS"), [
    "<WBS><Code>B</Code><Name>Bee</Name><ObjectId>3</ObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>20</SequenceNumber></WBS>",
    "<WBS><Code>A</Code><Name>Ay</Name><ObjectId>4</ObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>10</SequenceNumber></WBS>",
    "<WBS><Code>X</Code><Name>Bee X</Name><ObjectId>5</ObjectId><ParentObjectId>3</ParentObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>10</SequenceNumber></WBS>",
    "<WBS><Code>Y</Code><Name>Ay Y</Name><ObjectId>6</ObjectId><ParentObjectId>4</ParentObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>10</SequenceNumber></WBS>",
    "<WBS><Code>Z</Code><Name>Ay Y Z</Name><ObjectId>7</ObjectId><ParentObjectId>6</ParentObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>10</SequenceNumber></WBS>",
  ]);
});

describe("criterion 21: the code dictionary", () => {
  const PHASE = `code Phase
    secure yes
    value Site "Sitework"
    value Building
    value Closeout "Close out" color 9999ff
`;
  const AREA = `code Area
    max-length 9
    value "North Lot" "North parking lot"
    value Unused
`;
  const withCodes = (files: Readonly<Record<string, string>>) => load(`A1 "One" 1d\n    codes Phase=Site Area="North Lot"\n\nA2 "Two" 1d\n    codes Phase=Building\n`, files);

  test("every declared code type and value is written, used or not, in display order, inside the project for Project scope", () => {
    const xml = exported(withCodes({ "phase.cpm": PHASE, "area.cpm": AREA }));
    assert.deepEqual(records(xml, "ActivityCodeType"), []);
    assert.deepEqual(records(xml, "Project/ActivityCodeType"), [
      "<ActivityCodeType><IsSecureCode>0</IsSecureCode><Length>9</Length><Name>Area</Name><ObjectId>3</ObjectId><ProjectObjectId>1</ProjectObjectId><Scope>Project</Scope><SequenceNumber>10</SequenceNumber></ActivityCodeType>",
      "<ActivityCodeType><IsSecureCode>1</IsSecureCode><Name>Phase</Name><ObjectId>4</ObjectId><ProjectObjectId>1</ProjectObjectId><Scope>Project</Scope><SequenceNumber>20</SequenceNumber></ActivityCodeType>",
    ]);
    assert.deepEqual(records(xml, "Project/ActivityCode"), [
      "<ActivityCode><CodeTypeObjectId>3</CodeTypeObjectId><CodeValue>North Lot</CodeValue><Description>North parking lot</Description><ObjectId>5</ObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>10</SequenceNumber></ActivityCode>",
      "<ActivityCode><CodeTypeObjectId>3</CodeTypeObjectId><CodeValue>Unused</CodeValue><Description/><ObjectId>6</ObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>20</SequenceNumber></ActivityCode>",
      "<ActivityCode><CodeTypeObjectId>4</CodeTypeObjectId><CodeValue>Site</CodeValue><Description>Sitework</Description><ObjectId>7</ObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>10</SequenceNumber></ActivityCode>",
      "<ActivityCode><CodeTypeObjectId>4</CodeTypeObjectId><CodeValue>Building</CodeValue><Description/><ObjectId>8</ObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>20</SequenceNumber></ActivityCode>",
      "<ActivityCode><CodeTypeObjectId>4</CodeTypeObjectId><CodeValue>Closeout</CodeValue><Color>#9999ff</Color><Description>Close out</Description><ObjectId>9</ObjectId><ProjectObjectId>1</ProjectObjectId><SequenceNumber>30</SequenceNumber></ActivityCode>",
    ]);
    assert.equal(activity(xml, "A1").replace(/^.*?<Code>/, "<Code>"), "<Code><TypeObjectId>4</TypeObjectId><ValueObjectId>7</ValueObjectId></Code><Code><TypeObjectId>3</TypeObjectId><ValueObjectId>5</ValueObjectId></Code></Activity>");
  });

  test("a sort-order is written as it is; numbered values come in their order", () => {
    const xml = exported(withCodes({ "phase.cpm": "code Phase\n    sort-order 7\n    value Site sort-order 35\n    value Building sort-order 5\n", "area.cpm": 'code Area\n    sort-order 3\n    value "North Lot"\n' }));
    const sequence = (path: string, key: string) => records(xml, path).map((record) => [field(record, key), field(record, "SequenceNumber")]);
    assert.deepEqual(sequence("Project/ActivityCodeType", "Name"), [["Area", "3"], ["Phase", "7"]]);
    assert.deepEqual(sequence("Project/ActivityCode", "CodeValue"), [["North Lot", "10"], ["Building", "5"], ["Site", "35"]]);
  });

  const GLOBAL_PHASE = `code Phase
    scope global
    value Site "Sitework"
`;
  const globalSchedule = () => load(`A1 "One" 1d\n    codes Phase=Site\n`, { "phase.cpm": GLOBAL_PHASE });

  test("a Global code type and its values are written at the top, after the Global calendars, with no ProjectObjectId and no C1003", () => {
    const { xml, diagnostics } = exportP6Xml(globalSchedule());
    const top = parseXml(xml).children;
    assert.deepEqual(top.map((child) => child.name), ["ProjectList", "ActivityCodeType", "ActivityCode", "Project"]);
    assert.deepEqual(top.filter((child) => child.name.startsWith("ActivityCode")).map(compact), [
      "<ActivityCodeType><IsSecureCode>0</IsSecureCode><Name>Phase</Name><ObjectId>3</ObjectId><Scope>Global</Scope><SequenceNumber>10</SequenceNumber></ActivityCodeType>",
      "<ActivityCode><CodeTypeObjectId>3</CodeTypeObjectId><CodeValue>Site</CodeValue><Description>Sitework</Description><ObjectId>4</ObjectId><SequenceNumber>10</SequenceNumber></ActivityCode>",
    ]);
    assert.deepEqual([...records(xml, "Project/ActivityCodeType"), ...records(xml, "Project/ActivityCode")], []);
    assert.deepEqual(diagnostics.filter((d) => d.code === "C1003"), []);
  });

  test("criterion 25: an EPS code is written inside the project as Project scope with one C1003 at its code line, or at codes[i] built in code", () => {
    const { xml, diagnostics } = exportP6Xml(load(`A1 "One" 1d\n`, { "phase.cpm": "code Phase\n", "zone.cpm": "code Zone\n    scope eps\n" }));
    assert.deepEqual(records(xml, "Project/ActivityCodeType").map((record) => [field(record, "Name"), field(record, "Scope")]), [["Phase", "Project"], ["Zone", "Project"]]);
    assert.deepEqual(diagnostics.filter((d) => d.code === "C1003"), [
      { code: "C1003", severity: "warning", where: { file: "zone.cpm", line: 1 }, message: '"Zone" is an EPS code; the export writes it as a Project code' },
    ]);
    const { schedule } = readSchedule({ ...load(`A1 "One" 1d\n`), codes: [{ name: "Phase" }, { name: "Zone", scope: "eps" }] });
    assert.ok(schedule);
    assert.deepEqual(exportP6Xml(schedule).diagnostics.filter((d) => d.code === "C1003").map((d) => d.where), [{ path: "codes[1]" }]);
  });

  test("CPM-8's criterion 9: two code types with one name read back as C0514", () => {
    const xml = exported(withCodes({ "phase.cpm": PHASE, "area.cpm": AREA })).replace("<Name>Area</Name>", "<Name>Phase</Name>");
    assert.deepEqual(importP6Xml(xml).diagnostics.map((d) => d.code), ["C0514"]);
  });

  test("a schedule built in code that uses a code it doesn't declare is refused by name", () => {
    const { schedule } = readShape({ ...load(`A1 "One" 1d\n`), activities: [{ kind: "activity", id: "A1", name: "One", duration: 480, codes: [{ type: "Phase", value: "Site" }] }] });
    assert.ok(schedule);
    assert.throws(() => exportP6Xml(schedule), { message: "The schedule names a code it doesn't hold: Phase" });
  });
});

describe("sequence numbers count up by 10 within each group", () => {
  const sequenceBy = (xml: string, path: string, key: string) => records(xml, path).map((record) => [field(record, key), field(record, "SequenceNumber")]);

  test("unnumbered WBS siblings under each parent, top-level nodes as one group, in display order", () => {
    const xml = exported(
      load(`wbs P "Pe"
wbs Q "Queue"
wbs Q.C "Queue C"
wbs Q.A "Queue A"
wbs Q.B "Queue B"
wbs R "Are"

A1 "One" 1d
`),
    );
    assert.deepEqual(sequenceBy(xml, "Project/WBS", "Code"), [
      ["P", "10"],
      ["Q", "20"],
      ["R", "30"],
      ["C", "30"],
      ["A", "10"],
      ["B", "20"],
    ]);
  });

  test("criterion 21: siblings written SITE then BLDG get BLDG 10 and SITE 20; a node's own sort-order is written as it is", () => {
    const xml = exported(
      load(`wbs SITE "Sitework"
wbs BLDG "Building"
wbs SITE.UTIL "Utilities" sort-order 35
wbs SITE.PAVE "Paving" sort-order 5
wbs SITE.FENCE "Fencing" sort-order 35

A1 "One" 1d
`),
    );
    assert.deepEqual(sequenceBy(xml, "Project/WBS", "Code"), [
      ["SITE", "20"],
      ["BLDG", "10"],
      ["UTIL", "35"],
      ["PAVE", "5"],
      ["FENCE", "35"],
    ]);
  });

  test("unnumbered code types by name, and each type's unnumbered values in the order written, starting again at 10", () => {
    const xml = exported(load(`A1 "One" 1d\n`, { "phase.cpm": "code Phase\n    value Site\n    value Building\n    value Closeout\n", "area.cpm": "code Area\n    value North\n" }));
    assert.deepEqual(sequenceBy(xml, "Project/ActivityCodeType", "Name"), [
      ["Area", "10"],
      ["Phase", "20"],
    ]);
    assert.deepEqual(sequenceBy(xml, "Project/ActivityCode", "CodeValue"), [
      ["North", "10"],
      ["Site", "10"],
      ["Building", "20"],
      ["Closeout", "30"],
    ]);
  });

  test("LANGUAGE.md's samples", () => {
    const xml = exported(languageSchedule());
    assert.deepEqual(sequenceBy(xml, "Project/WBS", "Code"), [
      ["SITE", "20"],
      ["BLDG A", "10"],
      ["UTIL", "10"],
      ["FDN", "10"],
    ]);
    assert.deepEqual(sequenceBy(xml, "Project/ActivityCodeType", "Name"), [
      ["Area", "10"],
      ["Phase", "20"],
    ]);
    assert.deepEqual(sequenceBy(xml, "Project/ActivityCode", "CodeValue"), [
      ["North Lot", "10"],
      ["Site", "10"],
    ]);
  });
});

describe("defaults are written, not assumed", () => {
  test("an activity with no calendar points at the project's default, the second of two calendars", () => {
    const schedule = loadCpm({
      "project.cpm": PROJECT.replace("calendar std", "calendar six"),
      "std.cpm": STANDARD,
      "six.cpm": `calendar six "Six Day"\n    hours-per-day 8\n    mon-sat 07:00-11:00 12:00-16:00\n`,
      "activities.cpm": `A1 "One" 1d\n`,
    });
    const xml = exported(schedule);
    assert.equal(field(records(xml, "Project/Calendar")[1] ?? "", "Name"), "Six Day");
    assert.equal(field(activity(xml, "A1"), "CalendarObjectId"), "3");
    assert.equal(field(at(parseXml(xml), "Project").map(compact)[0] ?? "", "ActivityDefaultCalendarObjectId"), "3");
    assert.equal(readBack(xml).activities[0]?.calendar, readBack(xml).project.calendar);
  });

  test("every project option set away from the fixtures' values is written and read back", () => {
    const schedule = loadCpm({
      "project.cpm": `project "Test"
    id T1
    start 2027-01-04
    data-date 2027-03-01
    calendar std
    finish-by 2027-12-17
    out-of-sequence retained-logic
    lag-calendar successor
    ss-lag-from actual-start
    total-float start
    critical float-at-most 2d
    open-ends-critical no
    wbs-separator -
`,
      "std.cpm": STANDARD,
      "activities.cpm": `A1 "One" 1d\n`,
    });
    const xml = exported(schedule);
    assert.equal(
      at(parseXml(xml), "Project")
        .map(compact)[0]
        ?.replace(/<Calendar>.*$/, ""),
      "<Project>" +
        "<ActivityDefaultCalendarObjectId>2</ActivityDefaultCalendarObjectId>" +
        "<ComputeTotalFloatType>Start Float = Late Start - Early Start</ComputeTotalFloatType>" +
        "<CriticalActivityFloatLimit>16</CriticalActivityFloatLimit>" +
        "<CriticalActivityPathType>Critical Float</CriticalActivityPathType>" +
        "<DataDate>2027-03-01T00:00:00</DataDate>" +
        "<Id>T1</Id>" +
        "<MakeOpenEndedActivitiesCritical>0</MakeOpenEndedActivitiesCritical>" +
        "<MustFinishByDate>2027-12-17T16:00:00</MustFinishByDate>" +
        "<Name>Test</Name>" +
        "<ObjectId>1</ObjectId>" +
        "<OutOfSequenceScheduleType>Retained Logic</OutOfSequenceScheduleType>" +
        "<PlannedStartDate>2027-01-04T00:00:00</PlannedStartDate>" +
        "<RelationshipLagCalendar>Successor Activity Calendar</RelationshipLagCalendar>" +
        "<StartToStartLagCalculationType>0</StartToStartLagCalculationType>" +
        "<WBSCodeSeparator>-</WBSCodeSeparator>",
    );
    const { source: _source, calendar: _written, ...written } = schedule.project;
    const { calendar: _read, ...read } = readBack(xml).project;
    assert.deepEqual(read, written);
  });
});

describe("codes at P6's limits", () => {
  test("a code type of 40 characters and a value of 60 export", () => {
    const schedule = load(`A1 "One" 1d\n    codes ${"T".repeat(40)}=${"V".repeat(60)}\n`, { "code.cpm": `code ${"T".repeat(40)}\n    value ${"V".repeat(60)}\n` });
    assert.ok(exportP6Xml(schedule).xml.includes(`<CodeValue>${"V".repeat(60)}</CodeValue>`));
  });
});

describe("C1002: a schedule option P6 Professional ignores", () => {
  const AT_P6_PROFESSIONAL = { "out-of-sequence": "retained-logic", "lag-calendar": "predecessor" };
  const warningsFor = (options: Readonly<Record<string, string>>) => {
    const lines = Object.entries({ ...AT_P6_PROFESSIONAL, ...options }).map(([keyword, value]) => `    ${keyword} ${value}\n`);
    const project = `project "Test"\n    id T1\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar std\n${lines.join("")}`;
    const { xml, diagnostics } = exportP6Xml(loadCpm({ "project.cpm": project, "std.cpm": STANDARD, "activities.cpm": `A1 "One" 1d\n` }));
    assert.ok(xml);
    return diagnostics;
  };
  const c1002 = (message: string) => ({ code: "C1002", severity: "warning", where: { file: "project.cpm", line: 1 }, message });
  const ignores = (what: string, uses: string, value: string) =>
    `P6 Professional ignores ${what} and uses ${uses}; after import, set ${value} in Schedule Options`;
  const OUT_OF_SEQUENCE = ignores("the out-of-sequence setting", "Retained Logic", "Progress Override");
  const LAG_CALENDAR = ignores("the lag calendar", "Predecessor Activity Calendar", "Successor Activity Calendar");
  const SS_LAG_FROM = ignores("where start-to-start lags start", "Early Start", "Actual Start");
  const TOTAL_FLOAT = ignores("how total float is computed", "Finish Float", "Start Float = Late Start - Early Start");
  const LONGEST_PATH = ignores("the critical activity rule", "Total Float less than or equal to 0h", "Longest Path");
  const OPEN_ENDS = "P6 Professional ignores Make open-ended activities critical and leaves it off; after import, turn it on in Schedule Options";

  test("a schedule at all six of P6 Professional's values gives none", () => {
    assert.deepEqual(warningsFor({}), []);
  });

  test("each option away from P6 Professional's value gives one warning at the project line, and the XML", () => {
    const cases: [Record<string, string>, string][] = [
      [{ "out-of-sequence": "progress-override" }, OUT_OF_SEQUENCE],
      [{ "lag-calendar": "successor" }, LAG_CALENDAR],
      [{ "ss-lag-from": "actual-start" }, SS_LAG_FROM],
      [{ "total-float": "start" }, TOTAL_FLOAT],
      [{ critical: "longest-path" }, LONGEST_PATH],
      [{ critical: "float-at-most 30m" }, ignores("the critical activity rule", "Total Float less than or equal to 0h", "Total Float less than or equal to 0.5h")],
      [{ "open-ends-critical": "yes" }, OPEN_ENDS],
    ];
    for (const [options, message] of cases) assert.deepEqual(warningsFor(options), [c1002(message)], JSON.stringify(options));
  });

  test("all six away give six warnings, in the order of P6's Schedule Options", () => {
    const allAway = {
      "open-ends-critical": "yes",
      critical: "longest-path",
      "total-float": "start",
      "ss-lag-from": "actual-start",
      "lag-calendar": "successor",
      "out-of-sequence": "progress-override",
    };
    assert.deepEqual(warningsFor(allAway), [OUT_OF_SEQUENCE, LAG_CALENDAR, SS_LAG_FROM, TOTAL_FLOAT, LONGEST_PATH, OPEN_ENDS].map(c1002));
  });

  test("a schedule built in code gets its warnings at project", () => {
    const { schedule } = readSchedule({
      project: { name: "Test", id: "T1", start: "2027-01-04T07:00", dataDate: "2027-01-04T07:00", calendar: "std", options: { outOfSequence: "progress-override" } },
      calendars: [{ id: "std", name: "Standard", hoursPerDay: 8, week: { mon: [{ start: "07:00", end: "15:00" }] } }],
      activities: [{ kind: "activity", id: "A1", name: "One", duration: 480 }],
    });
    assert.ok(schedule);
    assert.deepEqual(
      exportP6Xml(schedule).diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.where]),
      [
        ["C1002", { path: "project" }],
        ["C1002", { path: "project" }],
      ],
    );
  });
});

describe("characters XML treats in its own way, in a name", () => {
  const everyNameHolding = (character: string): Schedule => {
    const name = (text: string) => `${text}${character}${text}`;
    const { schedule, diagnostics } = readSchedule({
      ...load(""),
      project: { ...load("").project, name: name("Clinic"), source: undefined },
      calendars: load("").calendars.map((calendar) => ({ ...calendar, name: name("Standard"), source: undefined })),
      codes: [{ name: name("Phase"), values: [{ value: name("Site"), description: name("Sitework") }] }],
      wbs: [{ path: [name("A")], name: name("Area") }, { path: [name("A"), name("B")], name: name("Bay") }],
      activities: [{ kind: "activity", id: "A1", name: name("Pour"), duration: 480, wbs: [name("A"), name("B")], codes: [{ type: name("Phase"), value: name("Site") }] }],
    });
    assert.deepEqual(diagnostics, []);
    assert.ok(schedule);
    return schedule;
  };

  const namesIn = (schedule: Schedule) => ({
    project: schedule.project.name,
    calendars: schedule.calendars.map((calendar) => calendar.name),
    codes: schedule.codes.map((code) => [code.name, code.values.map(({ value, description }) => [value, description])]),
    wbs: schedule.wbs.map((node) => [node.path, node.name]),
    activities: schedule.activities.map((activity) => [activity.name, activity.wbs, activity.codes]),
  });

  const codePoint = (character: string) => `U+${character.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}`;
  const characters = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i));
  const XML_HOLDS = ["\t", "\n", "\r"];
  const xmlCannotHold = [...characters(0x00, 0x1f).filter((character) => !XML_HOLDS.includes(character)), "\uD800", "\uDBFF", "\uDC00", "\uDFFF", "\uFFFE", "\uFFFF"];
  const c1004 = (diagnostics: readonly { code: string }[]) => diagnostics.filter(({ code }) => code === "C1004");

  for (const [what, character] of [...XML_HOLDS, "\r\n", "\r\r", "\n\r", ...characters(0x7f, 0x9f), "\u2028", "\uD7FF", "\uE000", "\uFFFD", "\u{10000}", "\u{10FFFF}"].map(
    (text) => [[...text].map(codePoint).join(" "), text] as const,
  )) {
    test(`${what} comes back from P6 XML as it was, with no warning`, () => {
      const schedule = everyNameHolding(character);
      const { xml, diagnostics } = exportP6Xml(schedule);
      assert.deepEqual(c1004(diagnostics), []);
      assert.deepEqual(namesIn(readBack(xml)), namesIn(schedule));
    });
  }

  for (const character of xmlCannotHold) {
    test(`${codePoint(character)} is written as \uFFFD, and each name that holds it is reported once`, () => {
      const { xml, diagnostics } = exportP6Xml(everyNameHolding(character));
      assert.deepEqual(namesIn(readBack(xml)), namesIn(everyNameHolding("\uFFFD")));
      const warning = (path: string, what: string, text: string) => ({
        code: "C1004",
        severity: "warning",
        where: { path },
        message: `The ${what} holds ${codePoint(character)}, which P6 XML can't hold; the export writes "${text}\uFFFD${text}"`,
      });
      assert.deepEqual(c1004(diagnostics), [
        warning("project.name", "project name", "Clinic"),
        warning("calendars[0].name", "calendar name", "Standard"),
        warning("codes[0].name", "code name", "Phase"),
        warning("codes[0].values[0].value", "code value", "Site"),
        warning("codes[0].values[0].description", "code description", "Sitework"),
        warning("wbs[0].path[0]", "WBS code", "A"),
        warning("wbs[0].name", "WBS name", "Area"),
        warning("wbs[1].path[1]", "WBS code", "B"),
        warning("wbs[1].name", "WBS name", "Bay"),
        warning("activities[0].name", "activity name", "Pour"),
      ]);
    });
  }

  test("a project ID and a WBS separator P6 XML can't hold are reported too", () => {
    const schedule = load("");
    const { schedule: odd } = readSchedule({ ...schedule, project: { ...schedule.project, id: "T\u00011", wbsSeparator: "\u0002" } });
    assert.ok(odd);
    const { xml, diagnostics } = exportP6Xml(odd);
    const where = { file: "project.cpm", line: 1 };
    assert.deepEqual(c1004(diagnostics), [
      { code: "C1004", severity: "warning", where, message: 'The project ID holds U+0001, which P6 XML can\'t hold; the export writes "T\uFFFD1"' },
      { code: "C1004", severity: "warning", where, message: 'The WBS separator holds U+0002, which P6 XML can\'t hold; the export writes "\uFFFD"' },
    ]);
    const { project } = readBack(xml);
    assert.deepEqual([project.id, project.wbsSeparator], ["T\uFFFD1", "\uFFFD"]);
  });

  test("a name with several such characters is reported once, naming each character once", () => {
    const { schedule } = readSchedule({ ...load(""), activities: [{ kind: "milestone", edge: "start", id: "M1", name: "\u0001Start\u0002\u0001" }] });
    assert.ok(schedule);
    assert.deepEqual(
      c1004(exportP6Xml(schedule).diagnostics).map((diagnostic) => ("message" in diagnostic ? diagnostic.message : undefined)),
      ['The activity name holds U+0001 and U+0002, which P6 XML can\'t hold; the export writes "\uFFFDStart\uFFFD\uFFFD"'],
    );
  });

  test("an activity on a WBS code holding character 0 stays on it, with a WBS path that spells the same in the schedule", () => {
    const { schedule } = readSchedule({
      ...load(""),
      wbs: [
        { path: ["A\u0000B"], name: "One" },
        { path: ["A\u0000B", "C"], name: "Under one" },
        { path: ["A"], name: "Two" },
        { path: ["A", "B"], name: "Three" },
        { path: ["A", "B", "C"], name: "Under three" },
      ],
      activities: [["A\u0000B"], ["A\u0000B", "C"], ["A", "B"], ["A", "B", "C"]].map((wbs, i) => ({ kind: "activity", id: `A${i + 1}`, name: "Pour", duration: 480, wbs })),
    });
    assert.ok(schedule);
    const again = readBack(exportP6Xml(schedule).xml);
    assert.deepEqual(
      again.activities.map(({ wbs }) => wbs),
      [["A\uFFFDB"], ["A\uFFFDB", "C"], ["A", "B"], ["A", "B", "C"]],
    );
    assert.deepEqual(new Map(again.wbs.map(({ path, name, sortOrder }) => [name, { path, sortOrder }])), new Map([
      ["One", { path: ["A\uFFFDB"], sortOrder: 20 }],
      ["Two", { path: ["A"], sortOrder: 10 }],
      ["Three", { path: ["A", "B"], sortOrder: 10 }],
      ["Under one", { path: ["A\uFFFDB", "C"], sortOrder: 10 }],
      ["Under three", { path: ["A", "B", "C"], sortOrder: 10 }],
    ]));
  });

  test("an activity keeps its code value when a code or value holding character 0 spells the same as another", () => {
    const { schedule } = readSchedule({
      ...load(""),
      codes: [
        { name: "A", values: [{ value: "B\u0000C", description: "One" }] },
        { name: "A\u0000B", values: [{ value: "C", description: "Two" }] },
      ],
      activities: [
        { kind: "activity", id: "A1", name: "Pour", duration: 480, codes: [{ type: "A", value: "B\u0000C" }] },
        { kind: "activity", id: "A2", name: "Cure", duration: 480, codes: [{ type: "A\u0000B", value: "C" }] },
      ],
    });
    assert.ok(schedule);
    assert.deepEqual(
      readBack(exportP6Xml(schedule).xml).activities.map(({ codes }) => codes),
      [[{ type: "A", value: "B\uFFFDC" }], [{ type: "A\uFFFDB", value: "C" }]],
    );
  });
});
