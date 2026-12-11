import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "./helpers/project.ts";

const skill = readFileSync(join(import.meta.dirname, "..", "..", "..", "skills", "batten", "SKILL.md"), "utf8");

const samples = [...skill.matchAll(/^```batten\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
const inlineCode = [...skill.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? "");

const RETIRED = [/\bnote\b/, /\bsecondary-constraint\b/, /\bmandatory-start\b/, /\bmandatory-finish\b/, /\bworkweek\b/, /\bpredecessors\b/];

test("SKILL.md has batten samples for all three file kinds", () => {
  const kinds = samples.map((sample) => sample.trimStart().split(/\s/)[0]);
  assert.ok(kinds.includes("project"));
  assert.ok(kinds.includes("calendar"));
  assert.ok(kinds.some((kind) => kind !== "project" && kind !== "calendar"));
});

test("every batten code block in SKILL.md parses, together, as one project with no errors", () => {
  const files = Object.fromEntries(samples.map((sample, i) => [`skill-${i + 1}.batten`, sample]));
  const { schedule, diagnostics } = parse(files);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
});

test("SKILL.md's code uses no retired spelling", () => {
  const offenders = [...samples, ...inlineCode].filter((code) => RETIRED.some((retired) => retired.test(code)));
  assert.deepEqual(offenders, []);
});
