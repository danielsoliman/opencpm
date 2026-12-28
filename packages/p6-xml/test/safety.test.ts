import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { anonymize, forbiddenWords, selectOriginals } from "../testkit/anonymize.ts";
import { importP6Xml } from "../src/read.ts";
import { describeProblem, readForbiddenList, repoFileText, scanForForbiddenWords, wordProblems } from "../testkit/safety.ts";
import { clinicFromP6Xml } from "./fixtures.ts";

const FORBIDDEN = ["HVMC", "Harbor", "Okafor"];
const PROJECT_ID = "4471";
const PLANTED_OWNER = ["Zebulon"];

const ORIGINAL = `<?xml version="1.0" encoding="UTF-8"?><APIBusinessObjects xmlns="http://xmlns.oracle.com/Primavera/P6/V18.8.1/API/BusinessObjects">
  <ProjectList><Project ObjectId="888"><Id>4471</Id><Name><![CDATA[Harbor View Medical Center Tower]]></Name></Project></ProjectList>
  <Currency><Symbol>$</Symbol></Currency>
  <ActivityCodeType><Name>Area</Name><ObjectId>71</ObjectId><Scope>Global</Scope></ActivityCodeType>
  <ActivityCode><CodeTypeObjectId>71</CodeTypeObjectId><CodeValue>hvmc North</CodeValue><Description>Harbor north wing</Description><ObjectId>710</ObjectId></ActivityCode>
  <Calendar>
    <HoursPerDay>8.0</HoursPerDay><Name>HVMC 5 Day</Name><ObjectId>5</ObjectId><Type>Global</Type>
    <StandardWorkWeek>
      <StandardWorkHours><DayOfWeek>Monday</DayOfWeek><WorkTime><Start>08:00:00</Start><Finish>15:59:00</Finish></WorkTime></StandardWorkHours>
      <StandardWorkHours><DayOfWeek>Saturday</DayOfWeek><WorkTime/></StandardWorkHours>
    </StandardWorkWeek>
    <HolidayOrExceptions><HolidayOrException><Date>2027-05-31T00:00:00</Date><WorkTime/></HolidayOrException></HolidayOrExceptions>
  </Calendar>
  <Project>
    <ActivityDefaultCalendarObjectId>5</ActivityDefaultCalendarObjectId>
    <ComputeTotalFloatType>Finish Float = Late Finish - Early Finish</ComputeTotalFloatType>
    <CriticalActivityFloatLimit>80.0</CriticalActivityFloatLimit>
    <CriticalActivityPathType>Critical Float</CriticalActivityPathType>
    <DataDate>2027-03-01T00:00:00</DataDate>
    <Id>4471</Id>
    <MakeOpenEndedActivitiesCritical>1</MakeOpenEndedActivitiesCritical>
    <Name>Harbor View Medical Center Tower</Name>
    <ObjectId>888</ObjectId>
    <OutOfSequenceScheduleType>Progress Override</OutOfSequenceScheduleType>
    <PlannedStartDate>2027-01-04T00:00:00</PlannedStartDate>
    <RelationshipLagCalendar>Predecessor Activity Calendar</RelationshipLagCalendar>
    <StartToStartLagCalculationType>1</StartToStartLagCalculationType>
    <UseExpectedFinishDates>1</UseExpectedFinishDates>
    <UDF><TextValue>Okafor approved</TextValue><TypeObjectId>3</TypeObjectId></UDF>
    <Activity>
      <ActualDuration>0.0</ActualDuration>
      <AtCompletionDuration>16.0</AtCompletionDuration>
      <CalendarObjectId>5</CalendarObjectId>
      <Code><TypeObjectId>71</TypeObjectId><ValueObjectId>710</ValueObjectId></Code>
      <EarlyFinishDate>2027-03-02T16:00:00</EarlyFinishDate>
      <EarlyStartDate>2027-03-01T08:00:00</EarlyStartDate>
      <Id>HVMC-4471-100</Id>
      <Name>Harbor View Medical Center Tower: mobilize, per Okafor</Name>
      <ObjectId>3001</ObjectId>
      <PlannedDuration>16.0</PlannedDuration>
      <PrimaryConstraintType/>
      <RemainingDuration>16.0</RemainingDuration>
      <SecondaryConstraintType/>
      <Status>Not Started</Status>
      <Type>Task Dependent</Type>
      <WBSObjectId>100</WBSObjectId>
    </Activity>
    <Activity>
      <CalendarObjectId>5</CalendarObjectId>
      <Id>A200</Id>
      <Name>Pour &amp; finish &lt;slab&gt;</Name>
      <ObjectId>3002</ObjectId>
      <PlannedDuration>8.0</PlannedDuration>
      <PrimaryConstraintType/>
      <RemainingDuration>8.0</RemainingDuration>
      <SecondaryConstraintType/>
      <Status>Not Started</Status>
      <Type>Task Dependent</Type>
      <WBSObjectId>101</WBSObjectId>
    </Activity>
    <Relationship><Lag>8.0</Lag><ObjectId>5001</ObjectId><PredecessorActivityObjectId>3001</PredecessorActivityObjectId><PredecessorProjectObjectId>888</PredecessorProjectObjectId><SuccessorActivityObjectId>3002</SuccessorActivityObjectId><SuccessorProjectObjectId>888</SuccessorProjectObjectId><Type>Finish to Start</Type></Relationship>
    <WBS><Code>4471-BLDG</Code><Name>Harbor tower</Name><ObjectId>100</ObjectId><ProjectObjectId>888</ProjectObjectId><SequenceNumber>1</SequenceNumber></WBS>
    <WBS><Code>FDN</Code><Name>Foundations</Name><ObjectId>101</ObjectId><ParentObjectId>100</ParentObjectId><ProjectObjectId>888</ProjectObjectId><SequenceNumber>2</SequenceNumber></WBS>
  </Project>
  <Resource><Name>Okafor Concrete</Name><ObjectId>12</ObjectId></Resource>
</APIBusinessObjects>`;

