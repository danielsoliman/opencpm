import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { backwardLimits, backwardPass } from "../src/compiler/backward.ts";
import { momentFrom, type Moment } from "../src/compiler/calendar.ts";
import { forwardPass } from "../src/compiler/forward.ts";
import { buildGraph, type Dates, type Graph, type Pin, type Pins } from "../src/compiler/graph.ts";
import { OUT_OF_SEQUENCE_RULES, backwardBound, counts, forwardBound, lagCalendar, lagInUse, predecessorDates, successorDates } from "../src/compiler/relationships.ts";
import type { ActivityId } from "../src/schema/ids.ts";
import { CONSTRAINT_KINDS, OUT_OF_SEQUENCE, RELATIONSHIP_TYPES, type ConstraintKind, type RelationshipType } from "../src/schema/keywords.ts";
import { localDateTimeFromMinutes, localDateTimeSchema } from "../src/schema/time.ts";
import { PROJECT, scheduleOf, withBasics } from "./helpers/project.ts";

const at = (text: string) => momentFrom(localDateTimeSchema.parse(text));
const shown = (moment: Moment | undefined) => (moment === undefined ? undefined : localDateTimeFromMinutes(moment));
const dates = (start: string, finish: string): Dates => ({ start: at(start), finish: at(finish) });

const STATUSES = ["not-started", "in-progress", "complete"] as const;
type Status = (typeof STATUSES)[number];

const PROGRESS: Record<Status, string> = {
  "not-started": "",
  "in-progress": "\n    progress started 2027-02-25 remaining 3d",
  complete: "\n    progress complete 2027-02-15 2027-02-19",
};

const RETAINED_LOGIC = PROJECT.replace("out-of-sequence progress-override", "out-of-sequence retained-logic");

function graphOf(activities: string, pins: Pins = new Map(), project = PROJECT): Graph {
  return buildGraph(scheduleOf(withBasics({ "project.cpm": project, "activities.cpm": activities })), pins);
}

const indexOf = (graph: Graph, id: string) => graph.nodes.findIndex((node) => node.activity.id === id);

function onlyLinkInto(graph: Graph, id: string) {
  const [link] = graph.nodes[indexOf(graph, id)]!.predecessors;
  assert.ok(link, `${id} has no predecessor`);
  return link;
}

function pair(predecessor: Status, successor: Status, type: RelationshipType, lag = "") {
  return `P "Predecessor" 3d${PROGRESS[predecessor]}\n\nS "Successor" 2d\n    preds P ${type}${lag}${PROGRESS[successor]}\n`;
}

describe("the out-of-sequence rules", () => {
  test("AC 1: one row per option, as written", () => {
    assert.deepEqual(Object.keys(OUT_OF_SEQUENCE_RULES), [...OUT_OF_SEQUENCE]);
    assert.deepEqual(OUT_OF_SEQUENCE_RULES, {
      "progress-override": { kind: "calculated", remainingDurationFollows: ["FF", "SF"] },
      "retained-logic": { kind: "calculated", remainingDurationFollows: ["FS", "SS", "FF", "SF"] },
      "actual-dates": { kind: "not-calculated", limitation: "C0915" },
    });
  });
});

describe("Progress Override: which relationships count", () => {
  const expected: Record<Status, (type: RelationshipType) => boolean> = {
    "not-started": () => true,
    "in-progress": (type) => type === "FF" || type === "SF",
    complete: () => false,
  };
  for (const successor of STATUSES) {
    for (const type of RELATIONSHIP_TYPES) {
      const verdict = expected[successor](type);
      test(`${type} into a ${successor} successor ${verdict ? "counts" : "is moot"}, whatever the predecessor`, () => {
        for (const predecessor of STATUSES) {
          const graph = graphOf(pair(predecessor, successor, type));
          assert.equal(counts(graph, onlyLinkInto(graph, "S")), verdict, `predecessor ${predecessor}`);
        }
      });
    }
  }

  test("a moot relationship stays in the schedule", () => {
    const graph = graphOf(pair("not-started", "in-progress", "FS"));
    assert.deepEqual(graph.schedule.activities[1]?.predecessors.map((p) => `${p.id} ${p.type}`), ["P FS"]);
    assert.equal(graph.nodes[indexOf(graph, "P")]!.successors.length, 1);
  });

  test("relationships to and from a level of effort are ignored", () => {
    const graph = graphOf(`A "First" 1d\n\nL "Supervision" level-of-effort\n    preds A SS\n\nB "Last" 1d\n    preds L FF\n`);
    assert.equal(counts(graph, onlyLinkInto(graph, "L")), false);
    assert.equal(counts(graph, onlyLinkInto(graph, "B")), false);
  });
});

