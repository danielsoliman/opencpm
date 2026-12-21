import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RELATIONSHIP_TYPES, calculatedSchema } from "@opencpm/lang";
import { checkAgainstP6, droppedByHandFrom, summary } from "../testkit/check.ts";
import { importP6Xml } from "../src/read.ts";
import { exportP6Xml } from "./p6Schema.ts";
import { FIXTURES, P6_SCHEDULES, fixtureXml, loadCpm, readFixture } from "./fixtures.ts";

const fixtureFile = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");

const COUNTS: unknown = JSON.parse(fixtureFile("counts.json"));
const DROPPED = droppedByHandFrom(JSON.parse(fixtureFile("dropped.json")));

const committedCounts = (name: string) => (typeof COUNTS === "object" && COUNTS !== null ? Object.entries(COUNTS).find(([key]) => key === name)?.[1] : undefined);

describe("AC 68 and AC 35: the P6 check", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`${name}: with pins and dropped relationships, every other early and late date matches P6 to the minute, with the committed counts`, (t) => {
      const result = checkAgainstP6(read(), DROPPED.get(name) ?? []);
      t.diagnostic(summary(name, result));
      assert.deepEqual(result.differences, []);
      assert.deepEqual(result.counts, committedCounts(name));
      assert.ok(calculatedSchema.safeParse(result.calculated).success, "AC 35: the calculated JSON matches calculatedSchema");
    });
  }

  test("every fixture named in dropped.json exists", () => {
    assert.deepEqual([...DROPPED.keys()].filter((name) => !FIXTURES.includes(name)), []);
  });

  test("a dropped.json entry without a reason is refused", () => {
    assert.throws(() => droppedByHandFrom({ p01: [{ predecessor: "A", successor: "B", type: "FS" }] }), /reason/);
    assert.throws(() => droppedByHandFrom({ p01: [{ predecessor: "A", successor: "B", type: "XX", reason: "why" }] }), /relationship type/);
  });
});

describe("AC 69: the summary", () => {
  test("prints per file the matched dates, the pinned counts by cause with CPM keys, and the dropped relationships", () => {
    assert.equal(
      summary("p07", checkAgainstP6(readFixture("p07"), [])),
      [
        "p07: 2130 of 2130 P6 dates match (earlyStart 529, earlyFinish 536, lateStart 529, lateFinish 536)",
        "  pinned level-of-effort: 12 (CPM-20)",
        "  pinned as-late-as-possible: 1 (CPM-21)",
        "  pinned expected-finish: 8 (CPM-25)",
        "  pinned suspend-resume: 1 (CPM-27)",
      ].join("\n"),
    );
    assert.match(summary("p10", checkAgainstP6(readFixture("p10"), [])), /\n {2}pinned stale: 2\n {2}dropped A17549 FS A17559$/);
  });
});

describe("AC 6: an activity completed after P6 last calculated", () => {
  const schedule = loadCpm({
    "project.cpm": `project "Probe"
    id PROBE
    start 2027-01-04
    data-date 2027-01-11
    calendar 5day
    out-of-sequence progress-override
`,
    "calendars/5day.cpm": `calendar 5day "Standard"
    hours-per-day 8
    mon-fri 08:00-16:00
`,
    "activities.cpm": `P "Finished first" 2d
    progress complete 2027-01-04 2027-01-05

A "Open predecessor" 2d

C "Completed after the last calculation" 2d
    preds P FS, A FS
    progress complete 2027-01-06 2027-01-07

S "Open successor" 2d
    preds C FS

X "Unrelated" 2d
`,
  });
  const open = { EarlyStartDate: "2027-01-11T08:00:00", EarlyFinishDate: "2027-01-12T16:00:00", LateStartDate: "2027-01-11T08:00:00", LateFinishDate: "2027-01-12T16:00:00" };

  function pinsWithStoredStartOfC(earlyStart: string) {
    const stored: Record<string, Record<string, string>> = { A: open, S: open, X: open, C: { EarlyStartDate: earlyStart, EarlyFinishDate: "2027-01-12T16:00:00" } };
    const { xml } = exportP6Xml(schedule);
    assert.ok(xml);
    const withStored = xml.replace(/<Id>(\w+)<\/Id>/g, (id, activity: string) =>
      Object.entries(stored[activity] ?? {}).reduce((element, [name, date]) => `${element}<${name}>${date}</${name}>`, id),
    );
    const { read } = importP6Xml(withStored);
    assert.ok(read);
    return [...checkAgainstP6(read, []).pins];
  }

  test("a complete activity whose stored early start is after the data date pins its open successors and its open predecessors as stale", () => {
    assert.deepEqual(pinsWithStoredStartOfC("2027-01-11T08:00:00"), [
      ["A", "stale"],
      ["S", "stale"],
    ]);
  });

  test("one whose stored early start is on or before the data date pins nothing", () => {
    assert.deepEqual(pinsWithStoredStartOfC("2027-01-11T00:00:00"), []);
    assert.deepEqual(pinsWithStoredStartOfC("2027-01-06T08:00:00"), []);
  });
});

describe("AC 12: the out-of-sequence test schedule", () => {
  const exports = [
    ["p14", "progress-override"],
    ["p15", "retained-logic"],
  ] as const;
  for (const [name, outOfSequence] of exports) {
    test(`${name}, set to ${outOfSequence}, holds a relationship into a started activity of every type, each with a zero, a positive and a negative lag`, () => {
      const { schedule } = readFixture(name);
      assert.equal(schedule.project.options.outOfSequence, outOfSequence);
      const intoStarted = schedule.activities
        .filter((activity) => activity.progress.status === "in-progress")
        .flatMap((activity) => activity.predecessors.map((link) => `${link.type} ${Math.sign(link.lag) || 0}`));
      assert.deepEqual([...new Set(intoStarted)].sort(), RELATIONSHIP_TYPES.flatMap((type) => [-1, 0, 1].map((sign) => `${type} ${sign}`)).sort());
    });
  }
});

describe("the out-of-sequence test schedule as P6 Professional 23.12 exported it", () => {
  const exports = [
    ["p16", "p14"],
    ["p17", "p15"],
  ] as const;
  for (const [professional, cloud] of exports) {
    test(`${professional} holds only remaining dates and checks every date ${cloud}, the Primavera Cloud export, checks`, () => {
      assert.doesNotMatch(fixtureXml(professional), /<(Early|Late)(Start|Finish)Date>/);
      assert.match(fixtureXml(professional), /<RemainingEarlyStartDate>/);
      const result = checkAgainstP6(readFixture(professional), []);
      assert.deepEqual(result.differences, []);
      assert.deepEqual(result.counts, checkAgainstP6(readFixture(cloud), []).counts);
    });
  }

  test("CPM-135: p18, after C01A is completed ahead of its open predecessor and F9 under Retained Logic, holds C01B behind that predecessor, and every date checks", () => {
    const read = readFixture("p18");
    assert.equal(read.schedule.project.options.outOfSequence, "retained-logic");
    assert.equal(read.schedule.activities.find((activity) => activity.id === "C01A")?.progress.status, "complete");
    assert.equal(read.activities.get("C01B")?.stored.earlyStart, "2027-01-18T08:00");
    assert.deepEqual(checkAgainstP6(read, []).differences, []);
  });
});