const fixture = anonymize(ORIGINAL, 3, FORBIDDEN);

function scheduleOf(xml: string) {
  const { read } = importP6Xml(xml);
  assert.ok(read);
  return read.schedule;
}

describe("the anonymizer", () => {
  test("replaces forbidden words and the project's name and ID by substring, ignoring case", () => {
    const schedule = scheduleOf(fixture.xml);
    const [first, second] = schedule.activities;
    assert.equal(schedule.project.name, "Project 03");
    assert.equal(first?.id, "Name01-P03-100");
    assert.equal(first?.name, "Project 03: mobilize, per Name03");
    assert.deepEqual(first?.codes, [{ type: "Area", value: "Name01 North" }]);
    assert.equal(schedule.calendars[0]?.name, "Name01 5 Day");
    assert.deepEqual(
      schedule.wbs.map((node) => [node.path, node.name]),
      [
        [["P03-BLDG"], "Name02 tower"],
        [["P03-BLDG", "FDN"], "Foundations"],
      ],
    );
    assert.equal(second?.name, "Pour & finish <slab>");
  });

  test("rewrites a calendar, code type and code value stored inside the project", () => {
    const inProject =
      "<Calendar><HoursPerDay>8.0</HoursPerDay><Name>Okafor 6 Day</Name><ObjectId>6</ObjectId><ProjectObjectId>888</ProjectObjectId></Calendar>" +
      "<ActivityCodeType><Name>Harbor Phase</Name><ObjectId>81</ObjectId><ProjectObjectId>888</ProjectObjectId><Scope>Project</Scope></ActivityCodeType>" +
      "<ActivityCode><CodeTypeObjectId>81</CodeTypeObjectId><CodeValue>HVMC Site</CodeValue><ObjectId>810</ObjectId><ProjectObjectId>888</ProjectObjectId></ActivityCode>";
    const original = ORIGINAL.replace("<Project>\n", `<Project>\n${inProject}`).replace(
      "<Code><TypeObjectId>71</TypeObjectId>",
      "<Code><TypeObjectId>81</TypeObjectId><ValueObjectId>810</ValueObjectId></Code><Code><TypeObjectId>71</TypeObjectId>",
    );
    const anonymized = anonymize(original, 3, FORBIDDEN).xml;
    assert.deepEqual(scanForForbiddenWords(anonymized, FORBIDDEN, []), []);
    const schedule = scheduleOf(anonymized);
    assert.equal(schedule.calendars[1]?.name, "Name03 6 Day");
    assert.deepEqual(schedule.activities[0]?.codes, [
      { type: "Name02 Phase", value: "Name01 Site" },
      { type: "Area", value: "Name01 North" },
    ]);
  });

  test("criterion 20: rewrites a code value's description, inside the project too", () => {
    const [area] = scheduleOf(fixture.xml).codes;
    assert.deepEqual(area?.values.map(({ value, description }) => [value, description]), [["Name01 North", "Name02 north wing"]]);
    const inProject = ORIGINAL.replace("<Project>\n", "<Project>\n<ActivityCodeType><Name>Phase</Name><ObjectId>81</ObjectId><ProjectObjectId>888</ProjectObjectId><Scope>Project</Scope></ActivityCodeType><ActivityCode><CodeTypeObjectId>81</CodeTypeObjectId><CodeValue>S</CodeValue><Description>Okafor site</Description><ObjectId>810</ObjectId><ProjectObjectId>888</ProjectObjectId></ActivityCode>");
    const anonymized = anonymize(inProject, 3, FORBIDDEN).xml;
    assert.deepEqual(scanForForbiddenWords(anonymized, FORBIDDEN, []), []);
    assert.equal(scheduleOf(anonymized).codes.find((code) => code.name === "Phase")?.values[0]?.description, "Name03 site");
  });

  test("cuts a code type name to 40 characters, a description to 120, and a value to its type's Length or 60, so the fixture loads", () => {
    const long = (word: string, length: number) => `HVMC ${word.repeat(length)}`;
    const original = ORIGINAL.replace("<Name>Area</Name>", `<Name>${long("t", 35)}</Name><Length>12</Length>`)
      .replace("<CodeValue>hvmc North</CodeValue>", "<CodeValue>hvmc Northwest</CodeValue>")
      .replace("<Description>Harbor north wing</Description>", `<Description>${long("d", 115)}</Description>`);
    const [code] = scheduleOf(anonymize(original, 3, FORBIDDEN).xml).codes;
    assert.equal(code?.name, `Name01 ${"t".repeat(33)}`);
    assert.deepEqual(code?.values.map(({ value, description }) => [value, description]), [["Name01 North", `Name01 ${"d".repeat(113)}`]]);
  });

  test("cuts an activity name to P6's 120 characters, dropping spaces left at the end, so the fixture loads", () => {
    const nameAfter = (name: string) => scheduleOf(anonymize(ORIGINAL.replace("Pour &amp; finish &lt;slab&gt;", name), 3, FORBIDDEN).xml).activities[1]?.name;
    const long = `Pour footings ${"x".repeat(134)}`;
    assert.equal(nameAfter(long), long.slice(0, 120));
    assert.equal(nameAfter(`${"x".repeat(119)} ${"y".repeat(28)}`), "x".repeat(119));
  });

  test("the same word gets the same number in every fixture, from the list's order", () => {
    const other = scheduleOf(anonymize(ORIGINAL.replaceAll("HVMC", "Okafor"), 7, FORBIDDEN).xml);
    assert.equal(other.activities[0]?.id, "Name03-P07-100");
    assert.equal(other.calendars[0]?.name, "Name03 5 Day");
  });

  test("never touches a date, a number or an ObjectId", () => {
    const before = importP6Xml(ORIGINAL).read;
    const after = importP6Xml(fixture.xml).read;
    assert.ok(before && after);
    assert.deepEqual([...after.activities.values()], [...before.activities.values()]);
    assert.deepEqual(after.schedule.calendars[0]?.week, before.schedule.calendars[0]?.week);
    assert.deepEqual(after.schedule.calendars[0]?.exceptions, before.schedule.calendars[0]?.exceptions);
    assert.deepEqual(
      after.schedule.activities.map((a) => [a.kind, "duration" in a ? a.duration : 0, a.predecessors.map((p) => [p.type, p.lag])]),
      before.schedule.activities.map((a) => [a.kind, "duration" in a ? a.duration : 0, a.predecessors.map((p) => [p.type, p.lag])]),
    );
    assert.deepEqual(after.schedule.project.options, before.schedule.project.options);
  });

  test("keeps only the elements the reader reads", () => {
    assert.doesNotMatch(fixture.xml, /Currency|Resource|UDF|ProjectList|ActualDuration|xmlns/);
    assert.match(fixture.xml, /<AtCompletionDuration>16\.0<\/AtCompletionDuration>/);
    assert.match(fixture.xml, /<WBS>.*<SequenceNumber>2<\/SequenceNumber>/s);
    assert.deepEqual(scanForForbiddenWords(fixture.xml, [], []), []);
  });

  test("writes the not-read report from the original, element paths and counts only", () => {
    assert.deepEqual(fixture.notRead, {
      Currency: 1,
      "Project/ObjectId": 1,
      "Project/UDF": 1,
      "Project/Activity/ActualDuration": 1,
      "Project/Relationship/ObjectId": 1,
      "Project/Relationship/PredecessorProjectObjectId": 1,
      "Project/Relationship/SuccessorProjectObjectId": 1,
      "Project/WBS/ProjectObjectId": 2,
      ProjectList: 1,
      Resource: 1,
    });
  });

  test("gives the same bytes for the same inputs", () => {
    assert.equal(anonymize(ORIGINAL, 3, FORBIDDEN).xml, fixture.xml);
  });

  test("the list ignores blank lines and # lines", () => {
    assert.deepEqual(forbiddenWords("# clients\nHVMC\n\n  Harbor  \n#people\nOkafor\n"), FORBIDDEN);
  });
});