describe("Retained Logic: which relationships count", () => {
  for (const successor of ["not-started", "in-progress"] as const) {
    for (const type of RELATIONSHIP_TYPES) {
      test(`${type} into a ${successor} successor counts, whatever the predecessor`, () => {
        for (const predecessor of STATUSES) {
          const graph = graphOf(pair(predecessor, successor, type), new Map(), RETAINED_LOGIC);
          assert.equal(counts(graph, onlyLinkInto(graph, "S")), true, `predecessor ${predecessor}`);
        }
      });
    }
  }
  for (const type of RELATIONSHIP_TYPES) {
    test(`${type} into a complete successor counts only from a predecessor that isn't complete`, () => {
      for (const predecessor of STATUSES) {
        const graph = graphOf(pair(predecessor, "complete", type), new Map(), RETAINED_LOGIC);
        assert.equal(counts(graph, onlyLinkInto(graph, "S")), predecessor !== "complete", `predecessor ${predecessor}`);
      }
    });
  }
  test("a complete level of effort carries no logic, since its relationships are ignored", () => {
    const graph = graphOf(`A "Open" 1d\n\nL "Supervision" level-of-effort\n    preds A SS\n    progress complete 2027-02-01 2027-02-12\n`, new Map(), RETAINED_LOGIC);
    assert.equal(graph.nodes[indexOf(graph, "L")]!.role.kind, "complete");
  });
});

describe("the predecessor's dates, as used by a counted relationship", () => {
  test("a complete predecessor gives its actual dates", () => {
    const graph = graphOf(pair("complete", "not-started", "FS"));
    const used = predecessorDates(graph, indexOf(graph, "P"), []);
    assert.deepEqual([shown(used?.start), shown(used?.finish)], ["2027-02-15T08:00", "2027-02-19T16:00"]);
  });

  test("a complete predecessor's actual dates after the data date count as the data date", () => {
    const graph = graphOf(`P "Late finish" 3d\n    progress complete 2027-02-26 2027-03-03\n\nQ "Late both" 3d\n    progress complete 2027-03-02 2027-03-03\n`);
    const finishLate = predecessorDates(graph, indexOf(graph, "P"), []);
    const bothLate = predecessorDates(graph, indexOf(graph, "Q"), []);
    assert.deepEqual([shown(finishLate?.start), shown(finishLate?.finish)], ["2027-02-26T08:00", "2027-03-01T00:00"]);
    assert.deepEqual([shown(bothLate?.start), shown(bothLate?.finish)], ["2027-03-01T00:00", "2027-03-01T00:00"]);
  });

  test("a complete milestone gives its one date as both", () => {
    const graph = graphOf(`M "Done" milestone finish\n    progress complete 2027-02-19\n`);
    const used = predecessorDates(graph, indexOf(graph, "M"), []);
    assert.deepEqual([shown(used?.start), shown(used?.finish)], ["2027-02-19T16:00", "2027-02-19T16:00"]);
  });

  for (const status of ["in-progress", "not-started"] as const) {
    test(`a predecessor ${status} gives its early dates`, () => {
      const graph = graphOf(pair(status, "not-started", "FS"));
      const early = dates("2027-03-01T08:00", "2027-03-03T16:00");
      assert.deepEqual(predecessorDates(graph, indexOf(graph, "P"), [early]), early);
      assert.equal(predecessorDates(graph, indexOf(graph, "P"), []), undefined);
    });
  }

  test("a relationship walks from the predecessor end its type names", () => {
    const early = dates("2027-03-01T08:00", "2027-03-03T16:00");
    const fromEnd = (type: RelationshipType) => {
      const graph = graphOf(pair("not-started", "not-started", type));
      const bound = forwardBound(graph, onlyLinkInto(graph, "S"), [early]);
      return `${bound?.side} ${shown(bound?.at)}`;
    };
    assert.deepEqual(RELATIONSHIP_TYPES.map(fromEnd), ["start 2027-03-03T16:00", "start 2027-03-01T08:00", "finish 2027-03-03T16:00", "finish 2027-03-01T08:00"]);
  });
});

