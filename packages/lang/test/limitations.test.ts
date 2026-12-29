import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Calculated } from "../src/schema/calculated.ts";
import { calculatedOf, withBasics } from "./helpers/project.ts";

const calculated = (activities: string, project?: string) =>
  calculatedOf(withBasics({ ...(project ? { "project.cpm": project } : {}), "activities.cpm": activities }));
const resultOf = (c: Calculated, id: string) => c.activities.find((a) => a.id === id);
const codes = (c: Calculated) => c.diagnostics.map((d) => d.code);

describe("AC 62: level of effort", () => {
  const WITH = `A "Start" 2d\n\nB "Work" 3d\n    preds A FS\n\nL "Supervision" level-of-effort\n    preds A SS\n\nC "Finish" 1d\n    preds B FS, L FF\n`;
  const WITHOUT = `A "Start" 2d\n\nB "Work" 3d\n    preds A FS\n\nC "Finish" 1d\n    preds B FS\n`;

  test("every other activity's result is the same as without it, when each of its predecessors has another successor", () => {
    assert.deepEqual(
      calculated(WITH).activities.filter((a) => a.id !== "L"),
      calculated(WITHOUT).activities,
    );
  });
});

describe("AC 63: As Late As Possible", () => {
  const activities = (constraint: string) => `A "Start" 2d\n\nX "Late as possible" 1d\n    preds A FS${constraint}\n\nS "After" 1d\n    preds X FS\n\nB "Long" 10d\n`;
  const withIt = calculated(activities("\n    constraint as-late-as-possible"));
  const without = calculated(activities(""));

  test("gets late-only, with the late dates it would have anyway, and C0911", () => {
    const plain = resultOf(without, "X");
    assert.ok(plain?.result === "scheduled");
    assert.deepEqual(resultOf(withIt, "X"), { id: "X", result: "late-only", lateStart: plain.lateStart, lateFinish: plain.lateFinish, durations: plain.durations });
    assert.ok(codes(withIt).includes("C0911"));
  });

  test("its successors' dates, and its predecessors', are the same as if it had no constraint", () => {
    assert.deepEqual(resultOf(withIt, "S"), resultOf(without, "S"));
    assert.deepEqual(resultOf(withIt, "A"), resultOf(without, "A"));
  });
});

