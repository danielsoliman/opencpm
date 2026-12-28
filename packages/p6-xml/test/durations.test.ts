import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildGraph, momentFrom } from "@opencpm/lang";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import type { P6Read } from "../src/read.ts";
import { P6_SCHEDULES } from "./fixtures.ts";

type Tally = { started: number; actualPlusRemaining: number; startToFinish: number; exceptions: string[] };

const EXCEPTIONS: Record<string, string[]> = JSON.parse(readFileSync(new URL("../fixtures/at-completion-exceptions.json", import.meta.url), "utf8"));

const EXPECTED: Record<string, Omit<Tally, "exceptions">> = {
  p01: { started: 177, actualPlusRemaining: 171, startToFinish: 0 },
  p02: { started: 177, actualPlusRemaining: 171, startToFinish: 0 },
  p03: { started: 202, actualPlusRemaining: 196, startToFinish: 0 },
  p04: { started: 276, actualPlusRemaining: 276, startToFinish: 0 },
  p05: { started: 310, actualPlusRemaining: 310, startToFinish: 0 },
  p06: { started: 348, actualPlusRemaining: 348, startToFinish: 0 },
  p07: { started: 424, actualPlusRemaining: 423, startToFinish: 0 },
  p08: { started: 189, actualPlusRemaining: 189, startToFinish: 0 },
  p09: { started: 215, actualPlusRemaining: 215, startToFinish: 0 },
  p10: { started: 229, actualPlusRemaining: 229, startToFinish: 0 },
  p11: { started: 255, actualPlusRemaining: 255, startToFinish: 0 },
  p12: { started: 353, actualPlusRemaining: 353, startToFinish: 0 },
  p13: { started: 1473, actualPlusRemaining: 1467, startToFinish: 0 },
  p14: { started: 20, actualPlusRemaining: 20, startToFinish: 0 },
  p15: { started: 20, actualPlusRemaining: 20, startToFinish: 0 },
  p16: { started: 20, actualPlusRemaining: 13, startToFinish: 7 },
  p17: { started: 20, actualPlusRemaining: 4, startToFinish: 16 },
  p18: { started: 21, actualPlusRemaining: 5, startToFinish: 16 },
  "clinic-from-p6": { started: 0, actualPlusRemaining: 0, startToFinish: 0 },
};

const HALF_A_MINUTE = 0.5;
const agree = (ours: number, p6: number) => Math.abs(ours - p6) <= HALF_A_MINUTE;

function tallyOf({ schedule, activities }: P6Read): Tally {
  const results = new Map(calculate(schedule).activities.map((result) => [result.id, result]));
  const tally: Tally = { started: 0, actualPlusRemaining: 0, startToFinish: 0, exceptions: [] };
  for (const { activity, calendar } of buildGraph(schedule, new Map()).nodes) {
    const { id, kind, progress } = activity;
    const p6 = activities.get(id)?.durations.atCompletion;
    if (kind !== "activity" || progress.status === "not-started" || p6 === undefined) continue;
    tally.started++;
    const finish = progress.status === "complete" ? progress.actualFinish : activities.get(id)?.stored.earlyFinish;
    const result = results.get(id);
    const durations = result && "durations" in result ? result.durations : undefined;
    if (durations && agree(durations.atCompletionHours * 60, p6)) tally.actualPlusRemaining++;
    else if (finish !== undefined && agree(calendar.workBetween(momentFrom(progress.actualStart), momentFrom(finish)), p6)) tally.startToFinish++;
    else tally.exceptions.push(id);
  }
  return tally;
}

describe("AC 16: P6's At Completion, on every activity in progress and every complete one, is Actual + Remaining or the work time from start to finish", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`${name}: ${EXPECTED[name]?.started} checked, ${EXCEPTIONS[name]?.length ?? 0} exceptions`, () => {
      assert.deepEqual(tallyOf(read()), { ...EXPECTED[name], exceptions: EXCEPTIONS[name] ?? [] });
    });
  }

  test("the exceptions are 24 complete activities and 1 suspended one", () => {
    const reads = new Map(P6_SCHEDULES);
    const kinds = Object.entries(EXCEPTIONS).flatMap(([name, ids]) => {
      const { schedule, activities } = reads.get(name)!();
      return ids.map((id) => {
        const status = schedule.activities.find((activity) => activity.id === id)?.progress.status;
        return status === "in-progress" && activities.get(id)?.limitations.includes("suspend-resume") ? "suspended" : status;
      });
    });
    assert.deepEqual([kinds.length, kinds.filter((kind) => kind === "complete").length, kinds.filter((kind) => kind === "suspended").length], [25, 24, 1]);
  });
});
