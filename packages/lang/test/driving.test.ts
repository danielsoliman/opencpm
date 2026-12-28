import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { drivenBy } from "../src/compiler/driving.ts";
import { PROJECT, passesOf, withBasics } from "./helpers/project.ts";

function drivers(activities: string, id: string, project = PROJECT) {
  const { graph, early, shapes, indexOf } = passesOf(withBasics({ "project.cpm": project, "activities.cpm": activities }));
  const index = indexOf(id);
  const shape = shapes[index];
  assert.ok(shape, `${id} isn't scheduled`);
  return drivenBy(graph, index, shape, early);
}

const PREDECESSORS = `P1 "First" 2d\n\nP2 "Second" 2d\n\n`;

describe("AC 59: drivenBy", () => {
  test("lists both relationships when two tie, sorted by predecessor", () => {
    assert.deepEqual(drivers(`${PREDECESSORS}S "Both" 1d\n    preds P2 FS, P1 FS\n`, "S"), [
      { kind: "relationship", predecessor: "P1", type: "FS" },
      { kind: "relationship", predecessor: "P2", type: "FS" },
    ]);
  });

  test("lists the constraint when it wins", () => {
    assert.deepEqual(drivers(`${PREDECESSORS}S "Held" 1d\n    preds P1 FS\n    constraint start-on-or-after 2027-03-04\n`, "S"), [{ kind: "constraint" }]);
  });

  test("a finish constraint doesn't drive an activity in progress, even on the day its remaining work finishes", () => {
    for (const kind of ["finish-on", "finish-on-or-after"]) {
      assert.deepEqual(drivers(`S "Started" 5d\n    constraint ${kind} 2027-03-03\n    progress started 2027-02-22 remaining 3d\n`, "S"), [{ kind: "data-date" }], kind);
    }
  });

  test("lists the data date when it wins", () => {
    assert.deepEqual(drivers(`S "Alone" 1d\n`, "S"), [{ kind: "data-date" }]);
  });

  test("a finish-like bound drives when it sets the early finish", () => {
    assert.deepEqual(drivers(`${PREDECESSORS}S "Finish to finish" 1d\n    preds P1 FF\n`, "S"), [{ kind: "relationship", predecessor: "P1", type: "FF" }]);
  });

  test("a relationship and a constraint that tie are both listed, the relationship first", () => {
    assert.deepEqual(drivers(`${PREDECESSORS}S "Tie" 1d\n    preds P1 FS\n    constraint start-on-or-after 2027-03-03\n`, "S"), [
      { kind: "relationship", predecessor: "P1", type: "FS" },
      { kind: "constraint" },
    ]);
  });

  test("a relationship, a constraint and the data date that all tie are listed in that order", () => {
    const activities = `P "Done" 1d\n    progress complete 2027-02-26 2027-02-26\n\nS "Tie" 1d\n    preds P FS\n    constraint start-on-or-after 2027-03-01\n`;
    assert.deepEqual(drivers(activities, "S"), [{ kind: "relationship", predecessor: "P", type: "FS" }, { kind: "constraint" }, { kind: "data-date" }]);
  });

  describe("criterion 9: an expected finish in progress", () => {
    const started = (expectedFinish: string) => `S "Started" 5d\n    preds P1 FF\n    progress started 2027-02-22 expected-finish ${expectedFinish}\n`;

    test("drives the activity that finishes on it, after the relationships and before the data date", () => {
      assert.deepEqual(drivers(`${PREDECESSORS}${started("2027-03-04")}`, "S"), [{ kind: "expected-finish" }, { kind: "data-date" }]);
      assert.deepEqual(drivers(`${PREDECESSORS}${started("2027-03-02")}`, "S"), [{ kind: "relationship", predecessor: "P1", type: "FF" }, { kind: "expected-finish" }, { kind: "data-date" }]);
    });

    test("doesn't drive when an FF sets the finish", () => {
      assert.deepEqual(drivers(`${PREDECESSORS}${started("2027-03-01")}`, "S"), [{ kind: "relationship", predecessor: "P1", type: "FF" }]);
    });

    test("doesn't drive when nothing remains", () => {
      assert.deepEqual(drivers(`S "Started" 5d\n    progress started 2027-02-22 expected-finish 2027-02-26\n`, "S"), [{ kind: "data-date" }]);
    });
  });

  describe("criterion 9: an expected finish before the start, and on a milestone", () => {
    const toCome = (expectedFinish: string, more = "") => `S "To come" 5d\n    preds P1 FF\n${more}    expected-finish ${expectedFinish}\n`;
    const milestone = (expectedFinish: string, more = "") => `M "Milestone" milestone finish\n    preds P1 FS\n${more}    expected-finish ${expectedFinish}\n`;

    test("drives the activity that finishes on it, after the constraint that starts it", () => {
      assert.deepEqual(drivers(`${PREDECESSORS}${toCome("2027-03-04", "    constraint start-on 2027-03-02\n")}`, "S"), [{ kind: "constraint" }, { kind: "expected-finish" }]);
    });

    test("doesn't drive when an FF sets the finish, or nothing remains", () => {
      assert.deepEqual(drivers(`${PREDECESSORS}${toCome("2027-03-01")}`, "S"), [{ kind: "relationship", predecessor: "P1", type: "FF" }]);
      assert.deepEqual(drivers(`S "To come" 5d\n    expected-finish 2027-02-26\n`, "S"), [{ kind: "data-date" }]);
    });

    test("drives the milestone it moves, and not one its logic or its start constraint holds later", () => {
      assert.deepEqual(drivers(`${PREDECESSORS}${milestone("2027-03-04")}`, "M"), [{ kind: "expected-finish" }]);
      assert.deepEqual(drivers(`${PREDECESSORS}${milestone("2027-03-01")}`, "M"), [{ kind: "relationship", predecessor: "P1", type: "FS" }]);
      assert.deepEqual(drivers(`${PREDECESSORS}${milestone("2027-03-03", "    constraint start-on 2027-03-05\n")}`, "M"), [{ kind: "constraint" }]);
    });
  });

  test("AC 4: under Retained Logic, a started activity held by an unfinished FS predecessor lists it", () => {
    const activities = `A "Started" 5d\n    progress started 2027-02-22 remaining 3d\n\nB "Started" 4d\n    preds A FS+1d\n    progress started 2027-02-22 remaining 2d\n`;
    const retainedLogic = PROJECT.replace("out-of-sequence progress-override", "out-of-sequence retained-logic");
    assert.deepEqual(drivers(activities, "B", retainedLogic), [{ kind: "relationship", predecessor: "A", type: "FS" }]);
  });
});