describe("the lag left from an in-progress predecessor", () => {
  const expiredTwoDays = (lag: string) => {
    const graph = graphOf(pair("in-progress", "not-started", "SS", lag));
    return lagInUse(graph, onlyLinkInto(graph, "S"));
  };

  test("the lag shrinks by the work time between the actual start and the data date", () => {
    assert.equal(expiredTwoDays("+3d"), 480);
  });

  test("the remaining lag never goes below 0", () => {
    assert.equal(expiredTwoDays("+1d"), 0);
  });

  test("a negative lag counts as 0", () => {
    assert.equal(expiredTwoDays("-1d"), 0);
  });

  test("SS and SF lags shrink, since they start at its actual start; FS and FF lags, and every lag from a predecessor not started, don't", () => {
    const left = (predecessor: Status, type: RelationshipType) => {
      const graph = graphOf(pair(predecessor, "not-started", type, "+3d"));
      return lagInUse(graph, onlyLinkInto(graph, "S"));
    };
    assert.deepEqual(RELATIONSHIP_TYPES.map((type) => `${type} ${left("in-progress", type)}`), ["FS 1440", "SS 480", "FF 1440", "SF 480"]);
    assert.deepEqual(RELATIONSHIP_TYPES.map((type) => left("not-started", type)), [1440, 1440, 1440, 1440]);
  });

  test("the lag used up is counted on the lag calendar", () => {
    const left = (option: string) => {
      const project = `${PROJECT.trimEnd()}\n    lag-calendar ${option}\n`;
      const graph = graphOf(pair("in-progress", "not-started", "SS", "+12d"), new Map(), project);
      return lagInUse(graph, onlyLinkInto(graph, "S"));
    };
    assert.deepEqual([left("predecessor"), left("24-hour")], [(12 - 2) * 480, 12 * 480 - 88 * 60]);
  });

  test("both passes use the remaining lag", () => {
    const graph = graphOf(pair("in-progress", "not-started", "SS", "+3d"));
    const link = onlyLinkInto(graph, "S");
    const forward = forwardBound(graph, link, [dates("2027-03-01T08:00", "2027-03-03T16:00")]);
    const backward = backwardBound(graph, link, [undefined, dates("2027-03-05T08:00", "2027-03-08T16:00")]);
    assert.deepEqual([forward?.side, shown(forward?.at)], ["start", "2027-03-01T16:00"]);
    assert.deepEqual([backward?.side, shown(backward?.at)], ["start", "2027-03-04T08:00"]);
  });
});

describe("the lag calendar", () => {
  const SIX_DAY = `calendar 6day "Six"\n    hours-per-day 10\n    mon-sat 07:00-17:00\n`;
  const ACTIVITIES = `P "Predecessor" 3d\n    calendar 6day\n\nS "Successor" 2d\n    preds P FS+1d\n`;
  const graphWith = (option: string) =>
    buildGraph(
      scheduleOf(
        withBasics({
          "project.cpm": `project "Clinic"\n    id CLINIC\n    start 2027-01-04\n    data-date 2027-03-01\n    calendar 5day\n    out-of-sequence progress-override\n    lag-calendar ${option}\n`,
          "calendars/6day.cpm": SIX_DAY,
          "activities.cpm": ACTIVITIES,
        }),
      ),
      new Map(),
    );

  test("each option picks its calendar", () => {
    for (const [option, expected] of [
      ["predecessor", (g: Graph) => g.nodes[0]!.calendar],
      ["successor", (g: Graph) => g.nodes[1]!.calendar],
      ["24-hour", (g: Graph) => g.twentyFourHour],
      ["project-default", (g: Graph) => g.projectCalendar],
    ] as const) {
      const graph = graphWith(option);
      assert.equal(lagCalendar(graph, onlyLinkInto(graph, "S")), expected(graph), option);
    }
  });
});

