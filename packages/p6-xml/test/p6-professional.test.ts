import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { checkAgainstAnswers } from "../testkit/check.ts";
import { p6ProfessionalAnswers, p6ProfessionalSchedule } from "./fixtures.ts";

describe("AC 5: the levels of effort P6 Professional calculated", () => {
  const schedule = p6ProfessionalSchedule();
  const answers = p6ProfessionalAnswers();
  const calculated = calculate(schedule);
  const differences = checkAgainstAnswers(schedule, calculated, answers);
  const levelsOfEffort = schedule.activities.filter((activity) => activity.kind === "level-of-effort").map(({ id }) => id);
  const linkedToAnother = levelsOfEffort.filter((id) => id.startsWith("X"));
  const OVER_LATE_WORK = "L140";

  test("every level of effort matches on status, actual dates, early and late dates, total float and Remaining, except the linked ones and the one over As Late As Possible work", () => {
    const matching = levelsOfEffort.filter((id) => !linkedToAnother.includes(id) && id !== OVER_LATE_WORK);
    assert.equal(matching.length, 25);
    assert.deepEqual(differences.filter(({ id }) => matching.includes(id)), []);
  });

  test("the four linked pairs and chains are the ones left out", () => {
    const joined = new Set(schedule.activities.flatMap(({ id, predecessors }) => predecessors.filter((link) => levelsOfEffort.includes(link.id) && levelsOfEffort.includes(id)).flatMap((link) => [link.id, id])));
    assert.deepEqual([...joined].sort(), [...linkedToAnother].sort());
    assert.equal(linkedToAnother.length, 9);
  });

  test("ordinary work matches too", () => {
    const own: readonly string[] = [...levelsOfEffort, "WG"];
    assert.deepEqual(differences.filter(({ id }) => !own.includes(id)), []);
  });

  test("P100's late start comes from the complete work's late start plus the full lag, as in Professional, not from its actual start, as in Primavera Cloud", () => {
    const p100 = calculated.activities.find(({ id }) => id === "P100");
    assert.ok(p100?.result === "level-of-effort" && p100.status !== "complete");
    assert.equal(p100.lateStart, "2027-02-08T07:00");
  });

  test("L140 needs the early dates of As Late As Possible work, so it gets none", () => {
    assert.deepEqual(calculated.activities.find(({ id }) => id === OVER_LATE_WORK), { id: OVER_LATE_WORK, result: "not-calculated" });
  });
});
