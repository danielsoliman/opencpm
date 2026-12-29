import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { calculate } from "./helpers/calculate.ts";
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

test("LANGUAGE.md's samples with an expected finish finish on it, with no warning about the date", () => {
  const { schedule } = parse(Object.fromEntries(samples.map((sample, i) => [`language-${i + 1}.cpm`, sample])));
  assert.ok(schedule);
  const { activities, diagnostics } = calculate(schedule);
  const drain = activities.find(({ id }) => id === "A2050");
  assert.ok(drain?.result === "scheduled");
  assert.equal(drain.earlyFinish, "2027-03-05T16:00");
  assert.equal(drain.durations.remainingHours, 40);
  const backfill = activities.find(({ id }) => id === "A2070");
  assert.ok(backfill?.result === "scheduled");
  assert.equal(backfill.earlyFinish, "2027-03-16T16:00");
  assert.equal(backfill.durations.remainingHours, 7 * 8);
  assert.match(language, /The backfill above is 7 days, not 5\./);
  const complete = activities.find(({ id }) => id === "M2060");
  assert.ok(complete?.result === "scheduled");
  assert.equal(complete.earlyFinish, "2027-03-09T16:00");
  assert.deepEqual(
    diagnostics.filter(({ code }) => code === "C0705" || code === "C0706"),
    [],
  );
});

test("LANGUAGE.md warns that a slip ahead of an activity that hasn't started takes its days, down to 0", () => {
  const backfillWhenTheDrainFinishes = (date: string) => {
    const slipped = samples.map((text) => text.replace("expected-finish 2027-03-05", `expected-finish ${date}`));
    const { schedule } = parse(Object.fromEntries(slipped.map((text, i) => [`language-${i + 1}.cpm`, text])));
    assert.ok(schedule);
    const { activities, diagnostics } = calculate(schedule);
    const backfill = activities.find(({ id }) => id === "A2070");
    assert.ok(backfill?.result === "scheduled");
    const warnings = diagnostics.filter(({ code, message }) => message.startsWith("A2070 ") && code.startsWith("C07")).map(({ code }) => code);
    return { days: backfill.durations.remainingHours / 8, warnings };
  };
  assert.deepEqual(backfillWhenTheDrainFinishes("2027-03-12"), { days: 2, warnings: ["C0707"] });
  assert.deepEqual(backfillWhenTheDrainFinishes("2027-03-17"), { days: 0, warnings: ["C0706", "C0707"] });
});

test("LANGUAGE.md tells an AI not to add an expected finish to an activity that hasn't started", () => {
  for (const sentence of [
    "Don't add one unless the user asks for it.",
    "ask when it will start and how long it will take",
    "Don't delete the date to clear the warning unless they agree.",
  ]) {
    assert.ok(language.includes(sentence), sentence);
  }
});

test("LANGUAGE.md tells an AI what to do about C0705: the schedule isn't done, ask, and make up nothing", () => {
  const rule = language.split("\n").find((line) => line.startsWith("- C0705"));
  assert.ok(rule);
  for (const sentence of [
    "A check that shows C0705 isn't finished, even though it exits 0.",
    "Ask the scheduler for a new date, or whether the activity is complete.",
    "Never make up a date, and never write in a remaining duration of 0.",
  ]) {
    assert.ok(rule.includes(sentence), sentence);
  }
  assert.match(language.split("## When you finish writing")[1] ?? "", /C0705/);
});

test("LANGUAGE.md's sample level of effort runs from the storm drain's start to the backfill's finish", () => {
  const { schedule } = parse(Object.fromEntries(samples.map((sample, i) => [`language-${i + 1}.cpm`, sample])));
  assert.ok(schedule);
  const { activities, diagnostics } = calculate(schedule);
  const supervision = activities.find(({ id }) => id === "L2000");
  assert.ok(supervision?.result === "level-of-effort" && supervision.status === "in-progress");
  assert.equal(supervision.actualStart, "2027-02-22T07:00");
  assert.equal(supervision.earlyFinish, "2027-03-16T16:00");
  assert.deepEqual(supervision.startSetBy, [{ kind: "predecessor", activity: "A2050", type: "SS" }]);
  assert.deepEqual(supervision.finishSetBy, [{ kind: "predecessor", activity: "A2070", type: "FF" }]);
  assert.deepEqual(diagnostics.filter(({ message }) => /^L\d+ /.test(message)), []);
});

test("LANGUAGE.md tells an AI to give every level of effort a relationship to its start and one to its finish", () => {
  assert.ok(language.includes("- Give every level of effort a relationship to its start and one to its finish."));
  assert.match(language.split("## Writing a good schedule")[1] ?? "", /- Every level of effort needs a relationship to its start and one to its finish\./);
});

test("LANGUAGE.md's table says which end of a level of effort each relationship sets", () => {
  const row = (start: string) => language.split("\n").find((line) => line.startsWith(`| ${start}`));
  const table = { predecessor: row("On the level of effort's"), successor: row("On another activity's") };
  const setBy = (side: "predecessor" | "successor", type: string) => {
    const link = `preds ${side === "predecessor" ? "A1" : "L1"} ${type}`;
    const { schedule } = parse({
      ...Object.fromEntries(samples.slice(0, 2).map((sample, i) => [`language-${i + 1}.cpm`, sample])),
      "work.cpm": `A1 "Work" 5d\n${side === "successor" ? `    ${link}\n` : ""}\nL1 "Supervision" level-of-effort\n${side === "predecessor" ? `    ${link}\n` : ""}`,
    });
    assert.ok(schedule);
    const result = calculate(schedule).activities.find(({ id }) => id === "L1");
    assert.ok(result?.result === "level-of-effort");
    return result.startSetBy.some(({ kind }) => kind === side) ? "start" : "finish";
  };
  for (const side of ["predecessor", "successor"] as const) {
    const types = { start: [] as string[], finish: [] as string[] };
    for (const type of ["FS", "SS", "FF", "SF"]) types[setBy(side, type)].push(type);
    assert.ok(table[side]?.endsWith(`| ${types.start.join(", ")} | ${types.finish.join(", ")} |`), `${side}: ${JSON.stringify(types)}`);
  }
});
