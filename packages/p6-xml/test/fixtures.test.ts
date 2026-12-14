import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseProject, scheduleSchema, writeProject } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testing";
import { elementPaths, isKept } from "../src/fields.ts";
import { parseXml } from "../src/read.ts";
import { checkFixture, describeProblem, ownerNames, readForbiddenList } from "../src/safety.ts";
import { FIXTURES, fixtureXml, notReadReport, readFixture } from "./fixtures.ts";

test("there are 11 fixtures, with the spec's activity counts", () => {
  assert.equal(FIXTURES.length, 11);
  const reads = FIXTURES.map(readFixture);
  const activities = reads.flatMap((read) => [...read.activities.values()]);
  assert.equal(activities.length, 10_519);
  assert.equal(activities.filter((activity) => activity.stored.earlyStart !== undefined).length, 7_848);
});

test("each fixture reads its project ID, P01 to P11", () => {
  assert.deepEqual(
    FIXTURES.map((name) => readFixture(name).schedule.project.id),
    FIXTURES.map((name) => name.toUpperCase()),
  );
});

test("the fixtures' 37 calendars all read as global, and no not-read report holds a calendar's Type", () => {
  const scopes = FIXTURES.flatMap((name) => readFixture(name).schedule.calendars.map((calendar) => calendar.scope));
  assert.equal(scopes.length, 37);
  assert.deepEqual(new Set(scopes), new Set(["global"]));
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

describe("each fixture", () => {
  for (const name of FIXTURES) {
    test(`${name} reads, turns into OpenCPM text and parses back to the same schedule`, () => {
      const { schedule } = readFixture(name);
      assert.ok(scheduleSchema.safeParse(schedule).success);
      const { schedule: again, diagnostics } = parseProject(writeProject(schedule));
      assert.deepEqual(diagnostics, []);
      assert.ok(again);
      assert.deepEqual(canonical(again), canonical(schedule));
    });

    test(`${name} writes one file per WBS node, inside the node's own folder under activities/, every path at most 100 characters`, () => {
      const files = writeProject(readFixture(name).schedule);
      const { schedule } = parseProject(files);
      assert.ok(schedule);
      const nodeFiles = schedule.wbs.map((node) => node.source?.file ?? "");
      assert.equal(new Set(nodeFiles).size, schedule.wbs.length);
      assert.deepEqual(files.filter((file) => file.path.startsWith("activities/")).map((file) => file.path).sort(), [...nodeFiles].sort());
      schedule.wbs.forEach((node, i) => assert.equal(nodeFiles[i]!.split("/").length, node.path.length + 2, nodeFiles[i]));
      for (const { path } of files) assert.ok(path.length <= 100, path);
      assert.deepEqual(files.filter(({ path }) => path !== "project.cpm" && !path.startsWith("calendars/") && !path.startsWith("activities/")), []);
    });

    test(`${name} holds no owner's name and no element the reader doesn't read`, () => {
      assert.deepEqual(checkFixture(fixtureXml(name), [], ownerNames()), []);
    });

    test(`${name} holds no word from the forbidden list`, (t) => {
      const list = readForbiddenList();
      if (list.kind === "absent") {
        t.skip(list.reason);
        return;
      }
      const problems = checkFixture(fixtureXml(name), list.words, []);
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