describe("the safety check", () => {
  test("the anonymized fixture passes, with the project ID among the words", () => {
    assert.deepEqual(scanForForbiddenWords(fixture.xml, [...FORBIDDEN, PROJECT_ID], PLANTED_OWNER), []);
  });

  test("the original fails on its words and on the elements the reader skips", () => {
    const kinds = new Set(scanForForbiddenWords(ORIGINAL, [...FORBIDDEN, PROJECT_ID], PLANTED_OWNER).map((problem) => problem.kind));
    assert.deepEqual(kinds, new Set(["forbidden-word", "element-not-read"]));
  });

  test("a planted leftover word fails, wherever it sits", () => {
    const inName = fixture.xml.replace("<Name>Foundations</Name>", "<Name>Foundations, harbor side</Name>");
    assert.deepEqual(
      scanForForbiddenWords(inName, FORBIDDEN, []).map((p) => p.kind === "forbidden-word" && p.word),
      ["Harbor"],
    );
    const inDate = fixture.xml.replace("<DataDate>", "<DataDate>okafor");
    assert.deepEqual(
      scanForForbiddenWords(inDate, FORBIDDEN, []).map((p) => p.kind === "forbidden-word" && p.word),
      ["Okafor"],
    );
  });

  test("the owner's name fails, by substring and ignoring case", () => {
    const planted = fixture.xml.replace("<Name>Foundations</Name>", "<Name>Foundations by ZEBULONCO</Name>");
    assert.deepEqual(
      scanForForbiddenWords(planted, [], PLANTED_OWNER).map((p) => p.kind),
      ["owner-name"],
    );
  });

  test("an element the reader doesn't read fails", () => {
    const planted = fixture.xml.replace("<Activity>", "<Activity>\n      <Notes>anything</Notes>");
    assert.deepEqual(scanForForbiddenWords(planted, [], []), [{ kind: "element-not-read", path: "Project/Activity/Notes" }]);
  });
});

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const repoRoot = git("rev-parse", "--show-toplevel");

