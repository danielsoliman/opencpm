import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Schedule } from "@opencpm/lang";
import { elementPaths, isKept } from "../src/fields.ts";
import { NOT_READ_GROUPS } from "../src/notReadIssues.ts";
import { parseXml } from "../src/read.ts";
import { exportP6Xml } from "../src/write.ts";
import { clinicSchedule, FIXTURES, readFixture, languageSchedule } from "./fixtures.ts";

const named = NOT_READ_GROUPS.flatMap((group) => group.elements);

function unlisted(xml: string): string[] {
  return [...elementPaths(parseXml(xml))].filter((path) => !isKept(path) && !named.some((element) => path === element || path.startsWith(`${element}/`)));
}

function exported(schedule: Schedule): string {
  const { xml } = exportP6Xml(schedule);
  assert.ok(xml);
  return xml;
}

describe("every field the export writes is read back, or named in a not-read group", () => {
  const schedules: [string, () => Schedule][] = [
    ...FIXTURES.map((name): [string, () => Schedule] => [name, () => readFixture(name).schedule]),
    ["the clinic", clinicSchedule],
    ["LANGUAGE.md's samples", languageSchedule],
  ];
  for (const [name, load] of schedules) {
    test(name, () => assert.deepEqual(unlisted(exported(load())), []));
  }
});

test("a field no list names fails the guard", () => {
  const xml = exported(clinicSchedule()).replace("<Status>", "<StatusNote>late</StatusNote>\n      <Status>");
  assert.deepEqual(unlisted(xml), ["Project/Activity/StatusNote"]);
});
