import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ErrorCode } from "../src/schema/codes.ts";
import { readLines, reportInto, type Fail } from "../src/parser/lines.ts";
import { readActivityId, readCalendarId, readMoment, readWorkTime } from "../src/parser/values.ts";

function collect() {
  const failures: { code: ErrorCode; suggestion?: string }[] = [];
  const fail: Fail = (code, _message, suggestion) => {
    failures.push(suggestion === undefined ? { code } : { code, suggestion });
    return undefined;
  };
  return { failures, fail };
}

const wordsOf = (source: string) => readLines({ path: "a.batten", source }, reportInto([], "a.batten")).blocks[0]!.header.words;

describe("identifiers", () => {
  test("project, calendar and wbs can't be Activity IDs", () => {
    for (const reserved of ["project", "calendar", "wbs"]) {
      const { failures, fail } = collect();
      assert.equal(readActivityId(reserved, fail), undefined);
      assert.deepEqual(failures, [{ code: "B0204" }]);
    }
  });

  test("an Activity ID with a space, or longer than 40 characters, gives B0204", () => {
    for (const bad of ["A 1", `"A 1"`, "A".repeat(41)]) {
      const { failures, fail } = collect();
      assert.equal(readActivityId(bad, fail), undefined);
      assert.deepEqual(failures, [{ code: "B0204" }]);
    }
  });

  test("an Activity ID of 40 characters, with dots, dashes and underscores, is accepted", () => {
    const { failures, fail } = collect();
    assert.equal(readActivityId("A".repeat(40), fail), "A".repeat(40));
    assert.equal(readActivityId("CON-1.2_a", fail), "CON-1.2_a");
    assert.deepEqual(failures, []);
  });

  test("a calendar ID can't contain a dot", () => {
    const { failures, fail } = collect();
    assert.equal(readCalendarId("5.day", fail), undefined);
    assert.equal(readCalendarId("5day", fail), "5day");
    assert.deepEqual(failures, [{ code: "B0204" }]);
  });
});

describe("work time", () => {
  test("days, hours, minutes and zero parse", () => {
    const { failures, fail } = collect();
    assert.deepEqual(
      ["5d", "4h", "30m", "1d4h30m", "0d"].map((text) => readWorkTime(text, fail)),
      [
        { days: 5, hours: 0, minutes: 0 },
        { days: 0, hours: 4, minutes: 0 },
        { days: 0, hours: 0, minutes: 30 },
        { days: 1, hours: 4, minutes: 30 },
        { days: 0, hours: 0, minutes: 0 },
      ],
    );
    assert.deepEqual(failures, []);
  });

  test("2.5d gives B0203 suggesting 2d4h on an 8h calendar", () => {
    const { failures, fail } = collect();
    assert.equal(readWorkTime("2.5d", fail, 8), undefined);
    assert.deepEqual(failures, [{ code: "B0203", suggestion: "2d4h" }]);
  });

  test("2.5d suggests 2d5h on a 10h calendar, and nothing when the calendar isn't known", () => {
    const { failures, fail } = collect();
    readWorkTime("2.5d", fail, 10);
    readWorkTime("2.5d", fail);
    assert.deepEqual(failures, [{ code: "B0203", suggestion: "2d5h" }, { code: "B0203" }]);
  });

  test("units out of order give B0203", () => {
    const { failures, fail } = collect();
    assert.equal(readWorkTime("4h1d", fail, 8), undefined);
    assert.equal(readWorkTime("5", fail, 8), undefined);
    assert.equal(readWorkTime("", fail, 8), undefined);
    assert.deepEqual(failures, [{ code: "B0203" }, { code: "B0203" }, { code: "B0203" }]);
  });
});

describe("dates and times", () => {
  test("2027-02-30 gives B0201", () => {
    const { failures, fail } = collect();
    assert.equal(readMoment(wordsOf("start 2027-02-30"), 1, fail), undefined);
    assert.deepEqual(failures, [{ code: "B0201" }]);
  });

  test("2027-02-08 25:00 gives B0202", () => {
    const { failures, fail } = collect();
    assert.equal(readMoment(wordsOf("start 2027-02-08 25:00"), 1, fail), undefined);
    assert.deepEqual(failures, [{ code: "B0202" }]);
  });

  test("a date reads with or without its time, and 24:00 is a time", () => {
    const { failures, fail } = collect();
    assert.deepEqual(readMoment(wordsOf("start 2027-02-08"), 1, fail), { moment: { date: "2027-02-08" }, next: 2 });
    assert.deepEqual(readMoment(wordsOf("start 2027-02-08 12:00 x"), 1, fail), { moment: { date: "2027-02-08", clock: "12:00" }, next: 3 });
    assert.deepEqual(readMoment(wordsOf("start 2027-02-08 24:00"), 1, fail), { moment: { date: "2027-02-08", clock: "24:00" }, next: 3 });
    assert.deepEqual(failures, []);
  });
});