describe("pins", () => {
  const PINNED: Pin = {
    earlyStart: localDateTimeSchema.parse("2027-03-08T08:00"),
    earlyFinish: localDateTimeSchema.parse("2027-03-10T16:00"),
    lateStart: localDateTimeSchema.parse("2027-03-15T08:00"),
    lateFinish: localDateTimeSchema.parse("2027-03-17T16:00"),
  };
  const pins = (id: string, pin: Pin): Pins => new Map([[id as ActivityId, pin]]);
  const CHAIN = `A "First" 1d\n\nP "Pinned" 3d\n    preds A FS\n\nB "Last" 1d\n    preds P FS\n`;

  test("a pinned activity's stored early dates feed its successors", () => {
    const graph = graphOf(CHAIN, pins("P", PINNED));
    const bound = forwardBound(graph, onlyLinkInto(graph, "B"), []);
    assert.deepEqual([bound?.side, shown(bound?.at)], ["start", "2027-03-10T16:00"]);
  });

  test("a pinned activity's stored late dates feed its predecessors", () => {
    const graph = graphOf(CHAIN, pins("P", PINNED));
    const bound = backwardBound(graph, onlyLinkInto(graph, "P"), []);
    assert.deepEqual([bound?.side, shown(bound?.at)], ["finish", "2027-03-15T08:00"]);
    assert.deepEqual(successorDates(graph, indexOf(graph, "P"), []), dates("2027-03-15T08:00", "2027-03-17T16:00"));
  });

  test("a pinned activity keeps its stored dates in both passes, and the latest one sets the project finish", () => {
    const graph = graphOf(`P "Pinned" 3d\n`, pins("P", PINNED));
    const { early, shapes } = forwardPass(graph);
    const { late, finish } = backwardPass(graph, { early, shapes });
    assert.deepEqual([early[0], late[0], shown(finish)], [dates("2027-03-08T08:00", "2027-03-10T16:00"), dates("2027-03-15T08:00", "2027-03-17T16:00"), "2027-03-10T16:00"]);
  });

  test("a pinned activity with an expected finish lasts from its stored start to that date", () => {
    const graph = graphOf(`P "Pinned" 10d\n    expected-finish 2027-03-12\n`, pins("P", PINNED));
    assert.deepEqual(forwardPass(graph).shapes, [{ kind: "span", minutes: 5 * 480 }]);
  });

  test("under Retained Logic, a pinned activity's stored finish carries through a complete successor to the activity after it", () => {
    const activities = `P "Pinned" 3d\n\nC "Done early" 1d\n    preds P FS${PROGRESS.complete}\n\nB "Last" 1d\n    preds C FS\n`;
    const graph = graphOf(activities, pins("P", PINNED), RETAINED_LOGIC);
    assert.deepEqual(forwardPass(graph).early[indexOf(graph, "B")], dates("2027-03-11T08:00", "2027-03-11T16:00"));
  });

  test("a no-dates activity's relationships are ignored both ways", () => {
    const graph = graphOf(CHAIN, pins("P", "no-dates"));
    assert.equal(counts(graph, onlyLinkInto(graph, "P")), false);
    assert.equal(counts(graph, onlyLinkInto(graph, "B")), false);
    assert.equal(predecessorDates(graph, indexOf(graph, "P"), []), undefined);
  });

  test("a complete activity is never pinned", () => {
    const graph = graphOf(`P "Done" 3d\n    progress complete 2027-02-15 2027-02-19\n`, pins("P", "no-dates"));
    assert.equal(graph.nodes[0]!.role.kind, "complete");
  });
});