function withListPath<T>(path: string | undefined, run: () => T): T {
  const before = process.env.OPENCPM_FORBIDDEN_WORDS;
  if (path === undefined) delete process.env.OPENCPM_FORBIDDEN_WORDS;
  else process.env.OPENCPM_FORBIDDEN_WORDS = path;
  try {
    return run();
  } finally {
    if (before === undefined) delete process.env.OPENCPM_FORBIDDEN_WORDS;
    else process.env.OPENCPM_FORBIDDEN_WORDS = before;
  }
}

describe("finding the forbidden list", () => {
  const scratch = join(repoRoot, ".scratch", "p6-xml-test");
  mkdirSync(scratch, { recursive: true });

  test("OPENCPM_FORBIDDEN_WORDS names the list's path", () => {
    const path = join(scratch, "list.txt");
    writeFileSync(path, "# people\nOkafor\n\nHVMC\n");
    assert.deepEqual(
      withListPath(path, readForbiddenList),
      { kind: "found", words: ["Okafor", "HVMC"] },
    );
  });

  test("a set path with no file, or a file with no words, fails rather than skips", () => {
    assert.throws(() => withListPath(join(scratch, "missing.txt"), readForbiddenList), /doesn't exist/);
    const empty = join(scratch, "empty.txt");
    writeFileSync(empty, "# nothing yet\n\n");
    assert.throws(() => withListPath(empty, readForbiddenList), /holds no words/);
  });

  test("a problem is described by its list entry, never by the word", () => {
    const [problem] = wordProblems("north harbor wing", FORBIDDEN, []);
    assert.ok(problem);
    assert.equal(describeProblem(problem, FORBIDDEN), "list entry 2 at character 6");
  });
});

describe("choosing the originals", () => {
  test("AC 8: every .xml file in the folder and its subfolders that uses Progress Override or Retained Logic and has early dates, or remaining late ones as P6 Professional writes them, sorted by path", () => {
    const folder = join(repoRoot, ".scratch", "p6-xml-test", "originals");
    rmSync(folder, { recursive: true, force: true });
    const qualifies = "<OutOfSequenceScheduleType>Progress Override</OutOfSequenceScheduleType><EarlyStartDate>2027-03-01T08:00:00</EarlyStartDate>";
    const files: Record<string, string> = {
      "b.xml": qualifies,
      "a.xml": qualifies,
      "retained.xml": "<OutOfSequenceScheduleType>Retained Logic</OutOfSequenceScheduleType><EarlyStartDate>2027-03-01T08:00:00</EarlyStartDate>",
      "p6-professional.xml": "<OutOfSequenceScheduleType>Progress Override</OutOfSequenceScheduleType><RemainingLateStartDate>2027-03-01T08:00:00</RemainingLateStartDate>",
      "remaining-never-scheduled.xml": "<OutOfSequenceScheduleType>Progress Override</OutOfSequenceScheduleType><RemainingEarlyStartDate>2027-03-01T08:00:00</RemainingEarlyStartDate>",
      "retained-never-scheduled.xml": "<OutOfSequenceScheduleType>Retained Logic</OutOfSequenceScheduleType>",
      "actual-dates.xml": "<OutOfSequenceScheduleType>Actual Dates</OutOfSequenceScheduleType><EarlyStartDate>2027-03-01T08:00:00</EarlyStartDate>",
      "never-scheduled.xml": "<OutOfSequenceScheduleType>Progress Override</OutOfSequenceScheduleType>",
      ".hidden.xml": qualifies,
      "notes.txt": qualifies,
      "Site B/c.xml": qualifies,
      "Site B/deeper/d.xml": qualifies,
      ".cache/e.xml": qualifies,
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(folder, path, ".."), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    assert.deepEqual(
      selectOriginals(folder).map((path) => path.slice(folder.length + 1)),
      ["Site B/c.xml", "a.xml", "b.xml", "p6-professional.xml", "retained.xml"],
    );
  });
});

describe("the clinic as Primavera Cloud exported it", () => {
  test("holds only the elements the reader reads", () => {
    assert.deepEqual(scanForForbiddenWords(clinicFromP6Xml(), [], []), []);
  });
});

describe("the repo", () => {
  test("a list word inside a lockfile checksum isn't a hit, and one in a package name is", () => {
    const lockfile = [
      "  minimatch@11.0.13:",
      "    resolution: {integrity: sha512-TWcAQzxmh2ownNpGJH476QHAIPg4OOf==}",
      "",
      "  qzx-tools@1.0.0:",
      "    resolution: {integrity: sha512-x9Yq0w==}",
    ].join("\n");
    const text = repoFileText("pnpm-lock.yaml", new TextEncoder().encode(lockfile));
    const found = wordProblems(text, ["qzx"], []);
    assert.equal(found.length, 1);
    assert.ok(found.every((problem) => problem.kind === "forbidden-word" && text.slice(problem.at).startsWith("qzx-tools")));
  });

  test("no file holds a word from the forbidden list", (t) => {
    const list = readForbiddenList();
    if (list.kind === "absent") {
      t.skip(list.reason);
      return;
    }
    const files = git("-C", repoRoot, "ls-files", "--cached", "--others", "--exclude-standard", "-z")
      .split("\0")
      .filter((path) => path !== "" && existsSync(join(repoRoot, path)));
    const offenders = files.flatMap((path) => {
      const text = repoFileText(path, readFileSync(join(repoRoot, path)));
      const inName = wordProblems(path, list.words, []).map((problem) => `${path} (its name): ${describeProblem(problem, list.words)}`);
      const inText = wordProblems(text, list.words, []).map((problem) => `${path}: ${describeProblem(problem, list.words)}`);
      return [...inName, ...inText];
    });
    assert.deepEqual(offenders, []);
  });
});
