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

  test("gets not-calculated and C0910", () => {
    const c = calculated(WITH);
    assert.deepEqual(resultOf(c, "L"), { id: "L", result: "not-calculated" });
    assert.ok(codes(c).includes("C0910"));
  });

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

describe("a level of effort that is also As Late As Possible", () => {
  const both = (progress = "") => calculated(`A "Work" 5d\n\nL "Supervision" level-of-effort\n    preds A SS\n    constraint as-late-as-possible${progress}\n`);
  const limitationsOn = (c: Calculated) => c.diagnostics.filter((d) => d.severity === "limitation").map((d) => `${d.code} ${d.message}`);

  test("reports C0910 and C0911, and gets no dates", () => {
    assert.deepEqual(limitationsOn(both()), [
      "C0910 L is a level of effort; it gets no dates yet",
      "C0911 L is As Late As Possible; it shows late dates only",
    ]);
    assert.deepEqual(resultOf(both(), "L"), { id: "L", result: "not-calculated" });
  });

  test("reports neither once it's complete", () => {
    const c = both("\n    progress complete 2027-02-15 2027-02-16");
    assert.deepEqual(limitationsOn(c), []);
    assert.equal(resultOf(c, "L")?.result, "complete");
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