describe("SS lag from a predecessor that started after the data date", () => {
  test("no lag has expired, so the lag is used as written", () => {
    const graph = graphOf(`P "Started late" 5d\n    progress started 2027-03-03 remaining 3d\n\nS "After" 1d\n    preds P SS+1d\n`);
    assert.equal(lagInUse(graph, onlyLinkInto(graph, "S")), 480);
  });
});

describe("the late limits from an activity's successors and its constraint", () => {
  const FINISH_BY = `${PROJECT.trimEnd()}\n    finish-by 2027-03-02\n    open-ends-critical yes\n`;
  const LATE = dates("2027-03-08T08:00", "2027-03-09T16:00");

  function limitsOn(graph: Graph, id: string, late: Dates = LATE) {
    return backwardLimits(graph, indexOf(graph, id), graph.nodes.map(() => late)).map(({ side, at: limit, from }) => {
      const source = from.kind === "constraint" ? "constraint" : `${graph.nodes[from.link.successor]!.activity.id} ${from.link.type}`;
      return `${side} ${shown(limit)} from ${source}`;
    });
  }

  test("each relationship type limits the end it leaves, less its lag, and names the successor", () => {
    const expected: Record<RelationshipType, string> = {
      FS: "finish 2027-03-05T08:00 from S FS",
      SS: "start 2027-03-05T08:00 from S SS",
      FF: "finish 2027-03-09T08:00 from S FF",
      SF: "start 2027-03-09T08:00 from S SF",
    };
    for (const type of RELATIONSHIP_TYPES) {
      assert.deepEqual(limitsOn(graphOf(pair("not-started", "not-started", type, "+1d"), new Map(), FINISH_BY), "P"), [expected[type]]);
    }
  });

  const constrained = (kind: ConstraintKind, status: Status = "not-started") =>
    graphOf(`A "Work" 5d\n    constraint ${kind}${kind === "as-late-as-possible" ? "" : " 2027-03-15 12:00"}${PROGRESS[status]}\n`, new Map(), FINISH_BY);
  const HOLDS_START = ["start 2027-03-15T12:00 from constraint"];
  const HOLDS_FINISH = ["finish 2027-03-15T12:00 from constraint"];

  test("each constraint gives its limit, or none when it holds only early dates", () => {
    const expected: Record<ConstraintKind, string[]> = {
      "start-on": HOLDS_START,
      "start-on-or-before": HOLDS_START,
      "start-on-or-after": [],
      "finish-on": HOLDS_FINISH,
      "finish-on-or-before": HOLDS_FINISH,
      "finish-on-or-after": [],
      "as-late-as-possible": [],
    };
    for (const kind of CONSTRAINT_KINDS) assert.deepEqual(limitsOn(constrained(kind), "A"), expected[kind], kind);
  });

  test("once the activity has started, a constraint on its start gives no limit and one on its finish still does", () => {
    const started = CONSTRAINT_KINDS.filter((kind) => limitsOn(constrained(kind, "in-progress"), "A").length > 0);
    assert.deepEqual(started, ["finish-on", "finish-on-or-before"]);
  });

  test("every successor and the constraint are each listed, and a relationship Progress Override ignores isn't", () => {
    const activities = `P "Predecessor" 3d\n    constraint finish-on-or-before 2027-03-10\n\nS "After" 2d\n    preds P FS, P SS\n\nT "Started" 2d\n    preds P FS, P FF${PROGRESS["in-progress"]}\n`;
    assert.deepEqual(limitsOn(graphOf(activities), "P"), [
      "finish 2027-03-08T08:00 from S FS",
      "start 2027-03-08T08:00 from S SS",
      "finish 2027-03-09T16:00 from T FF",
      "finish 2027-03-10T16:00 from constraint",
    ]);
  });

  test("an open end has none, whatever the project finish", () => {
    assert.deepEqual(limitsOn(graphOf(`A "Work" 5d\n`, new Map(), FINISH_BY), "A"), []);
  });
});
