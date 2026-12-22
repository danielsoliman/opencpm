import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "./helpers/project.ts";

const language = readFileSync(join(import.meta.dirname, "..", "..", "..", "LANGUAGE.md"), "utf8");

const samples = [...language.matchAll(/^```cpm\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
const inlineCode = [...language.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? "");

const RETIRED = [/\bnote\b/, /\bsecondary-constraint\b/, /\bmandatory-start\b/, /\bmandatory-finish\b/, /\bworkweek\b/, /\bpredecessors\b/];

test("LANGUAGE.md has OpenCPM samples for all four file kinds", () => {
  const kinds = samples.map((sample) => sample.trimStart().split(/\s/)[0]);
  assert.ok(kinds.includes("project"));
  assert.ok(kinds.includes("calendar"));
  assert.ok(kinds.includes("code"));
  assert.ok(kinds.some((kind) => kind !== "project" && kind !== "calendar" && kind !== "code"));
});

test("LANGUAGE.md's samples declare Phase and Area, the codes its activity sample uses", () => {
  const { schedule } = parse(Object.fromEntries(samples.map((sample, i) => [`language-${i + 1}.cpm`, sample])));
  assert.deepEqual(
    schedule?.codes.map(({ name, values }) => [name, values.map(({ value, description, sortOrder }) => [value, description, sortOrder])]),
    [
      ["Phase", [["Site", "Sitework", 10]]],
      ["Area", [["North Lot", "North parking lot", 10]]],
    ],
  );
});

test("every OpenCPM code block in LANGUAGE.md parses, together, as one project with no errors", () => {
  const files = Object.fromEntries(samples.map((sample, i) => [`language-${i + 1}.cpm`, sample]));
  const { schedule, diagnostics } = parse(files);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
});

test("LANGUAGE.md's samples give a WBS node a sort-order", () => {
  const { schedule } = parse(Object.fromEntries(samples.map((sample, i) => [`language-${i + 1}.cpm`, sample])));
  assert.deepEqual(
    schedule?.wbs.filter((node) => node.sortOrder !== undefined).map((node) => [node.path.join("."), node.sortOrder]),
    [["SITE.UTIL", 10]],
  );
});

test("LANGUAGE.md's 5day sample is a Global calendar, and its 6day sample a project calendar", () => {
  const { schedule } = parse(Object.fromEntries(samples.map((sample, i) => [`language-${i + 1}.cpm`, sample])));
  const scopes = Object.fromEntries((schedule?.calendars ?? []).map((calendar) => [calendar.id, calendar.scope]));
  assert.deepEqual(scopes, { "5day": "global", "6day": "project" });
});

test("LANGUAGE.md's code uses no retired spelling", () => {
  const offenders = [...samples, ...inlineCode].filter((code) => RETIRED.some((retired) => retired.test(code)));
  assert.deepEqual(offenders, []);
});
