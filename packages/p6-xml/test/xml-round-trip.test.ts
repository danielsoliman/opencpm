import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readSchedule, whereOf, type Schedule } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testkit";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { checkEvery, randomNamedSchedule, textOf } from "../../lang/test/helpers/randomNamedSchedule.ts";
import { importP6Xml } from "../src/read.ts";
import { exportP6Xml } from "./p6Schema.ts";
import { clinicSchedule, languageSchedule, numberedAsP6Would, P6_SCHEDULES } from "./fixtures.ts";

const asP6XmlHoldsIt = (text: string) => text.replace(/\u0001/g, "\uFFFD");

function namesP6XmlCannotHold({ project, calendars, codes, wbs, activities }: Schedule) {
  const names = [
    { text: project.name, source: project.source, path: "project.name" },
    { text: project.id, source: project.source, path: "project.id" },
    ...calendars.map(({ name, source }, i) => ({ text: name, source, path: `calendars[${i}].name` })),
    ...codes.flatMap(({ name, source, values }, i) => [
      { text: name, source, path: `codes[${i}].name` },
      ...values.flatMap(({ value, description, source }, j) => [
        { text: value, source, path: `codes[${i}].values[${j}].value` },
        { text: description, source, path: `codes[${i}].values[${j}].description` },
      ]),
    ]),
    ...wbs.flatMap(({ path, name, source }, i) => [
      { text: path.at(-1) ?? "", source, path: `wbs[${i}].path[${path.length - 1}]` },
      { text: name, source, path: `wbs[${i}].name` },
    ]),
    ...activities.map(({ name, source }, i) => ({ text: name, source, path: `activities[${i}].name` })),
  ];
  return names.flatMap(({ text, source, path }) => (text === asP6XmlHoldsIt(text) ? [] : [{ code: "C1004", where: whereOf(source, path) }]));
}

function exported(schedule: Schedule): string {
  const { xml, diagnostics } = exportP6Xml(schedule);
  assert.ok(xml);
  assert.deepEqual(
    diagnostics.flatMap(({ code, where }) => (code === "C1002" ? [] : [{ code, where }])),
    [
      ...schedule.codes.flatMap(({ scope, source }, i) => (scope === "eps" ? [{ code: "C1003", where: whereOf(source, `codes[${i}]`) }] : [])),
      ...namesP6XmlCannotHold(schedule),
    ],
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

const heldByP6Xml = (schedule: Schedule): Schedule => JSON.parse(JSON.stringify(schedule), (_, value) => (typeof value === "string" ? asP6XmlHoldsIt(value) : value));

function asReadBack(written: Schedule, again: Schedule): Schedule {
  const schedule = heldByP6Xml(written);
  const globalFirst = (["global", "project"] as const).flatMap((scope) => schedule.calendars.filter((calendar) => calendar.scope === scope));
  const newIds = new Map(globalFirst.map(({ id }, i) => [id, again.calendars[i]?.id]));
  assert.equal(new Set(newIds.values()).size, schedule.calendars.length, "two calendars came back with one ID");
  const renamed = (id: Schedule["project"]["calendar"]) => {
    const newId = newIds.get(id);
    assert.ok(newId, `calendar ${id} didn't come back`);
    return newId;
  };
  const numbered = heldByP6Xml(numberedAsP6Would(written));
  return {
    ...numbered,
    codes: numbered.codes.map((code) => (code.scope === "eps" ? { ...code, scope: "project" } : code)),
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

  test("every name, WBS code, code value and description with a space at either end", () => {
    const spaced = (text: string) => ` ${text} `;
    const clinic = clinicSchedule();
    const wbsPath = (path: readonly string[]) => path.map(spaced);
    const { schedule, diagnostics } = readSchedule({
      ...clinic,
      project: { ...clinic.project, name: spaced(clinic.project.name) },
      calendars: clinic.calendars.map((calendar) => ({ ...calendar, name: spaced(calendar.name) })),
      codes: clinic.codes.map((code) => ({
        ...code,
        name: spaced(code.name),
        values: code.values.map((value) => ({ ...value, value: spaced(value.value), description: spaced(value.description) })),
      })),
      wbs: clinic.wbs.map((node) => ({ ...node, path: wbsPath(node.path), name: spaced(node.name) })),
      activities: clinic.activities.map((activity) => ({
        ...activity,
        name: spaced(activity.name),
        wbs: wbsPath(activity.wbs),
        codes: activity.codes.map(({ type, value }) => ({ type: spaced(type), value: spaced(value) })),
      })),
    });
    assert.deepEqual(diagnostics, []);
    assert.ok(schedule);
    const again = readBack(exported(schedule));
    assert.deepEqual(canonical(again), canonical(asReadBack(schedule, again)));
  });

  test("the clinic's calendar comes back as standard-5-day, its holiday with no name", () => {
    const again = readBack(exported(clinicSchedule()));
    assert.deepEqual(
      again.calendars.map(({ id, exceptions }) => ({ id, exceptions })),
      [{ id: "standard-5-day", exceptions: [{ date: "2027-01-18", kind: "holiday" }] }],
    );
  });
});

const hasHalfHourWorkdayCpm173 = (schedule: Schedule) => schedule.calendars.some(({ hoursPerDay }) => hoursPerDay < 1);

test("a random schedule with odd names, WBS and codes comes back from P6 XML the same, except calendar IDs, exception names, EPS codes, missing sort orders and characters XML can't hold", async () => {
  const schedules = randomNamedSchedule.filter((schedule) => !hasHalfHourWorkdayCpm173(schedule));
  await checkEvery(schedules, 300, (schedule) => {
    const again = readBack(exported(schedule));
    assert.deepEqual(canonical(again), canonical(asReadBack(schedule, again)), textOf(schedule));
  });
});
