import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { drivenBy } from "../src/compiler/driving.ts";
import { PROJECT, passesOf, withBasics } from "./helpers/project.ts";

function drivers(activities: string, id: string, project = PROJECT) {
  const { graph, early, indexOf } = passesOf(withBasics({ "project.cpm": project, "activities.cpm": activities }));
  const index = indexOf(id);
  const role = graph.nodes[index]!.role;
  assert.equal(role.kind, "scheduled");
  return role.kind === "scheduled" ? drivenBy(graph, index, role.shape, early) : [];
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

  test("AC 4: under Retained Logic, a started activity held by an unfinished FS predecessor lists it", () => {
    const activities = `A "Started" 5d\n    progress started 2027-02-22 remaining 3d\n\nB "Started" 4d\n    preds A FS+1d\n    progress started 2027-02-22 remaining 2d\n`;
    const retainedLogic = PROJECT.replace("out-of-sequence progress-override", "out-of-sequence retained-logic");
    assert.deepEqual(drivers(activities, "B", retainedLogic), [{ kind: "relationship", predecessor: "A", type: "FS" }]);
  });
});
