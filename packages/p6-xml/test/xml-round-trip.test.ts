import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { calculate, type Schedule } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testing";
import { importP6Xml } from "../src/read.ts";
import { exportP6Xml, exportP6XmlWith } from "../src/write.ts";
import { clinicSchedule, languageSchedule, numberedAsP6Would, P6_SCHEDULES, readFixture } from "./fixtures.ts";

function exported(schedule: Schedule): string {
  const { xml, diagnostics } = exportP6Xml(schedule);
  assert.ok(xml);
  assert.deepEqual(
    diagnostics.filter((diagnostic) => diagnostic.code !== "C1002"),
    [],
  );
  return xml;
}

function readBack(xml: string): Schedule {
  const { read, diagnostics } = importP6Xml(xml);
  assert.deepEqual(diagnostics, []);
  assert.ok(read);
  return read.schedule;
}

const calculatedWbsOrder = (schedule: Schedule) => calculate(schedule).wbs.map((rollup) => rollup.path.join("."));

function asReadBack(schedule: Schedule, again: Schedule): Schedule {
  const idByName = new Map(again.calendars.map((calendar) => [calendar.name, calendar.id]));
  const renamed = (id: Schedule["project"]["calendar"]) => {
    const name = schedule.calendars.find((calendar) => calendar.id === id)?.name;
    const newId = name === undefined ? undefined : idByName.get(name);
    assert.ok(newId, `calendar ${id} came back under no name`);
    return newId;
  };
  return {
    ...numberedAsP6Would(schedule),
    project: { ...schedule.project, calendar: renamed(schedule.project.calendar) },
    calendars: schedule.calendars.map((calendar) => ({
      ...calendar,
      id: renamed(calendar.id),
      exceptions: calendar.exceptions.map(({ name: _name, ...exception }) => exception),
    })),
    activities: schedule.activities.map((activity) => (activity.calendar === undefined ? activity : { ...activity, calendar: renamed(activity.calendar) })),
  };
}

describe("each fixture, and the clinic as Primavera Cloud exported it", () => {
  for (const [name, read] of P6_SCHEDULES) {
    test(`${name} reads, exports and reads back to the same schedule, its unnumbered WBS numbered as P6 would, and exports again to the same text`, () => {
      const { schedule } = read();
      const xml = exported(schedule);
      const again = readBack(xml);
      assert.deepEqual(canonical(again), canonical(numberedAsP6Would(schedule)));
      assert.deepEqual(calculatedWbsOrder(again), calculatedWbsOrder(schedule));
      assert.equal(exported(again), xml);
    });
  }
});

test("with GLOBAL_CODES project, p01's Global codes come back as Project codes, each with one C1003, and nothing else changes", () => {
  const { schedule } = readFixture("p01");
  const global = schedule.codes.filter((code) => code.scope === "global");
  assert.ok(global.length > 0);
  const { xml, diagnostics } = exportP6XmlWith(schedule, { globalCodes: "project" });
  assert.deepEqual(
    diagnostics.filter((diagnostic) => diagnostic.code !== "C1002").map((diagnostic) => diagnostic.code),
    global.map(() => "C1003"),
  );
  assert.deepEqual(canonical(readBack(xml)), canonical(numberedAsP6Would(schedule, "project")));
});

describe("a schedule written in OpenCPM comes back from P6 XML the same, except calendar IDs made from names and exception names", () => {
  for (const [name, load] of [
    ["the clinic", clinicSchedule],
    ["LANGUAGE.md's samples", languageSchedule],
  ] as const) {
    test(name, () => {
      const schedule = load();
      const again = readBack(exported(schedule));
      assert.deepEqual(canonical(again), canonical(asReadBack(schedule, again)));
      assert.deepEqual(calculatedWbsOrder(again), calculatedWbsOrder(schedule));
    });
  }

  test("criterion 23: swapping two unnumbered WBS siblings' numbers in the read-back fails the comparison", () => {
    const schedule = languageSchedule();
    const again = readBack(exported(schedule));
    const [first, second] = again.wbs.filter((node) => node.path.length === 1);
    assert.ok(first?.sortOrder !== undefined && second?.sortOrder !== undefined && first.sortOrder !== second.sortOrder);
    const swapped = {
      ...again,
      wbs: again.wbs.map((node) => (node === first ? { ...node, sortOrder: second.sortOrder } : node === second ? { ...node, sortOrder: first.sortOrder } : node)),
    };
    assert.notDeepEqual(canonical(swapped), canonical(asReadBack(schedule, again)));
  });

  test("criterion 23: swapping two unnumbered code types' numbers in the read-back fails the comparison", () => {
    const schedule = languageSchedule();
    const again = readBack(exported(schedule));
    const [first, second] = again.codes;
    assert.ok(first?.sortOrder !== undefined && second?.sortOrder !== undefined && first.sortOrder !== second.sortOrder);
    const swapped = { ...again, codes: [{ ...first, sortOrder: second.sortOrder }, { ...second, sortOrder: first.sortOrder }] };
    assert.notDeepEqual(canonical(swapped), canonical(asReadBack(schedule, again)));
  });

  test("the clinic's calendar comes back as standard-5-day, its holiday with no name", () => {
    const again = readBack(exported(clinicSchedule()));
    assert.deepEqual(
      again.calendars.map(({ id, exceptions }) => ({ id, exceptions })),
      [{ id: "standard-5-day", exceptions: [{ date: "2027-01-18", kind: "holiday" }] }],
    );
  });
});