describe("AC 10: a level of effort tied to As Late As Possible work", () => {
  const LATE = `A "Start" 2d\n\nX "Late as possible" 1d\n    preds A FS\n    constraint as-late-as-possible\n\nZ "Long" 20d\n`;
  const limitationsOn = (c: Calculated) => c.diagnostics.filter(({ code }) => code === "C0912").map(({ message }) => message);
  const withoutDates = (c: Calculated) => c.activities.flatMap(({ id, result }) => (result === "not-calculated" ? [id] : []));
  const needs = (id: string, activity: string) => `${id} gets no dates yet: it needs the early dates of ${activity}, which is As Late As Possible`;
  const linked = (id: string, to: string) => `${id} gets no dates yet: it's linked to ${to}, which gets none`;

  test("one that needs its early dates isn't calculated, and C0912 names the activity", () => {
    const c = calculated(`${LATE}\nL "Supervision" level-of-effort\n    preds X SS, Z FF\n`);
    assert.deepEqual(resultOf(c, "L"), { id: "L", result: "not-calculated" });
    assert.deepEqual(limitationsOn(c), [needs("L", "X")]);
    assert.equal(c.calculated, true);
  });

  test("so is one that comes before that activity, and there's one C0912 for each such activity, by ID, however many relationships it has", () => {
    const c = calculated(`${LATE}\nW "Late too" 1d\n    preds L FS, L SS\n    constraint as-late-as-possible\n\nL "Supervision" level-of-effort\n    preds X SS, X FF\n`);
    assert.deepEqual(limitationsOn(c), [needs("L", "W"), needs("L", "X")]);
  });

  test("tied to that activity's actual start, it's calculated, and tied to its unfinished end, it isn't", () => {
    const begun = `X "Late as possible" 3d\n    constraint as-late-as-possible\n    progress started 2027-02-24 remaining 1d\n\nZ "Long" 20d\n`;
    const started = calculated(`${begun}\nL "Supervision" level-of-effort\n    preds X SS, Z FF\n`);
    assert.equal(resultOf(started, "L")?.result, "level-of-effort");
    assert.deepEqual(limitationsOn(started), []);
    assert.deepEqual(limitationsOn(calculated(`${begun}\nL "Supervision" level-of-effort\n    preds X FF, Z SS\n`)), [needs("L", "X")]);
  });

  test("tied to that activity once it's complete, it's calculated", () => {
    const c = calculated(`X "Late as possible" 3d\n    constraint as-late-as-possible\n    progress complete 2027-02-22 2027-02-24\n\nZ "Long" 20d\n\nL "Supervision" level-of-effort\n    preds X FS, Z FF\n`);
    assert.deepEqual([withoutDates(c), limitationsOn(c)], [[], []]);
  });

  const four = [`A1 "Over late work" level-of-effort\n    preds X SS`, `B1 "Between" level-of-effort\n    preds A1 SS, C1 FF`, `C1 "Over long work" level-of-effort\n    preds Z SS`, `D1 "After" level-of-effort\n    preds C1 SS`];
  for (const [order, listed] of [["in order", four], ["backwards", [...four].reverse()]] as const) {
    test(`it spreads along relationships in both directions, A1 to B1 to C1 to D1, listed ${order}, and each names the one before it`, () => {
      const c = calculated(`${LATE}\n${listed.join("\n\n")}\n\nE1 "On its own" level-of-effort\n    preds Z SS, Z FF\n`);
      assert.deepEqual(withoutDates(c), ["A1", "B1", "C1", "D1"]);
      assert.deepEqual(limitationsOn(c).sort(), [needs("A1", "X"), linked("B1", "A1"), linked("C1", "B1"), linked("D1", "C1")]);
      assert.equal(resultOf(c, "E1")?.result, "level-of-effort");
    });
  }

  test("reached from two at once, it names the first by Activity ID", () => {
    const c = calculated(`${LATE}\nN "Second" level-of-effort\n    preds X SS\n\nM "First" level-of-effort\n    preds X FF\n\nL "Both" level-of-effort\n    preds N SS, M FF\n`);
    assert.deepEqual(limitationsOn(c).sort(), [linked("L", "M"), needs("M", "X"), needs("N", "X")]);
  });

  test("reached from two that were themselves reached together, it names the first by Activity ID, whatever order they're listed in", () => {
    const reached = [`N "Second" level-of-effort\n    preds B SS`, `M "First" level-of-effort\n    preds B SS`];
    for (const listed of [reached, [...reached].reverse()]) {
      const c = calculated(`${LATE}\nB "Over late work" level-of-effort\n    preds X SS\n\n${listed.join("\n\n")}\n\nL "Both" level-of-effort\n    preds N SS, M FF\n`);
      assert.deepEqual(limitationsOn(c).sort(), [needs("B", "X"), linked("L", "M"), linked("M", "B"), linked("N", "B")]);
    }
  });

  test("one typed complete keeps its dates, and what's beyond it is calculated", () => {
    const c = calculated(`${LATE}\nL "Over" level-of-effort\n    preds X SS\n    progress complete 2027-02-22 2027-02-24\n\nM "Late too" level-of-effort\n    preds X SS, L FF\n\nN "After" level-of-effort\n    preds L SS, Z FF\n`);
    assert.deepEqual(withoutDates(c), ["M"]);
    assert.deepEqual(limitationsOn(c), [needs("M", "X")]);
  });

  test("it doesn't widen its WBS, not even by its typed start", () => {
    const c = calculated(`wbs SITE "Site"\n\n${LATE}\nwbs CRANE "Crane"\n\nL "Supervision" level-of-effort\n    preds X SS\n    progress started 2027-02-22\n`);
    assert.deepEqual(c.wbs.find(({ path }) => String(path) === "CRANE"), { path: ["CRANE"], activities: 1 });
  });

  test("a setting that stops the calculation is reported beside it", () => {
    const c = calculated(`${LATE}\nL "Supervision" level-of-effort\n    preds X SS\n`, `project "Clinic"\n    id CLINIC\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence actual-dates\n`);
    assert.deepEqual(codes(c).filter((code) => code.startsWith("C09")), ["C0911", "C0912", "C0915"]);
  });
});

describe("AC 64: schedule-wide limitations", () => {
  const ACTIVITIES = `wbs SITE "Site"\n\nD "Done" 2d\n    progress complete 2027-02-15 2027-02-16\n\nA "Next" 2d\n    preds D FS\n`;
  const projectWith = (outOfSequence: string, extra = "") =>
    `project "Clinic"\n    id CLINIC\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence ${outOfSequence}\n${extra}`;
  const cases = [
    ["C0915", projectWith("actual-dates")],
    ["C0916", projectWith("progress-override", "    ss-lag-from actual-start\n")],
  ] as const;

  for (const [code, project] of cases) {
    test(`${code}: nothing calculated, complete still complete, WBS counts only, no critical path`, () => {
      const c = calculated(ACTIVITIES, project);
      assert.ok(codes(c).includes(code));
      assert.equal(c.calculated, false);
      assert.deepEqual(c.activities, [
        { id: "A", result: "not-calculated" },
        {
          id: "D",
          result: "complete",
          actualStart: "2027-02-15T08:00",
          actualFinish: "2027-02-16T16:00",
          durations: { plannedHours: 16, remainingHours: 0, actualHours: 16, atCompletionHours: 16, durationPercentComplete: 100 },
        },
      ]);
      assert.deepEqual(c.wbs, [{ path: ["SITE"], activities: 2 }]);
      assert.equal("criticalPath" in c, false);
      assert.equal(c.project.finish, undefined);
    });
  }
});

describe("AC 5: Retained Logic", () => {
  test("a retained-logic schedule calculates, with no out-of-sequence diagnostic", () => {
    const project = `project "Clinic"\n    id CLINIC\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence retained-logic\n`;
    const c = calculated(`D "Done" 2d\n    progress complete 2027-02-15 2027-02-16\n\nA "Next" 2d\n    preds D FS\n`, project);
    assert.equal(c.calculated, true);
    assert.deepEqual(codes(c).filter((code) => code.startsWith("C09")), []);
  });
});
