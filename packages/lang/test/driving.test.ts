import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { drivenBy } from "../src/compiler/driving.ts";
import { passesOf, withBasics } from "./helpers/project.ts";

function drivers(activities: string, id: string) {
  const { graph, early, indexOf } = passesOf(withBasics({ "activities.batten": activities }));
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
});
