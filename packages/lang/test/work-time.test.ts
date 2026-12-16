import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formatWorkTime, minutesToParts, parseWorkTime, partsToMinutes } from "../src/schema/workTime.ts";
import {
  addDays,
  atClock,
  localDateSchema,
  localDateTimeFromMinutes,
  localDateTimeSchema,
  minutesFromEpoch,
  weekday,
} from "../src/schema/time.ts";

describe("work time spellings", () => {
  for (const [text, parts] of [
    ["5d", { days: 5, hours: 0, minutes: 0 }],
    ["4h", { days: 0, hours: 4, minutes: 0 }],
    ["30m", { days: 0, hours: 0, minutes: 30 }],
    ["1d4h30m", { days: 1, hours: 4, minutes: 30 }],
    ["0d", { days: 0, hours: 0, minutes: 0 }],
  ] as const) {
    test(`${text} parses`, () => assert.deepEqual(parseWorkTime(text), parts));
  }

  for (const text of ["2.5d", "4h1d", "", "d", "5", "-1d", "1d 4h", "5D"]) {
    test(`${JSON.stringify(text)} doesn't parse`, () => assert.equal(parseWorkTime(text), undefined));
  }
});

test("formatWorkTime spells zero as 0d and puts a - in front of negative minutes", () => {
  assert.deepEqual(
    [1230, 0, -0, -480, -570].map((minutes) => formatWorkTime(minutes, 8)),
    ["2d4h30m", "0d", "0d", "-1d", "-1d1h30m"],
  );
});

describe("work time in minutes", () => {
  test("5d is 2,400 minutes on an 8h calendar", () => {
    assert.equal(partsToMinutes({ days: 5, hours: 0, minutes: 0 }, 8), 2400);
  });

  test("5d is 3,000 minutes on a 10h calendar", () => {
    assert.equal(partsToMinutes({ days: 5, hours: 0, minutes: 0 }, 10), 3000);
  });

  test("1d is 450 minutes on a 7.5h day", () => {
    assert.equal(partsToMinutes({ days: 1, hours: 0, minutes: 0 }, 7.5), 450);
    assert.equal(partsToMinutes({ days: 2, hours: 1, minutes: 15 }, 7.5), 975);
  });

  test("minutes come back largest units first", () => {
    assert.deepEqual(minutesToParts(750, 8), { days: 1, hours: 4, minutes: 30 });
    assert.deepEqual(minutesToParts(450, 7.5), { days: 1, hours: 0, minutes: 0 });
    assert.deepEqual(minutesToParts(449, 7.5), { days: 0, hours: 7, minutes: 29 });
    assert.deepEqual(minutesToParts(0, 8), { days: 0, hours: 0, minutes: 0 });
  });

  test("2.5 days on an 8h calendar is 2d4h", () => {
    assert.deepEqual(minutesToParts(2.5 * 8 * 60, 8), { days: 2, hours: 4, minutes: 0 });
  });
});

describe("dates", () => {
  test("a date-time carries its time and a real calendar date", () => {
    assert.ok(localDateTimeSchema.safeParse("2028-02-29T08:00").success);
    for (const bad of ["2027-02-29T08:00", "2027-02-30T08:00", "2027-02-08", "2027-02-08T24:00", "2027-02-08T8:00", "2027-13-01T08:00"]) {
      assert.equal(localDateTimeSchema.safeParse(bad).success, false, bad);
    }
    assert.equal(localDateSchema.safeParse("2027-02-08T08:00").success, false);
  });

  test("minutes from the epoch round-trip across years and leap days", () => {
    for (const moment of ["1970-01-01T00:00", "1999-12-31T23:59", "2028-02-29T13:05", "2100-03-01T00:00", "0001-01-01T00:00"]) {
      const parsed = localDateTimeSchema.parse(moment);
      assert.equal(localDateTimeFromMinutes(minutesFromEpoch(parsed)), moment);
    }
    assert.equal(minutesFromEpoch(localDateTimeSchema.parse("1970-01-02T01:30")), 1440 + 90);
  });

  test("weekdays", () => {
    assert.equal(weekday(localDateSchema.parse("2027-01-04")), "mon");
    assert.equal(weekday(localDateSchema.parse("2027-03-07")), "sun");
    assert.equal(weekday(localDateSchema.parse("1969-12-31")), "wed");
  });

  test("adding days crosses months and years", () => {
    assert.equal(addDays(localDateSchema.parse("2027-12-31"), 1), "2028-01-01");
    assert.equal(addDays(localDateSchema.parse("2028-03-01"), -1), "2028-02-29");
  });

  test("24:00 is 00:00 the next day", () => {
    assert.equal(atClock(localDateSchema.parse("2027-03-07"), "24:00"), "2027-03-08T00:00");
    assert.equal(atClock(localDateSchema.parse("2027-03-07"), "07:00"), "2027-03-07T07:00");
  });
});
