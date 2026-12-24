import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { codeOrder, parseProject, scheduleSchema, writeProject } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testkit";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { elementPaths, isKept } from "../src/fields.ts";
import { parseXml, type XmlElement } from "../src/read.ts";
import { describeProblem, ownerNames, readForbiddenList, scanForForbiddenWords } from "../testkit/safety.ts";
import { FIXTURES, fixtureXml, notReadReport, readFixture } from "./fixtures.ts";

test("AC 9: there are 18 fixtures, with the spec's activity counts", () => {
  assert.equal(FIXTURES.length, 18);
  const reads = FIXTURES.map(readFixture);
  const activities = reads.flatMap((read) => [...read.activities.values()]);
  assert.equal(activities.length, 15_867);
  assert.equal(activities.filter((activity) => activity.stored.earlyStart !== undefined).length, 13_195);
});

test("each fixture reads its project ID, P01 to P18", () => {
  assert.deepEqual(
    FIXTURES.map((name) => readFixture(name).schedule.project.id),
    FIXTURES.map((name) => name.toUpperCase()),
  );
});

test("AC 9: the fixtures hold 51 calendars, p01 to p11's 37 all global, and no not-read report holds a calendar's Type", () => {
  const scopesOf = (names: readonly string[]) => names.flatMap((name) => readFixture(name).schedule.calendars.map((calendar) => calendar.scope));
  assert.equal(scopesOf(FIXTURES).length, 51);
  const first11 = scopesOf(FIXTURES.slice(0, 11));
  assert.equal(first11.length, 37);
  assert.deepEqual(new Set(first11), new Set(["global"]));
  assert.deepEqual(
    FIXTURES.filter((name) => "Calendar/Type" in notReadReport(name) || "Project/Calendar/Type" in notReadReport(name)),
    [],
  );
});

test("p05's Level 8 pour E is written to activities/C1/T/SS/8/E/Level 8 Pour E.cpm", () => {
  const { schedule } = parseProject(writeProject(readFixture("p05").schedule));
  const node = schedule?.wbs.find((candidate) => candidate.path.join(".") === "C1.T.SS.8.E");
  assert.equal(node?.source?.file, "activities/C1/T/SS/8/E/Level 8 Pour E.cpm");
});

const childText = (element: XmlElement, name: string) => element.children.find((child) => child.name === name)?.text.trim();

function xmlWbs(name: string) {
  const project = parseXml(fixtureXml(name)).children.find((child) => child.name === "Project");
  assert.ok(project);
  return project.children
    .filter((child) => child.name === "WBS")
    .map((element) => ({
      objectId: childText(element, "ObjectId"),
      parent: childText(element, "ParentObjectId"),
      code: childText(element, "Code") ?? "",
      name: childText(element, "Name") ?? "",
      sequenceNumber: Number(childText(element, "SequenceNumber")),
    }));
}

function depthFirstBySequenceThenCode(nodes: ReturnType<typeof xmlWbs>): string[] {
  const ids = new Set(nodes.map((node) => node.objectId));
  const childrenOf = (parent: string | undefined) =>
    nodes
      .filter((node) => (parent === undefined ? node.parent === undefined || !ids.has(node.parent) : node.parent === parent))
      .sort((a, b) => a.sequenceNumber - b.sequenceNumber || codeOrder(a.code, b.code));
  const visit = (parent: string | undefined, depth: number): string[] =>
    childrenOf(parent).flatMap((node) => [`${depth} ${node.name}`, ...visit(node.objectId, depth + 1)]);
  return visit(undefined, 0);
}

