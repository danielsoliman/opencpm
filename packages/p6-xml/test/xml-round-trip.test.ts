import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Schedule } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testing";
import { readP6Xml } from "../src/read.ts";
import { writeP6Xml } from "../src/write.ts";
import { clinicSchedule, languageSchedule, P6_SCHEDULES } from "./fixtures.ts";

function exported(schedule: Schedule): string {
  const { xml, diagnostics } = writeP6Xml(schedule);
  assert.ok(xml);
  assert.deepEqual(
    diagnostics.filter((diagnostic) => diagnostic.code !== "C1002"),
    [],
  );
  return xml;
}

function readBack(xml: string): Schedule {
  const { read, diagnostics } = readP6Xml(xml);
  assert.deepEqual(diagnostics, []);
  assert.ok(read);
  return read.schedule;
}

function untilGlobalCalendarsExport(schedule: Schedule): Schedule {
  return { ...schedule, calendars: schedule.calendars.map((calendar) => ({ ...calendar, scope: "project" })) };
}

function asReadBack(schedule: Schedule, again: Schedule): Schedule {
  const idByName = new Map(again.calendars.map((calendar) => [calendar.name, calendar.id]));
  const renamed = (id: Schedule["project"]["calendar"]) => {
    const name = schedule.calendars.find((calendar) => calendar.id === id)?.name;
    const newId = name === undefined ? undefined : idByName.get(name);
    assert.ok(newId, `calendar ${id} came back under no name`);
    return newId;
  };
  return {
    ...schedule,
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
    test(`${name} reads, exports and reads back to the same schedule, and exports again to the same text`, () => {
      const { schedule } = read();
      const xml = exported(schedule);
      const again = readBack(xml);
      assert.deepEqual(canonical(untilGlobalCalendarsExport(again)), canonical(untilGlobalCalendarsExport(schedule)));
      assert.equal(exported(again), xml);
    });
  }
});

describe("a schedule written in OpenCPM comes back from P6 XML the same, except calendar IDs made from names and exception names", () => {
  for (const [name, load] of [
    ["the clinic", clinicSchedule],
    ["LANGUAGE.md's samples", languageSchedule],
  ] as const) {
    test(name, () => {
      const schedule = load();
      const again = readBack(exported(schedule));
      assert.deepEqual(canonical(untilGlobalCalendarsExport(again)), canonical(untilGlobalCalendarsExport(asReadBack(schedule, again))));
    });
  }

  test("the clinic's calendar comes back as standard-5-day, its holiday with no name", () => {
    const again = readBack(exported(clinicSchedule()));
    assert.deepEqual(
      again.calendars.map(({ id, exceptions }) => ({ id, exceptions })),
      [{ id: "standard-5-day", exceptions: [{ date: "2027-01-18", kind: "holiday" }] }],
    );
  });
});