describe("each fixture", () => {
  for (const name of FIXTURES) {
    test(`${name}: criterion 14, every WBS node's sort order is its SequenceNumber, and no not-read report holds one`, () => {
      const nodes = xmlWbs(name);
      assert.ok(nodes.every((node) => Number.isInteger(node.sequenceNumber)));
      assert.deepEqual(
        readFixture(name).schedule.wbs.map((node) => node.sortOrder),
        nodes.map((node) => node.sequenceNumber),
      );
      assert.equal("Project/WBS/SequenceNumber" in notReadReport(name), false);
    });

    test(`${name}: criterion 14, every code type and value in the XML is in the schedule, used or not, with its sort order, and no not-read report holds a code detail`, () => {
      const root = parseXml(fixtureXml(name));
      const project = root.children.find((child) => child.name === "Project");
      const inFile = (kind: string) => [...root.children, ...(project?.children ?? [])].filter((child) => child.name === kind);
      const { codes } = readFixture(name).schedule;
      assert.deepEqual(
        codes.map((code) => [code.name, code.sortOrder]),
        inFile("ActivityCodeType").map((type) => [childText(type, "Name"), childText(type, "SequenceNumber") === undefined ? undefined : Number(childText(type, "SequenceNumber"))]),
      );
      const nameOf = new Map(inFile("ActivityCodeType").map((type) => [childText(type, "ObjectId"), childText(type, "Name")]));
      const sorted = (rows: unknown[][]) => rows.map((row) => JSON.stringify(row)).sort();
      assert.deepEqual(
        sorted(codes.flatMap((code) => code.values.map((value) => [code.name, value.value, value.description, value.sortOrder]))),
        sorted(inFile("ActivityCode").map((value) => [nameOf.get(childText(value, "CodeTypeObjectId")), childText(value, "CodeValue"), childText(value, "Description") ?? "", Number(childText(value, "SequenceNumber"))])),
      );
      const details = ["Description", "SequenceNumber", "IsSecureCode", "Length", "Scope", "CodeTypeObjectId", "Color"];
      assert.deepEqual(Object.keys(notReadReport(name)).filter((path) => /ActivityCode/.test(path) && details.some((detail) => path.endsWith(`/${detail}`))), []);
    });

    test(`${name}: criterion 16, the calculated WBS is the XML's WBS depth first by SequenceNumber, then Code`, () => {
      const { schedule } = readFixture(name);
      const nameOf = new Map(schedule.wbs.map((node) => [JSON.stringify(node.path), node.name]));
      const calculated = calculate(schedule).wbs.map((rollup) => `${rollup.path.length - 1} ${nameOf.get(JSON.stringify(rollup.path))}`);
      assert.deepEqual(calculated, depthFirstBySequenceThenCode(xmlWbs(name)));
    });

    test(`${name} reads, turns into OpenCPM text and parses back to the same schedule`, () => {
      const { schedule } = readFixture(name);
      assert.ok(scheduleSchema.safeParse(schedule).success);
      const { schedule: again, diagnostics } = parseProject(writeProject(schedule));
      assert.deepEqual(diagnostics, []);
      assert.ok(again);
      assert.deepEqual(canonical(again), canonical(schedule));
    });

    test(`${name} writes one file per WBS node, inside the node's own folder under activities/, and activities/activities.cpm only for activities at the project root, every file and folder name at most 255 bytes`, () => {
      const files = writeProject(readFixture(name).schedule);
      const { schedule } = parseProject(files);
      assert.ok(schedule);
      const nodeFiles = schedule.wbs.map((node) => node.source?.file ?? "");
      const rootFile = schedule.activities.some((activity) => activity.wbs.length === 0) ? ["activities/activities.cpm"] : [];
      assert.equal(new Set(nodeFiles).size, schedule.wbs.length);
      assert.deepEqual(files.filter((file) => file.path.startsWith("activities/")).map((file) => file.path).sort(), [...nodeFiles, ...rootFile].sort());
      schedule.wbs.forEach((node, i) => assert.equal(nodeFiles[i]!.split("/").length, node.path.length + 2, nodeFiles[i]));
      for (const { path } of files) for (const name of path.split("/")) assert.ok(Buffer.byteLength(name) <= 255, path);
      assert.deepEqual(files.filter(({ path }) => path !== "project.cpm" && !path.startsWith("calendars/") && !path.startsWith("codes/") && !path.startsWith("activities/")), []);
    });

    test(`${name} holds no owner's name and no element the reader doesn't read`, () => {
      assert.deepEqual(scanForForbiddenWords(fixtureXml(name), [], ownerNames()), []);
    });

    test(`${name} holds no word from the forbidden list`, (t) => {
      const list = readForbiddenList();
      if (list.kind === "absent") {
        t.skip(list.reason);
        return;
      }
      const problems = scanForForbiddenWords(fixtureXml(name), list.words, []);
      assert.deepEqual(
        problems.map((problem) => describeProblem(problem, list.words)),
        [],
      );
    });

    test(`${name}'s not-read report names only elements the reader skips, none of them in the fixture`, () => {
      const report = notReadReport(name);
      const inFixture = elementPaths(parseXml(fixtureXml(name)));
      assert.ok(Object.keys(report).length > 0);
      for (const [path, count] of Object.entries(report)) {
        assert.equal(isKept(path), false, path);
        assert.equal(inFixture.has(path), false, path);
        assert.ok(Number.isInteger(count) && count > 0, path);
      }
    });
  }
});
